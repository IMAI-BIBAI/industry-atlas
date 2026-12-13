"""filings.xbrl.org：欧州の ESEF 開示（IFRS の XBRL）を LEI で検索し、年次財務を取得できるか測る。

対象は欧州で上場する企業（見本では ASML・インフィニオン）。LEI は Wikidata の結果を使う。
"""
from __future__ import annotations

import json

from common import get, get_json, load, rate, save

BASE = "https://filings.xbrl.org"
CONCEPTS = {
    "revenue": ["ifrs-full:Revenue", "ifrs-full:RevenueFromContractsWithCustomers"],
    "operatingIncome": ["ifrs-full:ProfitLossFromOperatingActivities"],
    "netIncome": ["ifrs-full:ProfitLossAttributableToOwnersOfParent", "ifrs-full:ProfitLoss"],
    "totalAssets": ["ifrs-full:Assets"],
}
EU_MARKETS = {"ユーロネクスト・アムステルダム", "フランクフルト証券取引所"}


def latest_filing(lei: str) -> dict | None:
    data = get_json(
        f"{BASE}/api/filings",
        params={"filter": json.dumps([{"name": "entity.identifier", "op": "eq", "val": lei}]), "sort": "-period_end", "page[size]": 1},
        timeout=180,
    )
    return data["data"][0]["attributes"] if data.get("data") else None


def extract(doc: dict, period_end: str) -> dict:
    """次元（セグメント等）の付かない連結の値だけを拾う。期間は決算期末で判定。"""
    found = {}
    for f in doc.get("facts", {}).values():
        dims = f.get("dimensions", {})
        if set(dims) - {"concept", "period", "unit", "entity", "language"}:
            continue
        concept, period = dims.get("concept"), dims.get("period", "")
        for metric, names in CONCEPTS.items():
            if concept in names and metric not in found:
                end = period.split("/")[-1][:10]
                # xBRL-JSON の期末は翌日0時で表されるため、決算期末＋1日も許容する
                if end >= period_end:
                    found[metric] = {"concept": concept, "value": f.get("value"), "unit": dims.get("unit"), "period": period}
    return found


def main() -> dict:
    wd = load("wikidata")
    companies = json.loads((__import__("common").ROOT / "public/data/companies/semiconductor.json").read_text(encoding="utf-8"))
    eu = [c for c in companies if any(l["market"] in EU_MARKETS for l in c["listings"])]
    leis = {m["companyId"]: m["data"].get("lei") for m in wd["matches"]}
    rows = []
    for c in eu:
        row = {"nameEn": c["nameEn"], "lei": leis.get(c["companyId"]), "filing": None, "metrics": {}}
        if row["lei"]:
            f = latest_filing(row["lei"])
            if f:
                row["filing"] = {"periodEnd": f["period_end"], "jsonUrl": f.get("json_url"), "errors": f.get("error_count")}
                if f.get("json_url"):
                    r = get(BASE + f["json_url"], timeout=300)
                    if r.ok:
                        row["metrics"] = extract(r.json(), f["period_end"])
        rows.append(row)
    n = len(rows)
    summary = {
        "source": "filings.xbrl.org（ESEF）",
        "euListedCompanies": n,
        "filingFound": rate(sum(1 for r in rows if r["filing"]), n),
        "coverage": {m: rate(sum(1 for r in rows if m in r["metrics"]), n) for m in CONCEPTS},
        "latestPeriod": {r["nameEn"]: (r["filing"] or {}).get("periodEnd") for r in rows},
    }
    save("esef", {"summary": summary, "rows": rows})
    return summary


if __name__ == "__main__":
    print(json.dumps(main(), ensure_ascii=False, indent=2))
