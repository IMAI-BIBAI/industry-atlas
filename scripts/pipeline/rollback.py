"""第8段階：公開用データ（public/data）を前の状態に戻す。

    python scripts/pipeline/rollback.py --list        控えの一覧（新しい順）
    python scripts/pipeline/rollback.py               いちばん新しい控えに戻す
    python scripts/pipeline/rollback.py --to <控え>   指定した控えに戻す

戻す前に、今の状態も控えに取る（戻したことを取り消せるように）。
戻した後は validate_public.py で確かめる。戻した内容は更新履歴に「ロールバック」として残る。

GitHub 上で公開中のサイトを戻すときは、Actions の「データのロールバック」（rollback.yml）で
タグ（data-年月日-時分）を選ぶ。このスクリプトは手元・データ用リポジトリの控えを使う。
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import snapshots as snap  # noqa: E402
from common import PUBLIC, read_json, today, write_json  # noqa: E402
from updates import HISTORY  # noqa: E402


def add_history(text: str) -> None:
    m = read_json(PUBLIC / "manifest.json", {})
    hist = read_json(HISTORY, {"items": []})
    hist["items"] = [
        {"date": today(), "dataVersion": m.get("dataVersion"), "triggerJa": "ロールバック", "changesJa": [text], "sourceNotes": []},
        *hist.get("items", []),
    ]
    write_json(HISTORY, hist)


def main() -> None:
    if "--record" in sys.argv:
        # rollback.yml（タグから戻したとき）用：更新履歴に記録だけ足す
        m = read_json(PUBLIC / "manifest.json", {})
        add_history(f"公開データを {m.get('dataAsOf') or '前'} の状態（{sys.argv[sys.argv.index('--record') + 1]}）に戻しました")
        return
    names = snap.names()
    if "--list" in sys.argv:
        if not names:
            print("控えはありません。")
        for n in names:
            m = read_json(snap.SNAPSHOTS / n / "manifest.json", {})
            print(f"{n}　データ基準 {m.get('dataAsOf')}　版 {m.get('dataVersion')}")
        return
    if not names:
        raise SystemExit("控えがありません。")
    target = sys.argv[sys.argv.index("--to") + 1] if "--to" in sys.argv else names[0]
    if target not in names:
        raise SystemExit(f"控え {target} がありません（--list で一覧）。")
    current = snap.take("before-rollback")
    snap.restore(target)
    m = read_json(PUBLIC / "manifest.json", {})
    add_history(f"公開データを {m.get('dataAsOf') or '前'} の状態に戻しました")
    print(f"{target} に戻しました（戻す前の状態は {current} に控えました）。")
    code = subprocess.call([sys.executable, str(HERE / "validate_public.py")])
    sys.exit(code)


if __name__ == "__main__":
    main()
