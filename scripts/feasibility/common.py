"""第0段階 取得テストの共通処理。

- 取得結果（第三者のデータ）は output/ に保存する。再配布条件の確認前なので公開しない（.gitignore 済み）。
- APIキー・連絡先は環境変数から読む。コードや出力に書かない。
    EDINET_API_KEY       EDINET API v2 のキー
    DART_API_KEY         Open DART のキー
    IA_SEC_USER_AGENT    SEC に送る User-Agent（SEC の方針では組織名と連絡先メールを含める）
"""
from __future__ import annotations

import json
import os
import time
from pathlib import Path
from urllib.parse import urlparse

import requests

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent / "output"
OUT.mkdir(exist_ok=True)

DEFAULT_UA = "IndustryAtlas-FeasibilityTest/0.1 (stage-0 data source test)"

# 情報源ごとの最低間隔（秒）。SEC は毎秒10件まで、その他も控えめにする。
_MIN_INTERVAL = {
    "www.sec.gov": 0.2,
    "data.sec.gov": 0.2,
    "query.wikidata.org": 1.0,
    "www.wikidata.org": 0.5,
    "api.gleif.org": 0.3,
    "filings.xbrl.org": 1.0,
}
_last: dict[str, float] = {}

session = requests.Session()


def user_agent(host: str) -> str:
    if host.endswith("sec.gov"):
        return os.environ.get("IA_SEC_USER_AGENT") or DEFAULT_UA
    return DEFAULT_UA


def get(url: str, params: dict | None = None, headers: dict | None = None, timeout: int = 60, retries: int = 2) -> requests.Response:
    host = urlparse(url).netloc
    h = {"User-Agent": user_agent(host), "Accept-Encoding": "gzip, deflate"}
    if headers:
        h.update(headers)
    for attempt in range(retries + 1):
        wait = _MIN_INTERVAL.get(host, 0.3) - (time.time() - _last.get(host, 0))
        if wait > 0:
            time.sleep(wait)
        _last[host] = time.time()
        try:
            r = session.get(url, params=params, headers=h, timeout=timeout)
        except requests.RequestException:
            if attempt == retries:
                raise
            time.sleep(2 * (attempt + 1))
            continue
        # 制限超過・一時エラーは少し待って再試行（制限の回避はしない）
        if r.status_code in (429, 500, 502, 503, 504) and attempt < retries:
            time.sleep(5 * (attempt + 1))
            continue
        return r
    raise RuntimeError("unreachable")


def get_json(url: str, **kw):
    r = get(url, **kw)
    r.raise_for_status()
    return r.json()


def load_companies() -> list[dict]:
    path = ROOT / "public" / "data" / "companies" / "semiconductor.json"
    return json.loads(path.read_text(encoding="utf-8"))


def save(name: str, data) -> Path:
    p = OUT / f"{name}.json"
    p.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    return p


def load(name: str):
    p = OUT / f"{name}.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


def rate(n: int, d: int) -> str:
    return f"{n}/{d}（{(n / d * 100 if d else 0):.0f}%）"
