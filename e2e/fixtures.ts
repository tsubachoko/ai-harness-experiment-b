import { type BrowserContext, test as base, expect, type Page } from "@playwright/test";

export { expect };
export const PASSWORDS = { admin: "admin1234", editor: "editor1234", viewer: "viewer1234" };
export type RoleName = keyof typeof PASSWORDS;

let counter = 0;
/** 並列に走る他のテストと重ならない名前を作る。 */
export const unique = (prefix: string) =>
  `${prefix}${process.pid.toString(36)}${(counter++).toString(36)}`.replace(/[^a-z0-9_-]/g, "");

export type EntryInput = {
  name?: string;
  slug: string;
  description?: string;
  body?: string;
  outputFormat?: string;
  outputEnvelope?: string;
};

type Fixtures = {
  /** 指定したユーザーでログイン済みの、独立したブラウザコンテキストを開く。 */
  as: (user: RoleName | { username: string; password: string }) => Promise<Page>;
  /** 未ログインのページを開く。 */
  anonymous: () => Promise<Page>;
};

export const test = base.extend<Fixtures & { problems: string[] }>({
  problems: async ({ browserName: _ }, use) => {
    const problems: string[] = [];
    await use(problems);
    expect(problems, "コンソールエラー・未処理例外").toEqual([]);
  },
  anonymous: async ({ browser, problems }, use, testInfo) => {
    const contexts: BrowserContext[] = [];
    await use(async () => {
      const context = await browser.newContext({
        extraHTTPHeaders: {
          "X-Run-Id": process.env.RUN_ID ?? "",
          "X-Test-Step": encodeURIComponent(testInfo.title),
        },
      });
      contexts.push(context);
      const page = await context.newPage();
      page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
      page.on("console", (message) => {
        // 4xx の応答は、拒否を確かめるテストが意図して起こす。5xx は見逃さない
        const expected = /Failed to load resource: .* status of 4\d\d/.test(message.text());
        if (message.type() === "error" && !expected) problems.push(`console: ${message.text()}`);
      });
      return page;
    });
    await Promise.all(contexts.map((context) => context.close()));
  },
  as: async ({ anonymous }, use) => {
    await use(async (user) => {
      const { username, password } =
        typeof user === "string" ? { username: user, password: PASSWORDS[user] } : user;
      const page = await anonymous();
      const response = await page.request.post("/login", {
        form: { username, password },
        maxRedirects: 0,
      });
      expect(response.status()).toBe(302);
      return page;
    });
  },
});

/** 画面を介さずに、エントリの編集画面への操作を送る。 */
export async function operate(page: Page, path: string, form: Record<string, string>) {
  const response = await page.request.post(path, { form, maxRedirects: 0 });
  expect(response.status(), JSON.stringify(form)).toBe(form.intent === "delete" ? 302 : 200);
}

/** 画面を介さずにエントリを作り、編集画面の URL を返す。 */
export async function createEntry(
  page: Page,
  { published = false, ...entry }: EntryInput & { published?: boolean },
): Promise<string> {
  const response = await page.request.post("/entries/new", {
    form: { name: entry.slug, body: "{}", description: "", ...entry },
    maxRedirects: 0,
  });
  expect(response.status()).toBe(302);
  const path = response.headers().location ?? "";
  if (published) await operate(page, path, { intent: "publish", version: "1" });
  return path;
}

/** 公開状態の表示を確かめる。 */
export const expectState = (page: Page, state: "unpublished" | "published" | "stale") =>
  expect(page.getByTestId("entry-public-state")).toHaveAttribute("data-state", state);
export const entryRow = (page: Page, slug: string) =>
  page.locator(`[data-testid="entry-row"][data-slug="${slug}"]`);

export async function createUser(admin: Page, role: RoleName) {
  const user = { username: unique("u_").replace("-", "_").padEnd(3, "0"), password: "password-1" };
  const response = await admin.request.post("/users/new", {
    form: { ...user, role },
    maxRedirects: 0,
  });
  expect(response.status()).toBe(302);
  return user;
}

/** 操作が拒否され、理由が表示されることを確かめる。 */
export async function expectError(page: Page, message: RegExp | string) {
  await expect(page.getByTestId("message-error")).toContainText(message);
  await expect(page.getByTestId("message-success")).toHaveCount(0);
}
export async function expectSuccess(page: Page, message: RegExp | string) {
  await expect(page.getByTestId("message-success")).toContainText(message);
  await expect(page.getByTestId("message-error")).toHaveCount(0);
}
/** エラー収集の自己診断で、わざと起こす例外。 */
export const SELF_TEST_ERROR = "error-sink-self-test";
export const publicUrl = (slug: string) => `/api/public/${slug}`;
