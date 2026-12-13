"""企業間関係（第6段階）：取得結果から候補を作り、確認済みのものだけを公開用にする。

候補の作り方（すべて「確認待ち」。管理者が承認するまで公開しない）:
  - Wikidata の 親組織(P749)・子会社(P355)・所有者(P127)・所有物(P1830)・提携先(P2652)
  - GLEIF の会計上の親会社（直接・最終）
  向きは「親会社・出資元 → 子会社・出資先」に揃える。比率は記述にあるものだけ使い、推測しない。

候補にしないもの（地図にとって雑音になるもの）:
  - 個人、製品・ブランドなど組織でないもの（collect_wikidata.py で除外済み）
  - 自社の海外拠点など、自社名を含む同じグループの会社（例：Intel (Germany)）
  - 地図に無い相手で、出資比率が10%未満のもの（機関投資家・年金などの持ち分）

公開の条件（要件 9.3・16.3）:
  - verificationStatus が verified で、http(s) の出典が1つ以上ある
  - publicationStatus が restricted でない
  - 相手が公開中の企業、または地図外の相手（x- で始まり名前がある）
"""
from __future__ import annotations

import re

SMALL_STAKE = 10.0  # これ未満の外部の持ち分は候補にしない（%）

PROP_JA = {"P749": "親組織", "P355": "子会社", "P127": "所有者", "P1830": "所有物", "P2652": "提携先"}


SUFFIX = re.compile(r"\b(inc|corp|corporation|co|ltd|limited|plc|ag|nv|se|sa|company|holdings?|group)\b")


def _norm(s: str | None) -> str:
    s = re.sub(r"[^a-z0-9 ]", " ", (s or "").lower())
    return re.sub(r"\s+", " ", SUFFIX.sub(" ", s)).strip()


def _same_group(company: dict, other_en: str | None, other_ja: str | None) -> bool:
    """自社の名前をそのまま含む会社（海外拠点・地域法人など。例：Intel (Germany)、SK Hynix (United States)）かどうか。"""
    o_en = f" {_norm(other_en)} "
    o_ja = other_ja or ""
    for n in [company.get("nameEn") or "", *company.get("aliases", [])]:
        w = _norm(n)
        if len(w) >= 3 and f" {w} " in o_en:
            return True
    return bool(company.get("nameJa")) and company["nameJa"] in o_ja and o_ja != company["nameJa"]


def _ext(qid: str, ja: str | None, en: str | None) -> dict:
    return {"nameJa": ja or en or qid, "nameEn": en, "url": f"https://www.wikidata.org/wiki/{qid}"}


def wikidata_candidates(master: list[dict], rels: list[dict]) -> list[dict]:
    by_qid = {c["ids"].get("wikidata"): c for c in master if c["ids"].get("wikidata")}
    merged: dict[tuple, dict] = {}
    for r in rels:
        me = by_qid.get(r["item"])
        if not me:
            continue
        other = by_qid.get(r["other"])
        if other is None and not (r.get("otherJa") or r.get("otherEn")):
            continue  # 名前の分からない相手（企業名が曖昧）は候補にしない
        if other is None and _same_group(me, r.get("otherEn"), r.get("otherJa")):
            continue
        pct = r.get("percent")
        p = r["prop"]
        # 向き：from が親・所有者
        if p in ("P749", "P127"):
            frm, to = ("other", "me")
        elif p in ("P355", "P1830"):
            frm, to = ("me", "other")
        else:
            frm, to = ("me", "other")
        if p == "P2652":
            rtype, label = "alliance", "提携"
        elif p in ("P749", "P355"):
            rtype, label = "parent", "親会社・子会社"
        else:  # 所有：50%超なら親子、それ以外は出資。比率が無ければ出資（比率不明）
            if pct is not None and pct > 50:
                rtype, label = "parent", "親会社・子会社"
            else:
                rtype, label = "capital", "出資"
        if other is None and rtype == "capital" and pct is not None and pct < SMALL_STAKE:
            continue
        ids = {"me": me["companyId"], "other": other["companyId"] if other else f'x-{r["other"].lower()}'}
        ext = None if other else _ext(r["other"], r.get("otherJa"), r.get("otherEn"))
        key = (ids[frm], ids[to], "own" if rtype in ("parent", "capital") else rtype)
        src = f'https://www.wikidata.org/wiki/{r["item"]}#{p}'
        evidence = f'Wikidata：{me["nameJa"]} の「{PROP_JA[p]}」に {ext["nameJa"] if ext else other["nameJa"]}' + (f"（比率 {pct}%）" if pct is not None else "")
        c = merged.get(key)
        if c is None:
            c = merged[key] = {
                "fromCompanyId": ids[frm],
                "toCompanyId": ids[to],
                "fromExternal": ext if frm == "other" else None,
                "toExternal": ext if to == "other" else None,
                "type": rtype,
                "direction": "both" if rtype == "alliance" else "from_to",
                "ownershipPercent": pct,
                "ownershipBasis": "unknown" if pct is not None else None,
                "labelJa": label,
                "validFrom": r.get("start"),
                "validTo": r.get("end"),
                "sourceRefs": [src],
                "origin": "wikidata",
                "evidenceJa": [evidence],
                "companyNameJa": me["nameJa"],
                "otherNameJa": ext["nameJa"] if ext else other["nameJa"],
                "otherOnMap": other is not None,
            }
        else:  # 同じ組み合わせ（P749 と P127 など）はまとめる。親子の根拠があれば親子にする
            if rtype == "parent" and c["type"] == "capital":
                c["type"], c["labelJa"] = "parent", label
            if src not in c["sourceRefs"]:
                c["sourceRefs"].append(src)
            if evidence not in c["evidenceJa"]:
                c["evidenceJa"].append(evidence)
            if c["ownershipPercent"] is None and pct is not None:
                c["ownershipPercent"], c["ownershipBasis"] = pct, "unknown"
            c["validFrom"] = c["validFrom"] or r.get("start")
            c["validTo"] = c["validTo"] or r.get("end")
    return list(merged.values())


def gleif_candidates(master: list[dict], gl: dict) -> list[dict]:
    """GLEIF の会計上の親会社。比率は GLEIF に無いので入れない（親会社情報から比率を推測しない）。"""
    by_lei = {c["ids"].get("lei"): c for c in master if c["ids"].get("lei")}
    out = []
    for c in master:
        g = gl.get(c["companyId"])
        if not g:
            continue
        for kind, label in (("directParent", "直接の親会社"), ("ultimateParent", "最終の親会社")):
            p = g.get(kind) or {}
            if p.get("status") != "parent" or not p.get("lei"):
                continue
            parent = by_lei.get(p["lei"])
            pid = parent["companyId"] if parent else f'x-lei-{p["lei"].lower()}'
            ext = None if parent else {"nameJa": p.get("name") or p["lei"], "nameEn": p.get("name"), "url": f'https://search.gleif.org/#/record/{p["lei"]}'}
            out.append(
                {
                    "fromCompanyId": pid,
                    "toCompanyId": c["companyId"],
                    "fromExternal": ext,
                    "toExternal": None,
                    "type": "parent",
                    "direction": "from_to",
                    "ownershipPercent": None,
                    "ownershipBasis": None,
                    "labelJa": "親会社・子会社",
                    "validFrom": None,
                    "validTo": None,
                    "sourceRefs": [f'https://search.gleif.org/#/record/{g["lei"]}'],
                    "origin": "gleif",
                    "evidenceJa": [f"GLEIF：{c['nameJa']} の{label}として {ext['nameJa'] if ext else parent['nameJa']} が届け出られている"],
                    "companyNameJa": c["nameJa"],
                    "otherNameJa": ext["nameJa"] if ext else parent["nameJa"],
                    "otherOnMap": parent is not None,
                }
            )
    return out


def candidate_key(x: dict) -> str:
    return f'relationship:{x["fromCompanyId"]}:{x["toCompanyId"]}:{x["type"]}'


def without_existing(cands: list[dict], ledger: list[dict]) -> list[dict]:
    """元帳にすでにある組み合わせは候補に出さない（向き違い・種類違いも同じ相手なら出す）。"""
    have = {(r["fromCompanyId"], r["toCompanyId"], r["type"]) for r in ledger}
    have |= {(r["toCompanyId"], r["fromCompanyId"], r["type"]) for r in ledger if r.get("direction") == "both"}
    seen, out = set(), []
    for c in cands:
        k = (c["fromCompanyId"], c["toCompanyId"], c["type"])
        if k in have or k in seen:
            continue
        seen.add(k)
        out.append(c)
    return out


def publishable(r: dict, published_ids: set[str]) -> bool:
    if r.get("verificationStatus") != "verified" or r.get("publicationStatus") == "restricted":
        return False
    if not any(re.match(r"^https?://", s or "") for s in r.get("sourceRefs", [])):
        return False
    for side, ext in (("fromCompanyId", "fromExternal"), ("toCompanyId", "toExternal")):
        cid = r.get(side) or ""
        if cid.startswith("x-"):
            if not (r.get(ext) or {}).get("nameJa"):
                return False
        elif cid not in published_ids:
            return False
    return True


PUBLIC_KEYS = (
    "relationshipId", "fromCompanyId", "toCompanyId", "type", "direction", "ownershipPercent", "ownershipBasis",
    "labelJa", "announcedAt", "validFrom", "validTo", "verificationStatus", "publicationStatus", "sourceRefs",
    "verifiedAt", "fromExternal", "toExternal", "origin", "noteJa",
)


def to_public(r: dict) -> dict:
    out = {k: r.get(k) for k in PUBLIC_KEYS}
    out["sourceRefs"] = [s for s in r.get("sourceRefs", []) if re.match(r"^https?://", s or "")]
    out["publicationStatus"] = "verified"
    return out
