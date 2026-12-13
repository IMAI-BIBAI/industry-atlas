"""SEC EDGAR：ティッカー → CIK、Company Facts API（XBRL）で年次の財務を取得し、取得率と年数を測る。

米国企業（10-K, US-GAAP）に加え、米国上場の海外企業（20-F, IFRS）も対象にする。
SEC の方針では User-Agent に組織名と連絡先を入れる。環境変数 IA_SEC_USER_AGENT で設定する。
"""
from __future__ import annotations

from datetime import date

from common import get_json, load_companies, rate, save

# 指標ごとに探すタグ（先にあるものを優先）
TAGS = {
    "revenue": [
        ("us-gaap", "Revenues"),
        ("us-gaap", "RevenueFromContractWithCustomerExcludingAssessedTax"),
        ("us-gaap", "SalesRevenueNet"),
        ("ifrs-full", "Revenue"),
    ],
    "operatingIncome": [("us-gaap", "OperatingIncomeLoss"), ("ifrs-full", "ProfitLossFromOperatingActivities")],
    "netIncome": [("us-gaap", "NetIncomeLoss"), ("ifrs-full", "ProfitLossAttributableToOwnersOfParent"), ("ifrs-full", "ProfitLoss")],
    "totalAssets": [("us-gaap", "Assets"), ("ifrs-full", "Assets")],
    "employees": [("dei", "EntityNumberOfEmployees")],
}
ANNUAL_FORMS = {"10-K", "10-K/A", "20-F", "20-F/A", "40-F"}


def days(a: str, b: str) -> int:
    return (date.fromisoformat(b) - date.fromisoformat(a)).days


def annual_series(facts: dict, metric: str) -> tuple[str | None, dict[str, dict]]:
    """年次（約1年の期間、年次報告書）の値を決算期末ごとに集める。

    企業は年度によって使うタグを変える（例：Revenues → RevenueFromContractWithCustomer...）。
    最初に見つかったタグだけを使うと古い年度で止まるため、全タグを合わせ、
    同じ決算期に複数あるときは優先順の高いタグ、同じタグなら提出日の新しい方（訂正）を使う。
    """
    series: dict[str, dict] = {}
    for prio, (ns, tag) in enumerate(TAGS[metric]):
        node = facts.get("facts", {}).get(ns, {}).get(tag)
        if not node:
            continue
        for unit, items in node["units"].items():
            for it in items:
                if it.get("form") not in ANNUAL_FORMS:
                    continue
                if "start" in it and not (330 <= days(it["start"], it["end"]) <= 380):
                    continue  # 四半期・累計を除く
                prev = series.get(it["end"])
                cand = {"value": it["val"], "unit": unit, "form": it["form"], "filed": it["filed"], "accn": it["accn"], "tag": f"{ns}:{tag}", "prio": prio}
                if prev is None or prio < prev["prio"] or (prio == prev["prio"] and it["filed"] > prev["filed"]):
                    series[it["end"]] = cand
    if not series:
        return None, {}
    return series[max(series)]["tag"], series


def main() -> dict:
    companies = load_companies()
    tickers = get_json("https://www.sec.gov/files/company_tickers.json")
    cik_by_ticker = {v["ticker"].upper(): v["cik_str"] for v in tickers.values()}

    rows = []
    for c in companies:
        us = [l for l in c["listings"] if l["market"] in ("NASDAQ", "NYSE")]
        if not us:
            continue
        cik = cik_by_ticker.get(us[0]["ticker"].upper())
        row = {"nameEn": c["nameEn"], "ticker": us[0]["ticker"], "cik": cik, "metrics": {}}
        if cik:
            sub = get_json(f"https://data.sec.gov/submissions/CIK{cik:010d}.json")
            row["sic"] = f'{sub.get("sic")} {sub.get("sicDescription")}'
            row["stateOfIncorporation"] = sub.get("stateOfIncorporation")
            row["businessCountry"] = (sub.get("addresses", {}).get("business") or {}).get("stateOrCountryDescription")
            facts = get_json(f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json")
            for metric in TAGS:
                tag, series = annual_series(facts, metric)
                if series:
                    latest = max(series)
                    row["metrics"][metric] = {"years": len(series), "latestPeriodEnd": latest, **series[latest]}
        rows.append(row)

    n = len(rows)
    summary = {
        "source": "SEC EDGAR（Company Facts / Submissions）",
        "usListedCompanies": n,
        "cikFound": rate(sum(1 for r in rows if r["cik"]), n),
        "coverage": {m: rate(sum(1 for r in rows if m in r["metrics"]), n) for m in TAGS},
        "medianYearsOfRevenue": sorted(r["metrics"]["revenue"]["years"] for r in rows if "revenue" in r["metrics"])[n // 2] if n else None,
        "ifrsFilers": [r["nameEn"] for r in rows if any(v["tag"].startswith("ifrs") for v in r["metrics"].values())],
        "latestRevenuePeriodEnd": {r["nameEn"]: r["metrics"]["revenue"]["latestPeriodEnd"] for r in rows if "revenue" in r["metrics"]},
        "staleOver18Months": [
            f'{r["nameEn"]}:{m}={v["latestPeriodEnd"]}'
            for r in rows
            for m, v in r["metrics"].items()
            if m != "employees" and days(v["latestPeriodEnd"], date.today().isoformat()) > 550
        ],
        "missing": {r["nameEn"]: [m for m in TAGS if m not in r["metrics"]] for r in rows if len(r["metrics"]) < len(TAGS)},
    }
    save("sec", {"summary": summary, "rows": rows})
    return summary


if __name__ == "__main__":
    import json

    print(json.dumps(main(), ensure_ascii=False, indent=2))
