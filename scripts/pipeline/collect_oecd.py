"""業界ごとの国別産業統計を OECD STAN（産業構造分析データベース 2025年版、CC BY 4.0）から取得する。第7段階。

    python scripts/pipeline/collect_oecd.py

- 業界と産業分類（ISIC 第4版）の対応は config/industry-stats.json の industries.<業界>.isic。
  例：半導体 → C26（コンピュータ・電子製品・光学製品の製造業）。半導体だけの値ではないことを画面に必ず書く。
- 取得する項目は oecdStanMeasures（生産額・付加価値・就業者数）。金額はその国の通貨・名目。
- 収録は OECD 加盟国など約40か国。中国・台湾は収録されていない（「取得元に無し」と表示する）。
- OECD の API は1時間に60回までなので、業界ごとに1回だけ問い合わせる。
"""
from __future__ import annotations

import csv
import io

from common import ROOT, Http, read_json, save_raw, run_collector

API = "https://sdmx.oecd.org/public/rest/data/OECD.STI.PIE,DSD_STAN@DF_STAN_2025,1.0"
DATASET_URL = "https://data-explorer.oecd.org/vis?df[ds]=dsDisseminateFinalDMZ&df[id]=DSD_STAN%40DF_STAN_2025&df[ag]=OECD.STI.PIE"
http = Http(min_interval=3.0, timeout=300)
CONF = read_json(ROOT / "config" / "industry-stats.json")
FIRST_YEAR = 2010


def code(v: str | None) -> str:
    """「JPN: Japan」→「JPN」"""
    return (v or "").split(":")[0].strip()


def col(row: dict, name: str) -> str | None:
    for k, v in row.items():
        if k == name or k.startswith(name + ":"):
            return v
    return None


def fetch(isic: str) -> dict:
    measures = "+".join(m["id"] for m in CONF["oecdStanMeasures"])
    url = f"{API}/A..{isic}.{measures}.V+_Z.XDC+PS?startPeriod={FIRST_YEAR}&dimensionAtObservation=AllDimensions"
    r = http.get(url, headers={"Accept": "application/vnd.sdmx.data+csv; charset=utf-8; labels=both"})
    r.raise_for_status()
    out: dict[str, dict[str, dict[str, float]]] = {}
    names: dict[str, str] = {}
    for row in csv.DictReader(io.StringIO(r.text)):
        m, price, unit = code(col(row, "MEASURE")), code(col(row, "PRICE_BASE")), code(col(row, "UNIT_MEASURE"))
        if (m == "EMP") != (unit == "PS") or (m != "EMP" and price != "V"):
            continue  # 金額は名目・自国通貨、就業者数は人数だけ
        val = col(row, "OBS_VALUE")
        if val in (None, ""):
            continue
        area = code(col(row, "REF_AREA"))
        names[area] = (col(row, "REF_AREA") or "").split(":", 1)[-1].strip()
        mult = int(code(col(row, "UNIT_MULT")) or 0)
        out.setdefault(m, {}).setdefault(area, {})[code(col(row, "TIME_PERIOD"))] = float(val) * 10**mult
    return {"isic": isic, "query": url, "values": out, "areaNamesEn": names}


def main() -> None:
    items, errors = {}, {}
    for ind, c in CONF["industries"].items():
        if not c.get("isic"):
            continue
        try:
            items[ind] = fetch(c["isic"])
            v = items[ind]["values"]
            print(f"  {ind}（{c['isic']}）：" + "、".join(f"{m} {len(a)}か国" for m, a in v.items()))
        except Exception as e:
            errors[ind] = str(e)[:300]
            print(f"  {ind}: 失敗 {e}")
    path = save_raw("oecd", {"dataset": "STAN 2025 (DSD_STAN@DF_STAN_2025)", "datasetUrl": DATASET_URL, "items": items, "errors": errors})
    print(f"保存: {path}（業界 {len(items)}件、失敗 {len(errors)}件）")
    if errors and not items:
        raise SystemExit(1)


if __name__ == "__main__":
    run_collector(main)
