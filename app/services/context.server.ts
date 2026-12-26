import { createHash } from "node:crypto";
import { AppError } from "~/core/errors";
import { can, type Operation } from "~/core/permissions";
import type { User } from "~/core/types";
import type { Validated } from "~/core/validation";
import { type Database, transaction } from "~/storage/database.server";
import { createEntryStore } from "~/storage/entries.server";
import { createHistoryStore } from "~/storage/history.server";
import { createUserStore } from "~/storage/users.server";

/** セッションの Cookie の値。未ログインなら null。 */
export type SessionToken = string | null;

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export type Context = ReturnType<typeof createContext>;

export function createContext(db: Database, now: () => Date) {
  const users = createUserStore(db);
  const timestamp = () => now().toISOString();

  return {
    users,
    entries: createEntryStore(db),
    history: createHistoryStore(db),
    now,
    timestamp,
    transaction: <T>(run: () => T): T => transaction(db, run),
    /**
     * 操作者の確認・認可・処理を 1 つのトランザクションで行う。リクエストの受信中に操作者が
     * 無効化・降格されていれば、ここで拒否される。
     */
    as<T>(token: SessionToken, operation: Operation, run: (actor: User) => T): T {
      return transaction(db, () => {
        const actor = token ? users.findBySession(hashToken(token), timestamp()) : null;
        if (!actor) throw new AppError("unauthenticated", "ログインしてください");
        if (!can(actor.role, operation))
          throw new AppError(
            "forbidden",
            `この操作を行う権限がありません（ロール: ${actor.role}）`,
          );
        return run(actor);
      });
    },
  };
}

export function accept<T>(result: Validated<T>): T {
  if (!result.ok) throw new AppError("validation", result.problems);
  return result.value;
}
