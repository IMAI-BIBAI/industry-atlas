"""第8段階：公開用データ（public/data）の控え。書き出しの直前に取り、ロールバックに使う。

控えは data/snapshots/<日時>/（非公開、手元とデータ用リポジトリだけ）。新しい順に KEEP 件だけ残す。
GitHub 上では、更新のたびに付けるタグ（data-年月日-時分）からも戻せる（rollback.yml）。
"""
from __future__ import annotations

import shutil
from datetime import datetime

from common import PUBLIC, SNAPSHOTS

KEEP = 10


def names() -> list[str]:
    """新しい順。"""
    if not SNAPSHOTS.exists():
        return []
    return sorted((p.name for p in SNAPSHOTS.iterdir() if p.is_dir() and (p / "manifest.json").exists()), reverse=True)


def take(label: str = "") -> str | None:
    if not (PUBLIC / "manifest.json").exists():
        return None
    name = datetime.now().strftime("%Y%m%d-%H%M%S") + (f"-{label}" if label else "")
    dst = SNAPSHOTS / name
    n = 1
    while dst.exists():  # 同じ秒に2回取ったとき
        n += 1
        dst = SNAPSHOTS / f"{name}-{n}"
    shutil.copytree(PUBLIC, dst)
    for old in names()[KEEP:]:
        shutil.rmtree(SNAPSHOTS / old, ignore_errors=True)
    return dst.name


def restore(name: str) -> None:
    src = SNAPSHOTS / name
    if not (src / "manifest.json").exists():
        raise SystemExit(f"控え {name} がありません。")
    # フォルダごとの入れ替えは、開発サーバーが開いていると Windows で失敗するので、ファイルごとに戻す
    want = {p.relative_to(src) for p in src.rglob("*") if p.is_file()}
    for rel in sorted(want):
        dst = PUBLIC / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        tmp = dst.with_name(dst.name + ".tmp")
        shutil.copyfile(src / rel, tmp)
        tmp.replace(dst)
    if PUBLIC.exists():
        for p in sorted(PUBLIC.rglob("*"), reverse=True):
            if p.is_file() and p.relative_to(PUBLIC) not in want:
                p.unlink()  # 控えの後に増えたファイル
            elif p.is_dir() and not any(p.iterdir()):
                p.rmdir()
