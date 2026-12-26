import { type Database, openDatabase } from "~/storage/database.server";
import { createUserStore } from "~/storage/users.server";
import { createAuthService } from "./auth.server";
import { createContext } from "./context.server";
import { createEntryService } from "./entries.server";
import { createHistoryService } from "./history.server";
import { hashPassword } from "./passwords.server";
import { createUserService } from "./users.server";

/** 仕様 2.4 の固定ユーザー。 */
const INITIAL_USERS = [
  { username: "admin", password: "admin1234", role: "admin" },
  { username: "editor", password: "editor1234", role: "editor" },
  { username: "viewer", password: "viewer1234", role: "viewer" },
] as const;

export type App = Awaited<ReturnType<typeof createApp>>;

export async function createApp(dataDir: string, now: () => Date = () => new Date()) {
  const initialUsers = await Promise.all(
    INITIAL_USERS.map(async (user) => ({ ...user, hash: await hashPassword(user.password) })),
  );
  const startedAt = now().toISOString();
  const seed = (db: Database) => {
    const users = createUserStore(db);
    for (const { username, role, hash } of initialUsers)
      users.insert({ username, role, active: true, createdAt: startedAt }, hash);
  };
  const db = openDatabase(dataDir, startedAt, seed);
  const ctx = createContext(db, now);
  return {
    auth: createAuthService(ctx),
    entries: createEntryService(ctx),
    users: createUserService(ctx),
    history: createHistoryService(ctx),
    close: () => {
      if (db.isOpen) db.close();
    },
  };
}

const holder = globalThis as { __jsonCms?: Promise<App> };

/** 開発サーバーがモジュールを読み直しても、データベースは 1 度だけ開く。 */
export function getApp(): Promise<App> {
  holder.__jsonCms ??= createApp(process.env.DATA_DIR || "./data");
  return holder.__jsonCms;
}
