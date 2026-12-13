"""台湾証券取引所 OpenAPI：上場企業の基本情報と損益計算書を取得できるか測る。"""
from __future__ import annotations

import json

from common import get_json, load_companies, rate, save

API = "https://openapi.twse.com.tw/v1"


def by_code(rows: list[dict]) -> dict[str, dict]:
    out = {}
    for r in rows:
        code = r.get("公司代號") or r.get("Code") or r.get("SecuritiesCompanyCode")
        if code:
            out[str(code).strip()] = r
    return out


def main() -> dict:
    tw = [(c["nameEn"], l["ticker"]) for c in load_companies() for l in c["listings"] if l["market"] == "台湾証券取引所"]
    basic = by_code(get_json(f"{API}/opendata/t187ap03_L", timeout=120))
    income = by_code(get_json(f"{API}/opendata/t187ap06_L_ci", timeout=120))  # 綜合損益表（一般業）

    rows = []
    for name, code in tw:
        b, i = basic.get(code), income.get(code)
        rows.append(
            {
                "nameEn": name,
                "code": code,
                "basicFields": sorted(b.keys()) if b else None,
                "englishName": (b or {}).get("英文簡稱"),
                "founded": (b or {}).get("成立日期"),
                "incomeFields": sorted(i.keys()) if i else None,
                "incomeSample": {k: i[k] for k in list(i)[:12]} if i else None,
            }
        )
    n = len(rows)
    summary = {
        "source": "TWSE OpenAPI",
        "twListedCompanies": n,
        "basicInfoFound": rate(sum(1 for r in rows if r["basicFields"]), n),
        "incomeStatementFound": rate(sum(1 for r in rows if r["incomeFields"]), n),
        "allListedCount": len(basic),
        "note": "損益計算書は直近の四半期累計のみの見込み。年度・期間の項目は incomeSample で確認する。",
    }
    save("twse", {"summary": summary, "rows": rows})
    return summary


if __name__ == "__main__":
    print(json.dumps(main(), ensure_ascii=False, indent=2))
