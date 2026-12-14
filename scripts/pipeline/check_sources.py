"""第8段階：月1回の軽い点検（全部は取得しない）。

- 取得元ごとに小さな問い合わせを1回だけ送り、応答があるか確かめる（data/status/sources.json の lastCheck）。
- 今の公開用データを validate_public.py と同じ決まりで確かめる。
- 点検した日を public/data/updates/health.json に書く。

GitHub は、公開リポジトリで60日間動きが無いと定期実行を止める。3か月ごとの収集だけだと止まってしまうので、
この点検で毎月 health.json を書き換えてコミットし、定期実行が止まらないようにする。
"""
from __future__ import annotations

import sys

from common import PUBLIC, Http, RateLimited, env, now_iso, read_json, today, write_json
import guard
from validate_public import check_data

# 小さな問い合わせ（1件だけ・応答の確認だけ）
PROBES = {
    "wikidata": "https://query.wikidata.org/sparql?format=json&query=ASK%7B%7D",
    "gleif": "https://api.gleif.org/api/v1/lei-records?page%5Bsize%5D=1",
    "fx": "https://www.federalreserve.gov/releases/g5a/",
    "worldbank": "https://api.worldbank.org/v2/country/JP/indicator/NY.GDP.MKTP.CD?format=json&per_page=1",
    "oecd": "https://sdmx.oecd.org/public/rest/dataflow/OECD.STI.PIE/DSD_STAN@DF_STAN_2025/1.0",
    "sec": "https://www.sec.gov/files/company_tickers.json",
    # EDINET はキーをヘッダーで送り、書類一覧（件数だけ）を問い合わせる
    "edinet": "https://api.edinet-fsa.go.jp/api/v2/documents.json",
}


def probe(src: str, url: str) -> str:
    if src == "sec" and not env("IA_SEC_USER_AGENT"):
        return "not_configured"
    if src == "edinet" and not env("EDINET_API_KEY"):
        return "not_configured"
    http = Http(min_interval=0, timeout=30, **({"user_agent": env("IA_SEC_USER_AGENT")} if src == "sec" else {}))
    try:
        if src == "edinet":
            r = http.get(url, params={"date": today(), "type": 1}, headers={"Ocp-Apim-Subscription-Key": env("EDINET_API_KEY")})
            if r.status_code < 400 and str((r.json().get("metadata") or {}).get("status")) != "200":
                return "error:status"
        else:
            r = http.get(url, headers={"Range": "bytes=0-2047"} if src == "sec" else {})
        return "ok" if r.status_code < 400 else f"http_{r.status_code}"
    except RateLimited:
        return "rate_limited"
    except Exception as e:  # noqa: BLE001 応答が無い・名前が引けないなど
        return f"error:{type(e).__name__}"


def main() -> None:
    results = {src: probe(src, url) for src, url in PROBES.items()}
    st = guard.load_status()
    for src, res in results.items():
        st["sources"].setdefault(src, {})["lastCheck"] = {"at": now_iso(), "result": res}
    guard.save_status(st)
    errs = check_data()
    for src, res in results.items():
        print(f"{src:10s} {'応答あり' if res == 'ok' else ('設定なし（点検しない）' if res == 'not_configured' else '応答なし：' + res)}")
    print(f"公開用データの確認：{'問題なし' if not errs else f'誤り {len(errs)}件'}")
    for e in errs[:50]:
        print(f"  - {e}")
    m = read_json(PUBLIC / "manifest.json", {})
    write_json(
        PUBLIC / "updates" / "health.json",
        {
            "checkedAt": today(),
            "dataAsOf": m.get("dataAsOf"),
            "publicDataValid": not errs,
            # 公開してよいのは「応答があったか」だけ（エラーの中身は出さない）
            "sources": {s: (r == "ok") for s, r in results.items() if r != "not_configured"},
        },
    )
    sys.exit(1 if errs else 0)


if __name__ == "__main__":
    main()
