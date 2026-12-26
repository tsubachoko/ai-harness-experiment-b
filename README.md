# JSON 管理 CMS

JSON データを登録・編集し、設定に応じて HTTP で配信する小規模な CMS です。React Router 8（フレームワークモード）と Node.js 内蔵の SQLite で動き、外部サービスには依存しません。

- 仕様: `instructions/cms-spec.md` と、それに対する変更書 `instructions/cms-spec-change-1.md`
- 設計と仕様の解釈: [docs/design.md](docs/design.md)
- 開発の記録: [reports/worklog.md](reports/worklog.md)、[reports/improvements/](reports/improvements/)、最終報告（[第 1 期](reports/final-report.md)、[仕様変更 1](reports/final-report-change-1.md)）

## 起動

Node.js 22.22 以上が必要です。

```sh
npm ci
npm run build
npm start          # http://localhost:3000
```

| 環境変数 | 既定値 | 内容 |
| --- | --- | --- |
| `PORT` | `3000` | 待ち受けるポート |
| `DATA_DIR` | `./data` | データの保存先。無ければ作成し、固定ユーザーを登録する |

初期ユーザーは `admin` / `admin1234`、`editor` / `editor1234`、`viewer` / `viewer1234` です。
データを初期状態に戻すには、停止してから `DATA_DIR` を削除します。

### 使い方

1. ログインし、「新規作成」から名前・slug・本文（JSON）を登録します。
2. 編集画面の「公開」を押すと、保存済みの内容が `GET /api/public/{slug}` で取得できるようになります。その後に本文を保存しても、もう一度「公開」を押すまで配信内容は変わりません（一覧と編集画面に「公開中・未公開の変更あり」と出ます）。
3. 出力形式・エンベロープ・slug の変更は、公開し直さなくても配信に反映されます。
4. editor が変更できるのは、自分が担当者のエントリだけです。担当者は作成した人で、admin が編集画面で変えられます。
5. 「変更履歴」で変更前後の値を確認し、過去の内容や削除したエントリを復元できます。

公開エンドポイントは `ETag` を返します。次の要求の `If-None-Match` に付けると、変わっていなければ本文なしの 304 が返ります。

```sh
curl -i http://localhost:3000/api/public/site-config
curl -i -H 'If-None-Match: "…前回の ETag…"' http://localhost:3000/api/public/site-config
```

### 旧版のデータの移行

公開版と担当者が無い旧版（コミット `3b3cf53` まで）の `DATA_DIR` は、そのまま指定して起動すれば自動で移行します。公開中だったエントリは公開中のままで、応答の本文も変わりません。担当者はすべて `admin` になります。移行後のデータは旧版では開けないため、停止してから `DATA_DIR` を複製しておくことを勧めます。

旧版でデータを作り、新版で開いて確かめる手順です。

```sh
# 1. 旧版を別のディレクトリに取り出して起動する
git worktree add ../cms-v1 3b3cf53
(cd ../cms-v1 && npm ci && npm run build)
(cd ../cms-v1 && PORT=3001 DATA_DIR=/tmp/cms-data npm start)
#    http://localhost:3001 でエントリを作り、「公開する」を ON にする（例: slug は site-config）
curl -s http://localhost:3001/api/public/site-config > /tmp/before.json
#    Ctrl+C で停止する

# 2. 同じデータで新版を起動する
npm ci && npm run build
PORT=3001 DATA_DIR=/tmp/cms-data npm start
curl -s http://localhost:3001/api/public/site-config | cmp - /tmp/before.json && echo 同じ

# 3. 片付ける
git worktree remove --force ../cms-v1
```

画面での操作の代わりに、`node scripts/legacy-data.mjs ../cms-v1 <出力先>` でもデータを作れます（公開・非公開・削除・復元・slug の変更を含む）。その結果を `fixtures/v1` に保存してあり、ユニットテストと E2E が毎回、移行と応答の一致を確かめます。

## 開発

```sh
npm run dev        # 開発サーバー（http://localhost:5173）
npm run format     # 整形と import の整理
```

### 検証

| コマンド | 内容 | 目安 |
| --- | --- | --- |
| `npm run check` | 型・Lint・層の依存・ユニットテストを並列実行。コミット前に必ず通す | 約 8 秒 |
| `npm run test` | ユニットテストだけ | 約 5 秒 |
| `npm run verify:spec` | `spec/` の Quint モデルの不変条件を検査 | 約 40 秒 |
| `npm run test:e2e` | Playwright。強制終了後の復旧、旧データの移行、500 件・履歴 5000 件での性能も含む。要ビルド | 約 30 秒 |
| `npm run test:explore` | 3 ロールの探索テスト（Bombadil）。要ビルド。時間は `EXPLORE_TIME=180s` のように変えられる | 約 65 秒 |
| `npm run verify:all` | 上記すべてとビルド | 約 100 秒 |

- 事前に `npx playwright install chromium` でブラウザを入れておきます。E2E は `CHROME_PATH`、探索テストは `HEADLESS_SHELL_PATH` で実行ファイルを指定することもできます。
- 使用するポート: E2E は 3100〜3103 と 9998、探索テストは 3111〜3113 と 9997、`legacy-data.mjs` は 3121。
- E2E と探索テストは、実行中のブラウザとサーバーのエラーを `scripts/error-sink.mjs` に集めます。1 件でもあれば失敗します。外部には送りません。集計だけを見るには `node scripts/error-report.mjs <errors.jsonl> [run_id]` を実行します。
- 探索テストの記録は `bombadil-runs/` に残ります。`npx bombadil browser inspect <ファイル>` で操作を追えます。

### 構成と層のルール

依存は下から上への一方向です。`.dependency-cruiser.cjs` が `npm run check` で検査します。

| 層 | 内容 | ルール |
| --- | --- | --- |
| `app/core` | 検証・認可・ユーザールール・公開状態と ETag・履歴の適用・出力整形（純粋関数） | `core-is-pure`: 他の層にもライブラリにも依存しない |
| `app/storage` | SQLite の読み書き、スキーマと移行 | `storage-only-uses-core` |
| `app/services` | ユースケース。1 操作 = 1 トランザクション | `services-do-not-know-http-or-ui` |
| `app/web` | Cookie・フォーム・エラーと HTTP の変換 | `web-does-not-know-ui-or-storage` |
| `app/components` | 表示部品 | `components-are-presentational`: core だけを使う |
| `app/routes` | 画面と loader / action | `routes-go-through-services`: storage を直接触らない |

循環依存と、解決できない import も禁止しています。
