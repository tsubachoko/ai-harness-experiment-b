import {
  createEntry,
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

test("公開後に編集しても、もう一度公開するまで配信内容は変わらない（F-PUB-1〜3、F-ENTRY-6）", async ({
  as,
}) => {
  const page = await as("editor");
  const slug = unique("split-");
  await page.goto(await createEntry(page, { slug, body: '"v1"' }));
  const served = async () => (await page.request.get(publicUrl(slug))).text();
  await expectState(page, "unpublished");
  await expect(page.getByTestId("entry-unpublish")).toBeDisabled();
  await page.getByTestId("entry-publish").click();
  await expectSuccess(page, "公開しました（version 1）");
  await expectState(page, "published");
  expect(await served()).toBe('"v1"');

  await page.getByTestId("entry-body").fill('"v2"');
  // 保存していない入力は公開されない。それを画面で伝える
  await expect(page.getByText("保存していない入力があります")).toBeVisible();
  await page.getByTestId("entry-publish").click();
  await expectSuccess(page, "公開しました（version 1）");
  expect(await served()).toBe('"v1"');
  await expect(page.getByTestId("entry-body")).toHaveValue('"v2"');

  await page.getByTestId("entry-save").click();
  await expectSuccess(page, "保存しました（version 2）");
  await expect(page.getByText("保存していない入力があります")).toHaveCount(0);
  await expectState(page, "stale");
  expect(await served()).toBe('"v1"');
  await page.reload();
  await expectState(page, "stale");
  await page.goto("/entries");
  await expect(entryRow(page, slug)).toHaveAttribute("data-state", "stale");
  await expect(entryRow(page, slug)).toContainText("未公開の変更あり");

  await entryRow(page, slug).getByRole("link").click();
  await page.getByTestId("entry-publish").click();
  await expectSuccess(page, "公開しました（version 2）");
  await expectState(page, "published");
  expect(await served()).toBe('"v2"');
  await page.getByTestId("entry-unpublish").click();
  await expectSuccess(page, "非公開にしました");
  await expectState(page, "unpublished");
  expect((await page.request.get(publicUrl(slug))).status()).toBe(404);

  await page.getByTestId("entry-history").click();
  await expect(page.getByTestId("history-row").locator(".badge")).toHaveText([
    ...["非公開", "公開", "更新", "公開", "公開", "作成"],
  ]);
  await expect(page.getByTestId("history-row").nth(1)).toContainText("version 2");
});

test("他者の更新を見ていない画面からは公開できない（F-PUB-4）", async ({ as }) => {
  const [admin, editor] = await Promise.all([as("admin"), as("editor")]);
  const slug = unique("unseen-");
  const path = await createEntry(editor, { slug, body: "1", published: true });
  await editor.goto(path);
  await operate(admin, path, { intent: "save", version: "1", name: "n", slug, body: "2" });
  await editor.getByTestId("entry-publish").click();
  await expectError(editor, "競合");
  expect(await (await editor.request.get(publicUrl(slug))).text()).toBe("1");
  await editor.getByText("最新の内容を読み込む").click();
  await expectState(editor, "stale");
  await expect(editor.getByTestId("entry-body")).toHaveValue("2");
  await editor.getByTestId("entry-publish").click();
  await expectSuccess(editor, "公開しました（version 2）");
  expect(await (await editor.request.get(publicUrl(slug))).text()).toBe("2");
});

test("非公開・担当者変更の後でも、他者の更新を見せずに上書きしない（F-ENTRY-3）", async ({
  as,
}) => {
  const [admin, editor] = await Promise.all([as("admin"), as("editor")]);
  const slug = unique("sneak-");
  const path = await createEntry(editor, { slug, published: true });
  await admin.goto(path);
  await operate(editor, path, { intent: "save", version: "1", name: "editor", slug, body: "2" });
  // version を照合しない操作は成功するが、画面が読んだ version は進まない
  await admin.getByTestId("entry-unpublish").click();
  await expectSuccess(admin, "非公開にしました");
  await admin.getByTestId("entry-owner").selectOption("admin");
  await expectSuccess(admin, "担当者を admin に変更しました");
  await expect(admin.getByTestId("entry-version")).toHaveText("1");
  await admin.getByTestId("entry-save").click();
  await expectError(admin, "競合");
  await admin.reload();
  await expect(admin.getByTestId("entry-name")).toHaveValue("editor");
});

test("削除と復元: 削除で配信をやめ、復元は公開しない（F-PUB-5、F-PUB-6）", async ({ as }) => {
  const page = await as("editor");
  const slug = unique("revive-");
  const path = await createEntry(page, { slug, body: "1", published: true });
  await operate(page, path, { intent: "delete" });
  expect((await page.request.get(publicUrl(slug))).status()).toBe(404);
  await page.goto(`/history?target=${slug}`);
  await expect(page.getByTestId("history-row").locator(".badge")).toHaveText([
    ...["削除", "公開", "作成"],
  ]);
  await page.getByTestId("history-restore").first().click();
  await expectSuccess(page, "非公開の状態で戻し");
  expect((await page.request.get(publicUrl(slug))).status()).toBe(404);
  await page.goto(path);
  await expectState(page, "unpublished");
});

test("変わっていなければ 304、変われば 200 を返す（F-API-1〜4）", async ({ as, anonymous }) => {
  const [page, client] = await Promise.all([as("editor"), anonymous()]);
  const slug = unique("etag-");
  const path = await createEntry(page, { slug, body: "[1]", published: true });
  const get = async (etag?: string) => {
    const response = await client.request.get(publicUrl(slug), {
      headers: etag ? { "If-None-Match": etag } : {},
    });
    return {
      status: response.status(),
      etag: response.headers().etag ?? "",
      body: await response.text(),
    };
  };
  const first = await get();
  expect(first).toMatchObject({ status: 200, body: "[\n  1\n]" });
  expect(first.etag).toMatch(/^"[^"]+"$/);
  const seen = [first.etag];
  /** 直前の操作で配信内容が変わり、古い ETag はどれも使えなくなったことを確かめる。 */
  const expectChanged = async () => {
    for (const old of seen) expect((await get(old)).status).toBe(200);
    const current = await get();
    expect(await get(current.etag)).toEqual({ status: 304, etag: current.etag, body: "" });
    expect((await get(`"other", W/${current.etag}`)).status).toBe(304);
    seen.push(current.etag);
  };
  expect(await get(first.etag)).toEqual({ status: 304, etag: first.etag, body: "" });

  const input = { name: "n", slug };
  await operate(page, path, { intent: "save", version: "1", ...input, body: "[2]" });
  expect((await get(first.etag)).status).toBe(304);
  await operate(page, path, { intent: "publish", version: "2" });
  await expectChanged();
  await operate(page, path, { intent: "settings", version: "2", outputFormat: "minified" });
  await expectChanged();
  await operate(page, path, { intent: "settings", version: "3", outputEnvelope: "true" });
  await expectChanged();
  await operate(page, path, { intent: "unpublish" });
  const missing = await client.request.get(publicUrl(unique("missing-")));
  for (const etag of [...seen, "*", undefined])
    expect(await get(etag)).toEqual({ status: 404, etag: "", body: await missing.text() });
  await operate(page, path, { intent: "publish", version: "4" });
  await expectChanged();
});
