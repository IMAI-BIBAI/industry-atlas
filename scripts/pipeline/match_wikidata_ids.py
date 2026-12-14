"""マスターで Wikidata ID が未確認の企業について、証券コードと取引所から Wikidata ID を探す。

    python scripts/pipeline/match_wikidata_ids.py          # 探して結果を表示するだけ
    python scripts/pipeline/match_wikidata_ids.py --save   # マスターに書き込む

- Wikidata の「上場先（P414）」とその「証券コード（P249）」が、マスターの上場情報と一致する項目だけを使う。
- 同じ取引所で一致する項目が1つだけのときに決める。2件以上のときは、その中で英語名（ラベル）が
  マスターの英語名・別名とちょうど同じものが1つだけなら、それに決める（証券コード＋名前。名前だけでは決めない）。
  決まらないときは、理由を wikidataNote に残す。
- 名前だけでは決めない（名前の一致は誤りが多いため。第0段階の調査）。
- 既に Wikidata ID がある企業は変えない。
"""
from __future__ import annotations

import re
import sys

from common import MASTER, Http, read_json, today, write_json

SPARQL = "https://query.wikidata.org/sparql"
# マスターの市場名 → Wikidata の取引所名（英語）に含まれる語
EXCHANGE_HINT = {
    "NASDAQ": "nasdaq",
    "NYSE": "new york stock exchange",
    "東証プライム": "tokyo stock exchange",
    "台湾証券取引所": "taiwan stock exchange",
    "韓国取引所": "korea exchange",
    "フランクフルト証券取引所": "frankfurt stock exchange",
    "上海証券取引所": "shanghai stock exchange",
    "深圳証券取引所": "shenzhen stock exchange",
    "香港証券取引所": "hong kong stock exchange",
    "ユーロネクスト・アムステルダム": "euronext amsterdam",
    "ユーロネクスト・パリ": "euronext paris",
}


SUFFIX = re.compile(r"[,.]?\s+(inc|corp|corporation|co|ltd|limited|plc|ag|se|sa|nv|n\.v|holdings)\.?$", re.I)


def norm(name: str) -> str:
    """英語名の比べ方：大文字小文字と、末尾の「Inc.」などの違いは無視する。"""
    n = name.strip().casefold()
    while True:
        m = SUFFIX.sub("", n)
        if m == n:
            return n
        n = m


def variants(ticker: str, market: str) -> list[str]:
    """取引所によって Wikidata の書き方が違う（香港は先頭の0を付けない例が多い）。"""
    out = [ticker]
    if market == "香港証券取引所":
        out.append(ticker.lstrip("0"))
    return out


def main() -> None:
    save = "--save" in sys.argv
    path = MASTER / "companies.json"
    master = read_json(path)
    targets = [c for c in master["companies"] if not c["ids"].get("wikidata") and c["listings"]]
    if not targets:
        print("未確認の上場企業はありません。")
        return
    tickers = sorted({v for c in targets for l in c["listings"] for v in variants(l["ticker"], l["market"])})
    http = Http(min_interval=1.5, timeout=120)
    found: dict[str, list[tuple[str, str]]] = {}
    for i in range(0, len(tickers), 60):
        values = " ".join(f'"{t}"' for t in tickers[i : i + 60])
        rows = http.json(
            SPARQL,
            params={
                "format": "json",
                "query": f"""
                SELECT ?item ?ticker ?exLabel WHERE {{
                  VALUES ?ticker {{ {values} }}
                  ?item p:P414 ?st . ?st pq:P249 ?ticker ; ps:P414 ?ex .
                  SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en". }}
                }}""",
            },
        )["results"]["bindings"]
        for r in rows:
            found.setdefault(r["ticker"]["value"], []).append((r["item"]["value"].rsplit("/", 1)[1], r.get("exLabel", {}).get("value", "")))

    # 候補が複数のときに使う英語名
    multi = sorted({q for v in found.values() for q, _ in v})
    labels: dict[str, str] = {}
    for i in range(0, len(multi), 80):
        rows = http.json(SPARQL, params={"format": "json", "query": "SELECT ?item ?l WHERE { VALUES ?item { " + " ".join(f"wd:{q}" for q in multi[i : i + 80]) + ' } ?item rdfs:label ?l FILTER(LANG(?l) = "en") }'})["results"]["bindings"]
        for r in rows:
            labels[r["item"]["value"].rsplit("/", 1)[1]] = r["l"]["value"]

    decided = 0
    for c in targets:
        hits: dict[str, str] = {}
        for l in c["listings"]:
            hint = EXCHANGE_HINT.get(l["market"])
            for v in variants(l["ticker"], l["market"]):
                for qid, ex in found.get(v, []):
                    if hint and hint in ex.lower():
                        hits.setdefault(qid, f"ticker {l['ticker']} @ {ex}")
        if len(hits) > 1:
            # 英語名を先に、次に別名で比べる（別名だけで子会社などを選ばないため）
            for names in ([c["nameEn"]], c.get("aliases", [])):
                keys = {norm(n) for n in names}
                same = {q: n for q, n in hits.items() if norm(labels.get(q, "")) in keys}
                if len(same) == 1:
                    hits = {q: f"{n}（英語名 {labels[q]} で複数の候補から選択）" for q, n in same.items()}
                    break
        if len(hits) == 1:
            qid, note = next(iter(hits.items()))
            c["ids"].update({"wikidata": qid, "wikidataMatch": "ticker", "wikidataNote": note})
            decided += 1
            print(f"  {c['companyId']} {c['nameJa']}: {qid}（{note}）")
        else:
            why = "証券コードと取引所で一致する項目がありません" if not hits else "一致する項目が複数あります（" + ", ".join(f"{q} {labels.get(q, '')}" for q in hits) + "）"
            c["ids"]["wikidataNote"] = f"{why}（{today()} 確認。管理者が確かめて設定してください）"
            print(f"  {c['companyId']} {c['nameJa']}: 決めません（{why}）")
    print(f"決まった企業：{decided}/{len(targets)}社")
    if save:
        master["updatedAt"] = today()
        write_json(path, master)
        print(f"保存: {path}")


if __name__ == "__main__":
    main()
