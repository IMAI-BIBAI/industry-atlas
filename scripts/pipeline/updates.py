"""第8段階：差分の書き出しと更新履歴。

- 公開用 JSON は、中身が変わったファイルだけを書き換える（変わらないファイルは触らない）。
- 書き出しの前後で中身を比べ、何が変わったか（企業の追加・削除・変更、関係性、統計）を
  public/data/updates/history.json に残す。公開サイトの「更新履歴」に出る。
  取得に失敗して前回の値を使った取得元も、ここで知らせる（理由の詳細・ログは出さない）。
"""
from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from common import PUBLIC, dumps_json, read_json, today, write_json

HISTORY = PUBLIC / "updates" / "history.json"
KEEP = 60  # 履歴に残す件数（3か月ごとなら15年分）
SOURCE_JA = {
    "wikidata": "Wikidata",
    "gleif": "GLEIF",
    "sec": "SEC EDGAR",
    "fx": "為替レート（FRB）",
    "worldbank": "World Bank",
    "oecd": "OECD STAN",
}
TRIGGER_JA = {"schedule": "定期更新", "trial": "試験運用", "manual": "手動", "rollback": "ロールバック"}


class Writer:
    """中身が変わったときだけ書き出し、書き換えたファイルを覚えておく。"""

    def __init__(self) -> None:
        self.changed: list[str] = []
        self.unchanged = 0

    def __call__(self, path: Path, data: Any, compact: bool = False) -> bool:
        text = dumps_json(data, compact)
        if path.exists() and path.read_text(encoding="utf-8") == text:
            self.unchanged += 1
            return False
        write_json(path, data, compact)
        self.changed.append(path.relative_to(PUBLIC).as_posix())
        return True


def _strip(x: Any) -> Any:
    """取得日だけが変わったものは「変更」に数えない。"""
    if isinstance(x, dict):
        return {k: _strip(v) for k, v in x.items() if k not in ("retrievedAt", "updatedAt")}
    if isinstance(x, list):
        return [_strip(v) for v in x]
    return x


def capture() -> dict:
    """比べるために、今の公開用データの必要な部分を読む。"""
    out: dict[str, Any] = {"companies": {}, "relationships": {}, "stats": {}, "world": None, "fx": None}
    for kind in ("companies", "relationships"):
        for p in sorted((PUBLIC / kind).glob("*.json")):
            out[kind][p.stem] = read_json(p, [])
    for p in sorted((PUBLIC / "stats" / "industries").glob("*.json")):
        out["stats"][p.stem] = read_json(p, {})
    out["world"] = read_json(PUBLIC / "stats" / "world.json")
    out["fx"] = read_json(PUBLIC / "fx" / "annual.json")
    return out


def _by_id(items: list[dict], key: str) -> dict[str, dict]:
    return {str(x.get(key)): x for x in items if isinstance(x, dict)}


def _diff_ids(old: list[dict], new: list[dict], key: str) -> tuple[list[str], list[str], list[str]]:
    a, b = _by_id(old, key), _by_id(new, key)
    added = [k for k in b if k not in a]
    removed = [k for k in a if k not in b]
    changed = [k for k in b if k in a and _strip(a[k]) != _strip(b[k])]
    return added, removed, changed


def _names(items: list[dict], ids: list[str], key: str = "companyId", limit: int = 5) -> str:
    m = _by_id(items, key)
    ns = [str(m[i].get("nameJa") or i) for i in ids[:limit]]
    return "、".join(ns) + (f" ほか{len(ids) - limit}社" if len(ids) > limit else "")


def _world_cells(w: dict | None) -> dict[tuple, float]:
    out = {}
    for ind, per in ((w or {}).get("values") or {}).items():
        for c, yv in per.items():
            for y, v in yv.items():
                out[(ind, c, y)] = v
    return out


def summarize(old: dict, new: dict) -> list[str]:
    """変わった内容を日本語の箇条書きにする。"""
    lines: list[str] = []
    for ind in sorted(set(old["companies"]) | set(new["companies"])):
        o, n = old["companies"].get(ind, []), new["companies"].get(ind, [])
        a, r, c = _diff_ids(o, n, "companyId")
        if a:
            lines.append(f"企業の追加（{ind}）：{_names(n, a)}")
        if r:
            lines.append(f"企業の掲載終了（{ind}）：{_names(o, r)}")
        if c:
            lines.append(f"企業情報の更新（{ind}）：{len(c)}社（{_names(n, c)}）")
    for ind in sorted(set(old["relationships"]) | set(new["relationships"])):
        a, r, c = _diff_ids(old["relationships"].get(ind, []), new["relationships"].get(ind, []), "relationshipId")
        if a or r or c:
            lines.append(f"企業間関係（{ind}）：追加 {len(a)}件・削除 {len(r)}件・変更 {len(c)}件")
    for ind in sorted(set(old["stats"]) | set(new["stats"])):
        o, n = old["stats"].get(ind, {}), new["stats"].get(ind, {})
        a, r, c = _diff_ids(o.get("entries", []), n.get("entries", []), "statId")
        if a or r or c:
            lines.append(f"業界統計（{ind}）：追加 {len(a)}件・削除 {len(r)}件・変更 {len(c)}件")
        if _strip(o.get("stan")) != _strip(n.get("stan")):
            lines.append(f"国別の産業規模（{ind}、OECD STAN）を更新")
    ow, nw = _world_cells(old["world"]), _world_cells(new["world"])
    added = sum(1 for k in nw if k not in ow)
    changed = sum(1 for k in nw if k in ow and ow[k] != nw[k])
    if added or changed:
        lines.append(f"国別の経済指標（World Bank）：新しい値 {added}件・改定 {changed}件")
    if _strip(old["fx"]) != _strip(new["fx"]):
        years = (new["fx"] or {}).get("years") or []
        lines.append("為替レート（年平均）を更新" + (f"（{years[-1]}年まで）" if years else ""))
    return lines


def source_notes(status: dict) -> list[dict]:
    """前回の値を使った取得元を、公開してよい言葉だけで知らせる（エラーの中身・ログは出さない）。"""
    out = []
    for src, r in sorted((status.get("sources") or {}).items()):
        if src not in SOURCE_JA or r.get("state") in (None, "ok", "skipped"):
            continue
        out.append(
            {
                "source": src,
                "nameJa": SOURCE_JA[src],
                "noteJa": f"今回は取得できなかったため、前回（{r.get('dataRetrievedAt') or '取得日不明'}取得）の値を表示しています。",
            }
        )
    return out


def record(old: dict, new: dict, status: dict, data_version: str) -> dict:
    """更新履歴に1件足す。変更も取得の問題も無いときは「最後に確認した日」だけ更新する。"""
    hist = read_json(HISTORY, {"items": []})
    trigger = os.environ.get("IA_TRIGGER", "manual")
    changes = summarize(old, new)
    notes = source_notes(status)
    hist["lastCheckedAt"] = today()
    if changes or notes:
        entry = {
            "date": today(),
            "dataVersion": data_version,
            "triggerJa": TRIGGER_JA.get(trigger, "手動"),
            "changesJa": changes,
            "sourceNotes": notes,
        }
        items = [x for x in hist.get("items", []) if x.get("dataVersion") != data_version]  # 同じ日に2回なら上書き
        hist["items"] = [entry, *items][:KEEP]
    write_json(HISTORY, hist)
    return {"changes": changes, "notes": notes}
