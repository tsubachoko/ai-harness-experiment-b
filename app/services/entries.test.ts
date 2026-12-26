import { DatabaseSync } from "node:sqlite";
import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { renderPublic } from "~/core/output";
import { publicEtag, publicState } from "~/core/publication";
import { inspectData } from "./inspect";
import { createTestApp, outcome, type TestApp } from "./test-app";

let app: TestApp;
beforeEach(async () => {
  app = await createTestApp();
});
const input = (slug: string, name = slug, body = "{}") => ({ name, slug, description: "", body });
const newest = () =>
  app.history.list(app.viewer, { targetType: null, targetId: null, target: null, actor: null }, 1)
    .items;

const served = (slug: string) => {
  const entry = app.entries.getPublic(slug);
  return entry && [...renderPublic(entry)].join("");
};
const etag = (slug: string) => {
  const entry = app.entries.getPublic(slug);
  return entry && publicEtag(entry);
};
/** 作成して公開したエントリの ID。 */
const createPublished = (raw: ReturnType<typeof input>) => {
  const { id } = app.entries.create(app.editor, raw);
  app.entries.publish(app.editor, id, "1");
  return id;
};
const setUser = (name: string, change: Record<string, string>) => {
  const user = app.users.list(app.admin).find((u) => u.username === name);
  return app.users.update(app.admin, user?.id ?? 0, String(user?.version), change);
};
const createEditor = async (username: string) => {
  await app.users.create(app.admin, { username, password: "password", role: "editor" });
  return app.auth.login(username, "password");
};

/** どのテストの後でも、保存されたデータと履歴が矛盾しないことを確かめる。 */
afterEach(() => {
  const { problems } = inspectData(app.dir);
  app.dispose();
  expect(problems).toEqual([]);
});

describe("更新と競合", () => {
  test("古い version での保存・設定変更は拒否し、内容を変えない", async () => {
    const { id } = app.entries.create(app.editor, input("a"));
    app.entries.update(app.admin, id, "1", input("a", "admin の変更"));
    expect(await outcome(() => app.entries.update(app.editor, id, "1", input("a", "後")))).toBe(
      "conflict",
    );
    expect(
      await outcome(() =>
        app.entries.updateSettings(app.editor, id, "1", { outputFormat: "minified" }),
      ),
    ).toBe("conflict");
    expect(await outcome(() => app.entries.update(app.editor, id, undefined, input("a")))).toBe(
      "validation",
    );
    expect(app.entries.get(app.viewer, id)).toMatchObject({
      name: "admin の変更",
      version: 2,
      updatedBy: "admin",
      outputFormat: "pretty",
    });
  });

  test("slug の重複を作成・更新とも拒否し、自分自身の slug は使える", async () => {
    app.entries.create(app.editor, input("a"));
    const b = app.entries.create(app.editor, input("b"));
    expect(await outcome(() => app.entries.create(app.editor, input("a")))).toBe("validation");
    expect(await outcome(() => app.entries.update(app.editor, b.id, "1", input("a")))).toBe(
      "validation",
    );
    expect(app.entries.update(app.editor, b.id, "1", input("b", "改名")).version).toBe(2);
  });

  test("一覧は更新の新しい順", () => {
    const a = app.entries.create(app.editor, input("a"));
    app.entries.create(app.editor, input("b"));
    app.entries.create(app.editor, input("c"));
    app.entries.update(app.editor, a.id, "1", input("a"));
    const { entries } = app.entries.list(app.viewer);
    expect(entries.map((e) => e.slug)).toEqual(["a", "c", "b"]);
  });
});

describe("公開版の分離", () => {
  test("公開するまで配信内容は変わらず、公開すると現在の内容になる（F-PUB-1、F-PUB-3、F-ENTRY-6）", () => {
    const { id } = app.entries.create(app.editor, input("a", "a", '"v1"'));
    expect(served("a")).toBeNull();
    app.entries.publish(app.editor, id, "1");
    expect(served("a")).toBe('"v1"');
    app.entries.update(app.editor, id, "1", input("a", "a", '"v2"'));
    expect(served("a")).toBe('"v1"');
    expect(publicState(app.entries.get(app.viewer, id))).toBe("stale");
    app.entries.publish(app.editor, id, "2");
    expect(served("a")).toBe('"v2"');
    expect(app.entries.get(app.viewer, id)).toMatchObject({ version: 2, publishedVersion: 2 });
  });

  test("公開・非公開は version・更新日時・更新者を変えず、履歴に残る（F-PUB-1、F-PUB-2）", () => {
    const created = app.entries.create(app.editor, input("a"));
    app.entries.publish(app.admin, created.id, "1");
    expect(newest()[0]).toMatchObject({
      operation: "publish",
      actor: "admin",
      version: 1,
      changes: [{ field: "publishedVersion", before: null, after: "1" }],
    });
    expect(app.entries.get(app.viewer, created.id)).toEqual({ ...created, publishedVersion: 1 });
    app.entries.unpublish(app.editor, created.id);
    expect(newest()[0]).toMatchObject({
      operation: "unpublish",
      changes: [{ field: "publishedVersion", before: "1", after: null }],
    });
    expect(app.entries.get(app.viewer, created.id)).toEqual(created);
    expect(served("a")).toBeNull();
  });

  test("既に非公開なら、履歴を増やさない（F-PUB-2）", () => {
    const { id } = app.entries.create(app.editor, input("a"));
    expect(app.entries.unpublish(app.editor, id).changed).toBe(false);
    expect(newest()).toHaveLength(1);
  });

  test("見ていない version の公開は競合として拒否する（F-PUB-4）", async () => {
    const { id } = app.entries.create(app.editor, input("a", "a", "1"));
    app.entries.update(app.admin, id, "1", input("a", "a", "2"));
    expect(await outcome(() => app.entries.publish(app.editor, id, "1"))).toBe("conflict");
    expect(await outcome(() => app.entries.publish(app.editor, id, undefined))).toBe("validation");
    expect(served("a")).toBeNull();
    expect(newest()[0]).toMatchObject({ operation: "update" });
  });

  test("出力設定は直ちに反映され、エンベロープの version と日時は公開版のもの（2.1、F-ENTRY-6）", () => {
    const { id } = app.entries.create(app.editor, input("a", "a", "[1]"));
    app.entries.publish(app.editor, id, "1");
    const { updatedAt } = app.entries.get(app.viewer, id);
    app.entries.update(app.editor, id, "1", input("a", "a", "[2]"));
    app.entries.updateSettings(app.editor, id, "2", {
      outputFormat: "minified",
      outputEnvelope: "true",
    });
    expect(served("a")).toBe(`{"slug":"a","version":1,"updatedAt":"${updatedAt}","data":[1]}`);
  });

  test("削除すると配信されなくなり、「非公開」は記録しない。同じ slug で作り直しても非公開（F-PUB-5）", () => {
    const id = createPublished(input("a"));
    app.entries.remove(app.editor, id);
    expect(served("a")).toBeNull();
    expect(newest().map((i) => i.operation)).toEqual(["delete", "publish", "create"]);
    app.entries.create(app.editor, input("a"));
    expect(served("a")).toBeNull();
  });

  test("公開中のエントリを復元すると stale になり、配信内容は変わらない（F-PUB-6）", () => {
    const id = createPublished(input("a", "a", '"v1"'));
    app.entries.update(app.editor, id, "1", input("a", "a", '"v2"'));
    app.entries.publish(app.editor, id, "2");
    app.entries.restore(app.editor, newest().at(-1)?.id ?? 0);
    const entry = app.entries.get(app.viewer, id);
    expect(entry).toMatchObject({ body: '"v1"', version: 3, publishedVersion: 2 });
    expect(publicState(entry)).toBe("stale");
    expect(served("a")).toBe('"v2"');
  });
});

describe("ETag", () => {
  test("配信内容が変わるときだけ変わり、公開し直した後は古い値に戻らない（F-API-1、F-API-4）", () => {
    const id = createPublished(input("a", "a", "1"));
    const first = etag("a");
    app.entries.update(app.editor, id, "1", input("a", "a", "2"));
    app.entries.assignOwner(app.admin, id, "admin");
    expect(etag("a")).toBe(first);
    app.entries.updateSettings(app.admin, id, "2", { outputEnvelope: "true" });
    const enveloped = etag("a");
    expect(enveloped).not.toBe(first);
    app.entries.publish(app.admin, id, "3");
    const second = etag("a");
    expect([first, enveloped]).not.toContain(second);
    // 同じ version をもう一度公開した場合も、非公開にする前の値とは一致させない
    app.entries.unpublish(app.admin, id);
    expect(etag("a")).toBeNull();
    app.entries.publish(app.admin, id, "3");
    expect([first, enveloped, second]).not.toContain(etag("a"));
  });
});

describe("担当者", () => {
  test("作成者が担当者になり、担当でない editor の変更はすべて理由つきで拒否する（F-OWN-1、F-OWN-2）", async () => {
    const other = await createEditor("bob");
    const id = createPublished(input("a"));
    expect(app.entries.get(other, id).owner).toBe("editor");
    const before = app.entries.get(app.viewer, id);
    for (const attempt of [
      () => app.entries.update(other, id, "1", input("a", "変更")),
      () => app.entries.updateSettings(other, id, "1", { outputFormat: "minified" }),
      () => app.entries.publish(other, id, "1"),
      () => app.entries.unpublish(other, id),
      () => app.entries.remove(other, id),
      () => app.entries.restore(other, newest()[0]?.id ?? 0),
    ])
      expect(attempt).toThrow("担当者は editor です");
    expect(app.entries.get(app.viewer, id)).toEqual(before);
  });

  test("担当者の変更は version を増やさず、直ちに権限が移り、履歴に残る（F-OWN-3、F-OWN-4）", async () => {
    const other = await createEditor("bob");
    const created = app.entries.create(app.editor, input("a"));
    app.entries.assignOwner(app.admin, created.id, "bob");
    expect(app.entries.get(app.viewer, created.id)).toEqual({ ...created, owner: "bob" });
    expect(newest()[0]).toMatchObject({
      operation: "owner",
      actor: "admin",
      changes: [{ field: "owner", before: "editor", after: "bob" }],
    });
    const update = (token: string) => () =>
      app.entries.update(token, created.id, "1", input("a", "変更"));
    expect(await outcome(update(app.editor))).toBe("forbidden");
    expect(await outcome(update(other))).toBe("ok");
    expect(app.entries.assignOwner(app.admin, created.id, "bob").changed).toBe(false);
    expect(newest()[0]).toMatchObject({ operation: "update" });
  });

  test("担当者にできるのは有効な editor か admin だけ（F-OWN-3）", async () => {
    await createEditor("inactive");
    await setUser("inactive", { active: "false" });
    const { id } = app.entries.create(app.editor, input("a"));
    for (const name of ["viewer", "inactive", "nobody", "", undefined])
      expect(await outcome(() => app.entries.assignOwner(app.admin, id, name))).toBe("validation");
    expect(app.entries.get(app.viewer, id).owner).toBe("editor");
    expect(app.entries.ownerCandidates(app.admin)).toEqual(["admin", "editor"]);
  });

  test("担当者が無効化・降格されても担当のままで、admin が変更・付け替えできる（F-OWN-5）", async () => {
    const { id } = app.entries.create(app.editor, input("a"));
    await setUser("editor", { role: "viewer" });
    expect(app.entries.get(app.viewer, id).owner).toBe("editor");
    expect(await outcome(() => app.entries.publish(app.editor, id, "1"))).toBe("forbidden");
    await setUser("editor", { role: "editor", active: "false" });
    expect(app.entries.get(app.viewer, id).owner).toBe("editor");
    app.entries.update(app.admin, id, "1", input("a", "admin の変更"));
    app.entries.assignOwner(app.admin, id, "admin");
    expect(app.entries.get(app.viewer, id)).toMatchObject({ owner: "admin", version: 2 });
  });

  test("一覧を自分の担当に絞り、検索・公開状態と同時に使える（F-OWN-6）", () => {
    createPublished(input("mine-1"));
    app.entries.create(app.editor, input("mine-2"));
    app.entries.create(app.admin, input("other-1"));
    const find = (token: string, request: Parameters<typeof app.entries.list>[1]) =>
      app.entries.list(token, request).entries.map((e) => e.slug);
    expect(find(app.editor, { mine: true })).toEqual(["mine-2", "mine-1"]);
    expect(find(app.editor, { mine: true, query: "-1" })).toEqual(["mine-1"]);
    expect(find(app.editor, { mine: true, state: "unpublished" })).toEqual(["mine-2"]);
    expect(find(app.admin, { mine: true })).toEqual(["other-1"]);
    expect(find(app.viewer, { mine: true })).toEqual([]);
  });

  test("削除済みの復元は、削除時点の担当者か admin に限り、復元した人が担当者になる（F-OWN-7）", async () => {
    const other = await createEditor("bob");
    const { id } = app.entries.create(app.editor, input("a"));
    app.entries.assignOwner(app.admin, id, "bob");
    app.entries.remove(app.admin, id);
    const deletion = newest()[0]?.id ?? 0;
    // 作成者でも、削除した時点で担当者でなければ復元できない
    expect(() => app.entries.restore(app.editor, deletion)).toThrow("担当者は bob です");
    const restorable = (token: string) =>
      app.history.list(token, { targetType: null, targetId: id, target: null, actor: null }, 1)
        .restorable;
    expect([app.admin, app.editor, other, app.viewer].map(restorable)).toEqual([
      [id],
      [],
      [id],
      [],
    ]);
    expect(app.entries.restore(other, deletion).entry.owner).toBe("bob");
    app.entries.remove(other, id);
    expect(app.entries.restore(app.admin, newest()[0]?.id ?? 0).entry.owner).toBe("admin");
    expect(await outcome(() => app.entries.remove(other, id))).toBe("forbidden");
  });
});

describe("復元", () => {
  test("内容と出力設定だけを戻し、slug・公開状態・担当者は現在のまま", () => {
    const { id } = app.entries.create(app.editor, { ...input("old", "v1", "1"), description: "d" });
    const created = newest()[0]?.id ?? 0;
    app.entries.update(app.editor, id, "1", {
      ...input("new", "v2", "2"),
      outputFormat: "minified",
      outputEnvelope: "true",
    });
    app.entries.publish(app.editor, id, "2");
    app.entries.restore(app.admin, created);
    expect(app.entries.get(app.viewer, id)).toMatchObject({
      name: "v1",
      description: "d",
      body: "1",
      outputFormat: "pretty",
      outputEnvelope: false,
      slug: "new",
      publishedVersion: 2,
      owner: "editor",
      version: 3,
      updatedBy: "admin",
    });
    expect(newest()[0]).toMatchObject({ operation: "restore", actor: "admin", restoredVersion: 1 });
  });

  test("削除済みは、削除前の内容・非公開・次の version で戻る", () => {
    const { id, createdAt } = app.entries.create(app.editor, input("a", "v1"));
    app.entries.update(app.editor, id, "1", input("a", "v2"));
    app.entries.publish(app.editor, id, "2");
    app.entries.remove(app.editor, id);
    const deletion = newest()[0];
    expect(deletion).toMatchObject({ operation: "delete", target: "a" });
    app.entries.restore(app.editor, deletion?.id ?? 0);
    expect(app.entries.get(app.viewer, id)).toMatchObject({
      name: "v2",
      publishedVersion: null,
      version: 3,
      createdAt,
    });
  });

  test("slug が再利用されていれば拒否し、空けば復元できる", async () => {
    const first = app.entries.create(app.editor, input("a", "first"));
    app.entries.remove(app.editor, first.id);
    const deletion = newest()[0]?.id ?? 0;
    const second = app.entries.create(app.editor, input("a", "second"));
    expect(second.id).not.toBe(first.id);
    expect(await outcome(() => app.entries.restore(app.editor, deletion))).toBe("conflict");
    app.entries.update(app.editor, second.id, "1", input("b", "second"));
    expect(app.entries.restore(app.editor, deletion).entry).toMatchObject({ slug: "a" });
  });

  test("ユーザーの履歴や存在しない履歴からは復元できない", async () => {
    await app.users.create(app.admin, { username: "bob", password: "password", role: "viewer" });
    const userHistory = newest()[0]?.id ?? 0;
    expect(await outcome(() => app.entries.restore(app.editor, userHistory))).toBe("notFound");
    expect(await outcome(() => app.entries.restore(app.editor, 9999))).toBe("notFound");
  });
});

test("任意の操作列で、履歴を適用した結果が保存された状態と一致する（F-HIST-6）", () => {
  const slot = fc.nat({ max: 3 });
  const content = fc.record({
    name: fc.string({ minLength: 1, maxLength: 20, unit: "binary" }).map((s) => `n${s}`),
    slug: fc.constantFrom("a", "b", "c"),
    description: fc.string({ maxLength: 20, unit: "binary" }),
    body: fc.json(),
    outputFormat: fc.constantFrom("pretty", "minified"),
    outputEnvelope: fc.constantFrom("true", "false"),
  });
  const operation = fc.oneof(
    { weight: 3, arbitrary: fc.record({ op: fc.constant("create" as const), content }) },
    { weight: 4, arbitrary: fc.record({ op: fc.constant("update" as const), slot, content }) },
    { weight: 2, arbitrary: fc.record({ op: fc.constant("delete" as const), slot }) },
    { weight: 3, arbitrary: fc.record({ op: fc.constant("restore" as const), point: fc.nat() }) },
    { weight: 4, arbitrary: fc.record({ op: fc.constant("publish" as const), slot }) },
    { weight: 1, arbitrary: fc.record({ op: fc.constant("unpublish" as const), slot }) },
    {
      weight: 2,
      arbitrary: fc.record({
        op: fc.constant("owner" as const),
        slot,
        owner: fc.constantFrom("admin", "editor", "viewer"),
      }),
    },
  );
  const seen = { restoredDeleted: 0, rejected: 0, forbidden: 0, published: 0, stale: 0 };
  /** 公開中の slug が返すはずの本文。公開・非公開・削除のときだけ変わる。 */
  const expected = new Map<number, string>();

  fc.assert(
    fc.property(fc.array(operation, { minLength: 5, maxLength: 25 }), (operations) => {
      const ids: number[] = [];
      const versions = new Map<number, number>();
      const pick = (index: number) => ids[index % Math.max(1, ids.length)] ?? 0;
      const points = () =>
        app.history.list(
          app.viewer,
          { targetType: "entry", targetId: null, target: null, actor: null },
          1,
        ).items;
      for (const step of operations) {
        try {
          if (step.op === "create") {
            const { id } = app.entries.create(app.editor, step.content);
            ids.push(id);
            versions.set(id, 1);
          } else if (step.op === "update") {
            const id = pick(step.slot);
            const next = app.entries.update(
              app.admin,
              id,
              String(versions.get(id)),
              step.content,
            ).version;
            expect(next).toBe((versions.get(id) ?? 0) + 1);
            versions.set(id, next);
          } else if (step.op === "delete") {
            app.entries.remove(app.editor, pick(step.slot));
            expected.delete(pick(step.slot));
          } else if (step.op === "publish") {
            const id = pick(step.slot);
            const entry = app.entries.publish(app.editor, id, String(versions.get(id)));
            expected.set(id, entry.body);
            seen.published += 1;
          } else if (step.op === "unpublish") {
            app.entries.unpublish(app.admin, pick(step.slot));
            expected.delete(pick(step.slot));
          } else if (step.op === "owner") {
            app.entries.assignOwner(app.admin, pick(step.slot), step.owner);
          } else {
            const mine = points().filter((p) => ids.includes(p.targetId));
            const point = mine[step.point % Math.max(1, mine.length)];
            if (!point) continue;
            const { entry, wasDeleted } = app.entries.restore(app.editor, point.id);
            expect(entry.version).toBe((versions.get(entry.id) ?? 0) + 1);
            versions.set(entry.id, entry.version);
            if (wasDeleted) seen.restoredDeleted += 1;
          }
        } catch (error) {
          if (!(error instanceof Error) || error.name !== "AppError") throw error;
          seen.rejected += 1;
          if (error.message.includes("担当者は")) seen.forbidden += 1;
        }
      }
      const { entries } = app.entries.list(app.viewer);
      expect(new Set(entries.map((e) => e.slug)).size).toBe(entries.length);
      for (const { id, slug, ...entry } of entries) {
        expect(app.entries.getPublic(slug)?.body).toBe(expected.get(id));
        if (publicState(entry) === "stale") seen.stale += 1;
      }
      expect(inspectData(app.dir).problems).toEqual([]);
      // 次の列のために slug を空ける
      for (const { id } of entries) app.entries.remove(app.admin, id);
      expected.clear();
    }),
    { numRuns: 60 },
  );
  // 狙った状況に到達していることを確かめる（空振りの防止）
  for (const [situation, times] of Object.entries(seen))
    expect(times, situation).toBeGreaterThan(5);
}, 60_000);

test("履歴はデータベースの利用者からも変更・削除できない（F-HIST-5）", () => {
  app.entries.create(app.editor, input("a"));
  const db = new DatabaseSync(`${app.dir}/cms.sqlite`);
  for (const table of ["history", "history_change"]) {
    expect(() => db.exec(`DELETE FROM ${table}`)).toThrow("append-only");
    expect(() => db.exec(`UPDATE ${table} SET rowid = rowid`)).toThrow("append-only");
  }
  db.close();
});
