"""マスター（data/master/companies.json）を、今の公開用 JSON と Wikidata の対応表から作る。最初の1回だけ使う。

    python scripts/pipeline/init_master.py

すでにマスターがあるときは何もしない（--force で作り直す。手で直した内容は消えるので注意）。
"""
from __future__ import annotations

import sys

from common import MASTER, PUBLIC, ROOT, read_json, today, write_json

MANUAL_FIELDS = ["companyId", "nameJa", "nameEn", "aliases", "headquartersCountry", "listingStatus", "listings", "keywordsJa"]


def main() -> None:
    out = MASTER / "companies.json"
    if out.exists() and "--force" not in sys.argv:
        print(f"すでにあります: {out}（作り直すときは --force）")
        return
    id_map = read_json(ROOT / "config" / "wikidata-ids.json", {})
    companies = []
    for path in sorted((PUBLIC / "companies").glob("*.json")):
        industry = path.stem
        for c in read_json(path):
            m = id_map.get(c["companyId"], {})
            companies.append(
                {
                    **{k: c[k] for k in MANUAL_FIELDS},
                    "industryIds": [industry],
                    # 外部の識別子。null は「未確認」。自動の名前検索だけで埋めない。
                    "ids": {
                        "wikidata": m.get("qid"),
                        "wikidataMatch": m.get("matchMethod"),
                        "wikidataNote": m.get("note") or m.get("reason"),
                        "lei": None,  # 管理者が確認して入れた LEI（Wikidata の LEI より優先）
                        "secCik": None,
                        "edinetCode": None,
                    },
                    "dataOrigin": "manual-sample",  # 手入力の見本（出典確認前）
                    "publish": True,
                }
            )
    write_json(
        out,
        {
            "schemaVersion": "0.3",
            "updatedAt": today(),
            "noteJa": "企業の一覧と識別子の対応表。企業名・分類は管理者が決める（自動取得では書き換えない）。",
            "companies": companies,
        },
    )
    print(f"作成: {out}（{len(companies)}社）")


if __name__ == "__main__":
    main()
