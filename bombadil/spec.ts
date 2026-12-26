// 探索テストの仕様。操作は Bombadil がランダムに選び、ここに書いた性質が常に成り立つかを調べる。
//
// 既定の性質のうち noHttpErrorCodes は使わない。削除済みエントリへ「戻る」と 404 になるのは
// 仕様どおりの動作だから。サーバーの不具合（5xx）は、エラー収集（errors.jsonl）で検出する。
import { always, eventually, next, now } from "@antithesishq/bombadil";
import { isAction } from "@antithesishq/bombadil/actions";
import {
  type ActionTemplate,
  actions,
  extract,
  registerCustomAction,
  weighted,
} from "@antithesishq/bombadil/browser";
import {
  clicks,
  inputs,
  lastAction,
  navigation,
  waitOnce,
} from "@antithesishq/bombadil/browser/defaults/actions";

export {
  noConsoleErrors,
  noUncaughtExceptions,
  noUnhandledPromiseRejections,
} from "@antithesishq/bombadil/browser/defaults/properties";

const ERROR = '[data-testid="message-error"]';
const SUCCESS = '[data-testid="message-success"]';

const page = extract(({ document }) => {
  const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";
  const count = (testId: string) => document.querySelectorAll(`[data-testid="${testId}"]`).length;
  const sink = document.querySelector('meta[name="error-sink"]')?.getAttribute("content");
  return {
    role: sink ? (String(JSON.parse(sink).runId).split("-").pop() ?? "") : "",
    path: document.location?.pathname ?? "",
    // URL は画面より先に変わるため、一覧が表示されているかは要素の有無で判断する
    entryList: count("entry-list"),
    focused: document.activeElement?.getAttribute("data-testid") ?? "",
    editable: !(document.activeElement as HTMLInputElement | null)?.readOnly,
    loginForm: count("login-submit"),
    error: text(ERROR),
    success: text(SUCCESS),
    results: count("message-error") + count("message-success"),
    disabledButtons: document.querySelectorAll("button:disabled").length,
    links: document.querySelectorAll("a[href]").length,
    editControls: ["entry-new", "entry-save", "entry-delete", "entry-publish", "history-restore"]
      .map(count)
      .reduce((a, b) => a + b, 0),
    navUsers: count("nav-users"),
    version: text('[data-testid="entry-version"]'),
    listCount: text(".count"),
    slugs: [...document.querySelectorAll('[data-testid="entry-row"]')].map(
      (row) => row.getAttribute("data-slug") ?? "",
    ),
  };
});

const clicked = (testId: string) => {
  const action = lastAction.current;
  return action !== null && isAction(action, "Click") && action.Click.fingerprint.testId === testId;
};

// ---- 性質 ----

/** エラー表示の後、10 秒以内に操作できる状態へ戻る。 */
export const recoversFromErrors = always(
  now(() => page.current.error !== "").implies(
    eventually(
      () =>
        page.current.disabledButtons === 0 &&
        (page.current.links > 0 || page.current.loginForm > 0),
    ).within(10, "seconds"),
  ),
);

/** 仕様 1 章: viewer に編集操作とユーザー管理を出さない。 */
export const viewerCannotEdit = always(
  () => page.current.role !== "viewer" || page.current.editControls + page.current.navUsers === 0,
);

/** 仕様 1 章: ユーザー管理への導線は admin だけに出す。 */
export const onlyAdminManagesUsers = always(
  () => page.current.role === "admin" || page.current.navUsers === 0,
);

/** F-AUTH-4 */
export const logoutLeadsToLogin = always(
  now(() => clicked("logout")).implies(
    eventually(() => page.current.loginForm === 1).within(10, "seconds"),
  ),
);

/** N-5: 保存すると必ず結果を示す。 */
export const saveShowsResult = always(
  now(() => clicked("entry-save") || clicked("user-save")).implies(
    eventually(() => page.current.results > 0).within(10, "seconds"),
  ),
);

/** 成功と失敗を同時に示さない。 */
export const oneResultAtATime = always(() => page.current.results <= 1);

/** 保存の成功表示にある version と、画面の version が一致する。 */
export const versionMatchesMessage = always(() => {
  const announced = /（(?:.*、)?version (\d+)）/.exec(page.current.success);
  return !announced || !page.current.version || announced[1] === page.current.version;
});

/** F-LIST-1、4.1: 一覧の件数表示が行数と一致し、slug は形式どおりで重複しない。 */
export const listIsConsistent = always(() => {
  const { entryList, slugs, listCount } = page.current;
  if (entryList === 0) return true;
  const shown = /(\d+) 件(?:を表示)?$/.exec(listCount.trim())?.[1];
  return (
    Number(shown) === slugs.length &&
    new Set(slugs).size === slugs.length &&
    slugs.every((slug) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && slug.length <= 64)
  );
});

/** 上限を超える名前で保存しても成功しない（入力の拒否）。 */
const longName = extract(
  ({ document }) =>
    [
      ...(
        (document.querySelector('[data-testid="entry-name"]') as HTMLInputElement | null)?.value ??
        ""
      ).trim(),
    ].length > 100,
);
export const longNamesAreRejected = always(
  now(() => clicked("entry-save") && longName.current).implies(
    next(() => !/保存しました|作成しました/.test(page.current.success)),
  ),
);

// ---- 操作 ----

/** ログアウトしたら同じロールで入り直す（この先を探索するための通行手形）。 */
const logIn = registerCustomAction("logIn", async (document, _window, username: string) => {
  const field = (id: string) =>
    document.querySelector<HTMLInputElement>(`[data-testid="login-${id}"]`);
  const name = field("username");
  const password = field("password");
  if (!name || !password) return;
  name.value = username;
  password.value = `${username}1234`;
  name.form?.requestSubmit();
});
const reLogin = actions(() =>
  page.current.loginForm === 1 && page.current.role ? [logIn(page.current.role)] : [],
);

/** 検証を通る値も生成する。既定の乱数の文字列だけでは、保存の成功にほとんど到達しない。 */
const VALID: Record<string, ActionTemplate> = {
  "entry-slug": { TypeText: { text: { Regexp: "[a-z0-9]{1,4}(-[a-z0-9]{1,3}){0,2}" } } },
  "entry-body": {
    TypeText: { text: { Regexp: '\\[(-?[1-9][0-9]{0,20}|"[a-z あ-ん]{0,9}"|null)\\]' } },
  },
  "entry-name": { TypeText: { text: { Text: [1, 120] } } },
  "entry-search": { TypeText: { text: { Regexp: "[a-zA-Z0-9-]{1,3}" } } },
  "user-username": { TypeText: { text: { Regexp: "[a-z0-9_]{2,8}" } } },
  "user-password": { TypeText: { text: { Regexp: "[a-zA-Z0-9]{6,12}" } } },
};
/** 既存ユーザーのパスワードは変えない。自分のものを変えると、二度とログインできず探索が止まる。 */
const mayType = () =>
  page.current.editable &&
  !(page.current.focused === "user-password" && page.current.path !== "/users/new");
const typing = weighted([
  [
    3,
    actions(() => {
      const template = VALID[page.current.focused];
      return template ? [template] : [];
    }),
  ],
  [1, inputs],
]).when(mayType);

export const explore = weighted([
  [6, clicks],
  [6, typing],
  [2, reLogin],
  [1, navigation],
  [1, waitOnce],
]);
