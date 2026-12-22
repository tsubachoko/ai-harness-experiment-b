import { AppError } from "~/core/errors";
import type { Change, UserOperation } from "~/core/history";
import type { User } from "~/core/types";
import { userChangeProblems } from "~/core/user-rules";
import {
  type NewUser,
  parseVersion,
  type RawInput,
  validateNewUser,
  validateUserEdit,
} from "~/core/validation";
import { accept, type Context, type SessionToken } from "./context.server";
import { hashPassword } from "./passwords.server";

const change = (field: string, before: unknown, after: unknown): Change => ({
  field,
  before: before === null ? null : String(before),
  after: after === null ? null : String(after),
});

export function createUserService(ctx: Context) {
  const { users, history } = ctx;

  const require = (id: number): User => {
    const user = users.find(id);
    if (!user) throw new AppError("notFound", "ユーザーが見つかりません");
    return user;
  };

  return {
    list: (token: SessionToken) => ctx.as(token, "user:read", () => users.list()),
    get: (token: SessionToken, id: number) => ctx.as(token, "user:read", () => require(id)),
    assertCanCreate: (token: SessionToken) => ctx.as(token, "user:write", () => undefined),

    async create(token: SessionToken, raw: RawInput<NewUser>): Promise<User> {
      const input = ctx.as(token, "user:write", () => accept(validateNewUser(raw)));
      const { username, role, active } = input;
      const hash = await hashPassword(input.password);
      return ctx.as(token, "user:write", (actor) => {
        if (users.findWithPassword(username))
          throw new AppError("validation", [
            { field: "username", message: `ユーザー名「${username}」は既に使用されています` },
          ]);
        const at = ctx.timestamp();
        const id = users.insert({ username, role, active, createdAt: at }, hash);
        history.append({
          at,
          actor: actor.username,
          targetType: "user",
          targetId: id,
          target: username,
          operation: "create",
          version: 1,
          changes: [change("role", null, role), change("active", null, active)],
        });
        return require(id);
      });
    },

    /** 変更した操作（ロール・有効/無効・パスワード）ごとに履歴を 1 件残す。 */
    async update(
      token: SessionToken,
      id: number,
      version: string | undefined,
      raw: RawInput<Pick<NewUser, "role" | "active" | "password">>,
    ): Promise<{ user: User; operations: UserOperation[] }> {
      const { password } = ctx.as(token, "user:write", () =>
        accept(validateUserEdit(raw, require(id))),
      );
      const hash = password === null ? null : await hashPassword(password);
      return ctx.as(token, "user:write", (actor) => {
        const before = require(id);
        if (accept(parseVersion(version)) !== before.version)
          throw new AppError(
            "conflict",
            "競合: 編集中に別の管理者がこのユーザーを更新したため、保存しませんでした。最新の内容を確認してから、もう一度編集してください",
          );
        const { role, active } = accept(validateUserEdit(raw, before));
        const problems = userChangeProblems({
          actorId: actor.id,
          target: before,
          next: { role, active },
          activeAdminCount: users.countActiveAdmins(),
        });
        if (problems.length > 0) throw new AppError("rule", problems);

        const operations: { operation: UserOperation; changes: Change[] }[] = [];
        if (role !== before.role)
          operations.push({ operation: "role", changes: [change("role", before.role, role)] });
        if (active !== before.active)
          operations.push({
            operation: active ? "activate" : "deactivate",
            changes: [change("active", before.active, active)],
          });
        if (hash) operations.push({ operation: "password", changes: [] });
        if (operations.length === 0) return { user: before, operations: [] };

        const user: User = { ...before, role, active, version: before.version + 1 };
        users.update(user);
        if (hash) users.setPassword(id, hash);
        if (!active) users.removeSessionsOf(id);
        const at = ctx.timestamp();
        for (const { operation, changes } of operations)
          history.append({
            at,
            actor: actor.username,
            targetType: "user",
            targetId: id,
            target: user.username,
            operation,
            version: user.version,
            changes,
          });
        return { user, operations: operations.map((o) => o.operation) };
      });
    },
  };
}
