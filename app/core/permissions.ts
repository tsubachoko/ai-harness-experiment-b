import type { Actor, Entry, Role } from "./types";

export const OPERATIONS = [
  "entry:read",
  "entry:create",
  "entry:update",
  "entry:delete",
  "entry:restore",
  "entry:publish",
  "entry:unpublish",
  "entry:assign",
  "history:read",
  "user:read",
  "user:write",
] as const;
export type Operation = (typeof OPERATIONS)[number];

const VIEWER: readonly Operation[] = ["entry:read", "history:read"];
const EDITOR: readonly Operation[] = [
  ...VIEWER,
  "entry:create",
  "entry:update",
  "entry:delete",
  "entry:restore",
  "entry:publish",
  "entry:unpublish",
];

const ALLOWED: Record<Role, readonly Operation[]> = {
  viewer: VIEWER,
  editor: EDITOR,
  admin: OPERATIONS,
};

export function can(role: Role, operation: Operation): boolean {
  return ALLOWED[role].includes(operation);
}

/**
 * 既存のエントリを変更する操作を行えるか。editor は自分が担当するものに限る（F-OWN-2、F-OWN-3）。
 * 削除済みエントリの復元では、削除時点の担当者を渡す（F-OWN-7）。
 */
export function canChange(
  actor: Pick<Actor, "username" | "role">,
  operation: Operation,
  owner: Entry["owner"],
): boolean {
  return can(actor.role, operation) && (actor.role === "admin" || owner === actor.username);
}

/** 担当者に指定できるユーザーか（F-OWN-3）。 */
export const canOwn = (user: { role: Role; active: boolean }): boolean =>
  user.active && can(user.role, "entry:update");
