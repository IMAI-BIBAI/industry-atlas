"""3か月に1回のデータ収集をまとめて実行する（手元でも GitHub Actions でも同じ）。

    python scripts/pipeline/run_all.py            取得して確認まで（公開用 JSON は書き換えない）
    python scripts/pipeline/run_all.py --publish  取得・確認して、問題が無ければ公開用 JSON に書き出す
    python scripts/pipeline/run_all.py --publish --skip-collect   取得せず、今ある取得結果から書き出す

取得元が1つ失敗しても残りは続ける（第8段階）:
  - 取得元ごとに guard.py が今回の結果を確かめる。失敗・回数制限・形式の変化・件数の急減のときは
    前回の取得結果に戻して使う。形式が変わった取得元は「停止」にして、管理者が直すまで取得しない。
  - 書き出した後に validate_public.py で最終確認し、誤りがあれば書き出す前の控えに戻す（公開しない）。
  - 実行ごとの記録は data/status/runs.jsonl（非公開）。試験運用のまとめは trial_report.py。

終了コード：0 成功／1 書き出しを中止（前回の公開データのまま）
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import guard  # noqa: E402
import snapshots as snap  # noqa: E402
from common import MASTER, STATUS, now_iso, read_json  # noqa: E402

STEPS = [
    "collect_wikidata.py",
    "collect_gleif.py",
    "collect_sec.py",
    "collect_edinet.py",
    "collect_fx.py",
    "collect_worldbank.py",  # 第7段階：国別の共通指標
    "collect_oecd.py",  # 第7段階：業界の国別産業統計
]
TIMEOUT = 40 * 60  # 1つの取得元にかける時間の上限（止まったままにしない）


def run(script: str, *args: str) -> int:
    print(f"\n===== {script} =====", flush=True)
    try:
        return subprocess.call([sys.executable, str(HERE / script), *args], cwd=HERE, timeout=TIMEOUT)
    except subprocess.TimeoutExpired:
        print(f"{script}：{TIMEOUT // 60}分を過ぎたので止めました。")
        return 1


def collect() -> dict[str, str]:
    states: dict[str, str] = {}
    for script in STEPS:
        src = guard.SCRIPT_SOURCE[script]
        if guard.is_stopped(src):
            print(f"\n===== {script} =====\n停止中のため取得しません（取得処理を直してから guard.py --resume {src}）")
            states[src] = "stopped"
            continue
        before = guard.read_latest_bytes(src)
        code = run(script)
        rec = guard.judge(src, before, code)
        states[src] = rec["state"]
        print(f"→ {src}：{rec['stateJa']}" + "".join(f"\n   - {m}" for m in rec.get("messagesJa") or []))
    return states


def log_run(entry: dict) -> None:
    STATUS.mkdir(parents=True, exist_ok=True)
    with (STATUS / "runs.jsonl").open("a", encoding="utf-8") as f:
        f.write(json.dumps(entry, ensure_ascii=False) + "\n")


def main() -> None:
    publish = "--publish" in sys.argv
    t0 = time.monotonic()
    entry: dict = {"startedAt": now_iso(), "trigger": os.environ.get("IA_TRIGGER", "manual"), "publish": publish}
    if run("init_master.py") != 0:
        entry.update({"finishedAt": now_iso(), "result": "failed", "reasonJa": "マスターを読めません"})
        log_run(entry)
        sys.exit(1)

    entry["sources"] = {} if "--skip-collect" in sys.argv else collect()
    failed = [s for s, v in entry["sources"].items() if v not in ("ok", "skipped")]
    if failed:
        print(f"\n前回の取得結果を使う取得元：{', '.join(failed)}")

    snaps_before = set(snap.names())
    code = run("build.py", *(["--publish"] if publish else []))
    entry["build"] = "ok" if code == 0 else "failed"
    result = "ok" if code == 0 else "failed"

    if publish and code == 0:
        code = run("validate_public.py")
        entry["validate"] = "ok" if code == 0 else "failed"
        if code != 0:
            # 書き出した後の確認で誤り → 書き出す前の控えに戻す（前回の公開データのまま）
            new = [n for n in snap.names() if n not in snaps_before]
            if new:
                snap.restore(new[0])
                print(f"公開前の確認で誤りがあったため、書き出す前の状態（{new[0]}）に戻しました。")
                entry["rolledBackTo"] = new[0]
            result = "failed"
    elif publish:
        print("書き出しは行っていません（前回の公開データのまま）。")

    last = read_json(MASTER / "last-build.json", {}) if result == "ok" and publish else {}
    entry.update(
        {
            "finishedAt": now_iso(),
            "seconds": round(time.monotonic() - t0),
            "result": result,
            "changedFiles": len(last.get("changedFiles", [])),
            "changesJa": last.get("changesJa", []),
        }
    )
    log_run(entry)
    sys.exit(0 if result == "ok" else 1)


if __name__ == "__main__":
    main()
