"""Wikidata から企業の基本情報・財務の登録値を取得し、公開用 JSON に書き込む。

    python scripts/collectors/wikidata/fetch_companies.py

- 対象企業と Wikidata ID の対応は config/wikidata-ids.json（名前だけで自動では決めない）。
- public/data/companies/semiconductor.json の各企業の "wikidata" 欄だけを置き換える。他の欄（手入力）は変えない。
- 取れなかった項目は null。0 や推測では埋めない。
- Wikidata の構造化データは CC0。出典として public/data/sources/wikidata.json を書く。
"""
from __future__ import annotations

import json
import time
from datetime import date
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[3]
COMPANIES = ROOT / "public" / "data" / "companies" / "semiconductor.json"
SOURCES = ROOT / "public" / "data" / "sources" / "wikidata.json"
ID_MAP = ROOT / "config" / "wikidata-ids.json"

SPARQL = "https://query.wikidata.org/sparql"
UA = "IndustryAtlas/0.1 (static industry map; Wikidata collector)"
SOURCE_ID = "src-wikidata"

# 数量の項目（財務・従業員数）
QUANTITIES = {
    "revenue": "P2139",
    "operatingIncome": "P3362",
    "netIncome": "P2295",
    "totalAssets": "P2403",
    "employees": "P1128",
}


def sparql(query: str) -> list[dict]:
    for attempt in range(3):
        r = requests.get(SPARQL, params={"query": query, "format": "json"}, headers={"User-Agent": UA}, timeout=120)
        if r.status_code in (429, 500, 502, 503, 504) and attempt < 2:
            time.sleep(10 * (attempt + 1))
            continue
        r.raise_for_status()
        time.sleep(1)
        return r.json()["results"]["bindings"]
    raise RuntimeError("Wikidata に接続できません")


def v(row: dict, key: str):
    return row[key]["value"] if key in row else None


def qid_of(uri: str | None) -> str | None:
    return uri.rsplit("/", 1)[1] if uri else None


def basics(qids: list[str]) -> dict[str, dict]:
    values = " ".join(f"wd:{q}" for q in qids)
    rows = sparql(
        f"""
        SELECT ?item
          (SAMPLE(?ja) AS ?labelJa) (SAMPLE(?en) AS ?labelEn) (SAMPLE(?jad) AS ?descriptionJa) (SAMPLE(?end) AS ?descriptionEn)
          (SAMPLE(?inc) AS ?inception) (SAMPLE(?web) AS ?website) (SAMPLE(?lei_) AS ?lei) (SAMPLE(?isin_) AS ?isin)
          (SAMPLE(?hqJa) AS ?hqCityJa) (SAMPLE(?hqEn) AS ?hqCityEn) (SAMPLE(?hqcc) AS ?hqCountry)
          (GROUP_CONCAT(DISTINCT ?indJa; separator="|") AS ?industriesJa)
          (GROUP_CONCAT(DISTINCT ?prodJa; separator="|") AS ?productsJa)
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
          OPTIONAL {{
            ?item wdt:P159 ?hq .
            OPTIONAL {{ ?hq rdfs:label ?hqJa FILTER(LANG(?hqJa) = "ja") }}
            OPTIONAL {{ ?hq rdfs:label ?hqEn FILTER(LANG(?hqEn) = "en") }}
            OPTIONAL {{ ?hq wdt:P17/wdt:P297 ?hqcc }}
          }}
          OPTIONAL {{ ?item wdt:P452 ?ind . ?ind rdfs:label ?indJa FILTER(LANG(?indJa) = "ja") }}
          OPTIONAL {{ ?item wdt:P1056 ?prod . ?prod rdfs:label ?prodJa FILTER(LANG(?prodJa) = "ja") }}
        }} GROUP BY ?item"""
    )
    out = {}
    for r in rows:
        inc = v(r, "inception")
        out[qid_of(v(r, "item"))] = {
            "labelJa": v(r, "labelJa"),
            "labelEn": v(r, "labelEn"),
            "descriptionJa": v(r, "descriptionJa"),
            "descriptionEn": v(r, "descriptionEn"),
            "foundedYear": int(inc[:4]) if inc and inc[:4].isdigit() else None,
            "website": v(r, "website"),
            "lei": v(r, "lei"),
            "isin": v(r, "isin"),
            "headquartersCity": v(r, "hqCityJa") or v(r, "hqCityEn"),
            "headquartersCountry": v(r, "hqCountry"),
            "industriesJa": [x for x in (v(r, "industriesJa") or "").split("|") if x][:4],
            "productsJa": [x for x in (v(r, "productsJa") or "").split("|") if x][:5],
        }
    return out


def quantity(qids: list[str], prop: str) -> dict[str, dict]:
    """各企業の最新（時点の新しい・推奨ランク優先）の値を1つ選ぶ。時点の無い値は使わない。"""
    values = " ".join(f"wd:{q}" for q in qids)
    rows = sparql(
        f"""
        SELECT ?item ?amount ?unit ?cur ?time ?rank WHERE {{
          VALUES ?item {{ {values} }}
          ?item p:{prop} ?st .
          ?st psv:{prop} ?val ; wikibase:rank ?rank ; pq:P585 ?time .
          ?val wikibase:quantityAmount ?amount ; wikibase:quantityUnit ?unit .
          OPTIONAL {{ ?unit wdt:P498 ?cur }}
          FILTER(?rank != wikibase:DeprecatedRank)
        }}"""
    )
    best: dict[str, dict] = {}
    for r in rows:
        q = qid_of(v(r, "item"))
        cand = {
            "value": float(v(r, "amount")),
            "currency": v(r, "cur"),
            "asOf": v(r, "time")[:10],
            "preferred": v(r, "rank").endswith("PreferredRank"),
        }
        cur = best.get(q)
        if cur is None or (cand["asOf"], cand["preferred"]) > (cur["asOf"], cur["preferred"]):
            best[q] = cand
    for b in best.values():
        b.pop("preferred")
        if prop == "P1128":
            b.pop("currency")
            b["value"] = int(b["value"])
    return best


def safe_url(u: str | None) -> str | None:
    """公開サイトに出す URL は http(s) のみ（要件書 29.2）。"""
    return u if u and (u.startswith("https://") or u.startswith("http://")) else None


def main() -> None:
    id_map = json.loads(ID_MAP.read_text(encoding="utf-8"))
    companies = json.loads(COMPANIES.read_text(encoding="utf-8"))
    qids = sorted({m["qid"] for m in id_map.values() if m.get("qid")})
    today = date.today().isoformat()

    base = basics(qids)
    quant = {name: quantity(qids, prop) for name, prop in QUANTITIES.items()}

    filled = 0
    for c in companies:
        m = id_map.get(c["companyId"], {})
        q = m.get("qid")
        if not q or q not in base:
            c["wikidata"] = None
            continue
        b = base[q]
        b["website"] = safe_url(b["website"])
        c["wikidata"] = {
            "qid": q,
            "url": f"https://www.wikidata.org/wiki/{q}",
            "matchMethod": m.get("matchMethod"),
            **b,
            "employees": quant["employees"].get(q),
            "financials": {k: quant[k].get(q) for k in ("revenue", "operatingIncome", "netIncome", "totalAssets")},
            "retrievedAt": today,
            "sourceRef": SOURCE_ID,
        }
        filled += 1

    COMPANIES.write_text(json.dumps(companies, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    SOURCES.parent.mkdir(parents=True, exist_ok=True)
    SOURCES.write_text(
        json.dumps(
            {
                "sourceId": SOURCE_ID,
                "provider": "Wikidata",
                "documentUrl": "https://www.wikidata.org/",
                "retrievedAt": today,
                "licenseId": "CC0-1.0",
                "licenseUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
                "redistributionStatus": "allowed",
                "modified": False,
                "noteJa": "誰でも編集できる百科事典型のデータベース。財務・従業員数は登録された時点の値で、決算書から直接取得した値ではない。",
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )

    # 取得率の表示
    n = len(companies)
    def cnt(f):
        return sum(1 for c in companies if c.get("wikidata") and f(c["wikidata"]))
    print(f"Wikidata を付けた企業: {filled}/{n}")
    for label, f in [
        ("日本語の説明", lambda w: w["descriptionJa"]),
        ("設立年", lambda w: w["foundedYear"]),
        ("公式サイト", lambda w: w["website"]),
        ("本社所在地", lambda w: w["headquartersCity"]),
        ("LEI", lambda w: w["lei"]),
        ("ISIN", lambda w: w["isin"]),
        ("従業員数", lambda w: w["employees"]),
        ("製品", lambda w: w["productsJa"]),
        ("売上高", lambda w: w["financials"]["revenue"]),
        ("営業利益", lambda w: w["financials"]["operatingIncome"]),
        ("純利益", lambda w: w["financials"]["netIncome"]),
        ("総資産", lambda w: w["financials"]["totalAssets"]),
    ]:
        print(f"  {label}: {cnt(f)}/{n}")


if __name__ == "__main__":
    main()
