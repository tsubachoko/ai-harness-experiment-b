import type { Role } from "./types";

export const OPERATIONS = [
  "entry:read",
  "entry:create",
  "entry:update",
  "entry:delete",
  "entry:restore",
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
];

const ALLOWED: Record<Role, readonly Operation[]> = {
  viewer: VIEWER,
  editor: EDITOR,
  admin: OPERATIONS,
};

export function can(role: Role, operation: Operation): boolean {
  return ALLOWED[role].includes(operation);
}
