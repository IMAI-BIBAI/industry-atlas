"""国別統計と為替：World Bank（GDP・製造業付加価値・ハイテク輸出）と ECB 参照レートの取得範囲を測る。"""
from __future__ import annotations

import json

from common import get, get_json, save

COUNTRIES = ["JP", "US", "TW", "KR", "CN", "NL", "DE", "GB", "IN"]
INDICATORS = {
    "NY.GDP.MKTP.CD": "GDP（米ドル）",
    "NV.IND.MANF.CD": "製造業付加価値（米ドル）",
    "TX.VAL.TECH.CD": "ハイテク製品輸出額（米ドル）",
}
CURRENCIES = ["USD", "JPY", "KRW", "CNY", "GBP", "TWD", "HKD", "INR"]


def worldbank() -> dict:
    out = {}
    for ind, label in INDICATORS.items():
        out[label] = {}
        for cc in COUNTRIES:
            r = get(f"https://api.worldbank.org/v2/country/{cc}/indicator/{ind}", params={"format": "json", "per_page": 15, "mrnev": 1})
            try:
                data = r.json()
            except ValueError:
                out[label][cc] = "応答が JSON でない"
                continue
            if len(data) < 2 or not data[1]:
                msg = data[0].get("message", [{}])[0].get("value") if isinstance(data[0], dict) and data[0].get("message") else "データなし"
                out[label][cc] = f"取得不可（{msg}）"
            else:
                d = data[1][0]
                out[label][cc] = f'{d["date"]}年 {d["value"]:,.0f}'
    return out


def ecb() -> dict:
    out = {}
    for cur in CURRENCIES:
        for freq, name in (("A", "年平均"), ("D", "日次")):
            r = get(f"https://data-api.ecb.europa.eu/service/data/EXR/{freq}.{cur}.EUR.SP00.A", params={"lastNObservations": 1, "format": "jsondata"})
            if r.status_code != 200:
                out[f"{cur} {name}"] = f"取得不可（HTTP {r.status_code}）"
                continue
            d = r.json()
            obs = d["dataSets"][0]["series"]["0:0:0:0:0"]["observations"]
            periods = d["structure"]["dimensions"]["observation"][0]["values"]
            k = sorted(obs, key=int)[-1]
            out[f"{cur} {name}"] = f'{periods[int(k)]["id"]}: 1EUR={obs[k][0]}'
    return out


def main() -> dict:
    result = {"worldBank": worldbank(), "ecb": ecb()}
    save("stats", result)
    return result


if __name__ == "__main__":
    print(json.dumps(main(), ensure_ascii=False, indent=2))
