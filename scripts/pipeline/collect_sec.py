"""SEC EDGAR（米国の開示。米国政府の著作物）から、年次の財務を取得する。

    python scripts/pipeline/collect_sec.py

- SEC の方針で、User-Agent に組織名と連絡先が必要。環境変数 IA_SEC_USER_AGENT に設定する
  （例: "Industry Atlas 管理者名 連絡先メール"）。未設定なら何もせず終わる（前回の取得結果はそのまま残る）。
- 対象は米国市場（NASDAQ・NYSE）に上場している企業。CIK はマスター → Wikidata → SEC のティッカー表の順で決める。
- 年次報告書（10-K・20-F・40-F）の約1年の期間の値だけを使い、決算期末ごとに直近5年分を残す。
- SEC のアクセス上限（1秒10回）より十分ゆっくり取得する。
"""
from __future__ import annotations

from datetime import date

from common import Http, env, load_master, load_raw, save_raw, run_collector

TAGS = {
    "revenue": [
        ("us-gaap", "Revenues"),
        ("us-gaap", "RevenueFromContractWithCustomerExcludingAssessedTax"),
        ("us-gaap", "SalesRevenueNet"),
        ("ifrs-full", "Revenue"),
        ("ifrs-full", "RevenueFromContractsWithCustomers"),
    ],
    "operatingIncome": [("us-gaap", "OperatingIncomeLoss"), ("ifrs-full", "ProfitLossFromOperatingActivities")],
    "netIncome": [("us-gaap", "NetIncomeLoss"), ("ifrs-full", "ProfitLossAttributableToOwnersOfParent"), ("ifrs-full", "ProfitLoss")],
    "totalAssets": [("us-gaap", "Assets"), ("ifrs-full", "Assets")],
    "employees": [("dei", "EntityNumberOfEmployees")],
}
ANNUAL_FORMS = {"10-K", "10-K/A", "20-F", "20-F/A", "40-F", "40-F/A"}
US_MARKETS = {"NASDAQ", "NYSE"}
YEARS = 5


def days(a: str, b: str) -> int:
    return (date.fromisoformat(b) - date.fromisoformat(a)).days


def annual_series(facts: dict, metric: str) -> list[dict]:
    """決算期末ごとに1つの値を選ぶ。タグは年度によって変わるので全タグを合わせ、
    同じ期末なら優先順の高いタグ、同じタグなら提出日の新しいもの（訂正）を使う。"""
    series: dict[str, dict] = {}
    for prio, (ns, tag) in enumerate(TAGS[metric]):
        node = facts.get("facts", {}).get(ns, {}).get(tag)
        if not node:
            continue
        for unit, rows in node["units"].items():
            for it in rows:
                if it.get("form") not in ANNUAL_FORMS:
                    continue
                if "start" in it and not (330 <= days(it["start"], it["end"]) <= 380):
                    continue
                cand = {
                    "periodEnd": it["end"],
                    "value": it["val"],
                    "unit": unit,
                    "form": it["form"],
                    "filed": it["filed"],
                    "accn": it["accn"],
                    "tag": f"{ns}:{tag}",
                    "_prio": prio,
                }
                prev = series.get(it["end"])
                if prev is None or prio < prev["_prio"] or (prio == prev["_prio"] and it["filed"] > prev["filed"]):
                    series[it["end"]] = cand
    out = [series[k] for k in sorted(series, reverse=True)[:YEARS]]
    for x in out:
        x.pop("_prio")
    return out


def main() -> None:
    ua = env("IA_SEC_USER_AGENT")
    if not ua:
        print("SEC: 環境変数 IA_SEC_USER_AGENT が未設定のため取得しません（前回の結果があればそのまま使います）。")
        return
    http = Http(min_interval=0.25, user_agent=ua)
    master = load_master()
    wd = (load_raw("wikidata") or {}).get("items", {})
    tickers = http.json("https://www.sec.gov/files/company_tickers.json")
    cik_by_ticker = {v["ticker"].upper(): int(v["cik_str"]) for v in tickers.values()}

    items, errors = {}, {}
    for c in master:
        us = [l for l in c["listings"] if l["market"] in US_MARKETS]
        if not us:
            continue
        q = c["ids"].get("wikidata")
        cik_raw = c["ids"].get("secCik") or (wd.get(q, {}).get("secCik") if q else None)
        cik, origin = (int(cik_raw), "master/wikidata") if cik_raw else (cik_by_ticker.get(us[0]["ticker"].upper()), "ticker")
        if not cik:
            errors[c["companyId"]] = f"CIK が見つかりません（{us[0]['ticker']}）"
            continue
        try:
            sub = http.json(f"https://data.sec.gov/submissions/CIK{cik:010d}.json")
            facts = http.json(f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json")
            items[c["companyId"]] = {
                "cik": cik,
                "cikOrigin": origin,
                "entityName": sub.get("name"),
                "sic": sub.get("sic"),
                "sicDescription": sub.get("sicDescription"),
                "fiscalYearEnd": sub.get("fiscalYearEnd"),
                "metrics": {m: annual_series(facts, m) for m in TAGS},
            }
        except Exception as e:
            errors[c["companyId"]] = str(e)[:200]
    path = save_raw("sec", {"items": items, "errors": errors})
    print(f"保存: {path}（{len(items)}社、失敗 {len(errors)}社）")


if __name__ == "__main__":
    run_collector(main)
