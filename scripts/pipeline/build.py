"""マスターと取得結果を合わせ、確認・検証して公開用 JSON を書き出す。

    python scripts/pipeline/build.py            確認だけ（公開用 JSON は書き換えない）
    python scripts/pipeline/build.py --publish  確認して問題が無ければ public/data に書き出す

行うこと:
  1. 重複の検出（同じ Wikidata ID・LEI・ISIN・証券コード・名前の企業）
  2. 企業の識別の確認（本社の国・証券コードが取得元とマスターで食い違っていないか）
  3. 業界分類の確認（取得元の業種が掲載中の業界と合わない企業、マスターに無い企業の候補）
  4. 公開してよいものだけを共通の形に変換（利用条件が allowed の取得元、publish=true の企業だけ）
  5. 書き出す前の検証（必須項目・URL・数値）。1つでも誤りがあれば書き出さず、前回の公開データを残す
  6. 結果の報告（data/reports/日付.md）と確認待ち一覧（data/review/）

管理者用ツール（第4段階）で決めたことは、自動取得で消えないよう別のファイルにある:
  data/master/decisions.json  確認待ちの承認・却下（決めたものは確認待ちに出さない）
  data/master/overrides.json  取得値の手動修正（取得値の上に重ねる。取得し直しても残る）
"""
from __future__ import annotations

import math
import os
import re
import shutil
import sys
from collections import defaultdict
from datetime import date

from common import MASTER, PUBLIC, REPORTS, REVIEW, ROOT, STATUS, load_master, load_raw, read_json, today, write_json
import relations as rel
import snapshots as snap
import stats as st
import updates as upd

PUBLISH = "--publish" in sys.argv
SOURCES = {s["sourceId"]: s for s in read_json(ROOT / "config" / "sources.json")["sources"]}
# 業界ごとに「取得元の業種にこの語が含まれていれば合っている」とみなす語（合わない企業は確認待ちにする）
INDUSTRY_KEYWORDS = {
    "semiconductor": ["semiconductor", "integrated circuit", "electronics", "chip"],
    "automotive": ["automotive", "automobile", "vehicle", "car", "tire", "tyre", "motor", "battery"],
    "cloud": ["cloud", "data center", "computer", "software", "information technology", "internet", "server", "network", "semiconductor", "electric", "telecommunication", "real estate"],
    "game": ["video game", "game", "entertainment", "software", "toy", "electronics", "semiconductor", "internet"],
    "smartphone": ["mobile", "smartphone", "telephone", "telecommunication", "electronics", "electronic", "semiconductor", "computer", "display", "glass", "internet", "software"],
}
# 公開データに含める財務の年数（SEC）
FIN_KEYS = ("revenue", "operatingIncome", "netIncome", "totalAssets")


DECISIONS = read_json(MASTER / "decisions.json", {"items": {}})["items"]
OVERRIDES = read_json(MASTER / "overrides.json", {"items": {}})["items"]


def review_list(items: list[dict], key_of) -> tuple[list[dict], int]:
    """確認待ちの各項目に key を付け、管理者が決めた項目を除く。"""
    pending, decided = [], 0
    for it in items:
        it["key"] = key_of(it)
        if it["key"] in DECISIONS:
            decided += 1
        else:
            pending.append(it)
    return pending, decided


def apply_overrides(out: dict) -> None:
    """手動修正を重ねる。path は "wikidata.headquartersCity" のような「.」区切り。"""
    ov = OVERRIDES.get(out["companyId"], {})
    applied = []
    for path, o in ov.items():
        node = out
        keys = path.split(".")
        for k in keys[:-1]:
            if not isinstance(node.get(k), dict):
                node[k] = {}
            node = node[k]
        node[keys[-1]] = o["value"]
        applied.append(path)
    if applied:
        out["manualOverrides"] = sorted(applied)


def allowed(source_id: str) -> bool:
    return SOURCES.get(source_id, {}).get("redistributionStatus") == "allowed"


def safe_url(u: str | None) -> str | None:
    """公開サイトに出す URL は http(s) のみ（要件書 29.2）。"""
    return u if u and re.match(r"^https?://", u) else None


def norm_name(s: str) -> str:
    s = s.lower()
    s = re.sub(r"[.,()&'\-]", " ", s)
    s = re.sub(r"\b(inc|corp|corporation|co|ltd|limited|holdings?|group|plc|n ?v|s ?e|ag|sa|kk|the)\b", " ", s)
    return re.sub(r"\s+", " ", s).strip()


# ---------- 1. 重複 ----------
def find_duplicates(master: list[dict], wd: dict, gleif: dict) -> list[dict]:
    keys: dict[str, dict[str, list[str]]] = defaultdict(lambda: defaultdict(list))
    ids = [c["companyId"] for c in master]
    out = [{"kind": "companyId", "value": i, "companyIds": [i] * ids.count(i)} for i in sorted(set(ids)) if ids.count(i) > 1]
    for c in master:
        cid, q = c["companyId"], c["ids"].get("wikidata")
        w = wd.get(q, {}) if q else {}
        lei = c["ids"].get("lei") or w.get("lei") or gleif.get(cid, {}).get("lei")
        for kind, val in [
            ("Wikidata ID", q),
            ("LEI", lei),
            ("ISIN", w.get("isin")),
            ("名前（英語）", norm_name(c["nameEn"])),
            ("名前（日本語）", c["nameJa"]),
            *[("証券コード", f'{l["ticker"]}@{l["market"]}') for l in c["listings"]],
        ]:
            if val:
                keys[kind][val].append(cid)
    for kind, m in keys.items():
        for val, cids in m.items():
            if len(set(cids)) > 1:
                out.append({"kind": kind, "value": val, "companyIds": sorted(set(cids))})
    return out


# ---------- 2. 識別の確認 ----------
def identity_checks(master: list[dict], wd: dict, gleif: dict) -> list[dict]:
    out = []
    for c in master:
        cid, q = c["companyId"], c["ids"].get("wikidata")
        w = wd.get(q) if q else None
        g = gleif.get(cid)
        if q and not w:
            out.append({"companyId": cid, "nameJa": c["nameJa"], "issueJa": f"Wikidata {q} の情報が取得できませんでした"})
        if w and w.get("headquartersCountry") and w["headquartersCountry"] != c["headquartersCountry"]:
            out.append({"companyId": cid, "nameJa": c["nameJa"], "issueJa": f'本社の国が違います（マスター {c["headquartersCountry"]} / Wikidata {w["headquartersCountry"]}）'})
        if g and g.get("hqCountry") and g["hqCountry"] != c["headquartersCountry"]:
            out.append({"companyId": cid, "nameJa": c["nameJa"], "issueJa": f'本社の国が違います（マスター {c["headquartersCountry"]} / GLEIF {g["hqCountry"]}、登記 {g.get("legalCountry")}）'})
        if w and w.get("tickers") and c["listings"]:
            mine = {l["ticker"].upper().lstrip("0") for l in c["listings"]}
            theirs = {t.upper().lstrip("0") for t in w["tickers"]}
            if not mine & theirs:
                out.append({"companyId": cid, "nameJa": c["nameJa"], "issueJa": f'証券コードが一致しません（マスター {sorted(mine)} / Wikidata {sorted(theirs)}）'})
        if g and g.get("entityStatus") and g["entityStatus"] != "ACTIVE":
            out.append({"companyId": cid, "nameJa": c["nameJa"], "issueJa": f'GLEIF 上の法人の状態が {g["entityStatus"]} です'})
        if not q:
            out.append({"companyId": cid, "nameJa": c["nameJa"], "issueJa": f'Wikidata との対応が未確認です（{c["ids"].get("wikidataNote") or "理由の記録なし"}）'})
    return out


# ---------- 3. 業界分類の確認 ----------
def classification_checks(master: list[dict], wd: dict) -> list[dict]:
    out = []
    for c in master:
        w = wd.get(c["ids"].get("wikidata") or "", {})
        inds = [x.lower() for x in w.get("industriesEn", [])]
        if not inds:
            continue
        for ind in c["industryIds"]:
            kws = INDUSTRY_KEYWORDS.get(ind, [])
            if kws and not any(k in x for x in inds for k in kws):
                out.append({"companyId": c["companyId"], "nameJa": c["nameJa"], "industryId": ind, "wikidataIndustries": w.get("industriesEn"), "issueJa": "取得元の業種に、掲載中の業界に当たる語がありません（分類を確認してください）"})
    return out


# ---------- 4. 共通の形へ変換 ----------
def wikidata_block(c: dict, w: dict | None, retrieved: str) -> dict | None:
    q = c["ids"].get("wikidata")
    if not (q and w and allowed("src-wikidata")):
        return None
    return {
        "qid": q,
        "url": f"https://www.wikidata.org/wiki/{q}",
        "matchMethod": c["ids"].get("wikidataMatch"),
        "labelJa": w.get("labelJa"),
        "labelEn": w.get("labelEn"),
        "descriptionJa": w.get("descriptionJa"),
        "descriptionEn": w.get("descriptionEn"),
        "foundedYear": w.get("foundedYear"),
        "website": safe_url(w.get("website")),
        "lei": w.get("lei"),
        "isin": w.get("isin"),
        "headquartersCity": w.get("headquartersCity"),
        "headquartersCountry": w.get("headquartersCountry"),
        "industriesJa": w.get("industriesJa", []),
        "productsJa": w.get("productsJa", []),
        "employees": w.get("employees"),
        "financials": w.get("financials") or {k: None for k in FIN_KEYS},
        "history": w.get("history") or {},
        "retrievedAt": retrieved,
        "sourceRef": "src-wikidata",
    }


def gleif_block(g: dict | None, retrieved: str) -> dict | None:
    if not (g and allowed("src-gleif")):
        return None
    return {
        "lei": g["lei"],
        "url": f'https://search.gleif.org/#/record/{g["lei"]}',
        "legalName": g["legalName"],
        "legalCountry": g.get("legalCountry"),
        "hqCountry": g.get("hqCountry"),
        "hqCity": g.get("hqCity"),
        "entityStatus": g.get("entityStatus"),
        "registrationStatus": g.get("registrationStatus"),
        "lastUpdate": g.get("lastUpdate"),
        "directParent": g.get("directParent"),
        "ultimateParent": g.get("ultimateParent"),
        # 今回取得できず前回の値を残した企業は、前回の取得日を出す（第8段階）
        "retrievedAt": g.get("_retrievedAt") or retrieved,
        "sourceRef": "src-gleif",
    }


def sec_block(s: dict | None, retrieved: str) -> dict | None:
    if not (s and allowed("src-sec")):
        return None
    series = {}
    for m, rows in s["metrics"].items():
        series[m] = [
            {"periodEnd": r["periodEnd"], "value": r["value"], "unit": r["unit"], "form": r["form"], "filed": r["filed"], "accessionNumber": r["accn"]}
            for r in rows
        ]
    return {
        "cik": s["cik"],
        "url": f'https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK={s["cik"]:010d}',
        "entityName": s.get("entityName"),
        "series": series,
        "retrievedAt": s.get("_retrievedAt") or retrieved,
        "sourceRef": "src-sec",
    }


def edinet_block(e: dict | None, retrieved: str) -> dict | None:
    """EDINET の有価証券報告書の値（連結、無ければ単体）。各年の期間は XBRL に書かれたもの。"""
    if not (e and allowed("src-edinet")):
        return None
    return {
        "edinetCode": e["edinetCode"],
        "docID": e["docID"],
        "docTypeJa": e["docTypeJa"],
        "url": f'https://disclosure2.edinet-fsa.go.jp/WZEK0040.aspx?{e["docID"]},,',
        "filerNameJa": e.get("filerNameJa"),
        "submitted": e["submitted"],
        "periodEnd": e["periodEnd"],
        "accountingStandard": e.get("accountingStandard"),
        "basis": e["basis"],
        "series": {
            m: [{"periodStart": r["periodStart"], "periodEnd": r["periodEnd"], "value": r["value"], "unit": r["unit"], "element": r["element"]} for r in rows]
            for m, rows in e["metrics"].items()
        },
        "retrievedAt": e.get("_retrievedAt") or retrieved,
        "sourceRef": "src-edinet",
    }


# ---------- 5. 検証 ----------
def validate(companies: list[dict]) -> list[str]:
    errs = []
    req = ["companyId", "nameJa", "nameEn", "headquartersCountry", "listingStatus", "listings"]

    def walk(x, path):
        if isinstance(x, float) and (math.isnan(x) or math.isinf(x)):
            errs.append(f"{path}: 数値が不正です")
        elif isinstance(x, dict):
            for k, v in x.items():
                if k in ("url", "website") and v is not None and not safe_url(v):
                    errs.append(f"{path}.{k}: http(s) 以外の URL です")
                walk(v, f"{path}.{k}")
        elif isinstance(x, list):
            for i, v in enumerate(x):
                walk(v, f"{path}[{i}]")

    for c in companies:
        for k in req:
            if c.get(k) in (None, ""):
                errs.append(f'{c.get("companyId")}: 必須項目 {k} がありません')
        if not re.fullmatch(r"[A-Z]{2}", c.get("headquartersCountry") or ""):
            errs.append(f'{c.get("companyId")}: 国コードが不正です')
        walk(c, c.get("companyId", "?"))
    return errs


def add_months(d: date, n: int) -> str:
    y, m = divmod(d.month - 1 + n, 12)
    return f"{d.year + y}-{m + 1:02d}"


def main() -> None:
    master = load_master()
    raw = {s: load_raw(s) or {} for s in ("wikidata", "gleif", "sec", "edinet", "fx", "worldbank", "oecd")}
    wd, gl, sec, edi = (raw[s].get("items", {}) for s in ("wikidata", "gleif", "sec", "edinet"))

    duplicates = find_duplicates(master, wd, gl)
    identity, d1 = review_list(identity_checks(master, wd, gl), lambda x: f"identity:{x['companyId']}:{x['issueJa']}")
    classification, d2 = review_list(classification_checks(master, wd), lambda x: f"classification:{x['companyId']}:{x['industryId']}")
    dup_review, d3 = review_list([d for d in duplicates if d["kind"] != "companyId"], lambda x: f"duplicate:{x['kind']}:{x['value']}")
    candidates, d4 = review_list(list(raw["wikidata"].get("candidates", [])), lambda x: f"candidate:{x['qid']}")
    decided = d1 + d2 + d3 + d4

    by_industry: dict[str, list[dict]] = defaultdict(list)
    for c in master:
        if not c.get("publish", True):
            continue
        out = {k: c[k] for k in ("companyId", "nameJa", "nameEn", "aliases", "headquartersCountry", "listingStatus", "listings", "keywordsJa")}
        out["wikidata"] = wikidata_block(c, wd.get(c["ids"].get("wikidata") or ""), raw["wikidata"].get("retrievedAt"))
        out["gleif"] = gleif_block(gl.get(c["companyId"]), raw["gleif"].get("retrievedAt"))
        out["sec"] = sec_block(sec.get(c["companyId"]), raw["sec"].get("retrievedAt"))
        eb = edinet_block(edi.get(c["companyId"]), raw["edinet"].get("retrievedAt"))
        if eb:  # 値のある企業だけに付ける（無い企業の公開データは変えない）
            out["edinet"] = eb
        apply_overrides(out)
        for ind in c["industryIds"]:
            by_industry[ind].append(out)

    all_out = [c for cs in by_industry.values() for c in cs]

    # 企業間関係（第6段階）：元帳 data/master/relationships/<業界>.json。確認済み・出典ありだけ公開する
    master_by_id = {c["companyId"]: c for c in master}
    ledgers: dict[str, list[dict]] = {}
    for ind in sorted({i for c in master for i in c["industryIds"]}):
        p = MASTER / "relationships" / f"{ind}.json"
        if p.exists():
            ledgers[ind] = read_json(p, [])
    all_ledger = [r for rs in ledgers.values() for r in rs]
    rel_cands = rel.without_existing(
        rel.wikidata_candidates(master, raw["wikidata"].get("relations", [])) + rel.gleif_candidates(master, gl), all_ledger
    )
    for x in rel_cands:  # どの業界の元帳に入れるか（地図に載っている側の企業の最初の業界）
        mine = master_by_id.get(x["toCompanyId"]) or master_by_id.get(x["fromCompanyId"])
        x["industryId"] = mine["industryIds"][0] if mine else None
    rel_review, d5 = review_list(rel_cands, rel.candidate_key)
    published_ids = {c["companyId"] for c in all_out}
    rel_public = {ind: [rel.to_public(r) for r in rs if rel.publishable(r, published_ids)] for ind, rs in ledgers.items()}
    errors = validate(all_out)
    for ind, rs in rel_public.items():
        for r in rs:
            if r["ownershipPercent"] is not None and not (0 <= r["ownershipPercent"] <= 100):
                errors.append(f'{r["relationshipId"]}: 出資比率が 0〜100 ではありません')
    errors += [f'重複（companyId）: {d["value"]}' for d in duplicates if d["kind"] == "companyId"]

    # 国別統計・業界統計（第7段階）
    countries_index = read_json(PUBLIC / "countries" / "index.json", [])
    world = st.world(raw["worldbank"], countries_index) if allowed("src-worldbank") else None
    industries_all = sorted({i for c in master for i in c["industryIds"]} | set(st.CONF["industries"]))
    ind_stats = {ind: st.industry_file(ind, raw["oecd"], raw["worldbank"], SOURCES, allowed) for ind in industries_all}
    stat_ledgers = {ind: st.ledger(ind) for ind in industries_all}

    def walk_num(x, path):
        if isinstance(x, float) and (math.isnan(x) or math.isinf(x)):
            errors.append(f"{path}: 数値が不正です")
        elif isinstance(x, dict):
            for k, v in x.items():
                walk_num(v, f"{path}.{k}")
        elif isinstance(x, list):
            for i, v in enumerate(x):
                walk_num(v, f"{path}[{i}]")

    walk_num(world, "stats/world")
    for ind, f in ind_stats.items():
        walk_num(f, f"stats/{ind}")

    # 確認待ち一覧（第4段階の管理ツールで承認・却下する）
    write_json(REVIEW / "duplicates.json", {"generatedAt": today(), "items": dup_review})
    write_json(REVIEW / "identity.json", {"generatedAt": today(), "items": identity})
    write_json(REVIEW / "classification.json", {"generatedAt": today(), "items": classification})
    write_json(REVIEW / "relationships.json", {"generatedAt": today(), "noteJa": "Wikidata・GLEIF の記述から作った企業間関係の候補。承認すると元帳に入り、確認済みにしたものだけ公開する。", "items": rel_review})
    write_json(REVIEW / "new-company-candidates.json", {"generatedAt": today(), "noteJa": "Wikidata で半導体産業に分類された上場企業のうち、マスターに無いもの。確認してから追加する。", "items": candidates})

    # 取得率
    status = read_json(STATUS / "sources.json", {"sources": {}})["sources"]
    n = len(master)
    cov = {
        "Wikidata": sum(1 for c in all_out if c["wikidata"]),
        "  本社所在地": sum(1 for c in all_out if c["wikidata"] and c["wikidata"]["headquartersCity"]),
        "  設立年": sum(1 for c in all_out if c["wikidata"] and c["wikidata"]["foundedYear"]),
        "  売上高（登録値）": sum(1 for c in all_out if c["wikidata"] and c["wikidata"]["financials"]["revenue"]),
        "  従業員数": sum(1 for c in all_out if c["wikidata"] and c["wikidata"]["employees"]),
        "GLEIF（LEI）": sum(1 for c in all_out if c["gleif"]),
        "  親会社の届出あり": sum(1 for c in all_out if c["gleif"] and (c["gleif"]["directParent"] or {}).get("status") == "parent"),
        "SEC（米国の開示）": sum(1 for c in all_out if c["sec"]),
        "EDINET（日本の有価証券報告書）": sum(1 for c in all_out if c.get("edinet")),
        "売上高の推移（2年以上）": sum(1 for c in all_out if c["wikidata"] and len(c["wikidata"]["history"].get("revenue", [])) >= 2),
    }
    report = [
        f"# データ収集の結果（{today()}）",
        "",
        f"- 対象企業：{n}社（公開 {len(all_out)}件。複数の業界に入る企業は業界ごとに数える）",
        f"- 公開用 JSON への書き出し：{'実行' if PUBLISH and not errors else ('中止（誤りあり）' if PUBLISH else '確認のみ（--publish で書き出し）')}",
        "",
        "## 取得率",
        "",
        "| 項目 | 件数 |",
        "|---|---:|",
        *[f"| {k} | {v}/{len(all_out)} |" for k, v in cov.items()],
        "",
        "## 取得元の状態",
        "",
        *[
            f"- {s}：{('取得日 ' + raw[s]['retrievedAt']) if raw[s] else '未取得（キー・連絡先が未設定、または未実行）'}"
            + (f"、失敗 {len(raw[s].get('errors', {}))}件" if raw[s].get("errors") else "")
            + (f"／今回：{status[s]['stateJa']}" if s in status else "")
            + ("【停止中】" if status.get(s, {}).get("stopped") else "")
            + (f"／前回の値を残した項目 {len(status[s]['carriedOver'])}件" if status.get(s, {}).get("carriedOver") else "")
            + (f"／値の急な変化 {status[s]['anomalies']}件（確認待ち）" if status.get(s, {}).get("anomalies") else "")
            for s in ("wikidata", "gleif", "sec", "edinet", "fx", "worldbank", "oecd")
        ],
        "",
        f"## 確認待ち（data/review/）",
        "",
        f"- 決定済み（管理者が承認・却下したもの）：{decided}件",
        f"- 手動修正を重ねた企業：{sum(1 for c in all_out if c.get('manualOverrides'))}社",
        f"- 重複の可能性：{len(dup_review)}件",
        f"- 識別の確認：{len(identity)}件",
        *[f"  - {x['nameJa']}：{x['issueJa']}" for x in identity],
        f"- 業界分類の確認：{len(classification)}件",
        *[f"  - {x['nameJa']}：{x['issueJa']}（{', '.join(x['wikidataIndustries'] or [])}）" for x in classification],
        f"- マスターに無い企業の候補：{len(candidates)}件",
        f"- 企業間関係の候補：{len(rel_review)}件（決定済み {d5}件）",
        "",
        "## 企業間関係",
        "",
        *[f"- {ind}：元帳 {len(ledgers[ind])}件、公開 {len(rs)}件（確認済み・出典あり）" for ind, rs in rel_public.items()],
        "",
        "## 国別統計・業界統計",
        "",
        f"- 国別の共通指標（World Bank）：{(str(len(world['indicators'])) + '指標・' + str(len(world['countries'])) + 'か国・地域') if world else '未取得'}",
        *[
            f"- {ind}：OECD STAN（{f['isic']}）"
            + (("、" + "、".join(f"{m} {len(a)}か国" for m, a in f["stan"]["values"].items())) if f["stan"] else " 未取得")
            + f"／登録した統計 {len(stat_ledgers[ind])}件のうち公開 {len(f['entries'])}件"
            for ind, f in ind_stats.items()
            if f["isic"] or stat_ledgers[ind]
        ],
        *[
            f"  - 公開しない統計：{e.get('labelJa') or e.get('statId')}（{'・'.join(st.entry_problems(e, SOURCES))}）"
            for ind in industries_all
            for e in stat_ledgers[ind]
            if st.entry_problems(e, SOURCES)
        ],
        "",
        "## 検証の誤り",
        "",
        *([f"- {e}" for e in errors] or ["- なし"]),
        "",
    ]
    REPORTS.mkdir(parents=True, exist_ok=True)
    (REPORTS / f"{today()}.md").write_text("\n".join(report), encoding="utf-8")
    print("\n".join(report))

    if errors:
        print("検証で誤りがあったため、公開用 JSON は書き換えていません。")
        sys.exit(1)
    if not PUBLISH:
        return

    # ---------- 書き出し ----------
    # 第8段階：書き出す前に今の公開用データの控えを取り（ロールバック用）、中身が変わったファイルだけ書き換える
    snapshot = snap.take("before-build")
    before = upd.capture()
    out = upd.Writer()
    for ind, cs in by_industry.items():
        out(PUBLIC / "companies" / f"{ind}.json", cs)
    for ind, rs in rel_public.items():
        out(PUBLIC / "relationships" / f"{ind}.json", rs)
    if world:
        out(PUBLIC / "stats" / "world.json", world, compact=True)
        # 世界比較で使う国旗（flag-icons、MIT）。足りない国の分だけ node_modules から写す
        flag_src = ROOT / "node_modules" / "flag-icons" / "flags" / "4x3"
        flag_dst = ROOT / "public" / "assets" / "flags"
        if flag_src.exists():
            for c in world["countries"]:
                f = c["iso2"].lower() + ".svg"
                if re.fullmatch(r"[a-z]{2}\.svg", f) and (flag_src / f).exists() and not (flag_dst / f).exists():
                    shutil.copyfile(flag_src / f, flag_dst / f)
    for ind, f in ind_stats.items():
        if f["isic"] or f["entries"] or ind in by_industry:
            out(PUBLIC / "stats" / "industries" / f"{ind}.json", f, compact=True)
    fx = raw["fx"]
    used = {
        "src-wikidata": bool(wd),
        "src-gleif": bool(gl),
        "src-sec": bool(sec),
        "src-edinet": bool(edi),
        "src-fed-g5a": bool(fx.get("rates")),
        "src-worldbank": bool(world),
        "src-oecd": any(f["stan"] for f in ind_stats.values()),
    }
    for sid, has in used.items():
        if has and allowed(sid):
            name = {"src-fed-g5a": "fx"}.get(sid, sid.removeprefix("src-"))
            # worldbank・oecd は換算・割合の計算をしているので modified: true（要件 31.4・CC BY の表示）
            out(PUBLIC / "sources" / f"{name}.json", {**SOURCES[sid], "retrievedAt": raw[name].get("retrievedAt"), "modified": name in ("worldbank", "oecd")})
    # 統計の元帳で使った情報源（公開したものだけ）
    for sid in sorted({e["sourceId"] for f in ind_stats.values() for e in f["entries"]}):
        out(PUBLIC / "sources" / f"{sid.removeprefix('src-')}.json", {**SOURCES[sid], "retrievedAt": None, "modified": False})
    # 情報源の一覧（公開サイトの「出典について」用。再配布できない情報源も「使っていない理由」として名前と URL だけ出す）
    out(
        PUBLIC / "sources" / "index.json",
        [
            {k: s.get(k) for k in ("sourceId", "provider", "regionJa", "documentUrl", "licenseId", "licenseUrl", "redistributionStatus", "itemsJa", "checkedAt", "adoption", "noteJa")}
            for s in SOURCES.values()
        ],
    )
    if used["src-fed-g5a"] and allowed("src-fed-g5a"):
        # 通貨換算用（1米ドルあたりの各通貨、年平均）
        out(
            PUBLIC / "fx" / "annual.json",
            {
                "base": "USD",
                "unitJa": fx["unitJa"],
                "years": fx["years"],
                "rates": fx["rates"],
                "releases": fx.get("releases", []),
                "retrievedAt": fx.get("retrievedAt"),
                "sourceRef": "src-fed-g5a",
            },
        )
    manifest = read_json(PUBLIC / "manifest.json")
    d = date.today()
    manifest.update(
        {
            "dataVersion": f"{d:%Y%m%d}",
            "generatedAt": today(),
            "dataAsOf": f"{d:%Y-%m}",
            "nextUpdatePlanned": add_months(d, 3),
            # 第8段階：何による書き出しか（schedule 定期／trial 試験運用／manual 手動）。plan_run.py が使う
            "generatedBy": os.environ.get("IA_TRIGGER", "manual"),
            "sources": [sid for sid, has in used.items() if has and allowed(sid)],
        }
    )
    for ind in manifest["industries"]:
        if ind["industryId"] in by_industry:
            ind["updatedAt"] = today()
    # 更新履歴（第8段階）：何が変わったか・前回の値を使った取得元
    hist = upd.record(before, upd.capture(), read_json(STATUS / "sources.json", {"sources": {}}), manifest["dataVersion"])
    manifest["updatesPath"] = "updates/history.json"
    write_json(PUBLIC / "manifest.json", manifest)
    write_json(
        MASTER / "last-build.json",
        {"builtAt": today(), "companies": len(all_out), "coverage": cov, "snapshot": snapshot, "changedFiles": out.changed, "changesJa": hist["changes"]},
    )
    print(f"公開用 JSON を書き出しました（書き換え {len(out.changed)}件・変更なし {out.unchanged}件、控え {snapshot}）。")
    for line in hist["changes"] or ["中身の変更はありません。"]:
        print(f"  - {line}")


if __name__ == "__main__":
    main()
