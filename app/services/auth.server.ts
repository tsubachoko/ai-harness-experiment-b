import { randomBytes } from "node:crypto";
import { AppError } from "~/core/errors";
import type { Actor } from "~/core/types";
import { type Context, hashToken, type SessionToken } from "./context.server";
import { verifyPassword } from "./passwords.server";

export const SESSION_SECONDS = 7 * 24 * 60 * 60;

export function createAuthService(ctx: Context) {
  return {
    async login(username: string, password: string): Promise<string> {
      const found = ctx.users.findWithPassword(username);
      if (!found || !(await verifyPassword(password, found.passwordHash)))
        throw new AppError("validation", "ユーザー名またはパスワードが正しくありません");
      return ctx.transaction(() => {
        // パスワードの照合中に無効化されている場合があるため、読み直す
        if (!ctx.users.find(found.user.id)?.active)
          throw new AppError(
            "validation",
            "このユーザーは無効化されているためログインできません。管理者に連絡してください",
          );
        const token = randomBytes(32).toString("base64url");
        const now = ctx.now();
        const expiresAt = new Date(now.getTime() + SESSION_SECONDS * 1000).toISOString();
        ctx.users.addSession(hashToken(token), found.user.id, now.toISOString(), expiresAt);
        return token;
      });
    },
    logout(token: SessionToken): void {
      if (token) ctx.users.removeSession(hashToken(token));
    },
    currentUser(token: SessionToken): Actor | null {
      const user = token ? ctx.users.findBySession(hashToken(token), ctx.timestamp()) : null;
      return user && { id: user.id, username: user.username, role: user.role };
    },
  };
}
