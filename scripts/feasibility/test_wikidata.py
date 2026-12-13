"""Wikidata：ティッカー（P414 の修飾子 P249）で企業を特定し、基本項目の取得率を測る。

非上場企業は英語名で検索し、候補の先頭を「名前検索（要確認）」として扱う。
"""
from __future__ import annotations

from common import get, get_json, load_companies, rate, save

SPARQL = "https://query.wikidata.org/sparql"

# 見本データの上場市場名 → Wikidata の取引所ラベル（英語）に含まれる語
MARKET_HINT = {
    "NASDAQ": "nasdaq",
    "NYSE": "new york stock exchange",
    "東証プライム": "tokyo stock exchange",
    "台湾証券取引所": "taiwan stock exchange",
    "韓国取引所": "korea exchange",
    "ユーロネクスト・アムステルダム": "euronext amsterdam",
    "フランクフルト証券取引所": "frankfurt stock exchange",
    "上海証券取引所": "shanghai stock exchange",
    "香港証券取引所": "hong kong stock exchange",
}

FIELDS = ["labelJa", "labelEn", "descriptionJa", "country", "hqCountry", "inception", "website", "lei", "parent", "employees", "industry", "isin"]


def sparql(query: str) -> list[dict]:
    r = get(SPARQL, params={"query": query, "format": "json"}, timeout=90)
    r.raise_for_status()
    return r.json()["results"]["bindings"]


def val(row: dict, key: str):
    return row[key]["value"] if key in row else None


def find_by_ticker(companies: list[dict]) -> dict[str, list[dict]]:
    tickers = sorted({l["ticker"] for c in companies for l in c["listings"]})
    values = " ".join(f'"{t}"' for t in tickers)
    rows = sparql(
        f"""
        SELECT ?item ?ticker ?exchangeLabel WHERE {{
          VALUES ?ticker {{ {values} }}
          ?item p:P414 ?st . ?st pq:P249 ?ticker ; ps:P414 ?exchange .
          SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en". }}
        }}"""
    )
    out: dict[str, list[dict]] = {}
    for r in rows:
        out.setdefault(val(r, "ticker"), []).append(
            {"qid": val(r, "item").rsplit("/", 1)[1], "exchange": val(r, "exchangeLabel")}
        )
    return out


def search_by_name(name: str) -> dict | None:
    data = get_json(
        "https://www.wikidata.org/w/api.php",
        params={"action": "wbsearchentities", "search": name, "language": "en", "type": "item", "limit": 3, "format": "json"},
    )
    hits = data.get("search", [])
    return {"qid": hits[0]["id"], "label": hits[0].get("label"), "description": hits[0].get("description")} if hits else None


def details(qids: list[str]) -> dict[str, dict]:
    values = " ".join(f"wd:{q}" for q in qids)
    rows = sparql(
        f"""
        SELECT ?item
          (SAMPLE(?ja) AS ?labelJa) (SAMPLE(?en) AS ?labelEn) (SAMPLE(?jad) AS ?descriptionJa)
          (SAMPLE(?cc) AS ?country) (SAMPLE(?hqc) AS ?hqCountry) (SAMPLE(?inc) AS ?inception)
          (SAMPLE(?web) AS ?website) (SAMPLE(?lei_) AS ?lei) (SAMPLE(?isin_) AS ?isin)
          (GROUP_CONCAT(DISTINCT ?parentLabel; separator=" | ") AS ?parent)
          (SAMPLE(?emp) AS ?employees)
          (GROUP_CONCAT(DISTINCT ?indLabel; separator=" | ") AS ?industry)
        WHERE {{
          VALUES ?item {{ {values} }}
          OPTIONAL {{ ?item rdfs:label ?ja FILTER(LANG(?ja) = "ja") }}
          OPTIONAL {{ ?item rdfs:label ?en FILTER(LANG(?en) = "en") }}
          OPTIONAL {{ ?item schema:description ?jad FILTER(LANG(?jad) = "ja") }}
          OPTIONAL {{ ?item wdt:P17 ?c . ?c wdt:P297 ?cc }}
          OPTIONAL {{ ?item wdt:P159 ?hq . ?hq wdt:P17 ?hqcItem . ?hqcItem wdt:P297 ?hqc }}
          OPTIONAL {{ ?item wdt:P571 ?inc }}
          OPTIONAL {{ ?item wdt:P856 ?web }}
          OPTIONAL {{ ?item wdt:P1278 ?lei_ }}
          OPTIONAL {{ ?item wdt:P946 ?isin_ }}
          OPTIONAL {{ ?item wdt:P749 ?p . ?p rdfs:label ?parentLabel FILTER(LANG(?parentLabel) = "en") }}
          OPTIONAL {{ ?item wdt:P1128 ?emp }}
          OPTIONAL {{ ?item wdt:P452 ?ind . ?ind rdfs:label ?indLabel FILTER(LANG(?indLabel) = "ja") }}
        }} GROUP BY ?item"""
    )
    out = {}
    for r in rows:
        qid = val(r, "item").rsplit("/", 1)[1]
        d = {k: (val(r, k) or None) for k in FIELDS}
        out[qid] = d
    return out


def main() -> dict:
    companies = load_companies()
    by_ticker = find_by_ticker(companies)

    matches = []
    for c in companies:
        m = {"companyId": c["companyId"], "nameJa": c["nameJa"], "nameEn": c["nameEn"], "qid": None, "method": None, "candidates": []}
        for l in c["listings"]:
            hint = MARKET_HINT.get(l["market"], "").lower()
            cands = by_ticker.get(l["ticker"], [])
            m["candidates"] += [f'{x["qid"]}:{x["exchange"]}' for x in cands]
            ok = [x for x in cands if hint and hint in (x["exchange"] or "").lower()]
            if ok and not m["qid"]:
                m["qid"], m["method"] = ok[0]["qid"], f'ticker {l["ticker"]} @ {ok[0]["exchange"]}'
        if not m["qid"]:
            hit = search_by_name(c["nameEn"])
            if hit:
                m["qid"], m["method"] = hit["qid"], f'名前検索（要確認）: {hit["label"]} / {hit["description"]}'
        matches.append(m)

    det = details([m["qid"] for m in matches if m["qid"]])
    for m in matches:
        m["data"] = det.get(m["qid"], {}) if m["qid"] else {}

    n = len(matches)
    coverage = {f: rate(sum(1 for m in matches if m["data"].get(f)), n) for f in FIELDS}
    summary = {
        "source": "Wikidata",
        "companies": n,
        "identifiedByTicker": rate(sum(1 for m in matches if m["method"] and m["method"].startswith("ticker")), n),
        "identifiedByName": rate(sum(1 for m in matches if m["method"] and m["method"].startswith("名前")), n),
        "notIdentified": [m["nameEn"] for m in matches if not m["qid"]],
        "fieldCoverage": coverage,
    }
    save("wikidata", {"summary": summary, "matches": matches})
    return summary


if __name__ == "__main__":
    import json

    print(json.dumps(main(), ensure_ascii=False, indent=2))
