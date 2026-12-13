"""APIキーが必要な情報源（EDINET・Open DART）と JPX 上場企業一覧。

キーは環境変数 EDINET_API_KEY・DART_API_KEY から読む。無ければ「未実施（キー未登録）」とする。
"""
from __future__ import annotations

import io
import json
import os
import re
from datetime import date, timedelta

from common import get, load_companies, rate, save


def edinet() -> dict:
    key = os.environ.get("EDINET_API_KEY")
    if not key:
        r = get("https://api.edinet-fsa.go.jp/api/v2/documents.json", params={"date": date.today().isoformat(), "type": 1})
        return {"status": "未実施（APIキー未登録）", "noKeyResponse": f"HTTP {r.status_code} {r.text[:80]}"}
    # 直近30日の提出書類一覧から、見本の日本企業の有価証券報告書（docTypeCode 120）を探す
    jp = {l["ticker"] + "0": c["nameJa"] for c in load_companies() for l in c["listings"] if l["market"] == "東証プライム"}
    found: dict[str, dict] = {}
    for i in range(30):
        d = (date.today() - timedelta(days=i)).isoformat()
        r = get("https://api.edinet-fsa.go.jp/api/v2/documents.json", params={"date": d, "type": 2, "Subscription-Key": key})
        if r.status_code != 200:
            return {"status": f"失敗 HTTP {r.status_code}"}
        for doc in r.json().get("results", []):
            if doc.get("secCode") in jp and doc.get("docTypeCode") in ("120", "140"):
                found.setdefault(jp[doc["secCode"]], {"docID": doc["docID"], "type": doc["docTypeCode"], "date": d, "csv": doc.get("csvFlag")})
    return {"status": "実施", "searchedDays": 30, "found": found, "rate": rate(len(found), len(jp))}


def dart() -> dict:
    key = os.environ.get("DART_API_KEY")
    if not key:
        return {"status": "未実施（APIキー未登録）"}
    r = get("https://opendart.fss.or.kr/api/company.json", params={"crtfc_key": key, "corp_code": "00126380"})
    return {"status": "実施", "response": r.json() if r.ok else f"HTTP {r.status_code}"}


def jpx() -> dict:
    page = get("https://www.jpx.co.jp/markets/statistics-equities/misc/01.html")
    m = re.search(r'href="([^"]+data_j\.xlsx?)"', page.text)
    if not m:
        return {"status": "一覧ファイルのリンクが見つからない"}
    url = "https://www.jpx.co.jp" + m.group(1)
    r = get(url, timeout=120)
    out = {"status": f"HTTP {r.status_code}", "url": url, "bytes": len(r.content)}
    try:
        import pandas as pd

        df = pd.read_excel(io.BytesIO(r.content))
        codes = set(df.iloc[:, 1].astype(str))
        jp = {l["ticker"]: c["nameJa"] for c in load_companies() for l in c["listings"] if l["market"] == "東証プライム"}
        out.update({"columns": list(df.columns), "rows": len(df), "sampleFound": rate(sum(1 for t in jp if t in codes), len(jp))})
    except Exception as e:  # xls の読み込みには xlrd が必要
        out["parse"] = f"読み込み不可（{type(e).__name__}: {str(e)[:80]}）"
    return out


def main() -> dict:
    result = {"edinet": edinet(), "dart": dart(), "jpx": jpx()}
    save("keyed", result)
    return result


if __name__ == "__main__":
    print(json.dumps(main(), ensure_ascii=False, indent=2))
