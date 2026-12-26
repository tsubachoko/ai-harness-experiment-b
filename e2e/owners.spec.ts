import type { Page } from "@playwright/test";
import {
  createEntry,
  createUser,
  entryRow,
  expect,
  expectError,
  expectState,
  expectSuccess,
  operate,
  publicUrl,
  test,
  unique,
} from "./fixtures";

const EDIT_CONTROLS = [
  ...["entry-save", "entry-delete", "entry-publish", "entry-unpublish"],
  ...["output-format", "output-envelope", "entry-owner"],
];

test("他人の担当のエントリは閲覧だけでき、理由が分かる（F-OWN-1、F-OWN-2）", async ({ as }) => {
  const [admin, editor] = await Promise.all([as("admin"), as("editor")]);
  const slug = unique("others-");
  const path = await createEntry(admin, { slug, body: '"見える"', published: true });
  await editor.goto("/entries");
  await expect(entryRow(editor, slug)).toHaveAttribute("data-owner", "admin");
  await editor.goto(path);
  await expect(editor.getByTestId("entry-body")).toHaveValue('"見える"');
  await expect(editor.getByTestId("entry-body")).not.toBeEditable();
  await expect(editor.getByTestId("entry-readonly-reason")).toContainText("担当者は admin です");
  await expectState(editor, "published");
  for (const id of EDIT_CONTROLS) await expect(editor.getByTestId(id)).toHaveCount(0);
  await editor.getByTestId("entry-history").click();
  await expect(editor.getByTestId("history-row")).toHaveCount(2);
  await expect(editor.getByTestId("history-restore")).toHaveCount(0);
});

test("担当者の画面から送られたリクエストを、担当でない editor が再送しても拒否する（F-OWN-2、F-OWN-3）", async ({
  as,
}) => {
  const admin = await as("admin");
  const [owner, other] = await Promise.all(
    [1, 2].map(async () => as(await createUser(admin, "editor"))),
  );
  if (!owner || !other) throw new Error("ログインできません");
  const slug = unique("direct-");
  const path = await createEntry(owner, { slug, body: "1" });
  const captured: { url: string; body: string }[] = [];
  const capture = (page: Page) =>
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().includes("localhost:3100"))
        captured.push({ url: request.url(), body: request.postData() ?? "" });
    });
  capture(owner);
  await owner.goto(path);
  await owner.getByTestId("entry-save").click();
  await expectSuccess(owner, "保存しました");
  await owner.getByTestId("entry-publish").click();
  await expectSuccess(owner, "公開しました");
  await owner.getByTestId("output-format").selectOption("minified");
  await expectSuccess(owner, "反映しました");
  await owner.getByTestId("entry-history").click();
  await owner.getByTestId("history-restore").last().click();
  await expectSuccess(owner, "復元し");
  expect(captured).toHaveLength(4);
  const target = captured[0]?.url ?? "";
  captured.push(
    ...["unpublish", "delete", "owner"].map((intent) => ({
      url: target,
      body: `intent=${intent}&owner=admin`,
    })),
  );
  for (const { url, body } of captured) {
    const denied = await other.request.post(url, {
      data: body,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      maxRedirects: 0,
    });
    expect(denied.status(), body).toBe(403);
    expect(await denied.text(), body).toContain("権限がありません");
  }
  // 担当者本人でも、担当者は変更できない
  const byOwner = await owner.request.post(path, { form: { intent: "owner", owner: "admin" } });
  expect(byOwner.status()).toBe(403);
  await admin.goto(`/history?target=${slug}`);
  await expect(admin.getByTestId("history-row")).toHaveCount(5);
  expect((await other.request.get(publicUrl(slug))).status()).toBe(200);
});

test("admin が担当者を変えると直ちに権限が移り、履歴に残る（F-OWN-3、F-OWN-4）", async ({ as }) => {
  const [admin, editor] = await Promise.all([as("admin"), as("editor")]);
  const successor = await createUser(admin, "editor");
  const viewerUser = await createUser(admin, "viewer");
  const next = await as(successor);
  const slug = unique("handover-");
  const path = await createEntry(editor, { slug });
  await Promise.all([admin.goto(path), editor.goto(path)]);
  const select = admin.getByTestId("entry-owner");
  await expect(select).toHaveValue("editor");
  await expect(select.locator("option", { hasText: viewerUser.username })).toHaveCount(0);
  await select.selectOption(successor.username);
  await expectSuccess(admin, `担当者を ${successor.username} に変更しました`);
  await expect(admin.getByTestId("entry-version")).toHaveText("1");
  // 続けて admin が保存しても、担当者は変わらない
  await admin.getByTestId("entry-save").click();
  await expectSuccess(admin, "version 2");
  await admin.reload();
  await expect(select).toHaveValue(successor.username);

  // 開いたままだった元の担当者の画面からは変更できず、入力は残る
  await editor.getByTestId("entry-name").fill("元の担当者");
  await editor.getByTestId("entry-save").click();
  await expectError(editor, `担当者は ${successor.username} です`);
  await expect(editor.getByTestId("entry-name")).toHaveValue("元の担当者");
  await editor.getByTestId("entry-publish").click();
  await expectError(editor, "権限がありません");

  await next.goto(path);
  await next.getByTestId("entry-publish").click();
  await expectSuccess(next, "公開しました");
  await next.goto("/entries");
  await next.getByTestId("entry-mine").check();
  await expect(next.getByTestId("entry-row")).toHaveCount(1);
  await expect(entryRow(next, slug)).toHaveAttribute("data-owner", successor.username);
  await next.goto(`${path}/history`);
  const change = next.getByTestId("history-row").filter({ hasText: "担当者変更" });
  await expect(change).toContainText(`editor → ${successor.username}`);

  const rejected = await admin.request.post(path, {
    form: { intent: "owner", owner: viewerUser.username },
  });
  expect(rejected.status()).toBe(400);
  expect(await rejected.text()).toContain("有効な editor または admin");
});

test("担当者が無効化されても担当のまま残り、admin が付け替えられる（F-OWN-5）", async ({ as }) => {
  const admin = await as("admin");
  const user = await createUser(admin, "editor");
  const slug = unique("orphan-");
  const path = await createEntry(await as(user), { slug });
  await admin.goto("/users");
  await admin.locator(`[data-username="${user.username}"]`).click();
  await admin.getByTestId("user-active").uncheck();
  await admin.getByTestId("user-save").click();
  await expectSuccess(admin, "保存しました");

  await admin.goto(path);
  const select = admin.getByTestId("entry-owner");
  await expect(select).toHaveValue(user.username);
  await admin.getByTestId("entry-publish").click();
  await expectSuccess(admin, "公開しました");
  await expect(select).toHaveValue(user.username);
  await select.selectOption("editor");
  await expectSuccess(admin, "担当者を editor に変更しました");
  // 編集できない元の担当者は、選択肢から消える
  await expect(select.locator("option", { hasText: user.username })).toHaveCount(0);
  const editor = await as("editor");
  await operate(editor, path, { intent: "unpublish" });
});

test("削除済みは、削除時点の担当者か admin だけが復元でき、復元した人が担当者になる（F-OWN-7）", async ({
  as,
}) => {
  const [admin, editor] = await Promise.all([as("admin"), as("editor")]);
  const user = await createUser(admin, "editor");
  const owner = await as(user);
  const slug = unique("heir-");
  const path = await createEntry(editor, { slug });
  await operate(admin, path, { intent: "owner", owner: user.username });
  await operate(admin, path, { intent: "delete" });

  // 作成者でも、削除された時点の担当者でなければ復元できない
  await editor.goto(`/history?target=${slug}`);
  await expect(editor.getByTestId("history-row")).toHaveCount(3);
  await expect(editor.getByTestId("history-restore")).toHaveCount(0);
  await owner.goto(`/history?target=${slug}`);
  await owner.getByTestId("history-restore").first().click();
  await expectSuccess(owner, `担当者を ${user.username} にしました`);
  await operate(owner, path, { intent: "delete" });
  await admin.goto(`/history?target=${slug}`);
  await admin.getByTestId("history-restore").first().click();
  await expectSuccess(admin, "担当者を admin にしました");
  await owner.goto(path);
  await expect(owner.getByTestId("entry-readonly-reason")).toContainText("担当者は admin です");
});
