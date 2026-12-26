import { describe, expect, test } from "vitest";
import { formatDateTime } from "./datetime";
import { filterEntries } from "./listing";
import { can, OPERATIONS, type Operation } from "./permissions";
import { ROLES, type Role } from "./types";
import { userChangeProblems } from "./user-rules";

describe("認可（仕様 1 章の表）", () => {
  const editing: Operation[] = ["entry:create", "entry:update", "entry:delete", "entry:restore"];
  const expected: Record<Role, Operation[]> = {
    admin: ["entry:read", ...editing, "history:read", "user:read", "user:write"],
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
    { name: "サイト Config", slug: "site", published: true },
    { name: "ÉCOLE", slug: "school-1", published: false },
  ];
  const slugs = (query: string, status: "all" | "published" | "unpublished" = "all") =>
    filterEntries(entries, query, status).map((e) => e.slug);

  test("name と slug の部分一致、大文字小文字を区別しない", () => {
    expect(slugs("")).toEqual(["site", "school-1"]);
    expect(slugs("CONFIG")).toEqual(["site"]);
    expect(slugs("SCHOOL")).toEqual(["school-1"]);
    expect(slugs("école")).toEqual(["school-1"]);
    expect(slugs("%")).toEqual([]);
  });
  test("公開状態", () => {
    expect(slugs("", "published")).toEqual(["site"]);
    expect(slugs("", "unpublished")).toEqual(["school-1"]);
    expect(slugs("site", "unpublished")).toEqual([]);
  });
});

test("日時は指定した時間帯で整形する", () => {
  expect(formatDateTime("2026-12-31T15:00:00.000Z", "Asia/Tokyo")).toBe("2027-01-01 00:00:00");
});
