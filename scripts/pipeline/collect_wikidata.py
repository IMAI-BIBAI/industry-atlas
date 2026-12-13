"""Wikidata（CC0）から企業の基本情報・財務の登録値を取得する。

    python scripts/pipeline/collect_wikidata.py

- 対象はマスターで Wikidata ID が確認済みの企業だけ（名前だけで自動では決めない）。
- 数量（売上高など）は「時点」が付いた値のうち最新を使う。時点の無い値は使わない。
- あわせて、マスターに無い半導体企業の候補を探す（data/review に出すだけで、公開はしない）。
"""
from __future__ import annotations

from common import Http, load_master, save_raw, run_collector

SPARQL = "https://query.wikidata.org/sparql"
http = Http(min_interval=1.5, timeout=120)

QUANTITIES = {
    "revenue": "P2139",
    "operatingIncome": "P3362",
    "netIncome": "P2295",
    "totalAssets": "P2403",
    "employees": "P1128",
}
# 新しい企業の候補を探すときの業種（Wikidata の「半導体産業」）
SEMICONDUCTOR_INDUSTRY_LABEL = "semiconductor industry"


def sparql(query: str) -> list[dict]:
    data = http.json(SPARQL, params={"query": query, "format": "json"})
    return data["results"]["bindings"]


def v(row: dict, key: str):
    return row[key]["value"] if key in row else None


def qid_of(uri: str | None) -> str | None:
    return uri.rsplit("/", 1)[1] if uri else None


def chunks(xs: list, n: int):
    for i in range(0, len(xs), n):
        yield xs[i : i + n]


def basics(qids: list[str]) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for part in chunks(qids, 40):
        values = " ".join(f"wd:{q}" for q in part)
        rows = sparql(
            f"""
            SELECT ?item
              (SAMPLE(?ja) AS ?labelJa) (SAMPLE(?en) AS ?labelEn) (SAMPLE(?jad) AS ?descriptionJa) (SAMPLE(?end) AS ?descriptionEn)
              (SAMPLE(?inc) AS ?inception) (SAMPLE(?web) AS ?website) (SAMPLE(?lei_) AS ?lei) (SAMPLE(?isin_) AS ?isin)
              (SAMPLE(?cik_) AS ?secCik)
              (SAMPLE(?hqJa) AS ?hqCityJa) (SAMPLE(?hqEn) AS ?hqCityEn) (SAMPLE(?hqcc) AS ?hqCountry)
              (GROUP_CONCAT(DISTINCT ?indJa; separator="|") AS ?industriesJa)
              (GROUP_CONCAT(DISTINCT ?indEn; separator="|") AS ?industriesEn)
              (GROUP_CONCAT(DISTINCT ?prodJa; separator="|") AS ?productsJa)
              (GROUP_CONCAT(DISTINCT ?tick; separator="|") AS ?tickers)
            WHERE {{
              VALUES ?item {{ {values} }}
              OPTIONAL {{ ?item rdfs:label ?ja FILTER(LANG(?ja) = "ja") }}
              OPTIONAL {{ ?item rdfs:label ?en FILTER(LANG(?en) = "en") }}
              OPTIONAL {{ ?item schema:description ?jad FILTER(LANG(?jad) = "ja") }}
              OPTIONAL {{ ?item schema:description ?end FILTER(LANG(?end) = "en") }}
              OPTIONAL {{ ?item wdt:P571 ?inc }}
              OPTIONAL {{ ?item wdt:P856 ?web }}
              OPTIONAL {{ ?item wdt:P1278 ?lei_ }}
              OPTIONAL {{ ?item wdt:P946 ?isin_ }}
              OPTIONAL {{ ?item wdt:P5531 ?cik_ }}
              OPTIONAL {{
                ?item wdt:P159 ?hq .
                OPTIONAL {{ ?hq rdfs:label ?hqJa FILTER(LANG(?hqJa) = "ja") }}
                OPTIONAL {{ ?hq rdfs:label ?hqEn FILTER(LANG(?hqEn) = "en") }}
                OPTIONAL {{ ?hq wdt:P17/wdt:P297 ?hqcc }}
              }}
              OPTIONAL {{ ?item wdt:P452 ?ind .
                          OPTIONAL {{ ?ind rdfs:label ?indJa FILTER(LANG(?indJa) = "ja") }}
                          OPTIONAL {{ ?ind rdfs:label ?indEn FILTER(LANG(?indEn) = "en") }} }}
              OPTIONAL {{ ?item wdt:P1056 ?prod . ?prod rdfs:label ?prodJa FILTER(LANG(?prodJa) = "ja") }}
              OPTIONAL {{ ?item p:P414 ?ex . ?ex pq:P249 ?tick . FILTER NOT EXISTS {{ ?ex pq:P582 ?end_ }} }}
            }} GROUP BY ?item"""
        )
        for r in rows:
            inc = v(r, "inception")
            split = lambda k, n: [x for x in (v(r, k) or "").split("|") if x][:n]  # noqa: E731
            out[qid_of(v(r, "item"))] = {
                "labelJa": v(r, "labelJa"),
                "labelEn": v(r, "labelEn"),
                "descriptionJa": v(r, "descriptionJa"),
                "descriptionEn": v(r, "descriptionEn"),
                "foundedYear": int(inc[:4]) if inc and inc[:4].isdigit() else None,
                "website": v(r, "website"),
                "lei": v(r, "lei"),
                "isin": v(r, "isin"),
                "secCik": v(r, "secCik"),
                "headquartersCity": v(r, "hqCityJa") or v(r, "hqCityEn"),
                "headquartersCountry": v(r, "hqCountry"),
                "industriesJa": split("industriesJa", 4),
                "industriesEn": split("industriesEn", 6),
                "productsJa": split("productsJa", 5),
                "tickers": split("tickers", 6),
            }
    return out


def quantity(qids: list[str], prop: str) -> tuple[dict[str, dict], dict[str, list[dict]]]:
    """各企業の最新（時点の新しい・推奨ランク優先）の値を1つ選ぶ。時点の無い値は使わない。
    あわせて年ごとの推移（最新値と同じ通貨のものだけ、1年1件）を返す。"""
    best: dict[str, dict] = {}
    allrows: dict[str, list[dict]] = {}
    for part in chunks(qids, 60):
        values = " ".join(f"wd:{q}" for q in part)
        rows = sparql(
            f"""
            SELECT ?item ?amount ?cur ?time ?rank WHERE {{
              VALUES ?item {{ {values} }}
              ?item p:{prop} ?st .
              ?st psv:{prop} ?val ; wikibase:rank ?rank ; pq:P585 ?time .
              ?val wikibase:quantityAmount ?amount ; wikibase:quantityUnit ?unit .
              OPTIONAL {{ ?unit wdt:P498 ?cur }}
              FILTER(?rank != wikibase:DeprecatedRank)
            }}"""
        )
        for r in rows:
            q = qid_of(v(r, "item"))
            cand = {
                "value": float(v(r, "amount")),
                "currency": v(r, "cur"),
                "asOf": v(r, "time")[:10],
                "preferred": v(r, "rank").endswith("PreferredRank"),
            }
            allrows.setdefault(q, []).append(cand)
            cur = best.get(q)
            if cur is None or (cand["asOf"], cand["preferred"]) > (cur["asOf"], cur["preferred"]):
                best[q] = cand
    series: dict[str, list[dict]] = {}
    for q, b in best.items():
        per_year: dict[str, dict] = {}
        for c in allrows[q]:
            if c["currency"] != b["currency"]:
                continue  # 通貨の違う値は混ぜない
            y = c["asOf"][:4]
            p = per_year.get(y)
            if p is None or (c["preferred"], c["asOf"]) > (p["preferred"], p["asOf"]):
                per_year[y] = c
        s = []
        for y in sorted(per_year):
            c = {k: per_year[y][k] for k in ("value", "currency", "asOf")}
            if prop == "P1128":
                c.pop("currency")
                c["value"] = int(c["value"])
            s.append(c)
        series[q] = s
    for b in best.values():
        b.pop("preferred")
        if prop == "P1128":
            b.pop("currency")
            b["value"] = int(b["value"])
    return best, series


# 企業間関係の候補にする Wikidata の性質（第6段階）。向きは「親・所有者 → 子・所有される側」に揃える。
#   P749 親組織（item の親が other） / P355 子会社（item が other の親）
#   P127 所有者（item を other が所有） / P1830 所有物（item が other を所有）
#   P2652 提携先（お互い）
RELATION_PROPS = ["P749", "P355", "P127", "P1830", "P2652"]


def relations(qids: list[str]) -> list[dict]:
    """マスター企業に付いた関係の記述を集める。人（個人の株主など）は対象外。比率・期間は記述にあるものだけ使う。"""
    # 重い問い合わせは時間切れになるので、性質ごと・少しずつ問い合わせ、相手の名前は後でまとめて取る
    out = []
    for prop in RELATION_PROPS:
        for part in chunks(qids, 16):
            values = " ".join(f"wd:{q}" for q in part)
            rows = sparql(
                f"""
                SELECT ?item ?other ?pct ?start ?end WHERE {{
                  VALUES ?item {{ {values} }}
                  ?item p:{prop} ?st . ?st ps:{prop} ?other ; wikibase:rank ?rank .
                  FILTER(?rank != wikibase:DeprecatedRank)
                  OPTIONAL {{ ?st pq:P1107 ?pct }}
                  OPTIONAL {{ ?st pq:P580 ?start }}
                  OPTIONAL {{ ?st pq:P582 ?end }}
                }}"""
            )
            for r in rows:
                pct = v(r, "pct")
                other = qid_of(v(r, "other"))
                if not other or not other.startswith("Q"):
                    continue
                out.append(
                    {
                        "item": qid_of(v(r, "item")),
                        "prop": prop,
                        "other": other,
                        # P1107 は 0〜1 の割合。比率の定義（株式か議決権か）は Wikidata では分からない
                        "percent": round(float(pct) * 100, 2) if pct not in (None, "") and 0 <= float(pct) <= 1 else None,
                        "start": (v(r, "start") or "")[:10] or None,
                        "end": (v(r, "end") or "")[:10] or None,
                    }
                )
    # 相手の名前・LEI・人かどうか
    info: dict[str, dict] = {}
    others = sorted({r["other"] for r in out})
    for part in chunks(others, 50):
        values = " ".join(f"wd:{q}" for q in part)
        rows = sparql(
            f"""
            SELECT ?o (SAMPLE(?ja) AS ?labelJa) (SAMPLE(?en) AS ?labelEn) (SAMPLE(?lei_) AS ?lei) (MAX(?h) AS ?human) (MAX(?g) AS ?org) WHERE {{
              VALUES ?o {{ {values} }}
              OPTIONAL {{ ?o rdfs:label ?ja FILTER(LANG(?ja) = "ja") }}
              OPTIONAL {{ ?o rdfs:label ?en FILTER(LANG(?en) = "en") }}
              OPTIONAL {{ ?o wdt:P1278 ?lei_ }}
              BIND(EXISTS {{ ?o wdt:P31 wd:Q5 }} AS ?h)
              BIND(EXISTS {{ ?o wdt:P31/wdt:P279* wd:Q43229 }} AS ?g)
            }} GROUP BY ?o"""
        )
        for r in rows:
            info[qid_of(v(r, "o"))] = {
                "otherJa": v(r, "labelJa"),
                "otherEn": v(r, "labelEn"),
                "otherLei": v(r, "lei"),
                "human": v(r, "human") in ("true", "1"),
                "org": v(r, "org") in ("true", "1"),
            }
    result = []
    for r in out:
        i = info.get(r["other"], {})
        if i.get("human") or not i.get("org"):
            continue  # 個人・製品・ブランドなど、組織でないものは対象外
        result.append({**r, "otherJa": i.get("otherJa"), "otherEn": i.get("otherEn"), "otherLei": i.get("otherLei")})
    return result


def discover(known: set[str]) -> list[dict]:
    """半導体産業の上場企業で、マスターに無いものを候補として返す（自動では追加しない）。"""
    rows = sparql(
        f"""
        SELECT ?item (SAMPLE(?ja) AS ?labelJa) (SAMPLE(?en) AS ?labelEn) (SAMPLE(?cc) AS ?country)
               (GROUP_CONCAT(DISTINCT ?tick; separator="|") AS ?tickers) (SAMPLE(?lei_) AS ?lei)
        WHERE {{
          ?ind rdfs:label "{SEMICONDUCTOR_INDUSTRY_LABEL}"@en .
          ?item wdt:P452 ?ind ; wdt:P31/wdt:P279* wd:Q4830453 ; p:P414 ?ex .
          FILTER NOT EXISTS {{ ?ex pq:P582 ?end_ }}
          FILTER NOT EXISTS {{ ?item wdt:P576 ?dissolved }}
          OPTIONAL {{ ?ex pq:P249 ?tick }}
          OPTIONAL {{ ?item rdfs:label ?ja FILTER(LANG(?ja) = "ja") }}
          OPTIONAL {{ ?item rdfs:label ?en FILTER(LANG(?en) = "en") }}
          OPTIONAL {{ ?item wdt:P17/wdt:P297 ?cc }}
          OPTIONAL {{ ?item wdt:P1278 ?lei_ }}
        }} GROUP BY ?item LIMIT 400"""
    )
    out = []
    for r in rows:
        q = qid_of(v(r, "item"))
        if q in known:
            continue
        out.append(
            {
                "qid": q,
                "labelJa": v(r, "labelJa"),
                "labelEn": v(r, "labelEn"),
                "country": v(r, "country"),
                "tickers": [x for x in (v(r, "tickers") or "").split("|") if x],
                "lei": v(r, "lei"),
            }
        )
    return sorted(out, key=lambda x: (x["country"] or "", x["labelEn"] or ""))


def main() -> None:
    master = load_master()
    qids = sorted({c["ids"]["wikidata"] for c in master if c["ids"].get("wikidata")})
    print(f"Wikidata: {len(qids)}件の基本情報を取得中…")
    base = basics(qids)
    quant, hist = {}, {}
    for name, prop in QUANTITIES.items():
        print(f"  {name} …")
        quant[name], hist[name] = quantity(qids, prop)
    print("  企業間関係の候補 …")
    try:
        rels = relations(qids)
    except Exception as e:  # 関係の取得失敗で取得全体を止めない
        print(f"  関係の取得に失敗（今回は省略）: {e}")
        rels = []
    print("  新しい企業の候補を検索中…")
    try:
        candidates = discover(set(qids))
    except Exception as e:  # 候補探しの失敗で取得全体を止めない
        print(f"  候補の検索に失敗（今回は省略）: {e}")
        candidates = []

    items = {}
    for q in qids:
        if q not in base:
            continue
        items[q] = {
            **base[q],
            "employees": quant["employees"].get(q),
            "financials": {k: quant[k].get(q) for k in ("revenue", "operatingIncome", "netIncome", "totalAssets")},
            # 年ごとの推移（グラフ用）。Wikidata に載っている年だけ。
            "history": {k: hist[k].get(q, []) for k in QUANTITIES},
        }
    path = save_raw("wikidata", {"items": items, "candidates": candidates, "relations": rels})
    print(f"保存: {path}（{len(items)}/{len(qids)}件、新しい企業の候補 {len(candidates)}件）")


if __name__ == "__main__":
    run_collector(main)
