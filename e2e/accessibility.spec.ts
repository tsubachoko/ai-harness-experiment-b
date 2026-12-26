import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import {
  createEntry,
  expect,
  expectError,
  expectSuccess,
  publicUrl,
  test,
  unique,
} from "./fixtures";

async function expectAccessible(page: Page, name: string) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(
    serious.map((v) => `${v.id}: ${v.nodes[0]?.html}`),
    name,
  ).toEqual([]);
}

test("主要な画面に、重大なアクセシビリティ違反がない（N-6）", async ({ as, anonymous }) => {
  const [admin, viewer, guest] = await Promise.all([as("admin"), as("viewer"), anonymous()]);
  await guest.goto("/login");
  await expectAccessible(guest, "ログイン");
  const path = await createEntry(admin, { slug: unique("axe-"), published: "true" });
  for (const url of [
    "/entries",
    "/entries/new",
    path,
    `${path}/history`,
    "/history",
    "/history/1",
    "/users",
    "/users/new",
    "/users/1",
    "/nowhere",
  ]) {
    await admin.goto(url);
    await expectAccessible(admin, url);
  }
  await viewer.goto(path);
  await expectAccessible(viewer, "閲覧");
  await admin.goto("/entries/new");
  await admin.getByTestId("entry-save").click();
  await expectError(admin, "必須");
  await expectAccessible(admin, "エラー表示");
});

test("ログインからエントリの作成・公開・復元・削除まで、キーボードだけで操作できる（N-6）", async ({
  anonymous,
}) => {
  const page = await anonymous();
  const slug = unique("keys-");
  /** Tab で目的の要素まで進む。届かなければ失敗する。 */
  const tabTo = async (testId: string) => {
    for (let i = 0; i < 60; i++) {
      const focused = await page.evaluate(() =>
        document.activeElement?.getAttribute("data-testid"),
      );
      if (focused === testId) return;
      await page.keyboard.press("Tab");
    }
    throw new Error(`Tab で ${testId} に到達できません`);
  };
  await page.goto("/login");
  await tabTo("login-username");
  await page.keyboard.type("editor");
  await tabTo("login-password");
  await page.keyboard.type("editor1234");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/entries");
  await tabTo("entry-new");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/entries/new");
  await tabTo("entry-name");
  await page.keyboard.type("keyboard");
  await tabTo("entry-slug");
  await page.keyboard.type(slug);
  await tabTo("entry-body");
  await page.keyboard.type("[1]");
  await tabTo("entry-save");
  await page.keyboard.press("Enter");
  await expectSuccess(page, "作成しました");
  await tabTo("entry-publish");
  await page.keyboard.press("Space");
  await expectSuccess(page, "反映しました");
  expect((await page.request.get(publicUrl(slug))).status()).toBe(200);
  await tabTo("entry-history");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("history-row")).toHaveCount(2);
  await tabTo("history-restore");
  await page.keyboard.press("Enter");
  await expectSuccess(page, "復元し");
  await page.goBack();
  await tabTo("entry-delete");
  page.once("dialog", (dialog) => dialog.accept());
  await page.keyboard.press("Enter");
  await expectSuccess(page, "削除しました");
});
