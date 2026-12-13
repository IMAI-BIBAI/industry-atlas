"""データ収集（第3段階）の共通部品。

流れ（約3か月に1回まとめて実行する）:
    1. collect_*.py  各取得元から取得し、data/raw/<取得元>/latest.json に保存（取得元の形に近いまま）
    2. build.py      マスター（data/master）と取得結果を合わせて共通の形に変換し、確認・公開用 JSON を書き出す

マスター（data/master/companies.json）は、企業の一覧と識別子（Wikidata ID・LEI など）の対応表。
企業名や業界の分類は管理者が決めるもので、自動取得では書き換えない（第4段階の管理ツールで編集する）。
"""
from __future__ import annotations

import json
import os
import time
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

import requests

# IA_ROOT：試験（scripts/tests）で、本物のデータに触らず一時フォルダの写しで動かすため
ROOT = Path(os.environ.get("IA_ROOT") or Path(__file__).resolve().parents[2]).resolve()
DATA = ROOT / "data"
MASTER = DATA / "master"
RAW = DATA / "raw"
REVIEW = DATA / "review"
REPORTS = DATA / "reports"
STATUS = DATA / "status"  # 第8段階：取得元ごとの状態（失敗・制限・形式変更での停止）
SNAPSHOTS = DATA / "snapshots"  # 第8段階：書き出し前の公開用データの控え（ロールバック用、非公開）
PUBLIC = ROOT / "public" / "data"


class RateLimited(BaseException):
    """取得元の回数制限に達した（再試行しても解けない）。その取得元は止めて次回に繰り越す。

    取得処理の「1社ずつの except Exception」で握りつぶされないよう、BaseException から作る。
    """


# 取得処理（collect_*.py）の終了コード。run_all.py が取得元の状態を決めるのに使う
EXIT_RATE_LIMITED = 3

# 取得元へ名乗る名前。連絡先は入れない（SEC だけは方針上必要なので環境変数で別に設定する）
UA = "IndustryAtlas/0.3 (static industry map; quarterly data collection)"


def today() -> str:
    return date.today().isoformat()


def now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def read_json(path: Path, default: Any = None) -> Any:
    if not path.exists():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def dumps_json(data: Any, compact: bool = False) -> str:
    # allow_nan=False：NaN・Infinity は JSON の決まりに無いので、書き出す前に誤りにする
    if compact:
        return json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n"
    return json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n"


def write_json(path: Path, data: Any, compact: bool = False) -> None:
    """compact=True は改行・字下げなし（大きい公開用データを小さくするため）。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(dumps_json(data, compact), encoding="utf-8")
    tmp.replace(path)  # 書きかけのファイルを残さない


class Http:
    """取得元ごとの間隔を守り、一時的な失敗は少し待って再試行する。"""

    def __init__(self, min_interval: float = 1.0, user_agent: str = UA, timeout: int = 60):
        self.s = requests.Session()
        self.s.headers["User-Agent"] = user_agent
        self.min_interval = min_interval
        self.timeout = timeout
        self._last = 0.0

    def get(self, url: str, **kw) -> requests.Response:
        for attempt in range(4):
            wait = self.min_interval - (time.monotonic() - self._last)
            if wait > 0:
                time.sleep(wait)
            self._last = time.monotonic()
            try:
                r = self.s.get(url, timeout=self.timeout, **kw)
            except requests.RequestException:
                if attempt == 3:
                    raise
                time.sleep(5 * (attempt + 1))
                continue
            if r.status_code in (429, 500, 502, 503, 504) and attempt < 3:
                # 混雑のときは、取得元が指定した時間（Retry-After）だけ待つ（最大2分）
                ra = r.headers.get("Retry-After", "")
                time.sleep(min(120, int(ra)) if ra.isdigit() else 10 * (attempt + 1))
                continue
            if r.status_code == 429:
                # 待っても制限が解けない。制限を回避する処理はせず、この取得元は次回に繰り越す（要件 22.3・21.4）
                raise RateLimited(f"回数制限に達しました: {url}")
            return r
        raise RuntimeError(f"取得できません: {url}")

    def json(self, url: str, **kw) -> Any:
        r = self.get(url, **kw)
        r.raise_for_status()
        return r.json()


def save_raw(source: str, payload: dict) -> Path:
    """取得結果を保存する。前回分は previous.json に残す（失敗時に前回データで公開を続けるため）。"""
    d = RAW / source
    latest = d / "latest.json"
    if latest.exists():
        latest.replace(d / "previous.json")
    write_json(latest, {"source": source, "retrievedAt": today(), "fetchedAt": now_iso(), **payload})
    return latest


def load_raw(source: str) -> dict | None:
    return read_json(RAW / source / "latest.json")


def load_master() -> list[dict]:
    data = read_json(MASTER / "companies.json")
    if data is None:
        raise SystemExit("data/master/companies.json がありません。先に init_master.py を実行してください。")
    return data["companies"]


def run_collector(main) -> None:
    """collect_*.py の入口。回数制限は終了コード 3、それ以外の失敗は 1 で終わる（run_all.py が見分ける）。"""
    import sys

    try:
        main()
    except RateLimited as e:
        print(f"回数制限：{e}（次回に繰り越します）")
        sys.exit(EXIT_RATE_LIMITED)


def env(name: str) -> str | None:
    """キーや連絡先は環境変数から読む。値は画面やログに出さない。"""
    v = os.environ.get(name, "").strip()
    return v or None
