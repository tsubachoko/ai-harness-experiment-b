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

test("作成すると、一覧と編集画面に反映される（F-ENTRY-1、F-LIST-1）", async ({ as }) => {
  const page = await as("editor");
  const slug = unique("new-");
  await page.goto("/entries");
  await page.getByTestId("entry-new").click();
  await page.getByTestId("entry-name").fill("新しいエントリ");
  await page.getByTestId("entry-slug").fill(slug);
  await page.getByTestId("entry-description").fill("説明\n2 行目");
  await page.getByTestId("entry-body").fill('{"a":[1,2]}');
  await page.getByTestId("output-format").selectOption("minified");
  await expect(page.getByTestId("entry-publish")).toHaveCount(0);
  await page.getByTestId("entry-save").click();
  await expectSuccess(page, "作成しました");
  await expect(page.getByTestId("entry-version")).toHaveText("1");
  await expect(page.getByTestId("entry-description")).toHaveValue("説明\n2 行目");
  await expectState(page, "unpublished");
  expect((await page.request.get(publicUrl(slug))).status()).toBe(404);
  await page.getByTestId("entry-publish").click();
  await expectSuccess(page, "公開しました");
  expect(await (await page.request.get(publicUrl(slug))).text()).toBe('{"a":[1,2]}');

  await page.getByTestId("nav-entries").click();
  const row = entryRow(page, slug);
  await expect(row).toContainText("新しいエントリ");
  await expect(row).toContainText(slug);
  await expect(row).toContainText("公開中");
  await expect(row).toHaveAttribute("data-state", "published");
  await expect(row).toHaveAttribute("data-owner", "editor");
  await expect(row.getByRole("cell", { name: "editor" })).toHaveCount(2);
  await expect(row).toContainText(/\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/);
});

test("制約違反は、項目と理由をすべて示し、入力を残したまま保存しない（F-ENTRY-1、N-4）", async ({
  as,
}) => {
  const page = await as("editor");
  const taken = unique("taken-");
  await createEntry(page, { slug: taken });
  await page.goto("/entries/new");
  await page.getByTestId("entry-save").click();
  await expectError(page, "名前は必須");
  await expectError(page, "slug は必須");
  await expectError(page, "本文は必須");

  await page.getByTestId("entry-name").fill("あ".repeat(101));
  await page.getByTestId("entry-slug").fill("Bad Slug");
  await page.getByTestId("entry-description").fill("x".repeat(501));
  await page.getByTestId("entry-body").fill('{"a": }');
  await page.getByTestId("entry-save").click();
  await expectError(page, "名前は 100 文字以内");
  await expectError(page, "slug は半角");
  await expectError(page, "説明は 500 文字以内");
  await expectError(page, "正しい JSON ではありません");
  await expect(page.getByTestId("entry-slug")).toHaveValue("Bad Slug");
  await expect(page.getByTestId("entry-slug")).toHaveAttribute("aria-invalid", "true");

  await page.getByTestId("entry-name").fill("ok");
  await page.getByTestId("entry-slug").fill(taken);
  await page.getByTestId("entry-description").fill("");
  await page.getByTestId("entry-body").fill("1");
  await page.getByTestId("entry-save").click();
  await expectError(page, `slug「${taken}」は別のエントリ`);
  await expect(page).toHaveURL("/entries/new");
});

test("1 MB ちょうどの本文は保存でき、超えると理由を示す（F-ENTRY-1）", async ({ as }) => {
  const page = await as("editor");
  const slug = unique("big-");
  await page.goto("/entries/new");
  await page.getByTestId("entry-name").fill("大きい");
  await page.getByTestId("entry-slug").fill(slug);
  const save = page.getByTestId("entry-save");
  for (const size of [1_000_001, 6_000_000]) {
    await page.getByTestId("entry-body").fill(`"${"a".repeat(size - 2)}"`);
    await save.click();
    await expectError(page, "1 MB（1,000,000 バイト）以下");
    await expect(save).toBeEnabled();
  }
  await page.getByTestId("entry-body").fill(`"${"a".repeat(999_998)}"`);
  await save.click();
  await expectSuccess(page, "作成しました");
});

test("全属性を編集でき、保存のたびに version が増える（F-ENTRY-2）", async ({ as }) => {
  const page = await as("editor");
  const slug = unique("edit-");
  const renamed = `${slug}-2`;
  await page.goto(await createEntry(page, { slug, published: true }));
  await page.getByTestId("entry-name").fill("改名");
  await page.getByTestId("entry-slug").fill(renamed);
  await page.getByTestId("entry-description").fill("新しい説明");
  await page.getByTestId("entry-body").fill("[3]");
  await page.getByTestId("entry-save").click();
  await expectSuccess(page, "version 2");
  // 続けて保存しても、自分の保存とは競合しない
  await page.getByTestId("entry-body").fill("[4]");
  await page.getByTestId("entry-save").click();
  await expectSuccess(page, "version 3");
  // slug は直ちに変わり、本文は公開するまで変わらない
  expect((await page.request.get(publicUrl(slug))).status()).toBe(404);
  expect(await (await page.request.get(publicUrl(renamed))).json()).toEqual({});
  await page.getByTestId("entry-publish").click();
  await expectSuccess(page, "公開しました（version 3）");
  expect(await (await page.request.get(publicUrl(renamed))).json()).toEqual([4]);
  await page.reload();
  await expect(page.getByTestId("entry-name")).toHaveValue("改名");
  await expect(page.getByTestId("entry-description")).toHaveValue("新しい説明");
  await expect(page.getByTestId("entry-version")).toHaveText("3");
});

test("他者が先に更新していたら、保存・設定変更・公開を競合として拒否する（F-ENTRY-3、F-PUB-4）", async ({
  as,
}) => {
  const [first, second] = await Promise.all([as("admin"), as("editor")]);
  const slug = unique("conflict-");
  const path = await createEntry(second, { slug });
  await Promise.all([first.goto(path), second.goto(path)]);
  await first.getByTestId("entry-name").fill("先の変更");
  await first.getByTestId("entry-save").click();
  await expectSuccess(first, "保存しました");

  await second.getByTestId("entry-name").fill("後の変更");
  // 何度保存しても上書きできない
  for (let i = 0; i < 2; i++) {
    await second.getByTestId("entry-save").click();
    await expectError(second, "競合");
    await expect(second.getByTestId("entry-save")).toBeEnabled();
  }
  await second.getByTestId("output-format").selectOption("minified");
  await expectError(second, "競合");
  await expect(second.getByTestId("output-format")).toHaveValue("pretty");
  await second.getByTestId("entry-publish").click();
  await expectError(second, "公開しませんでした");
  await expectState(second, "unpublished");
  await expect(second.getByTestId("entry-name")).toHaveValue("後の変更");
  expect((await second.request.get(publicUrl(slug))).status()).toBe(404);

  await second.getByText("最新の内容を読み込む").click();
  await expect(second.getByTestId("entry-name")).toHaveValue("先の変更");
  await second.getByTestId("entry-name").fill("取り込んだ変更");
  await second.getByTestId("entry-save").click();
  await expectSuccess(second, "version 3");
});

test("削除は確認を挟み、公開もやめるが、slug は再利用できる（F-ENTRY-4、F-ENTRY-5）", async ({
  as,
}) => {
  const page = await as("editor");
  const slug = unique("del-");
  await page.goto(await createEntry(page, { slug, published: true }));
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByTestId("entry-delete").click();
  expect((await page.request.get(publicUrl(slug))).status()).toBe(200);

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByTestId("entry-delete").click();
  await expectSuccess(page, "削除しました");
  await expect(page.locator(`[data-slug="${slug}"]`)).toHaveCount(0);
  expect((await page.request.get(publicUrl(slug))).status()).toBe(404);
  await page.goto(`/history?target=${slug}`);
  await expect(page.getByTestId("history-row").first()).toContainText("削除");
  await createEntry(page, { slug });
});

test("形式・エンベロープの変更は、保存も公開もせずに直ちに反映される（F-ENTRY-6、2.1）", async ({
  as,
}) => {
  const page = await as("editor");
  const slug = unique("pub-");
  const body = '{ "b": 1.0, "a": [ 12345678901234567890, {} ] }';
  await page.goto(await createEntry(page, { slug, body }));
  expect((await page.request.get(publicUrl(slug))).status()).toBe(404);

  const fetchText = async () => {
    const response = await page.request.get(publicUrl(slug));
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("application/json");
    return response.text();
  };
  await page.getByTestId("entry-publish").click();
  await expectSuccess(page, "version 1");
  expect(await fetchText()).toBe(
    '{\n  "b": 1.0,\n  "a": [\n    12345678901234567890,\n    {}\n  ]\n}',
  );
  await page.getByTestId("output-format").selectOption("minified");
  await expectSuccess(page, "version 2");
  expect(await fetchText()).toBe('{"b":1.0,"a":[12345678901234567890,{}]}');
  await page.getByTestId("output-envelope").check();
  await expectSuccess(page, "version 3");
  const enveloped = await fetchText();
  expect(enveloped).toMatch(
    new RegExp(`^\\{"slug":"${slug}","version":1,"updatedAt":"[^"]+Z","data":\\{"b":1\\.0,`),
  );
  await page.getByTestId("output-format").selectOption("pretty");
  await expectSuccess(page, "version 4");
  // エンベロープの version は公開版のもの
  expect(await fetchText()).toContain('\n  "version": 1,\n');
  await page.getByTestId("entry-unpublish").click();
  await expectSuccess(page, "非公開");
  expect((await page.request.get(publicUrl(slug))).status()).toBe(404);
});

test("設定を続けて素早く変え、すぐ保存しても、自分自身と競合せず最後の状態になる", async ({
  as,
}) => {
  const page = await as("editor");
  const slug = unique("fast-");
  await page.goto(await createEntry(page, { slug, published: true }));
  await page.route("**/*.data*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    await route.continue();
  });
  await page.getByTestId("output-envelope").check();
  await page.getByTestId("output-format").selectOption("minified");
  await page.getByTestId("entry-body").fill('"最後"');
  await page.getByTestId("entry-save").click();
  await expectSuccess(page, "保存しました");
  await page.getByTestId("entry-publish").click();
  await expectSuccess(page, "公開しました");
  expect(await (await page.request.get(publicUrl(slug))).text()).toMatch(/^\{"slug".*"最後"\}$/);
});

test("名前と slug の部分一致・公開状態・担当者で絞り込み、新しい順に並べる（F-LIST-2〜4、F-OWN-6）", async ({
  as,
}) => {
  const [page, admin] = await Promise.all([as("editor"), as("admin")]);
  const key = unique("find");
  await createEntry(page, { slug: `${key}-1`, name: `Alpha ${key}`, published: true });
  await createEntry(page, { slug: `${key}-2`, name: `beta ${key}` });
  const stale = await createEntry(admin, { slug: `x-${key}`, name: "Gamma", published: true });
  await operate(admin, stale, {
    intent: "save",
    version: "1",
    name: "Gamma",
    slug: `x-${key}`,
    body: "2",
  });
  await page.goto("/entries");
  const slugs = () =>
    page.getByTestId("entry-row").evaluateAll((rows) => rows.map((r) => r.dataset.slug));

  await page.getByTestId("entry-search").fill(key.toUpperCase());
  await expect.poll(slugs).toEqual([`x-${key}`, `${key}-2`, `${key}-1`]);
  const state = page.getByTestId("entry-state-filter");
  await expect(state.locator("option")).toHaveText([
    "すべて",
    "非公開",
    "公開中",
    "未公開の変更あり",
  ]);
  await state.selectOption("published");
  await expect.poll(slugs).toEqual([`${key}-1`]);
  await state.selectOption("stale");
  await expect.poll(slugs).toEqual([`x-${key}`]);
  await page.getByTestId("entry-mine").check();
  await expect.poll(slugs).toEqual([]);
  await state.selectOption("all");
  await expect.poll(slugs).toEqual([`${key}-2`, `${key}-1`]);
  await state.selectOption("unpublished");
  await expect.poll(slugs).toEqual([`${key}-2`]);
  await page.getByTestId("entry-mine").uncheck();
  await expect(page).not.toHaveURL(/mine/);
  await page.getByTestId("entry-search").fill(`ALPHA ${key}`);
  await expect.poll(slugs).toEqual([]);
  await expect(page.getByTestId("entry-list")).toContainText("一致するエントリはありません");
  await state.selectOption("all");
  await page.getByTestId("entry-search").press("Enter");
  await expect.poll(slugs).toEqual([`${key}-1`]);
  await page.reload();
  await expect(page.getByTestId("entry-search")).toHaveValue(`ALPHA ${key}`);
});

test("ナビゲーションや「戻る」で絞り込みが変わると、検索欄の表示も一致する（F-LIST-2）", async ({
  as,
}) => {
  const page = await as("editor");
  const slug = unique("sync-");
  await createEntry(page, { slug });
  await createEntry(page, { slug: unique("other-") });
  await page.goto("/entries");
  await page.getByTestId("entry-search").fill(slug);
  await page.getByTestId("entry-state-filter").selectOption("unpublished");
  await page.getByTestId("entry-mine").check();
  await expect(page).toHaveURL(new RegExp(`q=${slug}&state=unpublished&mine=1`));
  await page.getByTestId("nav-entries").click();
  await expect(page.getByTestId("entry-row").nth(1)).toBeVisible();
  await expect(page.getByTestId("entry-search")).toHaveValue("");
  await expect(page.getByTestId("entry-state-filter")).toHaveValue("all");
  await expect(page.getByTestId("entry-mine")).not.toBeChecked();
  await page.goBack();
  await expect(page.getByTestId("entry-row")).toHaveCount(1);
  await expect(page.getByTestId("entry-search")).toHaveValue(slug);
  await expect(page.getByTestId("entry-state-filter")).toHaveValue("unpublished");
  await expect(page.getByTestId("entry-mine")).toBeChecked();
});

test("サーバーに接続できないときは理由を示し、入力を残す（N-5）", async ({ as, problems }) => {
  const page = await as("editor");
  const slug = unique("offline-");
  await page.goto(await createEntry(page, { slug }));
  await page.getByTestId("entry-body").fill('"書きかけ"');
  await page.context().setOffline(true);
  await page.getByTestId("entry-save").click();
  await expectError(page, "サーバーに接続できない");
  await page.context().setOffline(false);
  await page.getByTestId("entry-save").click();
  await expectSuccess(page, "version 2");
  // 切断中の通信の失敗は、ブラウザと React Router が必ずコンソールへ出す
  const unexpected = problems.filter((p) => !/ERR_INTERNET_DISCONNECTED|Failed to fetch/.test(p));
  problems.splice(0, problems.length, ...unexpected);
});

test("スクリプトの読み込みが遅くても、表示直後の入力が失われない（N-5）", async ({ as }) => {
  const page = await as("editor");
  const slug = unique("slow-");
  const path = await createEntry(page, { slug });
  await createEntry(page, { slug: unique("other-") });
  await page.route("**/assets/entry.client*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.continue();
  });
  await page.goto(path, { waitUntil: "commit" });
  await page.getByTestId("entry-body").fill('"すぐ入力"');
  await expect(page.getByTestId("entry-publish")).toBeEnabled();
  await page.getByTestId("entry-save").click();
  await expectSuccess(page, "version 2");
  await expect(page.getByTestId("entry-body")).toHaveValue('"すぐ入力"');

  await page.goto("/entries", { waitUntil: "commit" });
  await page.getByTestId("entry-search").fill(slug);
  await expect(page.getByTestId("entry-row")).toHaveCount(1);

  await page.goto(`/history`, { waitUntil: "commit" });
  await page.getByTestId("history-target").fill(slug);
  await expect(page.getByTestId("history-row")).toHaveCount(2);
});

for (const delay of [0, 60, 300, 700])
  test(`再読み込みの直後に「戻る」を押しても、移動先が正しく表示される（遅延 ${delay} ms、N-5）`, async ({
    as,
  }) => {
    const page = await as("editor");
    const path = await createEntry(page, { slug: unique("back-") });
    await page.goto("/entries");
    await expect(page.getByTestId("entry-publish")).toHaveCount(0);
    await page.locator(`a[href="${path}"]`).first().click();
    await expect(page.getByTestId("entry-body")).toBeEnabled();
    await page.route("**/assets/entry.client*", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 400));
      await route.continue();
    });
    await page.reload({ waitUntil: "commit" });
    await page.waitForTimeout(delay);
    await page.evaluate(() => history.back());

    await expect(page.getByTestId("entry-list")).toHaveCount(1);
    await expect(page.getByTestId("entry-search")).toBeEnabled();
    await expect(page.getByTestId("entry-body")).toHaveCount(0);
    await expect(page.getByTestId("message-error")).toHaveCount(0);
    await expect(page).toHaveURL("/entries");
    await page.getByTestId("nav-history").click();
    await expect(page.getByTestId("history-list")).toBeVisible();
  });
