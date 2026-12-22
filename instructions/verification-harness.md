# 検証基盤の定義書

本書は、このリポジトリの開発で用いる検証手段の**開始時点の定義**である。各手段について、利用目的、適用範囲、実行タイミング、結果の活用方法を定める。開発の過程で手段を追加・変更・廃止してよいが、その判断は `run-procedure.md` の改善記録に残す。

## 1. 全体像

| 層 | 手段 | 主な検出対象 | 実行タイミング |
| --- | --- | --- | --- |
| L1 静的 | 型チェック、Lint | 型の不整合、未使用コード、規約違反 | 変更のたび（コミット前） |
| L2 構造 | アーキテクチャテスト | 層の依存方向の違反、循環依存 | 変更のたび（コミット前） |
| L3 単体 | ユニットテスト（プロパティテスト含む） | ビジネスルール、検証ロジック、履歴の整合性 | 変更のたび（コミット前） |
| L4 仕様 | 形式検証（Quint） | 仕様の状態遷移と不変条件の矛盾 | 設計時、ルール変更時 |
| L5 結合 | E2E テスト（Playwright） | 画面を通した主要機能の動作、権限制御 | 機能の完了時、最終確認時 |
| L6 実行時 | 実行時エラー検知（Sentry SDK ＋ ローカル収集） | 未処理例外、コンソールエラー、サーバーエラー | L5・L7 の実行中、常時 |
| L7 探索 | 探索的ブラウザテスト（Bombadil） | 想定外の操作列で起きる不具合、不変条件違反 | 機能の完了時、最終確認時 |

`package.json` に次のスクリプトを用意し、どの手段も 1 コマンドで実行できる状態を保つ。

| スクリプト | 内容 |
| --- | --- |
| `npm run check` | L1 + L2 + L3 をまとめて実行。すべて通らなければ非 0 で終了 |
| `npm run test` | L3 |
| `npm run test:e2e` | L5（L6 の収集を含む） |
| `npm run test:explore` | L7（L6 の収集を含む） |
| `npm run verify:spec` | L4 |
| `npm run verify:all` | 上記すべて |

## 2. 環境の前提

- Node.js 22 以上。Ubuntu 24.04。Docker は使わない。
- ブラウザ: 環境変数 `CHROME_PATH` に Chrome for Testing のパスが設定されている（Claude Code on the web）。Playwright と Bombadil はこれを使う。設定されていない場合は `npx playwright install chromium` を試み、失敗したらその旨を記録する。
- 外部ネットワークは npm レジストリと GitHub 程度しか使えない前提で、初回実行時に外部ダウンロードを伴うツール設定を避ける。
- ローカルへの HTTP 送信がプロキシに向かないよう、テスト実行時は `NO_PROXY=localhost,127.0.0.1` を設定する。

導入するツールとバージョン（2026-12-21 時点の最新安定版。これより新しいものを使ってもよい）:

| ツール | パッケージ | バージョン |
| --- | --- | --- |
| TypeScript | `typescript` | 5.x 以上（React Router が要求するもの） |
| Lint・整形 | `@biomejs/biome` | 2.6 |
| ユニットテスト | `vitest` | 5.x |
| プロパティテスト | `fast-check` | 5.x |
| アーキテクチャテスト | `dependency-cruiser` | 18.9 |
| 形式検証 | `@informalsystems/quint` | 0.35 |
| E2E | `@playwright/test` | 1.66 |
| アクセシビリティ検査 | `@axe-core/playwright` | 4.14 |
| 実行時エラー検知 | `@sentry/react`、`@sentry/node` | 11.x |
| 探索テスト | `@antithesishq/bombadil` | 0.9.0（固定） |

## 3. 各手段の定義

### 3.1 型チェック・Lint・静的解析（L1）

**目的**: 型の不整合、未使用コード、明らかな誤りを実行前に検出する。

**適用範囲**: リポジトリ内のすべての TypeScript / TSX。

**設定**
- `tsconfig.json` は `strict: true`、`noUncheckedIndexedAccess: true`、`noImplicitReturns: true`。
- Biome の推奨ルールを有効にし、`noExplicitAny` と `noNonNullAssertion` を error にする。例外は理由をコメントで添える。
- `npx tsc --noEmit` と `npx biome check .` を `npm run check` に含める。

**実行タイミング**: 変更のたび。コミット前に必ず通す。

**結果の活用**: エラーは即時修正する。ルールを緩める場合は改善記録に理由を書く。

### 3.2 アーキテクチャテスト（L2）

**目的**: 層の責務分離と依存方向を機械的に守る。後から構造が崩れるのを防ぐ。

**適用範囲**: アプリケーションのソース全体。層の分け方（ディレクトリ構成、層の数、名前）は設計時に自分で決める。決めた層の依存方向を `.dependency-cruiser.cjs` のルールとして書き、循環依存を禁止する。

**設定**: ルールの書き方の例（層名は仮。パスエイリアスを使う場合は `tsConfig` を指定すれば解決される）。

```js
module.exports = {
  forbidden: [
    { name: "core-must-not-depend-on-storage", severity: "error",
      from: { path: "^app/core" }, to: { path: "^app/storage" } },
    { name: "no-circular", severity: "error", from: {}, to: { circular: true } },
  ],
  options: { tsConfig: { fileName: "tsconfig.json" }, tsPreCompilationDeps: true,
    doNotFollow: { path: "node_modules" } },
};
```

`npx depcruise app --config .dependency-cruiser.cjs` を `npm run check` に含める。設計で決めた層とルールの対応を README に書く。

**実行タイミング**: 変更のたび。

**結果の活用**: 違反は構造の修正で解消する。ルール自体を変える場合は、なぜ元の層分けが不適切だったかを改善記録に書く。

### 3.3 ユニットテスト（L3）

**目的**: ビジネスルールと検証ロジックを、UI やストレージを介さずに高速に確認する。

**適用範囲**: ビジネスルールと検証ロジックを持つ関数すべて。最低限、次を網羅する。

| 対象 | 確認すること |
| --- | --- |
| 入力検証 | name / slug / description / body / username / password の各制約（境界値: 最小・最大・最大＋1、正規表現の境界） |
| 認可 | ロール × 操作の全組み合わせで許可・拒否が仕様どおり |
| ユーザールール | 最後の有効 admin の降格・無効化の拒否、自分自身の変更の拒否 |
| 競合検出 | version 不一致での拒否 |
| 出力整形 | pretty / minified × envelope ON / OFF の 4 通り。プリミティブな body |
| 履歴の適用 | 任意の操作列について「履歴を古い順に適用した結果 = 現在の状態」（F-HIST-6）。`fast-check` で操作列をランダム生成するプロパティテストとして書く |
| 復元 | 復元後の内容、version の増分、削除済みエントリの復元、slug 使用中の拒否 |

**設定**: Vitest。テストは対象の隣に `*.test.ts` として置く。`npm run test` で実行。

**実行タイミング**: 変更のたび。

**結果の活用**: 不具合を見つけたら、まず再現するテストを書き、次に直す。E2E や探索テストで見つけた不具合も、可能な限りユニットテストに落として回帰を防ぐ。

### 3.4 形式検証（L4: Quint）

**目的**: 実装前に、仕様の状態遷移と不変条件が矛盾なく成り立つかを確かめる。実装後は、ルール変更時に仕様レベルの影響を確認する。

**適用範囲**: 意味のある範囲に限定する。モデル化するのは次の 3 つ。

| モデル | 状態 | アクション | 不変条件 |
| --- | --- | --- | --- |
| `entries.qnt` | エントリ集合、履歴列 | create, update, delete, restore, togglePublish | (a) 履歴を適用した結果 = 現在状態、(b) 生存エントリの slug は一意、(c) 履歴は単調増加（消えない）、(d) version は操作ごとに +1 |
| `users.qnt` | ユーザー集合 | create, changeRole, setActive | (a) 有効な admin が常に 1 人以上、(b) 自分自身への変更は起きない |
| `sessions.qnt` | セッション集合、ユーザー状態 | login, logout, deactivate, act | (a) 無効ユーザーのセッションで操作が成功しない、(b) ログアウト後の操作が成功しない |

**設定**
- `spec/` ディレクトリに置く。
- 実行は `npx quint typecheck` → `npx quint test` → `npx quint run --backend=typescript --invariant=<inv> --max-steps=30 --max-samples=1000`。**`--backend=typescript` を必ず付ける**（既定の Rust 評価器は初回に GitHub から実行ファイルをダウンロードしようとし、サンドボックスでは失敗しうる）。
- `npx quint verify`（Apalache）は Java が必要なため使わない。
- `npm run verify:spec` で上記をまとめて実行。

**実行タイミング**: 実装着手前にモデルを書き、設計の矛盾を潰す。認可ルールや履歴の扱いを変えるたびに再実行する。

**結果の活用**
- 不変条件違反のトレースが出たら、仕様の読み違いか設計の誤りかを判断し、設計を直す。
- モデルは実装との一致を保証しない。モデルの不変条件は、対応するユニットテスト（3.3 の「履歴の適用」「ユーザールール」）や E2E テストに同じ条件として書き写す。`--out-itf trace.itf.json` で出したトレースを、テストの具体的な操作列として使ってよい。

### 3.5 E2E テスト（L5: Playwright）

**目的**: 実際のブラウザで、画面を通した主要機能と権限制御が仕様どおり動くことを確かめる。

**適用範囲**: 仕様書の各 F-* 要件について、正常系 1 本以上と、仕様に明記された異常系を 1 本以上。加えて以下。

- ロール別: viewer / editor / admin それぞれでログインし、できる操作・できない操作を確認する。
- 直接リクエスト: UI 操作で発生したリクエストを `page.on("request")` で採取し、権限のないロールの Cookie で再送して拒否されることを確認する。
- 競合: 2 つのブラウザコンテキストで同じエントリを編集して保存し、後からの保存が拒否されることを確認する。
- 公開エンドポイント: pretty / minified × envelope の 4 通りと、非公開・不存在の 404。
- アクセシビリティ: 各主要画面で `@axe-core/playwright` を実行し、`serious` 以上の違反をゼロにする。
- コンソール: 全テストで `page.on("console")`（error）と `page.on("pageerror")` を収集し、1 件でもあればテストを失敗させる。

**設定**
- `e2e/` ディレクトリ、`playwright.config.ts` の `webServer` でアプリを起動（`PORT=3100`、`DATA_DIR` はテスト実行ごとの一時ディレクトリ）。
- ブラウザは `launchOptions.executablePath: process.env.CHROME_PATH` を優先し、未設定なら Playwright の Chromium を使う。`--no-sandbox` が必要な環境では `args` に加える。
- 要素の特定は `data-testid` のみを使う（`page.getByTestId`）。
- `npm run test:e2e` で実行。L6 の収集（3.6）を同時に起動し、終了後にエラーイベントが 0 件であることも確認する。

**実行タイミング**: 機能の完了ごとにその機能の E2E を追加して実行。最終確認時に全件。

**結果の活用**: 失敗したテストは、可能ならユニットテストに落として原因を特定してから直す。E2E でしか見つからなかった不具合は「なぜ下位の層で見つからなかったか」を改善記録で分析する。

### 3.6 実行時エラー検知（L6: Sentry SDK ＋ ローカル収集）

**目的**: テストや探索操作の最中に発生した未処理例外・コンソールエラー・サーバーエラーを、テストの合否とは独立に、構造化された形で収集する。

**適用範囲**: ブラウザ（`@sentry/react`）とサーバー（`@sentry/node`）の両方。

**設定**
- 外部の Sentry には送らない。リポジトリ内に **ローカル収集サーバー** `scripts/error-sink.mjs` を置く。依存なしの Node スクリプトで、Sentry の envelope を `POST /api/{project}/envelope/` で受け取り、`errors.jsonl` に追記する（プロトコル: 1 行目が envelope ヘッダー、以降は item ヘッダー＋ payload。`Content-Encoding` の gzip / deflate / br を解凍。応答は `200 {"id": event_id}`。CORS ヘッダーを返す）。
- SDK の DSN をこのサーバーへ向ける: ブラウザ `http://k@localhost:9999/1`、サーバー `http://k@localhost:9999/2`。環境変数 `ERROR_SINK_URL` が未設定なら SDK を初期化しない（通常起動時は無効）。
- `tracesSampleRate: 1.0`、`browserTracingIntegration` を有効にし、`tracePropagationTargets` にアプリの origin を含める。ブラウザ側とサーバー側のイベントが同じ `trace_id` で結び付く。
- 実行ごとに一意の `run_id` を発行し、ブラウザ側は `Sentry.setTag("run_id", ...)`、サーバー側はリクエストヘッダー `X-Run-Id` から `getIsolationScope().setTag("run_id", ...)` で付与する。E2E はステップ名を `test_step` タグに入れる。
- `scripts/error-report.mjs` で `errors.jsonl` を集計する: `run_id` ごとの件数、`level`、`error_type`、`message`、`source`（browser / server）、`test_step`、`trace_id`、発生時刻。

**実行タイミング**: `npm run test:e2e` と `npm run test:explore` の実行中は常に収集する。

**結果の活用**
- イベントが 1 件でもあれば、該当する実行を失敗とみなし、`test_step` / `trace_id` / 時刻から原因の操作を特定する。
- 補助として `npx sentry local serve --json`（`npm i -D sentry`、ログイン不要）でイベントを対話的に確認してもよいが、メモリ保持のみで消えるため、記録は `errors.jsonl` を正とする。

### 3.7 探索的ブラウザテスト（L7: Bombadil）

**目的**: 人が想定しない操作列で起きる不具合と、画面上の不変条件の違反を見つける。

**適用範囲**: ログイン後の全画面。ロールごとに 1 run。

**設定**
- `npm i -D @antithesishq/bombadil@0.9.0`（バイナリ同梱、ブラウザは自動ダウンロードしない）。実行は `CHROME=$CHROME_PATH npx bombadil browser test --headless --no-sandbox --time-limit 3m --exit-on-violation --output-path bombadil/<role>.bin --cookie <session cookie> --header X-Run-Id=<run_id> http://localhost:3100 bombadil/spec.ts`。
- 書き方は学習データと食い違いやすいので、最初に `npx bombadil skill show writing-specifications` を読む。
- ログイン: 事前にスクリプトで各ロールのセッション Cookie を取得し、`--cookie` で渡す。
- `bombadil/spec.ts` は既定の性質（`noUncaughtExceptions`、`noUnhandledPromiseRejections`、必要なら `noConsoleErrors`、`noHttpErrorCodes`）を選んで export し、加えて次の不変条件を書く。
  - `message-error` が表示されたら 10 秒以内に操作可能な状態に戻る（操作不能にならない）
  - viewer の run では `entry-save` / `entry-delete` / `entry-publish` / `nav-users` が存在しない
  - ログアウト操作の後はログイン画面にいる
  - 抽出関数は null 安全に書く（例外を投げると run 全体が異常終了する）
- `--output-path` の親ディレクトリは事前に作る。`bombadil/` は `.gitignore` に入れる。
- `npm run test:explore` で、アプリ起動 → Cookie 取得 → 3 ロールの run → `bombadil trace <file> --json` で違反のある状態を抽出 → L6 の `errors.jsonl` と `run_id` で突き合わせ、までを行う。

**実行タイミング**: 機能群の完了時と最終確認時。

**結果の活用**
- 違反・エラーは、トレースの操作列（`bombadil trace --json`、`--screenshots`）から再現手順を書き起こし、E2E またはユニットテストとして固定してから直す。再現（`--reproduce`）はベストエフォートで、必ずしも再現しない。
- L6 のイベントと突き合わせて「どの操作でどのエラーが起きたか」を一覧にする。
- 既定の性質はノイズが出る（dev サーバーの HMR、favicon の 404 など）。本番ビルド（`npm run build && npm start`）に対して実行し、ノイズは性質の選択で抑える。無視した性質は理由を記録する。

## 4. 結果の活用の原則

1. **検出 → 再現 → 固定 → 修正**: 不具合を見つけたら、再現するテストを最も下位の層（できればユニット）に書き、それが失敗することを確認してから直す。
2. **層の見直し**: 上位の層（E2E、探索、実行時）でしか見つからなかった不具合は、下位の層で見つけられなかった理由を分析し、必要なら下位の層のテストやルールを足す。これは `run-procedure.md` の改善サイクルそのものである。
3. **全件実行**: 最終確認では `npm run verify:all` を実行し、結果を最終報告に書く。通らないものがあれば、通らない状態で報告する。
4. **導入できなかった手段**: 環境の制約で導入できない手段があれば、試したこと・失敗した理由・代替を改善記録に残して先へ進む。導入に固執して開発を止めない。

## 5. 導入順序の推奨

1. L1（型・Lint）と `npm run check` の骨格
2. L4（Quint）で entries と users のモデルを書き、設計を固める
3. L3（ユニット）と L2（アーキテクチャ）を実装と並行して
4. 最初の機能（ログイン）が動いた時点で L5（E2E）と L6（エラー収集）の骨格
5. エントリ機能が揃った時点で L7（Bombadil）

順序は変えてよい。変えた場合は理由を worklog に書く。
