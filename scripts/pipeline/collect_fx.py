"""為替レート（年平均）を米国連邦準備制度理事会（FRB）の G.5A から取得する。米国政府の公表データ（自由に利用可）。

    python scripts/pipeline/collect_fx.py

- G.5A は「1年間の平均レート（1米ドルあたりの各通貨）」を毎年1月に公表し、1回の公表に4年分が載る。
  最新の公表と、過去の公表（2022年1月など）を合わせて年数を増やす。
- 「*」が付いた通貨（ユーロ・英ポンドなど）は「1通貨あたりの米ドル」なので、逆数にして揃える。
- 財務の通貨換算は「その年度が終わった年の年平均レート」を使う（画面にレートと出典を表示する）。
"""
from __future__ import annotations

import re

from common import Http, save_raw, run_collector

BASE = "https://www.federalreserve.gov/releases/g5a"
http = Http(min_interval=1.0)

# G.5A の国名 → 通貨コード
COUNTRY_TO_CCY = {
    "AUSTRALIA": "AUD",
    "BRAZIL": "BRL",
    "CANADA": "CAD",
    "CHINA, P.R.": "CNY",
    "DENMARK": "DKK",
    "EMU MEMBERS": "EUR",
    "HONG KONG": "HKD",
    "INDIA": "INR",
    "JAPAN": "JPY",
    "MALAYSIA": "MYR",
    "MEXICO": "MXN",
    "NEW ZEALAND": "NZD",
    "NORWAY": "NOK",
    "SINGAPORE": "SGD",
    "SOUTH AFRICA": "ZAR",
    "SOUTH KOREA": "KRW",
    "SRI LANKA": "LKR",
    "SWEDEN": "SEK",
    "SWITZERLAND": "CHF",
    "TAIWAN": "TWD",
    "THAILAND": "THB",
    "UNITED KINGDOM": "GBP",
}


def text_of(html: str) -> str:
    t = re.sub(r"<[^>]+>", " ", html)
    t = t.replace("&nbsp;", " ").replace("&amp;", "&")
    return re.sub(r"\s+", " ", t)


def parse(html: str) -> dict[str, dict[int, float]]:
    t = text_of(html)
    m = re.search(r"COUNTRY CURRENCY ((?:\d{4} ){4})", t)
    if not m:
        return {}
    years = [int(y) for y in m.group(1).split()]
    body = t[m.end() : t.find("Memo:", m.end())]
    out: dict[str, dict[int, float]] = {}
    for country, ccy in COUNTRY_TO_CCY.items():
        mm = re.search(r"(\*?)" + re.escape(country) + r" [A-Z ]+? ((?:[\d.]+ ){3}[\d.]+)", body)
        if not mm:
            continue
        vals = [float(x) for x in mm.group(2).split()]
        inverted = mm.group(1) == "*"
        out[ccy] = {y: round(1 / v, 6) if inverted else v for y, v in zip(years, vals) if v > 0}
    return out


def fetch_release(year: int) -> tuple[str, str] | None:
    """その年1月の公表を探す（公表日は1月の最初の営業日あたり）。"""
    for d in range(1, 12):
        for tail in ("default.htm", ""):
            url = f"{BASE}/{year}01{d:02d}/{tail}"
            r = http.get(url)
            if r.status_code == 200 and "COUNTRY CURRENCY" in text_of(r.text):
                return url, r.text
    return None


def main() -> None:
    rates: dict[str, dict[int, float]] = {}
    used = []
    r = http.get(f"{BASE}/current/default.htm")
    r.raise_for_status()
    for ccy, ys in parse(r.text).items():
        rates.setdefault(ccy, {}).update(ys)
    used.append(f"{BASE}/current/default.htm")
    newest = max(y for ys in rates.values() for y in ys)
    # 4年ずつさかのぼる（例：2026年1月の公表が 2022〜2025年なら、次は 2022年1月の公表で 2018〜2021年）
    for year in (newest - 3, newest - 7):
        rel = fetch_release(year)
        if not rel:
            print(f"  {year}年1月の公表が見つかりません（省略）")
            continue
        url, html = rel
        for ccy, ys in parse(html).items():
            for y, v in ys.items():
                rates.setdefault(ccy, {}).setdefault(y, v)  # 新しい公表の値を優先
        used.append(url)
    rates["USD"] = {y: 1.0 for ys in rates.values() for y in ys}
    years = sorted({y for ys in rates.values() for y in ys})
    path = save_raw(
        "fx",
        {
            "base": "USD",
            "unitJa": "1米ドルあたりの各通貨（年平均）",
            "years": years,
            "rates": {c: {str(y): v for y, v in sorted(ys.items())} for c, ys in sorted(rates.items())},
            "releases": used,
        },
    )
    print(f"保存: {path}（{len(rates)}通貨、{years[0]}〜{years[-1]}年）")


if __name__ == "__main__":
    run_collector(main)
