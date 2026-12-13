# GitHub の準備と自動更新の運用（第8段階）

管理者の PC が動いていなくても、GitHub Actions が約3か月ごとにデータを取得・確認して公開します。
この文書は、そのために **管理者が GitHub で行うこと** と、運用のしかたをまとめたものです。

## 全体の形

| リポジトリ | 公開 | 入っているもの |
|---|---|---|
| `industry-atlas` | **公開**（GitHub Pages の無料プランは公開リポジトリが条件） | 画面のプログラム、公開用データ（`public/data`）、収集の処理、設定 |
| `industry-atlas-data` | **非公開** | `data/` の中身：マスター・確認待ち・関係と統計の元帳・取得結果・報告・取得元の状態 |

- `data/` は公開リポジトリに入らないよう `.gitignore` で除いています（要件 22.5：未確認の関係・確認待ち・再配布できない取得元の資料を公開リポジトリに置かない）。
- 自動更新のときだけ、Actions がトークンを使って非公開リポジトリを `data/` に取り込み、終わったら保存し直します。
- API キーや連絡先は **GitHub の Secrets** にだけ登録します。ファイル・画面・公開ログには出ません（Actions のログに値が出そうになっても `***` に置き換わります。さらに公開前に `validate_public.py` が、キーの値が公開物に入っていないかを確かめます）。

## 1. 準備（最初の1回）

### 1-1. GitHub Desktop を入れる

[GitHub Desktop](https://desktop.github.com/) を入れて GitHub のアカウントでサインインします（git のコマンドを使わずに済みます）。

### 1-2. 公開リポジトリ `industry-atlas` を作る

1. GitHub Desktop の「File → Add local repository」で `industry-atlas` のフォルダを選ぶ →「create a repository」。
2. 左の「Changes」の一覧に **`data/` のファイルが1つも無い** ことを確かめる（あれば公開しないでください。連絡ください）。
3. 「Publish repository」で **「Keep this code private」のチェックを外して** 公開。

### 1-3. 非公開リポジトリ `industry-atlas-data` を作る

1. 「File → Add local repository」で `industry-atlas` の中の `data` フォルダを選ぶ →「create a repository」（名前は `industry-atlas-data`）。
2. 「Publish repository」で **「Keep this code private」にチェックを入れたまま** 公開。

### 1-4. データ用リポジトリだけを読み書きできるトークンを作る

GitHub の右上のアイコン →「Settings」→「Developer settings」→「Personal access tokens」→「Fine-grained tokens」→「Generate new token」

- Repository access：**Only select repositories** → `industry-atlas-data` だけ
- Permissions → Repository permissions → **Contents：Read and write**（ほかは触らない）
- Expiration：最長1年。期限が近づくと GitHub からメールが来るので、作り直して 1-5 の値を差し替えます。

作ったトークンは画面に一度しか出ません。すぐに 1-5 に貼り付けてください（メモ帳などに保存しない）。

### 1-5. Secrets と変数を登録する

公開リポジトリ `industry-atlas` の「Settings → Secrets and variables → Actions」

**Secrets**（値は登録後は誰にも見えません）

| 名前 | 値 | 必須 |
|---|---|---|
| `IA_DATA_REPO_TOKEN` | 1-4 のトークン | 必須 |
| `IA_SEC_USER_AGENT` | SEC に名乗る組織名と連絡先（例：`組織名 連絡先メール`） | 任意（入れると米国企業の財務を取得） |
| `EDINET_API_KEY` | EDINET の API キー | 任意（取得処理はキー登録後に作成） |
| `DART_API_KEY` | Open DART の API キー | 任意（同上） |

**Variables**（値は見えます。秘密でないものだけ）

| 名前 | 値 |
|---|---|
| `IA_DATA_REPO` | `アカウント名/industry-atlas-data` |
| `IA_TRIAL_UNTIL` | 試験運用の最終日（例：始めた日の13日後 `2027-01-10`）。この日まで毎日、取得・公開を試す |

### 1-6. GitHub Pages を有効にする

「Settings → Pages → Build and deployment → Source」を **GitHub Actions** にします。

- main ブランチに「保護ルール」（Branch protection）は付けないでください。付けると Actions が公開用データをコミットできません。

## 2. 14日間の試験運用

1. 「Actions → データの定期更新 → Run workflow」（mode は full）で1回手動で動かし、緑のチェックになることを確かめる。サイト（`https://アカウント名.github.io/industry-atlas/`）の「更新履歴」に記録が出ます。
2. あとは `IA_TRIAL_UNTIL` の日まで、毎日 3:30（日本時間）に自動で取得・確認・公開します。**PC を切っていても動きます。**
3. 問題があると、リポジトリの **Issues** に「データ更新の確認」が作られ、GitHub からメールが届きます。
4. 14日たったら：
   - GitHub Desktop で `industry-atlas-data` を「Fetch origin → Pull」し、`python scripts/pipeline/trial_report.py` を実行（または Claude に「試験運用のまとめを作って」と依頼）。`data/reports/trial-日付.md` に、実行回数・成功／中止・時間・取得元ごとの結果がまとまります。
   - 変数 `IA_TRIAL_UNTIL` を削除する（以後は3か月ごとの定期更新だけになります）。

## 3. ふだんの運用

### 定期更新の日程（`plan_run.py`）

| いつ | すること |
|---|---|
| 1・4・7・10月の5日以降（その月にまだなら） | 全部を取得 → 確認 → 公開（タグ `data-年月日-時分` を付ける） |
| それ以外の月の5日以降（その月にまだなら） | 軽い点検（取得元の応答・公開データの確認）。`updates/health.json` を書き換える |
| ほかの日 | 何もしない（数秒で終わる） |

- GitHub の定期実行は混雑すると遅れたり飛ばされたりするので、「5日ちょうど」ではなく「5日以降でまだなら」にしています（翌日に自動で取り戻します）。
- 公開リポジトリは60日間コミットが無いと定期実行が止まります。毎月の点検でコミットするので止まりません。
- 好きなときに「Actions → データの定期更新 → Run workflow」で手動実行もできます。

### 取得に失敗したとき（自動で行うこと）

| 状況 | 自動で行うこと | 管理者がすること |
|---|---|---|
| 取得元の障害・通信の失敗 | その取得元だけ前回の取得結果で公開を続ける。サイトの更新履歴に「前回（日付）の値を表示」 | 何度も続くようなら Issue を見て連絡 |
| 一部の企業だけ取得できない | その企業だけ前回の値（前回の取得日付き） | なし |
| 回数制限（429） | 制限を回避せず、次回に繰り越す | なし |
| 取得元の形式が変わった | 前回の取得結果を使い、その取得元を **停止** | 取得処理の修正を依頼 → 管理ツールのホーム「取得元の状態」で「再開する」 |
| 件数が前回の7割未満に急減 | 前回の取得結果を使う | 続くようなら連絡 |
| 財務の値が10倍以上・10分の1以下に変化 | その値だけ前回の値で公開し、確認待ちへ | 管理ツール「確認待ち → 値の急な変化」で承認／却下 |
| 書き出したデータに誤り（形式・NaN・URL・秘密情報・未確認のデータ） | 書き出す前の状態に戻し、公開しない | Issue を見て連絡 |
| サイトの公開に失敗 | GitHub Pages は前の版を出し続ける | Actions の deploy を再実行 |

### 公開したデータを前に戻す（ロールバック）

「Actions → データのロールバック → Run workflow」で、戻す先のタグ（「Code → Tags」に一覧。例 `data-20270105-0330`）を入れて実行します。
公開用データがその時点に戻り、サイトが公開し直され、更新履歴に「ロールバック」と残ります。

- 原因（取得元の不具合など）が残っていると、次の定期更新で同じデータがまた公開されることがあります。管理ツールの「取得元の状態」で確かめ、必要なら Claude に取得元の停止を依頼してください。
- 手元の PC で戻すときは `python scripts/pipeline/rollback.py --list` → `rollback.py --to <控え>`。

### 管理ツールで編集したとき（確認待ちの承認・企業の編集など）

管理ツールは今までどおり手元の PC で使います（`npm run admin`）。自動更新と食い違わないよう、次の順にします。

1. 編集の **前に**、GitHub Desktop で2つのリポジトリとも「Fetch origin → Pull」（Actions が更新した最新を取り込む）。
2. 管理ツールで編集し、必要なら「公開用データを書き出す」。
3. GitHub Desktop で **先に `industry-atlas-data`**、次に `industry-atlas` を「Commit → Push」。`industry-atlas` を Push するとサイトも公開し直されます。

## 4. 無料の範囲に収まることの確認

| 使うもの | 無料の条件 | この運用 |
|---|---|---|
| GitHub Actions | 公開リポジトリで標準の実行環境（ubuntu-latest）なら無料・時間の上限なし | 実行はすべて公開リポジトリ `industry-atlas` 上の標準の実行環境。非公開リポジトリでは Actions を動かさない（取り込むだけ）ので、非公開の無料枠（月2,000分）も使わない |
| GitHub Pages | 無料プランは公開リポジトリから公開できる。サイトは1GBまで・転送量の目安は月100GB | 公開用データは約0.5MB（サイト全体で数MB） |
| 非公開リポジトリ | 無料プランで作れる | 約2MB（取得結果を含む） |
| 有料の実行環境（大きなマシン・GPU 等） | 有料 | **使わない**（ワークフローは `ubuntu-latest` だけ） |

実行時間の目安は、試験運用の報告（`trial_report.py`）の「かかった時間」で確かめます。

## 5. 安全のための決まり

- キー・トークン・連絡先は Secrets にだけ入れる。ファイル・Issue・コミットのメッセージに書かない。
- 公開リポジトリの Actions のログは誰でも見られます。収集の処理はキーの値を表示しません（Secrets は自動で伏せ字になります）。
- 公開前の確認（`validate_public.py`）で、Secrets の値・トークンの形の文字列・メールアドレスの形の文字列・置いてはいけないファイル・未確認の関係や統計が見つかると、公開しません。
