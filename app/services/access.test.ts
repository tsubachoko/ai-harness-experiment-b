import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createApp } from "./app.server";
import { inspectData } from "./inspect";
import { createTestApp, outcome, type TestApp } from "./test-app";

let app: TestApp;
beforeEach(async () => {
  app = await createTestApp();
});
afterEach(() => app.dispose());

const entry = { name: "a", slug: "a", description: "", body: "{}" };
const bob = { username: "bob", password: "password", role: "editor" };
const everything = { targetType: null, targetId: null, target: null, actor: null };
const userId = (name: string) =>
  app.users.list(app.admin).find((u) => u.username === name)?.id ?? 0;
const setUser = (token: string, name: string, change: Record<string, string>) => {
  const user = app.users.list(app.admin).find((u) => u.username === name);
  return app.users.update(token, user?.id ?? 0, String(user?.version), change);
};

describe("認可はすべての操作で強制される", () => {
  // 期待値は、admin・担当の editor・担当でない editor・viewer の順。担当者は editor で、version は 1
  const operations: [string, (token: string | null) => unknown, string][] = [
    ["一覧", (t) => app.entries.list(t), "ok ok ok ok"],
    ["閲覧", (t) => app.entries.get(t, 1), "ok ok ok ok"],
    ["履歴", (t) => app.history.list(t, everything, 1), "ok ok ok ok"],
    ["履歴の詳細", (t) => app.history.get(t, 1), "ok ok ok ok"],
    ["作成", (t) => app.entries.create(t, {}), "validation validation validation forbidden"],
    ["作成画面", (t) => app.entries.assertCanCreate(t), "ok ok ok forbidden"],
    [
      "更新",
      (t) => app.entries.update(t, 1, "0", entry),
      "validation validation forbidden forbidden",
    ],
    [
      "設定",
      (t) => app.entries.updateSettings(t, 1, "0", {}),
      "validation validation forbidden forbidden",
    ],
    ["公開", (t) => app.entries.publish(t, 1, "1"), "ok ok forbidden forbidden"],
    ["非公開", (t) => app.entries.unpublish(t, 1), "ok ok forbidden forbidden"],
    ["復元", (t) => app.entries.restore(t, 1), "ok ok forbidden forbidden"],
    ["削除", (t) => app.entries.remove(t, 1), "ok ok forbidden forbidden"],
    [
      "無いエントリの削除",
      (t) => app.entries.remove(t, 99),
      "notFound notFound notFound forbidden",
    ],
    ["担当者の候補", (t) => app.entries.ownerCandidates(t), "ok forbidden forbidden forbidden"],
    [
      "担当者の変更",
      (t) => app.entries.assignOwner(t, 1, "admin"),
      "ok forbidden forbidden forbidden",
    ],
    ["ユーザー一覧", (t) => app.users.list(t), "ok forbidden forbidden forbidden"],
    ["ユーザー閲覧", (t) => app.users.get(t, 1), "ok forbidden forbidden forbidden"],
    ["ユーザー作成", (t) => app.users.create(t, {}), "validation forbidden forbidden forbidden"],
    ["ユーザー作成画面", (t) => app.users.assertCanCreate(t), "ok forbidden forbidden forbidden"],
    [
      "ユーザー更新",
      (t) => app.users.update(t, 1, "0", {}),
      "validation forbidden forbidden forbidden",
    ],
  ];
  test.each(operations)("%s", async (_, run, expected) => {
    app.entries.create(app.editor, entry);
    await app.users.create(app.admin, bob);
    const other = await app.auth.login("bob", "password");
    // 拒否されるはずの操作を先に試し、許可された操作で状態が変わる前に確かめる
    const actual: string[] = [];
    for (const token of [app.viewer, other, app.editor, app.admin]) {
      const latest = app.history.list(app.admin, everything, 1).items[0];
      if (latest?.operation === "delete") app.entries.restore(app.admin, latest.id);
      actual.unshift(await outcome(() => run(token)));
    }
    expect(actual).toEqual(expected.split(" "));
    expect(await outcome(() => run(null))).toBe("unauthenticated");
    expect(await outcome(() => run("でたらめ"))).toBe("unauthenticated");
    expect(inspectData(app.dir).problems).toEqual([]);
  });
});

describe("ログイン", () => {
  test("誤ったユーザー名・パスワードは拒否", async () => {
    expect(await outcome(() => app.auth.login("admin", "wrong"))).toBe("validation");
    expect(await outcome(() => app.auth.login("nobody", "admin1234"))).toBe("validation");
    expect(await outcome(() => app.auth.login("", ""))).toBe("validation");
  });
  test("ログアウトしたセッションは使えない", async () => {
    app.auth.logout(app.viewer);
    expect(app.auth.currentUser(app.viewer)).toBeNull();
    expect(await outcome(() => app.entries.list(app.viewer))).toBe("unauthenticated");
  });
  test("無効化で直ちに締め出され、再び有効にしても古いセッションは使えない", async () => {
    await setUser(app.admin, "editor", { active: "false" });
    expect(await outcome(() => app.entries.create(app.editor, entry))).toBe("unauthenticated");
    await expect(app.auth.login("editor", "editor1234")).rejects.toThrow("無効化");
    await setUser(app.admin, "editor", { active: "true" });
    expect(await outcome(() => app.entries.create(app.editor, entry))).toBe("unauthenticated");
    expect(await outcome(() => app.auth.login("editor", "editor1234"))).toBe("ok");
  });
  test("ロール変更はログイン中のセッションにも直ちに効く", async () => {
    await setUser(app.admin, "editor", { role: "viewer" });
    expect(await outcome(() => app.entries.create(app.editor, entry))).toBe("forbidden");
  });
});

describe("ユーザー管理", () => {
  test("ユーザー名の重複を拒否し、同時の作成でも 1 件だけ成功する", async () => {
    const results = await Promise.all(
      [1, 2].map(() => outcome(() => app.users.create(app.admin, bob))),
    );
    expect(results.sort()).toEqual(["ok", "validation"]);
  });

  test("最後の admin と自分自身の変更は拒否", async () => {
    expect(await outcome(() => setUser(app.admin, "admin", { active: "false" }))).toBe("rule");
    expect(await outcome(() => setUser(app.admin, "admin", { role: "viewer" }))).toBe("rule");
    expect(await outcome(() => setUser(app.admin, "admin", { password: "newpassword" }))).toBe(
      "ok",
    );
    expect(await outcome(() => app.auth.login("admin", "newpassword"))).toBe("ok");
  });

  test.each([
    { active: "false" },
    { role: "editor" },
    { active: "false", password: "newpassword" },
  ])("2 人の admin が同時に互いを %o にしても、有効な admin が残る", async (change) => {
    await setUser(app.admin, "editor", { role: "admin" });
    const results = await Promise.all([
      outcome(() => app.users.update(app.admin, userId("editor"), "2", change)),
      outcome(() => app.users.update(app.editor, userId("admin"), "1", change)),
    ]);
    expect(results.filter((r) => r === "ok")).toHaveLength(1);
  });

  test("別の管理者が先に更新していたら保存しない", async () => {
    const id = userId("viewer");
    await app.users.update(app.admin, id, "1", { role: "editor" });
    expect(
      await outcome(() => app.users.update(app.admin, id, "1", { password: "newpassword" })),
    ).toBe("conflict");
  });

  test("操作ごとに履歴を残し、パスワードの値は残さない", async () => {
    await app.users.create(app.admin, bob);
    await setUser(app.admin, "bob", { role: "viewer", active: "false", password: "secret-value" });
    await setUser(app.admin, "bob", { active: "true" });
    await setUser(app.admin, "bob", {});
    const { items } = app.history.list(app.viewer, { ...everything, target: "bob" }, 1);
    expect(items.map((i) => i.operation)).toEqual([
      "activate",
      "password",
      "deactivate",
      "role",
      "create",
    ]);
    expect(JSON.stringify(items)).not.toMatch(/secret-value|password_hash/);
    expect(items[3]?.changes).toMatchObject([{ field: "role", before: "editor", after: "viewer" }]);
  });
});

test("履歴の絞り込み（種別・識別子・操作者・エントリ）と、変更前の slug での検索", async () => {
  const a = app.entries.create(app.editor, entry);
  app.entries.update(app.admin, a.id, "1", { ...entry, slug: "renamed" });
  await app.users.create(app.admin, bob);
  const find = (filter: Partial<typeof everything> | Record<string, unknown>) =>
    app.history
      .list(app.viewer, { ...everything, ...filter }, 1)
      .items.map((i) => `${i.operation}:${i.target}`);
  expect(find({})).toEqual(["create:bob", "update:renamed", "create:a"]);
  expect(find({ targetType: "user" })).toEqual(["create:bob"]);
  expect(find({ target: "a", targetType: "entry" })).toEqual(["update:renamed", "create:a"]);
  expect(find({ target: "renamed" })).toEqual(["update:renamed"]);
  expect(find({ actor: "editor" })).toEqual(["create:a"]);
  expect(find({ targetType: "entry", targetId: a.id })).toHaveLength(2);
});

test("再起動しても、データ・セッション・変更したパスワードが残る", async () => {
  app.entries.create(app.editor, entry);
  await setUser(app.admin, "viewer", { password: "changed-pass" });
  app.close();
  const reopened = await createApp(app.dir);
  expect(reopened.entries.list(app.viewer).total).toBe(1);
  await expect(reopened.auth.login("viewer", "viewer1234")).rejects.toThrow();
  await reopened.auth.login("viewer", "changed-pass");
  reopened.close();
});
