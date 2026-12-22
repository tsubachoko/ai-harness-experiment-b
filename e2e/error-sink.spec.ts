import { readEvents } from "../scripts/error-report.mjs";
import { expect, SELF_TEST_ERROR, test } from "./fixtures";

test("ブラウザの例外が、実行 ID とテスト名付きで収集される（エラー収集の自己診断）", async ({
  as,
  problems,
}) => {
  const page = await as("viewer");
  await page.goto("/entries");
  // 収集を始める前の例外は SDK に届かない（その間は pageerror の監視だけが頼り）
  await page.waitForFunction(() => "__SENTRY__" in window);
  await page.addScriptTag({
    content: `setTimeout(() => { throw new Error(${JSON.stringify(SELF_TEST_ERROR)}); })`,
  });
  const collected = () =>
    readEvents(process.env.E2E_ERRORS ?? "").errors.find((e) => e.message === SELF_TEST_ERROR);
  await expect.poll(collected).toMatchObject({
    source: "browser",
    run_id: process.env.RUN_ID,
    test_step: expect.stringContaining("自己診断"),
  });
  await expect.poll(() => problems).toEqual([`pageerror: ${SELF_TEST_ERROR}`]);
  problems.length = 0;
});
