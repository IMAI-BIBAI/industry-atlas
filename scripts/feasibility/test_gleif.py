"""GLEIF：LEI から法人名・所在地・親会社を取得し、取得率を測る。

LEI は Wikidata（test_wikidata.py の結果）から使う。無い企業は法人名の候補検索を試し、結果は「要確認」とする。
"""
from __future__ import annotations

from common import get, get_json, load, rate, save

API = "https://api.gleif.org/api/v1"


def record(lei: str) -> dict | None:
    r = get(f"{API}/lei-records/{lei}")
    if r.status_code == 404:
        return None
    r.raise_for_status()
    a = r.json()["data"]["attributes"]
    e = a["entity"]
    return {
        "lei": lei,
        "legalName": e["legalName"]["name"],
        "otherNames": [n["name"] for n in e.get("otherNames", [])][:3],
        "legalCountry": e["legalAddress"]["country"],
        "hqCountry": e["headquartersAddress"]["country"],
        "hqCity": e["headquartersAddress"].get("city"),
        "entityStatus": e.get("status"),
        "registrationStatus": a["registration"]["status"],
        "lastUpdate": a["registration"].get("lastUpdateDate"),
    }


def parent(lei: str, kind: str) -> dict:
    """kind: direct-parent / ultimate-parent。親が無い場合は報告例外（理由）を返す。"""
    r = get(f"{API}/lei-records/{lei}/{kind}")
    if r.status_code == 200 and r.json().get("data"):
        a = r.json()["data"]["attributes"]["entity"]
        return {"status": "parent", "name": a["legalName"]["name"], "lei": r.json()["data"]["id"]}
    ex = get(f"{API}/lei-records/{lei}/{kind}-reporting-exception")
    if ex.status_code == 200 and ex.json().get("data"):
        return {"status": "exception", "reason": ex.json()["data"]["attributes"].get("reason")}
    return {"status": "none"}


def fuzzy(name: str) -> dict | None:
    data = get_json(f"{API}/fuzzycompletions", params={"field": "entity.legalName", "q": name})
    items = data.get("data", [])
    for it in items:
        rel = it.get("relationships", {}).get("lei-records", {}).get("data")
        if rel:
            return {"lei": rel["id"], "value": it["attributes"]["value"]}
    return None


def main() -> dict:
    wd = load("wikidata")
    if not wd:
        raise SystemExit("先に test_wikidata.py を実行してください")
    results = []
    for m in wd["matches"]:
        lei = m["data"].get("lei")
        method = "Wikidata の LEI"
        if not lei:
            hit = fuzzy(m["nameEn"])
            lei, method = (hit["lei"], f'名前検索（要確認）: {hit["value"]}') if hit else (None, "見つからず")
        row = {"nameEn": m["nameEn"], "method": method, "record": None, "directParent": None, "ultimateParent": None}
        if lei:
            row["record"] = record(lei)
            if row["record"]:
                row["directParent"] = parent(lei, "direct-parent")
                row["ultimateParent"] = parent(lei, "ultimate-parent")
        results.append(row)

    n = len(results)
    has = [r for r in results if r["record"]]
    summary = {
        "source": "GLEIF",
        "companies": n,
        "leiFound": rate(len(has), n),
        "leiFromWikidata": rate(sum(1 for r in has if r["method"] == "Wikidata の LEI"), n),
        "leiByNameSearch": [f'{r["nameEn"]} → {r["method"]}' for r in has if r["method"] != "Wikidata の LEI"],
        "hqCountryAvailable": rate(sum(1 for r in has if r["record"]["hqCountry"]), n),
        "legalCountryDiffersFromHq": [f'{r["nameEn"]}: 登記 {r["record"]["legalCountry"]} / 本社 {r["record"]["hqCountry"]}' for r in has if r["record"]["legalCountry"] != r["record"]["hqCountry"]],
        "directParentReported": [f'{r["nameEn"]} → {r["directParent"]["name"]}' for r in has if r["directParent"]["status"] == "parent"],
        "directParentException": rate(sum(1 for r in has if r["directParent"]["status"] == "exception"), len(has) or 1),
        "exceptionReasons": sorted({r["directParent"].get("reason") for r in has if r["directParent"]["status"] == "exception"} - {None}),
    }
    save("gleif", {"summary": summary, "results": results})
    return summary


if __name__ == "__main__":
    import json

    print(json.dumps(main(), ensure_ascii=False, indent=2))
