"""第8段階：試験運用のまとめ。data/status/runs.jsonl（実行ごとの記録）から報告を作る。

    python scripts/pipeline/trial_report.py            直近14日
    python scripts/pipeline/trial_report.py --days 30

結果は data/reports/trial-<日付>.md（非公開）にも保存する。
"""
from __future__ import annotations

import json
import sys
from collections import Counter
from datetime import datetime, timedelta, timezone

from common import REPORTS, STATUS, today

STATE_JA = {
    "ok": "成功",
    "failed": "失敗",
    "rate_limited": "回数制限",
    "format_changed": "形式の変化",
    "anomaly": "件数の急減",
    "skipped": "取得せず",
    "stopped": "停止中",
}


def main() -> None:
    days = int(sys.argv[sys.argv.index("--days") + 1]) if "--days" in sys.argv else 14
    since = datetime.now(timezone.utc) - timedelta(days=days)
    runs = []
    p = STATUS / "runs.jsonl"
    if p.exists():
        for line in p.read_text(encoding="utf-8").splitlines():
            try:
                r = json.loads(line)
            except ValueError:
                continue
            if datetime.fromisoformat(r["startedAt"]) >= since:
                runs.append(r)
    ok = [r for r in runs if r.get("result") == "ok"]
    secs = [r.get("seconds", 0) for r in runs]
    per_src: dict[str, Counter] = {}
    for r in runs:
        for s, v in (r.get("sources") or {}).items():
            per_src.setdefault(s, Counter())[v] += 1
    run_days = sorted({r["startedAt"][:10] for r in runs})
    lines = [
        f"# 試験運用のまとめ（{today()}、直近{days}日）",
        "",
        f"- 実行：{len(runs)}回（{len(run_days)}日。{run_days[0] if run_days else '—'} 〜 {run_days[-1] if run_days else '—'}）",
        f"- 成功：{len(ok)}回／書き出し中止：{len(runs) - len(ok)}回",
        f"- かかった時間：平均 {round(sum(secs) / len(secs) / 60, 1) if secs else 0}分・最長 {round(max(secs) / 60, 1) if secs else 0}分"
        "（公開リポジトリの GitHub Actions は標準の実行環境なら無料）",
        f"- 公開データの書き換えがあった回：{sum(1 for r in ok if r.get('changedFiles'))}回",
        f"- 書き出し後の確認で戻した回：{sum(1 for r in runs if r.get('rolledBackTo'))}回",
        "",
        "## 取得元ごと",
        "",
        "| 取得元 | " + " | ".join(STATE_JA.values()) + " |",
        "|---|" + "---:|" * len(STATE_JA),
        *[f"| {s} | " + " | ".join(str(c.get(k, 0)) for k in STATE_JA) + " |" for s, c in sorted(per_src.items())],
        "",
        "## 実行ごと",
        "",
        "| 開始（UTC） | 種類 | 結果 | 分 | 書き換え | 前回の値を使った取得元 |",
        "|---|---|---|---:|---:|---|",
        *[
            f"| {r['startedAt'][:16]} | {r.get('trigger')} | {'成功' if r.get('result') == 'ok' else '中止'} | {round(r.get('seconds', 0) / 60, 1)} | {r.get('changedFiles', 0)} | "
            + ("、".join(f"{s}（{STATE_JA.get(v, v)}）" for s, v in (r.get('sources') or {}).items() if v not in ('ok', 'skipped')) or "—")
            + " |"
            for r in runs
        ],
        "",
    ]
    text = "\n".join(lines)
    REPORTS.mkdir(parents=True, exist_ok=True)
    (REPORTS / f"trial-{today()}.md").write_text(text, encoding="utf-8")
    print(text)


if __name__ == "__main__":
    main()
