import { describe, expect, test } from "vitest";
import {
  LIMITS,
  parseVersion,
  validateEntry,
  validateNewUser,
  validateSettings,
  validateUserEdit,
} from "./validation";

const valid = { name: "名前", slug: "a", description: "", body: "{}" };
const invalidFields = (result: ReturnType<typeof validateEntry | typeof validateNewUser>) =>
  result.ok ? [] : result.problems.map((p) => p.field);

describe("validateEntry", () => {
  test.each<[string, Partial<typeof valid>, string[]]>([
    ["name 1 文字", { name: "a" }, []],
    ["name 100 文字", { name: "あ".repeat(100) }, []],
    ["name 絵文字 100 文字", { name: "😀".repeat(100) }, []],
    ["name 101 文字", { name: "あ".repeat(101) }, ["name"]],
    ["name 空", { name: "" }, ["name"]],
    ["name 空白のみ", { name: " \t　" }, ["name"]],
    ["slug 1 文字", { slug: "0" }, []],
    ["slug 64 文字", { slug: "a".repeat(64) }, []],
    ["slug 65 文字", { slug: "a".repeat(65) }, ["slug"]],
    ["slug 空", { slug: "" }, ["slug"]],
    ["slug ハイフン区切り", { slug: "a-1-b" }, []],
    ["slug 先頭ハイフン", { slug: "-a" }, ["slug"]],
    ["slug 末尾ハイフン", { slug: "a-" }, ["slug"]],
    ["slug 連続ハイフン", { slug: "a--b" }, ["slug"]],
    ["slug 大文字", { slug: "A" }, ["slug"]],
    ["slug 下線", { slug: "a_b" }, ["slug"]],
    ["slug 末尾改行", { slug: "a\n" }, ["slug"]],
    ["description 500 文字", { description: "x".repeat(500) }, []],
    ["description 改行は CRLF でも 1 文字", { description: "\r\n".repeat(500) }, []],
    ["description 501 文字", { description: "x".repeat(501) }, ["description"]],
    ["body 空", { body: "" }, ["body"]],
    ["body 空白のみ", { body: " \n" }, ["body"]],
    ["body プリミティブ", { body: "0" }, []],
    ["body 不正な JSON", { body: "{a:1}" }, ["body"]],
    ["body 上限ちょうど", { body: `"${"a".repeat(LIMITS.bodyBytes - 2)}"` }, []],
    ["body 上限 + 1", { body: `"${"a".repeat(LIMITS.bodyBytes - 1)}"` }, ["body"]],
    ["body はバイト数で数える", { body: `"${"あ".repeat(LIMITS.bodyBytes / 2)}"` }, ["body"]],
  ])("%s", (_, override, expected) => {
    expect(invalidFields(validateEntry({ ...valid, ...override }))).toEqual(expected);
  });

  test("すべての違反をまとめて返す", () => {
    expect(invalidFields(validateEntry({ published: "yes", outputFormat: "xml" }))).toEqual([
      "name",
      "slug",
      "body",
      "published",
      "outputFormat",
    ]);
  });

  test("既定値と、前後の空白・改行の正規化", () => {
    const result = validateEntry({ ...valid, name: " n ", body: "[\r\n1]" });
    expect(result).toEqual({
      ok: true,
      value: {
        name: "n",
        slug: "a",
        description: "",
        body: "[\n1]",
        published: false,
        outputFormat: "pretty",
        outputEnvelope: false,
      },
    });
  });
});

test("validateSettings は送られなかった項目を保つ", () => {
  const current = { published: true, outputFormat: "minified", outputEnvelope: true } as const;
  expect(validateSettings({ outputEnvelope: "false" }, current)).toEqual({
    ok: true,
    value: { ...current, outputEnvelope: false },
  });
});

test.each([
  ["1", true],
  ["120", true],
  [undefined, false],
  ["", false],
  ["0", false],
  ["-1", false],
  ["1.5", false],
  ["1e3", false],
])("parseVersion(%s) → %s", (raw, ok) => {
  expect(parseVersion(raw).ok).toBe(ok);
});

describe("ユーザー", () => {
  const user = { username: "abc", password: "12345678", role: "viewer" };
  test.each<[string, Record<string, string>, string[]]>([
    ["username 3 文字", { username: "a_1" }, []],
    ["username 2 文字", { username: "ab" }, ["username"]],
    ["username 32 文字", { username: "a".repeat(32) }, []],
    ["username 33 文字", { username: "a".repeat(33) }, ["username"]],
    ["username 大文字", { username: "Abc" }, ["username"]],
    ["username ハイフン", { username: "a-b" }, ["username"]],
    ["username 空", { username: "" }, ["username"]],
    ["password 7 文字", { password: "1234567" }, ["password"]],
    ["password 8 文字", { password: "12345678" }, []],
    ["password 72 文字", { password: "x".repeat(72) }, []],
    ["password 73 文字", { password: "x".repeat(73) }, ["password"]],
    ["password 空", { password: "" }, ["password"]],
    ["role 不正", { role: "owner" }, ["role"]],
    ["active 不正", { active: "1" }, ["active"]],
  ])("%s", (_, override, expected) => {
    expect(invalidFields(validateNewUser({ ...user, ...override }))).toEqual(expected);
  });

  test("active の初期値は true", () => {
    expect(validateNewUser(user)).toMatchObject({ ok: true, value: { active: true } });
  });

  test("編集では空のパスワードは変更なし、短いパスワードは拒否", () => {
    const current = { role: "editor", active: false } as const;
    expect(validateUserEdit({ password: "" }, current)).toEqual({
      ok: true,
      value: { ...current, password: null },
    });
    expect(validateUserEdit({ password: "short" }, current).ok).toBe(false);
  });
});
