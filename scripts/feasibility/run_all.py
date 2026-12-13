"""第0段階の取得テストをまとめて実行する。

    cd scripts/feasibility
    python run_all.py

結果は output/（公開しない）に保存し、要約を output/summary.json に書く。
"""
from __future__ import annotations

import json
import traceback
from datetime import datetime

import test_esef
import test_gleif
import test_keyed
import test_sec
import test_stats
import test_twse
import test_wikidata
from common import save

# GLEIF・ESEF は Wikidata の結果（LEI）を使うので、Wikidata を先に実行する
STEPS = [
    ("wikidata", test_wikidata.main),
    ("gleif", test_gleif.main),
    ("sec", test_sec.main),
    ("esef", test_esef.main),
    ("twse", test_twse.main),
    ("stats", test_stats.main),
    ("keyed", test_keyed.main),
]


def main() -> None:
    summary = {"runAt": datetime.now().isoformat(timespec="seconds"), "results": {}}
    for name, fn in STEPS:
        print(f"--- {name}")
        try:
            summary["results"][name] = fn()
        except Exception as e:  # 一つの情報源の失敗で他を止めない（要件書 21.2）
            summary["results"][name] = {"error": f"{type(e).__name__}: {e}"}
            traceback.print_exc()
    save("summary", summary)
    print(json.dumps(summary, ensure_ascii=False, indent=2)[:4000])


if __name__ == "__main__":
    main()
