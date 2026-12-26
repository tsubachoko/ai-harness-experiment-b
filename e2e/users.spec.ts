import { createUser, expect, expectError, expectSuccess, test, unique } from "./fixtures";

test("作成したユーザーでログインでき、一覧に必要な項目だけを表示する（F-USER-1、F-USER-5）", async ({
  as,
}) => {
  const page = await as("admin");
  const username = unique("new_").replace("-", "_");
  await page.goto("/entries");
  await page.getByTestId("nav-users").click();
  await page.getByTestId("user-new").click();
  await page.getByTestId("user-username").fill(username);
  await page.getByTestId("user-password").fill("s3cret-pass");
  await page.getByTestId("user-role").selectOption("editor");
  await expect(page.getByTestId("user-active")).toBeChecked();
  await page.getByTestId("user-save").click();
  await expectSuccess(page, "作成しました");
  const row = page.locator(`[data-testid="user-row"][data-username="${username}"]`);
  await expect(row).toContainText("editor");
  await expect(row).toContainText("有効");
  await expect(row).toContainText(/\d{4}-\d\d-\d\d/);
  expect(await page.content()).not.toContain("s3cret-pass");
  await as({ username, password: "s3cret-pass" });
});

test("制約違反と重複は理由を示して保存しない（F-USER-1、N-4）", async ({ as }) => {
  const page = await as("admin");
  await page.goto("/users/new");
  await page.getByTestId("user-username").fill("Bad-Name");
  await page.getByTestId("user-password").fill("short");
  await page.getByTestId("user-save").click();
  await expectError(page, "ユーザー名は半角");
  await expectError(page, "8〜72 文字");
  await page.getByTestId("user-username").fill("admin");
  await page.getByTestId("user-password").fill("password");
  await page.getByTestId("user-save").click();
  await expectError(page, "既に使用されています");
});

test("ロール・パスワード・有効/無効を変更できる（F-USER-1）", async ({ as, anonymous }) => {
  const page = await as("admin");
  const user = await createUser(page, "viewer");
  await page.goto("/users");
  await page.locator(`[data-username="${user.username}"]`).click();
  await expect(page.getByTestId("user-username")).not.toBeEditable();
  await page.getByTestId("user-role").selectOption("editor");
  await page.getByTestId("user-password").fill("changed-pass");
  await page.getByTestId("user-save").click();
  await expectSuccess(page, "パスワードも変更");
  await expect(page.getByTestId("user-password")).toHaveValue("");
  const other = await as({ ...user, password: "changed-pass" });
  await other.goto("/entries");
  await expect(other.getByTestId("entry-new")).toBeVisible();
  await page.getByTestId("user-active").uncheck();
  await page.getByTestId("user-save").click();
  await expectSuccess(page, "保存しました");
  const guest = await anonymous();
  const denied = await guest.request.post("/login", {
    form: { username: user.username, password: "changed-pass" },
  });
  expect(await denied.text()).toContain("無効化されている");
  await page.getByTestId("user-active").check();
  await page.getByTestId("user-save").click();
  await expectSuccess(page, "保存しました");
  await as({ ...user, password: "changed-pass" });
});

test("自分自身と最後の admin のロール変更・無効化は、理由を示して拒否する（F-USER-2、F-USER-3）", async ({
  as,
}) => {
  const page = await as("admin");
  await page.goto("/users");
  await page.locator('[data-username="admin"]').click();
  await page.getByTestId("user-role").selectOption("viewer");
  await page.getByTestId("user-active").uncheck();
  await page.getByTestId("user-save").click();
  await expectError(page, "自分自身のロールは変更できません");
  await expectError(page, "自分自身を無効化することはできません");
  await page.goto("/users");
  const row = page.locator('[data-username="admin"]');
  await expect(row).toContainText("有効");
  await expect(row.locator("td").first()).toHaveText("admin");
});

test("2 人の admin が互いを同時に無効化しても、片方だけが成功する（F-USER-2）", async ({ as }) => {
  const admin = await as("admin");
  const [a, b] = [await createUser(admin, "admin"), await createUser(admin, "admin")];
  const [pageA, pageB] = await Promise.all([as(a), as(b)]);
  await Promise.all([pageA.goto("/users"), pageB.goto("/users")]);
  await pageA.locator(`[data-username="${b.username}"]`).click();
  await pageB.locator(`[data-username="${a.username}"]`).click();
  await pageA.getByTestId("user-active").uncheck();
  await pageB.getByTestId("user-active").uncheck();
  await Promise.all([
    pageA.getByTestId("user-save").click(),
    pageB.getByTestId("user-save").click(),
  ]);
  await admin.goto("/users");
  const states = async () => {
    await admin.reload();
    const inactive = await Promise.all(
      [a, b].map((u) => admin.locator(`[data-username="${u.username}"]`).textContent()),
    );
    return inactive.filter((text) => text?.includes("無効")).length;
  };
  await expect.poll(states).toBe(1);
});

test("他の admin が先に変更したユーザーは、古い画面から保存できない", async ({ as }) => {
  const admin = await as("admin");
  const second = await as(await createUser(admin, "admin"));
  const target = await createUser(admin, "viewer");
  for (const page of [admin, second]) {
    await page.goto("/users");
    await page.locator(`[data-username="${target.username}"]`).click();
  }
  await admin.getByTestId("user-role").selectOption("editor");
  await admin.getByTestId("user-save").click();
  await expectSuccess(admin, "保存しました");
  await second.getByTestId("user-password").fill("changed-pass");
  await second.getByTestId("user-save").click();
  await expectError(second, "競合");
});
