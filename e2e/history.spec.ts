import {
  createEntry,
  createUser,
  expect,
  expectError,
  expectState,
  expectSuccess,
  publicUrl,
  test,
  unique,
} from "./fixtures";

test("操作が新しい順に並び、変更前後の値を確認できる（F-HIST-1〜3）", async ({ as }) => {
  const [editor, viewer] = await Promise.all([as("editor"), as("viewer")]);
  const slug = unique("hist-");
  await editor.goto(await createEntry(editor, { slug, name: "変更前" }));
  await editor.getByTestId("entry-name").fill("変更後");
  await editor.getByTestId("entry-save").click();
  await expectSuccess(editor, "保存しました");

  await viewer.goto(new URL(editor.url()).pathname);
  await viewer.getByTestId("entry-history").click();
  const rows = viewer.getByTestId("history-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText("作成");
  const latest = rows.first();
  for (const text of ["更新", "エントリ", slug, "editor"]) await expect(latest).toContainText(text);
  await latest.locator("summary").click();
  await expect(latest.getByRole("row", { name: /名前/ })).toContainText("変更前");
  await expect(latest.getByRole("row", { name: /名前/ })).toContainText("変更後");
});

test("種別・識別子・操作者で絞り込める（F-HIST-2）", async ({ as }) => {
  const admin = await as("admin");
  const actor = await createUser(admin, "editor");
  const editor = await as(actor);
  const slug = unique("filter-");
  await createEntry(editor, { slug });
  await editor.goto("/entries");
  await editor.getByTestId("nav-history").click();
  const rows = editor.getByTestId("history-row");
  await editor.getByTestId("history-target").fill(slug.toUpperCase());
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText(slug);
  await editor.getByTestId("history-target").fill(actor.username);
  await editor.getByTestId("history-type").selectOption("entry");
  await expect(rows).toHaveCount(0);
  await editor.getByTestId("history-type").selectOption("user");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("作成");
  await editor.getByTestId("history-type").selectOption("");
  await editor.getByTestId("history-target").fill("");
  await editor.getByTestId("history-actor").selectOption(actor.username);
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText(slug);
});

test("過去の内容に復元すると、新しい version として残る（F-HIST-4）", async ({ as }) => {
  const page = await as("editor");
  const slug = unique("restore-");
  const path = await createEntry(page, { slug, name: "最初", body: "1", published: true });
  await page.goto(path);
  await page.getByTestId("entry-name").fill("次");
  await page.getByTestId("entry-body").fill("2");
  await page.getByTestId("entry-save").click();
  await expectSuccess(page, "version 2");
  await page.getByTestId("entry-history").click();
  await page.getByTestId("history-row").last().getByTestId("history-restore").click();
  await expectSuccess(page, "version 1 の内容に復元し、version 3 として保存");
  await expect(page.getByTestId("history-row")).toHaveCount(4);
  await expect(page.getByTestId("history-row").first()).toContainText("復元");
  await page.goto(path);
  await expect(page.getByTestId("entry-name")).toHaveValue("最初");
  await expect(page.getByTestId("entry-version")).toHaveText("3");
  // 公開状態は変えない。公開中の version 1 と本文が同じでも、version が進んだので stale（F-PUB-6）
  await expectState(page, "stale");
});

test("削除済みを全体の履歴から復元でき、slug が再利用されていれば拒否する（F-HIST-4）", async ({
  as,
}) => {
  const page = await as("editor");
  const slug = unique("gone-");
  const path = await createEntry(page, { slug, name: "消した内容", published: true });
  await page.request.post(path, { form: { intent: "delete" } });
  const other = await createEntry(page, { slug, name: "後から来た" });
  await page.goto(`/history?target=${slug}`);
  const deletion = page.getByTestId("history-row").filter({ hasText: "削除" }).first();
  await deletion.getByTestId("history-restore").click();
  await expectError(page, "使用しているため復元できません");

  await page.request.post(other, { form: { intent: "delete" } });
  await page.goto(`/history?target=${slug}`);
  await page
    .getByTestId("history-row")
    .filter({ hasText: "作成" })
    .last()
    .getByTestId("history-restore")
    .click();
  await expectSuccess(page, "非公開の状態で戻し");
  await page.goto(path);
  await expect(page.getByTestId("entry-name")).toHaveValue("消した内容");
  await expect(page.getByTestId("entry-version")).toHaveText("2");
  expect((await page.request.get(publicUrl(slug))).status()).toBe(404);
});

test("ユーザーの操作も記録し、パスワードの値は残さない（6.1）", async ({ as }) => {
  const page = await as("admin");
  const user = await createUser(page, "viewer");
  await page.goto("/users");
  await page.locator(`[data-username="${user.username}"]`).click();
  await page.getByTestId("user-role").selectOption("editor");
  await page.getByTestId("user-active").uncheck();
  await page.getByTestId("user-password").fill("never-shown-1");
  await page.getByTestId("user-save").click();
  await expectSuccess(page, "保存しました");
  await page.goto(`/history?type=user&target=${user.username}`);
  const rows = page.getByTestId("history-row");
  await expect(rows).toHaveCount(4);
  await expect(rows.locator(".badge")).toHaveText([
    "パスワード変更",
    "無効化",
    "ロール変更",
    "作成",
  ]);
  await expect(page.getByTestId("history-restore")).toHaveCount(0);
  expect(await page.content()).not.toContain("never-shown-1");
});

test("長い本文は一覧では途中まで、詳細画面では全文を表示する（F-HIST-1）", async ({ as }) => {
  const page = await as("viewer");
  const editor = await as("editor");
  const slug = unique("long-");
  await createEntry(editor, { slug, body: `"${"a".repeat(5000)}終わり"` });
  await page.goto(`/history?target=${slug}`);
  await page.locator("summary").click();
  await expect(page.getByTestId("history-row")).not.toContainText("終わり");
  await page.getByRole("link", { name: "全文を表示" }).click();
  await expect(page.getByRole("row", { name: /本文/ })).toContainText("終わり");
});
