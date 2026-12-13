"""第8段階：GitHub Actions の定期実行（毎日1回起動）で、その日に何をするかを決める。

    full   取得して公開（3か月ごと：1・4・7・10月の5日以降で、その月にまだ収集していないとき）
    check  軽い点検（毎月5日以降で、その月にまだ収集も点検もしていないとき）
    none   何もしない（すぐ終わる。公開リポジトリなので実行時間は無料）

試験運用：リポジトリの変数 IA_TRIAL_UNTIL（例 2027-01-10）を設定すると、その日まで毎日 full。

「5日ちょうど」ではなく「5日以降で、まだなら」にしているのは、GitHub の定期実行は混雑すると
遅れたり飛ばされたりすることがあるため（翌日に自動で取り戻す）。

    python scripts/pipeline/plan_run.py   → mode=… と trigger=… を表示（$GITHUB_OUTPUT があればそこにも書く）
環境変数：EVENT（schedule / workflow_dispatch）、INPUT_MODE、TRIAL_UNTIL、TODAY（試験用。日本時間の日付）
"""
from __future__ import annotations

import os
import re
from datetime import date, datetime, timedelta, timezone

from common import PUBLIC, read_json

QUARTER_MONTHS = (1, 4, 7, 10)
RUN_FROM_DAY = 5
JST = timezone(timedelta(hours=9))


def _month(s: str | None) -> str:
    return (s or "")[:7]


def decide(event: str, input_mode: str, trial_until: str, today: date, last_full: str | None, last_check: str | None) -> tuple[str, str]:
    if event == "workflow_dispatch":
        return (input_mode if input_mode in ("full", "check") else "full"), "manual"
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", trial_until or "") and today.isoformat() <= trial_until:
        return "full", "trial"
    ym = f"{today:%Y-%m}"
    if today.day >= RUN_FROM_DAY and today.month in QUARTER_MONTHS and _month(last_full) != ym:
        return "full", "schedule"
    if today.day >= RUN_FROM_DAY and _month(last_full) != ym and _month(last_check) != ym:
        return "check", "schedule"
    return "none", "none"


def main() -> None:
    t = os.environ.get("TODAY") or datetime.now(JST).date().isoformat()
    m = read_json(PUBLIC / "manifest.json", {})
    h = read_json(PUBLIC / "updates" / "health.json", {})
    # 試験運用中の full は「定期の収集」に数えない（試験の後、最初の四半期にきちんと収集する）
    last_full = m.get("generatedAt") if m.get("generatedBy") in ("schedule", "manual") else None
    mode, trigger = decide(
        os.environ.get("EVENT", "schedule"),
        os.environ.get("INPUT_MODE", ""),
        os.environ.get("TRIAL_UNTIL", "").strip(),
        date.fromisoformat(t),
        last_full,
        h.get("checkedAt"),
    )
    print(f"今日（{t}）：mode={mode} trigger={trigger}")
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        with open(out, "a", encoding="utf-8") as f:
            f.write(f"mode={mode}\ntrigger={trigger}\n")


if __name__ == "__main__":
    main()
