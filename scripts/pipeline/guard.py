"""第8段階：取得結果の見張り（run_all.py から取得元ごとに呼ぶ）。

取得のたびに、今回の取得結果（data/raw/<取得元>/latest.json）を前回と比べて状態を決める。

    ok              取得できた（取得できなかった一部の項目は、前回の値を「前回の取得日」付きで残す）
    failed          取得に失敗した → 前回の取得結果をそのまま使う
    rate_limited    回数制限に達した → 前回の取得結果を使い、次回に繰り越す（制限は回避しない）
    format_changed  取得元の形式が変わった → 前回の取得結果を使い、この取得元を「停止」にする。
                    管理者が取得処理を直してから `python guard.py --resume <取得元>` で再開する
    anomaly         件数が前回の7割未満に減った → 前回の取得結果を使う（取得元の一時的な不具合の可能性）
    skipped         取得しなかった（キー・連絡先が未設定、または停止中）

値の急な変化（財務の値が前回の10倍以上・10分の1以下）は、その値だけ前回の値に戻して
data/review/anomalies.json（管理ツールの「確認待ち → 値の急な変化」）に出す。
管理者が「承認」すると次の収集から新しい値を使い、「却下」すると前回の値のままにする。

状態は data/status/sources.json（非公開）に残る。

    python scripts/pipeline/guard.py             取得元ごとの状態を表示
    python scripts/pipeline/guard.py --resume X  停止した取得元 X を再開する
"""
from __future__ import annotations

import copy
import json
import sys
from typing import Any

from common import EXIT_RATE_LIMITED, MASTER, RAW, REVIEW, STATUS, now_iso, read_json, today, write_json

# 取得元ごとに、必ずある項目（形）と、件数を数える項目
SHAPES: dict[str, dict[str, Any]] = {
    "wikidata": {"keys": {"items": dict, "candidates": list, "relations": list}, "count": "items"},
    "gleif": {"keys": {"items": dict, "errors": dict}, "count": "items", "carry": "items"},
    "sec": {"keys": {"items": dict, "errors": dict}, "count": "items", "carry": "items"},
    "edinet": {"keys": {"items": dict, "errors": dict, "documents": dict}, "count": "items", "carry": "items"},
    "fx": {"keys": {"rates": dict, "years": list, "unitJa": str}, "count": "rates"},
    "worldbank": {"keys": {"countries": dict, "indicators": dict, "errors": dict}, "count": "countries", "carry": "indicators"},
    "oecd": {"keys": {"items": dict, "errors": dict}, "count": "items", "carry": "items"},
}
SCRIPT_SOURCE = {
    "collect_wikidata.py": "wikidata",
    "collect_gleif.py": "gleif",
    "collect_sec.py": "sec",
    "collect_edinet.py": "edinet",
    "collect_fx.py": "fx",
    "collect_worldbank.py": "worldbank",
    "collect_oecd.py": "oecd",
}
DROP_RATIO = 0.7  # 件数がこれ未満の割合に減ったら異常
MIN_COUNT_FOR_DROP = 5  # 前回がこれ未満の件数なら、減り方では判断しない
JUMP_RATIO = 10.0  # 財務の値がこの倍率以上に変わったら異常
FIN_KEYS = ("revenue", "operatingIncome", "netIncome", "totalAssets")

STATE_JA = {
    "ok": "取得できました",
    "failed": "取得に失敗しました（前回の取得結果を使います）",
    "rate_limited": "回数制限に達しました（前回の取得結果を使い、次回に繰り越します）",
    "format_changed": "取得元の形式が変わりました（前回の取得結果を使い、この取得元を停止しました）",
    "anomaly": "件数が大きく減りました（前回の取得結果を使います）",
    "skipped": "取得していません（キー・連絡先が未設定、または停止中）",
}
STATUS_FILE = STATUS / "sources.json"
ANOMALY_FILE = REVIEW / "anomalies.json"


def load_status() -> dict:
    return read_json(STATUS_FILE, {"sources": {}})


def save_status(st: dict) -> None:
    st["updatedAt"] = now_iso()
    write_json(STATUS_FILE, st)


def is_stopped(source: str) -> bool:
    return bool(load_status()["sources"].get(source, {}).get("stopped"))


def read_latest_bytes(source: str) -> bytes | None:
    p = RAW / source / "latest.json"
    return p.read_bytes() if p.exists() else None


def shape_problems(source: str, data: Any) -> list[str]:
    spec = SHAPES.get(source)
    if spec is None:
        return []
    if not isinstance(data, dict):
        return ["取得結果がオブジェクトではありません"]
    out = []
    for k, typ in spec["keys"].items():
        if k not in data:
            out.append(f"項目 {k} がありません")
        elif not isinstance(data[k], typ):
            out.append(f"項目 {k} の型が違います（{type(data[k]).__name__}）")
    return out


def count_of(source: str, data: dict | None) -> int | None:
    spec = SHAPES.get(source)
    if not spec or not isinstance(data, dict) or not isinstance(data.get(spec["count"]), (dict, list)):
        return None
    return len(data[spec["count"]])


def carry_over(source: str, old: dict, new: dict) -> list[str]:
    """今回取得できなかった項目（errors にあるもの）は、前回の値を前回の取得日付きで残す。"""
    key = SHAPES.get(source, {}).get("carry")
    if not key:
        return []
    carried = []
    for item_id in (new.get("errors") or {}):
        prev = (old.get(key) or {}).get(item_id)
        if prev is not None and item_id not in new[key]:
            item = copy.deepcopy(prev)
            item.setdefault("_retrievedAt", old.get("retrievedAt"))  # 何度失敗しても、最初に取得した日を残す
            new[key][item_id] = item
            carried.append(item_id)
    return carried


def _num(x: Any) -> float | None:
    v = x.get("value") if isinstance(x, dict) else None
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def value_jumps(source: str, old: dict, new: dict, decisions: dict) -> list[dict]:
    """財務の値の急な変化を探し、管理者が承認していないものは前回の値に戻す。"""
    if source != "wikidata":
        return []
    out = []
    for qid, item in new.get("items", {}).items():
        prev = (old.get("items") or {}).get(qid)
        if not prev:
            continue
        for k in FIN_KEYS:
            a, b = _num((prev.get("financials") or {}).get(k)), _num((item.get("financials") or {}).get(k))
            if a is None or b is None or a == 0 or b == 0:
                continue
            ratio = abs(b / a)
            if ratio < JUMP_RATIO and ratio > 1 / JUMP_RATIO:
                continue
            nf, pf = item["financials"][k], prev["financials"][k]
            if (nf.get("currency") != pf.get("currency")):
                continue  # 通貨が変わったなら倍率の比較は意味がない（換算は表示側で行う）
            akey = f"anomaly:{source}:{qid}:{k}:{nf.get('asOf')}:{b:g}"
            d = decisions.get(akey, {}).get("decision")
            if d == "approved":
                continue  # 管理者が新しい値を確認済み
            item["financials"][k] = copy.deepcopy(pf)  # 前回の値に戻す（却下・確認待ちとも）
            if d is None:
                out.append(
                    {
                        "key": akey,
                        "source": source,
                        "itemId": qid,
                        "nameJa": item.get("labelJa") or item.get("labelEn") or qid,
                        "field": k,
                        "previous": pf,
                        "current": nf,
                        "ratio": round(ratio, 3),
                        "detectedAt": today(),
                    }
                )
    return out


def record_anomalies(source: str, found: list[dict], decisions: dict) -> None:
    """確認待ちの「値の急な変化」を更新する（決定済みは除き、今回見つかったものを足す）。"""
    cur = read_json(ANOMALY_FILE, {"items": []})
    keep = [x for x in cur.get("items", []) if x.get("source") != source and x["key"] not in decisions]
    keep += [x for x in found if x["key"] not in decisions]
    write_json(
        ANOMALY_FILE,
        {
            "generatedAt": today(),
            "noteJa": "前回の取得から大きく変わった値（10倍以上・10分の1以下）。公開には前回の値を使っている。承認すると次の収集から新しい値を使う。",
            "items": keep,
        },
    )


def _restore(source: str, before: bytes | None, bad: bytes | None) -> None:
    """今回の取得結果を退け、取得前の latest.json に戻す。退けた結果は調べられるよう rejected.json に残す（非公開）。"""
    d = RAW / source
    if bad is not None and bad != before:
        (d / "rejected.json").write_bytes(bad)
    latest = d / "latest.json"
    if before is not None:
        latest.write_bytes(before)
    elif latest.exists() and bad is not None:
        latest.unlink()  # 初回で前回の結果も無い → 未取得の扱いにする


def judge(source: str, before: bytes | None, exit_code: int) -> dict:
    """取得処理（collect_*.py）が終わった後に呼ぶ。取得結果を確かめ、状態を記録して返す。"""
    after = read_latest_bytes(source)
    decisions = read_json(MASTER / "decisions.json", {"items": {}})["items"]
    old = json.loads(before) if before else None
    info: dict[str, Any] = {"carriedOver": [], "anomalies": 0, "messages": []}

    if exit_code == EXIT_RATE_LIMITED:
        state = "rate_limited"
        _restore(source, before, after)
    elif exit_code != 0:
        state = "failed"
        _restore(source, before, after)
    elif after is None or after == before:
        state = "skipped"  # 取得処理が保存しなかった（キー未設定など）
    else:
        try:
            new = json.loads(after)
        except ValueError:
            new = None
        problems = shape_problems(source, new) if new is not None else ["JSON として読めません"]
        n_old, n_new = count_of(source, old), count_of(source, new)
        if problems:
            state = "format_changed"
            info["messages"] = problems
            _restore(source, before, after)
        elif n_old is not None and n_new is not None and n_old >= MIN_COUNT_FOR_DROP and n_new < n_old * DROP_RATIO:
            state = "anomaly"
            info["messages"] = [f"件数が {n_old} → {n_new} に減りました"]
            _restore(source, before, after)
        else:
            state = "ok"
            if old:
                info["carriedOver"] = carry_over(source, old, new)
                jumps = value_jumps(source, old, new, decisions)
                record_anomalies(source, jumps, decisions)
                info["anomalies"] = len(jumps)
                if info["carriedOver"] or jumps:
                    write_json(RAW / source / "latest.json", new)
            info["count"] = n_new

    st = load_status()
    prev = st["sources"].get(source, {})
    rec = {
        **prev,
        "state": state,
        "stateJa": STATE_JA[state],
        "lastAttempt": now_iso(),
        "messagesJa": info["messages"],
        "carriedOver": info["carriedOver"],
        "anomalies": info["anomalies"],
    }
    if state == "ok":
        rec["lastSuccess"] = now_iso()
        rec["consecutiveFailures"] = 0
    elif state != "skipped":
        rec["consecutiveFailures"] = int(prev.get("consecutiveFailures", 0)) + 1
    if state == "format_changed":
        rec["stopped"] = True
        rec["stoppedAt"] = now_iso()
    raw_now = read_json(RAW / source / "latest.json")
    rec["dataRetrievedAt"] = (raw_now or {}).get("retrievedAt")
    st["sources"][source] = rec
    save_status(st)
    return rec


def mark_skipped(source: str, reason_ja: str) -> dict:
    st = load_status()
    rec = {**st["sources"].get(source, {}), "state": "skipped", "stateJa": reason_ja, "lastAttempt": now_iso()}
    st["sources"][source] = rec
    save_status(st)
    return rec


def alerts() -> list[str]:
    """管理者に知らせること（GitHub の Issue に書く。公開リポジトリなので、エラーの中身やログは入れない）。"""
    out = []
    for src, r in sorted(load_status()["sources"].items()):
        if r.get("stopped"):
            out.append(f"- **{src}** は停止中です（{r.get('stoppedAt', '')[:10]}〜）。取得元の形式が変わった可能性があります：" + "、".join(r.get("messagesJa") or []))
        elif r.get("state") in ("failed", "rate_limited", "anomaly"):
            n = r.get("consecutiveFailures", 1)
            out.append(f"- **{src}**：{r.get('stateJa')}（{n}回続けて）。公開中の値は {r.get('dataRetrievedAt') or '—'} 取得のものです。")
        if r.get("anomalies"):
            out.append(f"- **{src}**：値の急な変化が {r['anomalies']}件あります（管理ツールの「確認待ち → 値の急な変化」）。")
    return out


def main() -> None:
    st = load_status()
    if "--alerts" in sys.argv:
        print("\n".join(alerts()))
        return
    if "--resume" in sys.argv:
        src = sys.argv[sys.argv.index("--resume") + 1]
        rec = st["sources"].get(src)
        if not rec or not rec.get("stopped"):
            print(f"{src} は停止していません。")
            return
        rec["stopped"] = False
        rec["resumedAt"] = now_iso()
        save_status(st)
        print(f"{src} を再開しました。次の収集から取得します。")
        return
    if not st["sources"]:
        print("まだ収集の記録がありません。")
    for src, r in sorted(st["sources"].items()):
        stop = "【停止中】" if r.get("stopped") else ""
        print(f"{src:10s} {stop}{r.get('stateJa')}　最終成功 {r.get('lastSuccess') or '—'}　データの取得日 {r.get('dataRetrievedAt') or '—'}")
        for m in r.get("messagesJa") or []:
            print(f"           - {m}")


if __name__ == "__main__":
    main()
