"""国別の経済・産業統計を World Bank（世界開発指標 WDI、CC BY 4.0）から取得する。第7段階。

    python scripts/pipeline/collect_worldbank.py

- 取得する指標は config/industry-stats.json の worldBankIndicators（全業界で共通の国別指標）。
- 国だけを残し、地域・所得グループなどの集計は除く。世界全体（WLD）は「世界に占める割合」の計算用に残す。
- 国名の日本語と ISO 3166 の数字コード（世界地図用）・通貨コードは Wikidata（CC0）から取る。
  取れなかった国は英語名のまま表示する（推測で訳さない）。
- 台湾は World Bank に収録されていないため、値は「取得元に無し」になる。
"""
from __future__ import annotations

from common import ROOT, Http, read_json, save_raw, run_collector

WB = "https://api.worldbank.org/v2"
SPARQL = "https://query.wikidata.org/sparql"
http = Http(min_interval=1.0)
CONF = read_json(ROOT / "config" / "industry-stats.json")
FIRST_YEAR = 2010


def wb_pages(url: str) -> list[dict]:
    out, page = [], 1
    while True:
        j = http.json(f"{url}&format=json&per_page=20000&page={page}")
        if not isinstance(j, list) or len(j) < 2 or j[1] is None:
            if isinstance(j, list) and j and j[0].get("message"):
                raise RuntimeError(str(j[0]["message"]))
            return out
        out += j[1]
        if page >= int(j[0].get("pages", 1)):
            return out
        page += 1


def countries() -> dict[str, dict]:
    """World Bank の国一覧（集計を除く）。キーは ISO3。"""
    rows = wb_pages(f"{WB}/country?")
    out = {}
    for c in rows:
        if c["region"]["id"] == "NA" and c["id"] != "WLD":
            continue  # 地域・所得グループなどの集計
        out[c["id"]] = {"iso3": c["id"], "iso2": c["iso2Code"], "nameEn": c["name"], "regionEn": c["region"]["value"].strip(), "incomeEn": c["incomeLevel"]["value"]}
    return out


def wikidata_countries() -> dict[str, dict]:
    """ISO 3166-1 の2文字コード → 日本語名・数字コード・通貨（Wikidata）。"""
    q = """
    SELECT ?iso2 ?num ?ja ?ccy WHERE {
      ?c wdt:P297 ?iso2 .
      OPTIONAL { ?c wdt:P299 ?num }
      OPTIONAL { ?c rdfs:label ?ja FILTER(LANG(?ja) = "ja") }
      OPTIONAL { ?c wdt:P38 ?cur . ?cur wdt:P498 ?ccy }
    }"""
    r = http.get(SPARQL, params={"query": q, "format": "json"}, headers={"Accept": "application/sparql-results+json"})
    r.raise_for_status()
    out: dict[str, dict] = {}
    for b in r.json()["results"]["bindings"]:
        iso2 = b["iso2"]["value"].upper()
        x = out.setdefault(iso2, {"nameJa": None, "numeric": None, "currencies": []})
        if "ja" in b and not x["nameJa"]:
            x["nameJa"] = b["ja"]["value"]
        if "num" in b and not x["numeric"]:
            x["numeric"] = b["num"]["value"].zfill(3)
        if "ccy" in b and b["ccy"]["value"] not in x["currencies"]:
            x["currencies"].append(b["ccy"]["value"])
    return out


def indicator(ind: dict) -> tuple[dict, dict[str, dict[str, float]]]:
    meta = http.json(f"{WB}/indicator/{ind['id']}?format=json")[1][0]
    rows = wb_pages(f"{WB}/country/all/indicator/{ind['id']}?date={FIRST_YEAR}:2030")
    values: dict[str, dict[str, float]] = {}
    for x in rows:
        if x["value"] is None:
            continue
        values.setdefault(x["countryiso3code"] or x["country"]["id"], {})[x["date"]] = x["value"]
    info = {
        "id": ind["id"],
        "nameEn": meta.get("name"),
        "sourceNoteEn": meta.get("sourceNote"),
        "sourceOrganizationEn": meta.get("sourceOrganization"),
        "lastUpdated": rows[0].get("lastupdated") if rows else None,
    }
    return info, values


def main() -> None:
    cs = countries()
    wd = wikidata_countries()
    for c in cs.values():
        w = wd.get(c["iso2"], {})
        c["nameJa"] = w.get("nameJa")
        c["numeric"] = w.get("numeric")
        c["currencies"] = w.get("currencies", [])
    inds, errors = {}, {}
    for ind in CONF["worldBankIndicators"]:
        try:
            info, values = indicator(ind)
            inds[ind["id"]] = {**info, "values": {k: v for k, v in values.items() if k in cs}}
            print(f"  {ind['id']}: {len(inds[ind['id']]['values'])}か国・地域")
        except Exception as e:  # 1つの指標が失敗しても続ける
            errors[ind["id"]] = str(e)[:300]
            print(f"  {ind['id']}: 失敗 {e}")
    # Wikidata にしか無い国（台湾など）も国名だけは持つ
    extra = {iso2: w for iso2, w in wd.items() if iso2 not in {c["iso2"] for c in cs.values()}}
    path = save_raw(
        "worldbank",
        {
            "countries": cs,
            "extraCountries": {k: v for k, v in extra.items() if v.get("numeric")},
            "indicators": inds,
            "errors": errors,
            "wikidataCountries": len(wd),
        },
    )
    print(f"保存: {path}（{len(cs)}か国・地域、指標 {len(inds)}件、失敗 {len(errors)}件）")
    if errors and not inds:
        raise SystemExit(1)


if __name__ == "__main__":
    run_collector(main)
