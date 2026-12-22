# 開発の手引き

仕様は `instructions/cms-spec.md`、進め方は `instructions/run-procedure.md`（どちらも変更しない）。設計と仕様の解釈は `docs/design.md`。

- コミット前に `npm run check`（型・Lint・層・ユニットを並列実行、約 5 秒）。画面を変えたら `npm run build && npm run test:e2e`（約 20 秒）。
- 業務ルールは `app/core` に純粋関数で書き、`app/services` で「操作者の確認・認可・検証・変更・履歴」を 1 トランザクションにまとめる。画面から `app/storage` を触らない。
- フォームは `ReadyFieldset` で囲む（hydration 前の入力は失われる）。HTML の `required` や `maxLength` は使わず、サーバーの検証結果を `message-error` に出す。
- E2E が時々だけ失敗したら、再実行で済ませず `--repeat-each` と遅延の注入で決定的に再現させる。不具合の徴候であることが多い。
