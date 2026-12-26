import { DatabaseSync } from "node:sqlite";
import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { replay } from "~/core/history";
import { createHistoryStore } from "~/storage/history.server";
import { createTestApp, outcome, type TestApp } from "./test-app";

let app: TestApp;
beforeEach(async () => {
  app = await createTestApp();
});
afterEach(() => app.dispose());

const input = (slug: string, name = slug, body = "{}") => ({ name, slug, description: "", body });
const newest = () =>
  app.history.list(app.viewer, { targetType: null, targetId: null, target: null, actor: null }, 1)
    .items;

/** 保存されている履歴を別の接続から読み、古い順に適用する。 */
function replayStored(id: number) {
  const db = new DatabaseSync(`${app.dir}/cms.sqlite`, { readOnly: true });
  try {
    return replay(createHistoryStore(db).entryRecords(id));
  } finally {
    db.close();
  }
}

describe("更新と競合", () => {
  test("古い version での保存・設定変更は拒否し、内容を変えない", async () => {
    const { id } = app.entries.create(app.editor, input("a"));
    app.entries.update(app.admin, id, "1", input("a", "admin の変更"));
    expect(await outcome(() => app.entries.update(app.editor, id, "1", input("a", "後")))).toBe(
      "conflict",
    );
    expect(
      await outcome(() => app.entries.updateSettings(app.editor, id, "1", { published: "true" })),
    ).toBe("conflict");
    expect(await outcome(() => app.entries.update(app.editor, id, undefined, input("a")))).toBe(
      "validation",
    );
    expect(app.entries.get(app.viewer, id)).toMatchObject({
      name: "admin の変更",
      version: 2,
      updatedBy: "admin",
      published: false,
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
    const { entries } = app.entries.list(app.viewer, "", "all");
    expect(entries.map((e) => e.slug)).toEqual(["a", "c", "b"]);
  });

  test("公開中のエントリだけを slug で取得できる", () => {
    const { id } = app.entries.create(app.editor, input("a"));
    expect(app.entries.getPublic("a")).toBeNull();
    app.entries.updateSettings(app.editor, id, "1", { published: "true" });
    expect(app.entries.getPublic("a")?.version).toBe(2);
    app.entries.remove(app.editor, id);
    expect(app.entries.getPublic("a")).toBeNull();
  });
});

describe("復元", () => {
  test("内容と出力設定だけを戻し、slug と公開設定は現在のまま", () => {
    const { id } = app.entries.create(app.editor, { ...input("old", "v1", "1"), description: "d" });
    const created = newest()[0]?.id ?? 0;
    app.entries.update(app.editor, id, "1", {
      ...input("new", "v2", "2"),
      published: "true",
      outputFormat: "minified",
      outputEnvelope: "true",
    });
    app.entries.restore(app.admin, created);
    expect(app.entries.get(app.viewer, id)).toMatchObject({
      name: "v1",
      description: "d",
      body: "1",
      outputFormat: "pretty",
      outputEnvelope: false,
      slug: "new",
      published: true,
      version: 3,
      updatedBy: "admin",
    });
    expect(newest()[0]).toMatchObject({ operation: "restore", actor: "admin", restoredVersion: 1 });
  });

  test("削除済みは、削除前の内容・非公開・次の version で戻る", () => {
    const { id, createdAt } = app.entries.create(app.editor, input("a", "v1"));
    app.entries.update(app.editor, id, "1", { ...input("a", "v2"), published: "true" });
    app.entries.remove(app.editor, id);
    const deletion = newest()[0];
    expect(deletion).toMatchObject({ operation: "delete", target: "a" });
    app.entries.restore(app.editor, deletion?.id ?? 0);
    expect(app.entries.get(app.viewer, id)).toMatchObject({
      name: "v2",
      published: false,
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
    published: fc.constantFrom("true", "false"),
    outputFormat: fc.constantFrom("pretty", "minified"),
    outputEnvelope: fc.constantFrom("true", "false"),
  });
  const operation = fc.oneof(
    { weight: 3, arbitrary: fc.record({ op: fc.constant("create" as const), content }) },
    { weight: 4, arbitrary: fc.record({ op: fc.constant("update" as const), slot, content }) },
    { weight: 2, arbitrary: fc.record({ op: fc.constant("delete" as const), slot }) },
    { weight: 3, arbitrary: fc.record({ op: fc.constant("restore" as const), point: fc.nat() }) },
  );
  const seen = { restoredDeleted: 0, rejected: 0 };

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
        }
      }
      const { entries } = app.entries.list(app.viewer, "", "all");
      expect(new Set(entries.map((e) => e.slug)).size).toBe(entries.length);
      for (const id of ids) {
        const alive = entries.some((e) => e.id === id);
        const replayed = replayStored(id);
        expect(replayed?.deleted).toBe(!alive);
        if (alive) expect(replayed?.entry).toEqual(app.entries.get(app.viewer, id));
      }
      // 次の列のために slug を空ける
      for (const { id } of entries) app.entries.remove(app.admin, id);
    }),
    { numRuns: 60 },
  );
  // 狙った状況に到達していることを確かめる（空振りの防止）
  expect(seen.restoredDeleted).toBeGreaterThan(5);
  expect(seen.rejected).toBeGreaterThan(5);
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
