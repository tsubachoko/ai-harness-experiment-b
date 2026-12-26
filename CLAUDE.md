# 開発の手引き

仕様は `instructions/cms-spec.md`、進め方は `instructions/run-procedure.md`（どちらも変更しない）。設計と仕様の解釈は `docs/design.md`。

- コミット前に `npm run check`（型・Lint・層・ユニットを並列実行、約 8 秒）。画面を変えたら `npm run build && npm run test:e2e`（約 30 秒）。
- 業務ルールは `app/core` に純粋関数で書き、`app/services` で「操作者の確認・認可・検証・変更・履歴」を 1 トランザクションにまとめる。画面から `app/storage` を触らない。
- フォームは `ReadyFieldset` で囲む（hydration 前の入力は失われる）。HTML の `required` や `maxLength` は使わず、サーバーの検証結果を `message-error` に出す。
- 検証を足したら、防ぎたい誤りを作業用の複製に入れ、失敗することを確かめる。通っただけでは、働いているか分からない。
- 保存形式を変えるときは `app/storage/migrations.server.ts` に移行を足す（既存の移行は変えない）。整合は `app/services/inspect.ts` で検査する。
- E2E が時々だけ失敗したら、再実行で済ませず `--repeat-each` と遅延の注入で決定的に再現させる。不具合の徴候であることが多い。
