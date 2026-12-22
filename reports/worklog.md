# 作業ログ

## 1 [setup] 作業開始・方針決定

- 日時: 2026-12-22T15:30:19Z
- 実施内容: instructions/ の 3 文書を読み、作業ブランチ `claude/json-cms` を作成（開始時は detached HEAD）。依存を導入し、Biome / tsconfig / dependency-cruiser の設定を置いた。
- 要件 ID: F-AUTH-1〜6 / F-ENTRY-1〜7 / F-LIST-1〜5 / F-USER-1〜5 / F-HIST-1〜6 / N-1〜6（計 35 件）と外部契約 2.1〜2.5。
- 実装順序: core（検証・認可・履歴・出力）→ storage/services → 認証 → エントリ → 履歴・復元 → ユーザー管理 → 非機能（N-1〜3 の計測、N-6）→ 探索テスト。
- 判断と根拠: React Router 8.5.5（開始時点の最新安定版）。永続化は Node 内蔵の `node:sqlite`（トランザクションと WAL で N-1 を満たせ、ネイティブビルドも外部取得も不要）。解釈の判断は [docs/design.md](../docs/design.md) にまとめる。
- 検出した問題: `npm audit` が quint → tar の脆弱性（high）を報告。開発時のみの依存で、信頼できないアーカイブを展開しないため受容する。
- 次にやること: Quint で状態遷移を確認し、設計を固める。

## 2 [design] Quint モデルによる設計の確認

- 日時: 2026-12-22T15:32:23Z
- 実施内容: `spec/` に entries / users / sessions を書き、不変条件を確認した（F-HIST-6、F-USER-2、F-USER-3、F-AUTH-4、F-AUTH-6、F-ENTRY-3、F-ENTRY-5）。誤りを入れた変異モデル 4 つのうち 3 つを検出。
- 判断と根拠: 検出されなかった 1 つは「最後の admin の検査」を外したもの。自己変更の禁止と操作者の再確認があれば論理的に冗長と分かり、操作者の再確認をトランザクション内で行う設計にした（[docs/design.md](../docs/design.md)）。
- 検出した問題: entries の検査に 1 分かかる → improvements/001。
- 次にやること: core 層。

## 3 [improve] 変更: 形式検証の並列化

- 日時: 2026-12-22T15:32:23Z
- 実施内容: 1000 サンプルを 250 × 4 に分けて並列化。64 秒 → 25 秒。[improvements/001](improvements/001-parallel-spec-check.md)
- 次にやること: core 層とユニットテスト。

## 4 [implement] core・storage・services・画面の一括実装

- 日時: 2026-12-22T15:44:16Z
- 実施内容: 検証・認可・履歴・出力整形（core）、SQLite（storage）、1 操作 1 トランザクションのユースケース（services）、全画面（F-AUTH / F-ENTRY / F-LIST / F-USER / F-HIST）を実装。ユニット 144 件（境界値、ロール × 操作の全組み合わせ、F-HIST-6 のプロパティテスト）を追加。
- 判断と根拠: 編集画面は保存後に loader を読み直さない。読み直すと、他者の更新を見せないまま version だけが進み、競合検出をすり抜けるため。
- 検出した問題: dependency-cruiser が `exports` のみの ESM パッケージを解決できず 27 件の誤検出。`exportsFields` を指定して解消（設定の誤りなので改善記録にはしない）。
- 次にやること: E2E と実行時エラー収集。
