import { expect, test } from "./fixtures";

test("エントリと履歴が 0 件のとき、その旨を表示する（F-LIST-5）", async ({ as }) => {
  const page = await as("viewer");
  await page.goto("/entries");
  await expect(page.getByTestId("entry-list")).toContainText("エントリはまだありません");
  await expect(page.getByTestId("entry-row")).toHaveCount(0);
  await page.getByTestId("nav-history").click();
  await expect(page.getByTestId("history-list")).toContainText("変更履歴はありません");
});
