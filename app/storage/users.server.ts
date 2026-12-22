import { ROLES, type User } from "~/core/types";
import type { Database } from "./database.server";
import { integer, oneOf, type Row, text } from "./rows.server";

const COLUMNS = "id, username, role, active, version, created_at";

const toUser = (row: Row): User => ({
  id: integer(row, "id"),
  username: text(row, "username"),
  role: oneOf(row, "role", ROLES),
  active: integer(row, "active") === 1,
  version: integer(row, "version"),
  createdAt: text(row, "created_at"),
});

export function createUserStore(db: Database) {
  const list = db.prepare(`SELECT ${COLUMNS} FROM users ORDER BY id`);
  const byId = db.prepare(`SELECT ${COLUMNS} FROM users WHERE id = ?`);
  const byUsername = db.prepare("SELECT * FROM users WHERE username = ?");
  const insert = db.prepare(
    "INSERT INTO users (username, password_hash, role, active, version, created_at) VALUES (?, ?, ?, ?, 1, ?)",
  );
  const update = db.prepare("UPDATE users SET role = ?, active = ?, version = ? WHERE id = ?");
  const setPassword = db.prepare("UPDATE users SET password_hash = ? WHERE id = ?");
  const countAdmins = db.prepare(
    "SELECT count(*) AS n FROM users WHERE role = 'admin' AND active = 1",
  );
  const sessionUser = db.prepare(`
    SELECT u.id, u.username, u.role, u.active, u.version, u.created_at
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`);
  const insertSession = db.prepare(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
  );
  const deleteSession = db.prepare("DELETE FROM sessions WHERE token_hash = ?");
  const deleteUserSessions = db.prepare("DELETE FROM sessions WHERE user_id = ?");
  const deleteExpired = db.prepare("DELETE FROM sessions WHERE expires_at <= ?");

  return {
    list: (): User[] => list.all().map(toUser),
    find(id: number): User | null {
      const row = byId.get(id);
      return row ? toUser(row) : null;
    },
    findWithPassword(username: string): { user: User; passwordHash: string } | null {
      const row = byUsername.get(username);
      return row ? { user: toUser(row), passwordHash: text(row, "password_hash") } : null;
    },
    insert(user: Pick<User, "username" | "role" | "active" | "createdAt">, hash: string): number {
      const { username, role, active, createdAt } = user;
      return Number(insert.run(username, hash, role, Number(active), createdAt).lastInsertRowid);
    },
    update(user: User): void {
      update.run(user.role, Number(user.active), user.version, user.id);
    },
    setPassword(id: number, hash: string): void {
      setPassword.run(hash, id);
    },
    countActiveAdmins: (): number => integer(countAdmins.get() ?? {}, "n"),

    findBySession(tokenHash: string, now: string): User | null {
      const row = sessionUser.get(tokenHash, now);
      return row ? toUser(row) : null;
    },
    addSession(tokenHash: string, userId: number, now: string, expiresAt: string): void {
      deleteExpired.run(now);
      insertSession.run(tokenHash, userId, expiresAt);
    },
    removeSession(tokenHash: string): void {
      deleteSession.run(tokenHash);
    },
    removeSessionsOf(userId: number): void {
      deleteUserSessions.run(userId);
    },
  };
}
