import type { Page } from "@playwright/test";
import {
  createEntry,
  createUser,
  expect,
  expectError,
  expectState,
  expectSuccess,
  test,
  unique,
} from "./fixtures";

async function login(page: Page, username: string, password: string) {
  await page.getByTestId("login-username").fill(username);
  await page.getByTestId("login-password").fill(password);
  await page.getByTestId("login-submit").click();
}

test("未ログインはログイン画面へ誘導し、ログイン後に元の画面へ戻す（F-AUTH-1、F-AUTH-2）", async ({
  anonymous,
}) => {
  const page = await anonymous();
  for (const path of ["/", "/entries", "/entries/new", "/entries/1", "/users", "/nowhere"]) {
    await page.goto(path);
    await expect(page.getByTestId("login-submit")).toBeVisible();
  }
  await page.goto("/history?type=entry");
  await login(page, "viewer", "viewer1234");
  await expect(page).toHaveURL("/history?type=entry");
  expect((await page.request.get("/healthz")).status()).toBe(200);
});

test("ログイン後の移動先に外部サイトを指定できない", async ({ anonymous }) => {
  const page = await anonymous();
  for (const target of ["https://example.com/", "//example.com/", "/\\example.com/"]) {
    await page.goto(`/login?redirectTo=${encodeURIComponent(target)}`);
    await login(page, "viewer", "viewer1234");
    await expect(page).toHaveURL("/entries");
    await page.context().clearCookies();
  }
});

test("誤ったパスワードは理由を表示してログインさせない（F-AUTH-2）", async ({ anonymous }) => {
  const page = await anonymous();
  await page.goto("/login");
  await login(page, "admin", "wrong-password");
  await expectError(page, "ユーザー名またはパスワードが正しくありません");
  await page.goto("/entries");
  await expect(page.getByTestId("login-submit")).toBeVisible();
});

test("ログアウトすると未ログイン扱いになり、「戻る」でも画面を見せない（F-AUTH-4）", async ({
  as,
}) => {
  const page = await as("editor");
  await page.goto("/entries");
  await page.getByTestId("nav-history").click();
  const cookies = await page.context().cookies();
  await page.getByTestId("logout").click();
  await expectSuccess(page, "ログアウトしました");
  await page.goBack();
  await expect(page.getByTestId("login-submit")).toBeVisible();
  // 保存しておいた Cookie を戻しても使えない
  await page.context().addCookies(cookies);
  await page.goto("/entries");
  await expect(page.getByTestId("login-submit")).toBeVisible();
});

test("ログイン中に無効化されると、次の操作が拒否されログインもできない（F-AUTH-3、F-AUTH-6）", async ({
  as,
}) => {
  const admin = await as("admin");
  const user = await createUser(admin, "editor");
  const page = await as(user);
  const slug = unique("deact-");
  await page.goto(await createEntry(page, { slug }));

  await admin.goto("/users");
  await admin.locator(`[data-username="${user.username}"]`).click();
  await admin.getByTestId("user-active").uncheck();
  await admin.getByTestId("user-save").click();
  await expectSuccess(admin, "保存しました");

  await page.getByTestId("entry-name").fill("無効化後の変更");
  await page.getByTestId("entry-save").click();
  await expectError(page, "セッションが無効になりました");
  await login(page, user.username, user.password);
  await expectError(page, "無効化されている");

  await admin.goto(`/entries?q=${slug}`);
  await expect(admin.getByTestId("entry-row")).toContainText(slug);
  await expect(admin.getByTestId("entry-row")).not.toContainText("無効化後の変更");
});

test("ロールごとに、できない操作を画面に出さない（F-AUTH-5、F-ENTRY-7、F-USER-4）", async ({
  as,
}) => {
  const [admin, editor, viewer] = await Promise.all([as("admin"), as("editor"), as("viewer")]);
  const slug = unique("role-");
  const path = await createEntry(editor, { slug, body: '{"見える":true}' });

  for (const [page, canEdit, canManage] of [
    [admin, true, true],
    [editor, true, false],
    [viewer, false, false],
  ] as const) {
    await page.goto("/entries");
    await expect(page.getByTestId("nav-users")).toHaveCount(canManage ? 1 : 0);
    await expect(page.getByTestId("entry-new")).toHaveCount(canEdit ? 1 : 0);
    await page.goto(path);
    await expect(page.getByTestId("entry-body")).toHaveValue('{"見える":true}');
    for (const id of [
      "entry-save",
      "entry-delete",
      "entry-publish",
      "entry-unpublish",
      "output-format",
      "output-envelope",
    ])
      await expect(page.getByTestId(id)).toHaveCount(canEdit ? 1 : 0);
    await expect(page.getByTestId("entry-owner")).toHaveCount(canManage ? 1 : 0);
    await expectState(page, "unpublished");
    if (!canEdit) await expect(page.getByTestId("entry-name")).not.toBeEditable();
    await page.getByTestId("entry-history").click();
    await expect(page.getByTestId("history-row")).toHaveCount(1);
    await expect(page.getByTestId("history-restore")).toHaveCount(canEdit ? 1 : 0);
  }
  await viewer.goto("/entries/new");
  await expectError(viewer, "権限がありません");
  for (const page of [editor, viewer])
    for (const path of ["/users", "/users/new", "/users/1"]) {
      expect((await page.goto(path))?.status()).toBe(403);
      await expectError(page, "権限がありません");
      await expect(page.getByTestId("user-list")).toHaveCount(0);
    }
});

test("画面から送られた更新リクエストを、権限のないロールで再送しても拒否する（F-AUTH-5）", async ({
  as,
  anonymous,
}) => {
  const [admin, viewer, guest] = await Promise.all([as("admin"), as("viewer"), anonymous()]);
  const captured: { label: string; url: string; body: string }[] = [];
  let label = "";
  admin.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("localhost:3100"))
      captured.push({ label, url: request.url(), body: request.postData() ?? "" });
  });

  const slug = unique("replay-");
  label = "作成";
  await admin.goto("/entries/new");
  await admin.getByTestId("entry-name").fill("元の名前");
  await admin.getByTestId("entry-slug").fill(slug);
  await admin.getByTestId("entry-body").fill("1");
  await admin.getByTestId("entry-save").click();
  await expectSuccess(admin, "作成しました");
  label = "公開";
  await admin.getByTestId("entry-publish").click();
  await expectSuccess(admin, "公開しました");
  label = "非公開";
  await admin.getByTestId("entry-unpublish").click();
  await expectSuccess(admin, "非公開にしました");
  label = "出力設定";
  await admin.getByTestId("output-format").selectOption("minified");
  await expectSuccess(admin, "反映しました");
  label = "担当者変更";
  await admin.getByTestId("entry-owner").selectOption("editor");
  await expectSuccess(admin, "担当者を editor に変更しました");
  label = "保存";
  await admin.getByTestId("entry-save").click();
  await expectSuccess(admin, "保存しました");
  const entryPath = new URL(admin.url()).pathname;
  label = "復元";
  await admin.getByTestId("entry-history").click();
  await admin.getByTestId("history-restore").first().click();
  await expectSuccess(admin, "復元し");
  label = "削除";
  await admin.goto(entryPath);
  admin.once("dialog", (dialog) => dialog.accept());
  await admin.getByTestId("entry-delete").click();
  await expectSuccess(admin, "削除しました");
  label = "ユーザー作成";
  const user = await createUser(admin, "viewer");
  await admin.goto("/users/new");
  await admin.getByTestId("user-username").fill(`${user.username}b`);
  await admin.getByTestId("user-password").fill("password-1");
  await admin.getByTestId("user-save").click();
  await expectSuccess(admin, "作成しました");
  label = "ユーザー更新";
  await admin.locator(`[data-username="${user.username}"]`).click();
  await admin.getByTestId("user-role").selectOption("editor");
  await admin.getByTestId("user-save").click();
  await expectSuccess(admin, "保存しました");
  expect(captured.map((c) => c.label)).toEqual([
    "作成",
    "公開",
    "非公開",
    "出力設定",
    "担当者変更",
    "保存",
    "復元",
    "削除",
    "ユーザー作成",
    "ユーザー更新",
  ]);

  const historyCount = async () => {
    await admin.goto("/history?actor=viewer");
    return admin.getByTestId("history-row").count();
  };
  for (const { label, url, body } of captured) {
    const options = {
      data: body,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      maxRedirects: 0,
    };
    const denied = await viewer.request.post(url, options);
    expect(denied.status(), label).toBe(403);
    expect(await denied.text(), label).toContain("権限がありません");
    // React Router の .data 応答は、リダイレクトを 202 の本文で表す
    const unauthenticated = await guest.request.post(url, options);
    expect(unauthenticated.status(), label).toBe(202);
    expect(await unauthenticated.text(), label).toContain("/login");
    const direct = await guest.request.post(url.replace(/\.data(\?.*)?$/, ""), options);
    expect(direct.status(), label).toBe(302);
  }
  expect(await historyCount()).toBe(0);
});
