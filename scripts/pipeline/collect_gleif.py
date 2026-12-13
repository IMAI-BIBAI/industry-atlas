"""GLEIF（CC0）から、LEI（法人識別子）で法人の登記情報と親会社を取得する。

    python scripts/pipeline/collect_gleif.py   （collect_wikidata.py の後に実行）

- LEI は、マスターで管理者が入れたもの → Wikidata の LEI の順に使う。
- 名前による LEI の検索はしない（別の法人に一致する恐れがあるため）。LEI が無い企業は「未取得」のまま。
- 親会社は GLEIF に登録された「会計上の連結親会社」。無い場合は届け出られた理由（例：親会社なし）を残す。
"""
from __future__ import annotations

from common import Http, load_master, load_raw, save_raw, run_collector

API = "https://api.gleif.org/api/v1"
http = Http(min_interval=0.6)


def record(lei: str) -> dict | None:
    r = http.get(f"{API}/lei-records/{lei}")
    if r.status_code == 404:
        return None
    r.raise_for_status()
    a = r.json()["data"]["attributes"]
    e = a["entity"]
    hq = e.get("headquartersAddress") or {}
    legal = e.get("legalAddress") or {}
    return {
        "lei": lei,
        "legalName": e["legalName"]["name"],
        "legalNameLang": e["legalName"].get("language"),
        "otherNames": [n["name"] for n in e.get("otherNames", [])][:3],
        "legalForm": (e.get("legalForm") or {}).get("id"),
        "legalCountry": legal.get("country"),
        "hqCountry": hq.get("country"),
        "hqCity": hq.get("city"),
        "entityStatus": e.get("status"),
        "registrationStatus": a["registration"]["status"],
        "lastUpdate": (a["registration"].get("lastUpdateDate") or "")[:10] or None,
        "nextRenewal": (a["registration"].get("nextRenewalDate") or "")[:10] or None,
    }


def parent(lei: str, kind: str) -> dict:
    """kind: direct-parent / ultimate-parent"""
    r = http.get(f"{API}/lei-records/{lei}/{kind}")
    if r.status_code == 200 and r.json().get("data"):
        d = r.json()["data"]
        return {"status": "parent", "lei": d["id"], "name": d["attributes"]["entity"]["legalName"]["name"]}
    ex = http.get(f"{API}/lei-records/{lei}/{kind}-reporting-exception")
    if ex.status_code == 200 and ex.json().get("data"):
        return {"status": "exception", "reason": ex.json()["data"]["attributes"].get("reason")}
    return {"status": "none"}


def main() -> None:
    master = load_master()
    wd = (load_raw("wikidata") or {}).get("items", {})
    items, errors = {}, {}
    targets = []
    for c in master:
        q = c["ids"].get("wikidata")
        lei = c["ids"].get("lei") or (wd.get(q, {}).get("lei") if q else None)
        if lei:
            targets.append((c["companyId"], lei, "master" if c["ids"].get("lei") else "wikidata"))
    print(f"GLEIF: LEI のある {len(targets)}/{len(master)}社を取得中…")
    for cid, lei, origin in targets:
        try:
            rec = record(lei)
            if rec is None:
                errors[cid] = f"LEI {lei} が GLEIF に見つかりません"
                continue
            rec["leiOrigin"] = origin
            rec["directParent"] = parent(lei, "direct-parent")
            rec["ultimateParent"] = parent(lei, "ultimate-parent")
            items[cid] = rec
        except Exception as e:
            errors[cid] = str(e)[:200]
    path = save_raw("gleif", {"items": items, "errors": errors})
    print(f"保存: {path}（{len(items)}社、失敗 {len(errors)}社）")


if __name__ == "__main__":
    run_collector(main)
