import { describe, expect, test } from "vitest";
import { formatDateTime } from "./datetime";
import { type EntryFilter, filterEntries } from "./listing";
import { can, canChange, canOwn, OPERATIONS, type Operation } from "./permissions";
import { publicState } from "./publication";
import { ROLES, type Role } from "./types";
import { userChangeProblems } from "./user-rules";

describe("認可（仕様 1 章の表）", () => {
  const editing: Operation[] = [
    ...(["entry:create", "entry:update", "entry:delete"] as const),
    ...(["entry:restore", "entry:publish", "entry:unpublish"] as const),
  ];
  const expected: Record<Role, Operation[]> = {
    admin: ["entry:read", ...editing, "entry:assign", "history:read", "user:read", "user:write"],
    editor: ["entry:read", ...editing, "history:read"],
    viewer: ["entry:read", "history:read"],
  };
  test.each(ROLES.flatMap((role) => OPERATIONS.map((op) => [role, op] as const)))(
    "%s × %s",
    (role, operation) => {
      expect(can(role, operation)).toBe(expected[role].includes(operation));
    },
  );
});

describe("担当者による制限（F-OWN-2、F-OWN-3、F-OWN-5）", () => {
  const changing = OPERATIONS.filter((op) => op.startsWith("entry:") && op !== "entry:read");
  test.each(ROLES.flatMap((role) => [true, false].map((mine) => [role, mine] as const)))(
    "%s、自分の担当: %s",
    (role, mine) => {
      const allowed = changing.filter((op) =>
        canChange({ username: "me", role }, op, mine ? "me" : "other"),
      );
      if (role === "admin") expect(allowed).toEqual(changing);
      else if (role === "editor" && mine)
        expect(allowed).toEqual(changing.filter((op) => op !== "entry:assign"));
      else expect(allowed).toEqual([]);
    },
  );
  test("担当者に指定できるのは、有効な editor と admin だけ", () => {
    const eligible = ROLES.flatMap((role) =>
      [true, false].filter((active) => canOwn({ role, active })).map((active) => [role, active]),
    );
    expect(eligible).toEqual([
      ["admin", true],
      ["editor", true],
    ]);
  });
});

test("公開状態は version と publishedVersion だけで決まる（変更書 3.1）", () => {
  expect(publicState({ version: 3, publishedVersion: null })).toBe("unpublished");
  expect(publicState({ version: 3, publishedVersion: 3 })).toBe("published");
  expect(publicState({ version: 3, publishedVersion: 2 })).toBe("stale");
});

describe("ユーザールール", () => {
  const admin = { id: 1, role: "admin", active: true } as const;
  const other = { id: 2, role: "admin", active: true } as const;
  const problems = (
    target: Parameters<typeof userChangeProblems>[0]["target"],
    next: { role: Role; active: boolean },
    activeAdminCount: number,
  ) => userChangeProblems({ actorId: 1, target, next, activeAdminCount }).map((p) => p.field);

  test("自分自身のロール変更・無効化は拒否", () => {
    expect(problems(admin, { role: "editor", active: true }, 2)).toEqual(["role"]);
    expect(problems(admin, { role: "admin", active: false }, 2)).toEqual(["active"]);
    expect(problems(admin, { role: "admin", active: true }, 1)).toEqual([]);
  });
  test("最後の有効な admin の降格・無効化は拒否", () => {
    expect(problems(other, { role: "editor", active: true }, 1)).toEqual([undefined]);
    expect(problems(other, { role: "admin", active: false }, 1)).toEqual([undefined]);
    expect(problems(other, { role: "admin", active: false }, 2)).toEqual([]);
  });
  test("無効な admin の降格は有効な admin の数に影響しない", () => {
    expect(problems({ ...other, active: false }, { role: "viewer", active: false }, 1)).toEqual([]);
  });
});

describe("一覧の絞り込み", () => {
  const entries = [
    { name: "サイト Config", slug: "site", version: 2, publishedVersion: 2, owner: "a" },
    { name: "ÉCOLE", slug: "school-1", version: 2, publishedVersion: null, owner: "b" },
    { name: "予定", slug: "plan-1", version: 2, publishedVersion: 1, owner: "b" },
  ];
  const slugs = (query: string, state: EntryFilter["state"] = "all", owner: string | null = null) =>
    filterEntries(entries, { query, state, owner }).map((e) => e.slug);

  test("name と slug の部分一致、大文字小文字を区別しない", () => {
    expect(slugs("")).toEqual(["site", "school-1", "plan-1"]);
    expect(slugs("CONFIG")).toEqual(["site"]);
    expect(slugs("SCHOOL")).toEqual(["school-1"]);
    expect(slugs("école")).toEqual(["school-1"]);
    expect(slugs("%")).toEqual([]);
  });
  test("公開状態は 3 つを区別し、「公開中」に未公開の変更ありを含めない（F-LIST-3）", () => {
    expect(slugs("", "published")).toEqual(["site"]);
    expect(slugs("", "unpublished")).toEqual(["school-1"]);
    expect(slugs("", "stale")).toEqual(["plan-1"]);
    expect(slugs("site", "unpublished")).toEqual([]);
  });
  test("担当者を、検索・公開状態と同時に使える（F-OWN-6）", () => {
    expect(slugs("", "all", "b")).toEqual(["school-1", "plan-1"]);
    expect(slugs("-1", "stale", "b")).toEqual(["plan-1"]);
    expect(slugs("-1", "stale", "a")).toEqual([]);
  });
});

test("日時は指定した時間帯で整形する", () => {
  expect(formatDateTime("2026-12-31T15:00:00.000Z", "Asia/Tokyo")).toBe("2027-01-01 00:00:00");
});
