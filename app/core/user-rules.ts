import type { Problem } from "./errors";
import type { User } from "./types";

type Status = Pick<User, "role" | "active">;

const isActiveAdmin = (user: Status) => user.active && user.role === "admin";

/** ロール変更・有効/無効の切り替えを拒否する理由を返す（F-USER-2、F-USER-3）。 */
export function userChangeProblems(args: {
  actorId: number;
  target: Pick<User, "id" | "role" | "active">;
  next: Status;
  activeAdminCount: number;
}): Problem[] {
  const { actorId, target, next, activeAdminCount } = args;
  const problems: Problem[] = [];
  if (actorId === target.id) {
    if (next.role !== target.role)
      problems.push({ field: "role", message: "自分自身のロールは変更できません" });
    if (next.active !== target.active)
      problems.push({ field: "active", message: "自分自身を無効化することはできません" });
  }
  if (isActiveAdmin(target) && !isActiveAdmin(next) && activeAdminCount <= 1)
    problems.push({
      message:
        "有効な admin が 0 人になるため変更できません。先に別の有効な admin を用意してください",
    });
  return problems;
}
