"""第7段階：国別統計・業界統計の公開用データを作る（build.py から使う）。

公開用に書き出すもの:
  public/data/stats/world.json              国別の共通指標（World Bank）と国名・地図用コード
  public/data/stats/industries/<業界>.json   業界統計（OECD STAN の国別産業統計＋管理者が登録した統計）

管理者が登録する統計（市場規模・生産量・販売量・輸出入・市場シェアなど）の元帳は
data/master/statistics/<業界>.json。公開するのは次をすべて満たすものだけ:
  - status が verified（管理者が出典で確認した）
  - 出典 URL が http(s)
  - 情報源管理台帳（config/sources.json）でその情報源が allowed（再配布してよい）
  - 定義・単位・年（時点）が書いてある
市場シェアは「根拠のある数値」に限るため、シェアの種類（売上高・生産量・出荷台数・販売台数）と母数の定義も必須。
"""
from __future__ import annotations

import re

from common import MASTER, ROOT, read_json

CONF = read_json(ROOT / "config" / "industry-stats.json")
KINDS = ("market_size", "production", "sales", "trade", "market_share", "other")
SHARE_BASES = ("revenue", "production", "shipments", "unit_sales")
UNITS = ("currency", "percent", "count", "other")
FIRST_YEAR = 2014


def _num(v: float, unit: str) -> float:
    """公開データを小さくするため、意味のない桁を落とす（米ドルは100万ドル単位、% は小数3桁）。"""
    if unit == "USD":
        return float(round(v / 1e6) * 1e6)
    if unit == "%":
        return round(v, 3)
    return float(f"{v:.6g}")


def _years(d: dict[str, float], unit: str) -> dict[str, float]:
    return {y: _num(v, unit) for y, v in sorted(d.items()) if int(y) >= FIRST_YEAR}


def world(wb: dict, country_index: list[dict]) -> dict | None:
    """国別の共通指標。国名は、地図で使っている国の一覧（手で決めた日本語名）を優先し、無ければ Wikidata の日本語名。"""
    if not wb.get("indicators"):
        return None
    my_names = {c["code"]: c["nameJa"] for c in country_index}
    cs = []
    for c in wb["countries"].values():
        if c["iso3"] == "WLD":
            continue
        cs.append(
            {
                "iso2": c["iso2"],
                "iso3": c["iso3"],
                "numeric": c.get("numeric"),
                "nameJa": my_names.get(c["iso2"]) or c.get("nameJa") or c["nameEn"],
                "nameEn": c["nameEn"],
                "regionEn": c["regionEn"],
                "currency": (c.get("currencies") or [None])[0],  # 自国通貨（Wikidata）。「元の値」の表示用
                "inWorldBank": True,
            }
        )
    # World Bank に無い国・地域（台湾など）。地図の色は「データなし」にする
    for iso2, x in (wb.get("extraCountries") or {}).items():
        if iso2 in my_names:
            cs.append({"iso2": iso2, "iso3": None, "numeric": x.get("numeric"), "nameJa": my_names[iso2], "nameEn": None, "regionEn": None, "currency": (x.get("currencies") or [None])[0], "inWorldBank": False})
    iso3to2 = {c["iso3"]: c["iso2"] for c in wb["countries"].values()}
    inds, values, world_vals, fx = [], {}, {}, {}
    for conf in CONF["worldBankIndicators"]:
        raw = wb["indicators"].get(conf["id"])
        if not raw:
            continue
        unit = conf["unit"]
        per = {iso3to2[k]: _years(v, unit) for k, v in raw["values"].items() if k != "WLD" and k in iso3to2}
        per = {k: v for k, v in per.items() if v}
        if conf.get("fxOnly"):
            fx = {k: {y: float(f"{r:.6g}") for y, r in v.items()} for k, v in per.items()}
            continue
        inds.append(
            {
                **{k: conf.get(k) for k in ("id", "labelJa", "shortJa", "unit", "definitionJa", "originJa")},
                "worldShare": bool(conf.get("worldShare")),
                "nameEn": raw.get("nameEn"),
                "url": f"https://data.worldbank.org/indicator/{conf['id']}",
                "lastUpdated": raw.get("lastUpdated"),
            }
        )
        values[conf["id"]] = per
        if "WLD" in raw["values"]:
            world_vals[conf["id"]] = _years(raw["values"]["WLD"], unit)
    return {
        "retrievedAt": wb.get("retrievedAt"),
        "sourceRef": "src-worldbank",
        "datasetJa": "World Bank 世界開発指標（WDI）",
        "countryNamesNoteJa": "国名は、地図で使う国名（手入力）を優先し、無い国は Wikidata の日本語名（CC0）、それも無い国は英語名で表示。",
        "indicators": inds,
        "countries": sorted(cs, key=lambda c: c["iso2"]),
        "values": values,
        "world": world_vals,
        "fx": fx,  # 1米ドルあたりの自国通貨（年平均）。OECD STAN の換算用
    }


def industry_stan(ind: str, oecd: dict, wb: dict) -> dict | None:
    item = (oecd.get("items") or {}).get(ind)
    conf = CONF["industries"].get(ind)
    if not item or not conf:
        return None
    iso3to2 = {c["iso3"]: c["iso2"] for c in wb.get("countries", {}).values()}
    out = {}
    for m, areas in item["values"].items():
        out[m] = {iso3to2.get(a, a): {y: float(f"{v:.6g}") for y, v in sorted(ys.items()) if int(y) >= FIRST_YEAR} for a, ys in areas.items()}
    return {
        "retrievedAt": oecd.get("retrievedAt"),
        "sourceRef": "src-oecd",
        "datasetJa": "OECD STAN 産業構造分析データベース（2025年版）",
        "datasetUrl": oecd.get("datasetUrl"),
        "isic": item["isic"],
        "measures": CONF["oecdStanMeasures"],
        "values": out,
        "currencyNoteJa": "金額はその国の通貨・名目。円・米ドルへの換算は World Bank の公定為替レート（その年の年平均）で行う。",
    }


# ---------- 管理者が登録した統計（元帳） ----------
def entry_problems(e: dict, sources: dict) -> list[str]:
    """公開できない理由（空なら公開できる）。"""
    p = []
    if e.get("status") != "verified":
        p.append("未確認")
    if e.get("kind") not in KINDS:
        p.append("種類が不正")
    if not isinstance(e.get("value"), (int, float)):
        p.append("値がない")
    if not re.fullmatch(r"\d{4}(-\d{2})?", str(e.get("period") or "")):
        p.append("年（時点）がない")
    if e.get("unit") not in UNITS:
        p.append("単位がない")
    if e.get("unit") == "currency" and not re.fullmatch(r"[A-Z]{3}", e.get("currency") or ""):
        p.append("通貨がない")
    if e.get("unit") in ("count", "other") and not (e.get("unitLabelJa") or "").strip():
        p.append("単位の名前がない")
    if not (e.get("definitionJa") or "").strip():
        p.append("定義がない")
    if not re.match(r"^https?://", e.get("sourceUrl") or ""):
        p.append("出典 URL がない")
    src = sources.get(e.get("sourceId") or "")
    if not src:
        p.append("情報源が台帳にない")
    elif src.get("redistributionStatus") != "allowed":
        p.append("情報源の再配布が未確認・不可")
    if e.get("kind") == "market_share":
        if e.get("unit") != "percent" or not (isinstance(e.get("value"), (int, float)) and 0 <= e["value"] <= 100):
            p.append("シェアは 0〜100 の %")
        if e.get("shareBasis") not in SHARE_BASES:
            p.append("シェアの種類がない")
        if not (e.get("subjectJa") or e.get("companyId") or e.get("countryCode")):
            p.append("誰のシェアかがない")
    if e.get("scope") == "country" and not re.fullmatch(r"[A-Z]{2}", e.get("countryCode") or ""):
        p.append("国がない")
    return p


PUBLIC_KEYS = (
    "statId", "kind", "labelJa", "scope", "countryCode", "companyId", "subjectJa", "shareBasis", "period", "value",
    "unit", "currency", "unitLabelJa", "definitionJa", "methodJa", "sourceId", "sourceUrl", "sourceTitleJa",
    "publishedAt", "verifiedAt", "noteJa",
)


def ledger(ind: str) -> list[dict]:
    return read_json(MASTER / "statistics" / f"{ind}.json", [])


def publishable(entries: list[dict], sources: dict) -> list[dict]:
    return [{k: e.get(k) for k in PUBLIC_KEYS} for e in entries if not entry_problems(e, sources)]


def industry_file(ind: str, oecd: dict, wb: dict, sources: dict, allowed) -> dict:
    conf = CONF["industries"].get(ind, {})
    stan = industry_stan(ind, oecd, wb) if allowed("src-oecd") else None
    return {
        "industryId": ind,
        "isic": conf.get("isic"),
        "isicLabelJa": conf.get("isicLabelJa"),
        "isicNoteJa": conf.get("isicNoteJa"),
        "marketSizeStatusJa": conf.get("marketSizeStatus"),
        "referenceLinks": [l for l in conf.get("referenceLinks", []) if re.match(r"^https?://", l.get("url", ""))],
        "stan": stan,
        "entries": publishable(ledger(ind), sources),
    }
