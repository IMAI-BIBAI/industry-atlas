"""EDINET（金融庁の開示。公共データ利用規約 PDL1.0）から日本企業の財務を取得する。

    python scripts/pipeline/collect_edinet.py

現状：API キーが未登録のため、取得処理はまだ作っていない（2026-12 管理者の指示で後回し）。
キー（環境変数 EDINET_API_KEY）を登録したあとで、実際の応答を確かめながら作る。
推測で作った取得処理を動かして、誤った値を公開しないため。

予定している内容：
- 書類一覧 API で有価証券報告書（docTypeCode 120）を探し、XBRL（または CSV）から売上高・営業利益・純利益・総資産・従業員数を取得
- EDINET コードはマスターの ids.edinetCode → 証券コードとの対応表（EDINET コードリスト）の順で決める
- 出典として書類管理番号（docID）と提出日を残す
"""
from __future__ import annotations

from common import env, run_collector


def main() -> None:
    if not env("EDINET_API_KEY"):
        print("EDINET: 環境変数 EDINET_API_KEY が未設定のため取得しません。")
        return
    print("EDINET: キーは設定されていますが、取得処理はまだ作っていません（キー登録後に作成・検証します）。")


if __name__ == "__main__":
    run_collector(main)
