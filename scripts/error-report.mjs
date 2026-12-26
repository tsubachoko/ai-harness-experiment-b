// errors.jsonl を集計する。run_id に該当するエラーが 1 件でもあれば終了コード 1。
// 使い方: node scripts/error-report.mjs <errors.jsonl> [run_id]
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/**
 * @param {string} file
 * @param {string} [runId] 省略するとすべての実行
 */
export function readEvents(file, runId) {
  if (!existsSync(file)) return { errors: [], transactions: 0 };
  const records = readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter(({ payload }) => !runId || payload.tags?.run_id === runId || !payload.tags?.run_id);
  const errors = records
    .filter((record) => record.type === "event")
    .map(({ source, payload }) => {
      const exception = payload.exception?.values?.at(-1);
      return {
        run_id: payload.tags?.run_id ?? "",
        test_step: payload.tags?.test_step ?? "",
        source,
        level: payload.level ?? "error",
        error_type: exception?.type ?? "message",
        message: exception?.value ?? payload.message ?? payload.logentry?.message ?? "",
        trace_id: payload.contexts?.trace?.trace_id ?? "",
        at: new Date(payload.timestamp * 1000).toISOString(),
      };
    });
  return { errors, transactions: records.length - errors.length };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [, , file = "test-results/errors.jsonl", runId] = process.argv;
  const { errors, transactions } = readEvents(file, runId);
  console.log(`エラー ${errors.length} 件（正常に記録したトランザクション ${transactions} 件）`);
  for (const error of errors) console.log(JSON.stringify(error));
  process.exit(errors.length === 0 ? 0 : 1);
}
