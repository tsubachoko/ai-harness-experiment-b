import { setTimeout } from "node:timers/promises";
import { readEvents } from "../scripts/error-report.mjs";

import { SELF_TEST_ERROR } from "./fixtures";

/** テストの合否とは別に、実行中に収集したエラーが 0 件であることを確かめる。 */
export default async function teardown() {
  await setTimeout(500);
  const all = readEvents(process.env.E2E_ERRORS ?? "", process.env.RUN_ID);
  const { transactions } = all;
  if (transactions === 0) throw new Error("エラー収集が動いていません（トランザクションが 0 件）");
  const errors = all.errors.filter((e) => e.message !== SELF_TEST_ERROR);
  if (errors.length > 0)
    throw new Error(`実行時エラー ${errors.length} 件:\n${JSON.stringify(errors, null, 2)}`);
  console.log(`\n実行時エラー 0 件（トランザクション ${transactions} 件を収集）`);
}
