import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const SCHEMA = `
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'editor', 'viewer')),
  active INTEGER NOT NULL CHECK (active IN (0, 1)),
  version INTEGER NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id),
  expires_at TEXT NOT NULL
) STRICT;
CREATE INDEX sessions_by_user ON sessions (user_id);

CREATE TABLE entries (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  body TEXT NOT NULL,
  published INTEGER NOT NULL CHECK (published IN (0, 1)),
  output_format TEXT NOT NULL CHECK (output_format IN ('pretty', 'minified')),
  output_envelope INTEGER NOT NULL CHECK (output_envelope IN (0, 1)),
  version INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  -- 同じ時刻に更新されたエントリの並び順を決める
  last_history_id INTEGER NOT NULL
) STRICT;
CREATE INDEX entries_by_update ON entries (updated_at DESC, last_history_id DESC);

CREATE TABLE history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('entry', 'user')),
  target_id INTEGER NOT NULL,
  target TEXT NOT NULL,
  -- slug を変更したときの変更前の slug。どちらの slug でも履歴を探せるようにする
  previous_target TEXT,
  operation TEXT NOT NULL,
  version INTEGER NOT NULL,
  restored_version INTEGER
) STRICT;
CREATE INDEX history_by_target ON history (target_type, target_id, id);

CREATE TABLE history_change (
  history_id INTEGER NOT NULL REFERENCES history (id),
  position INTEGER NOT NULL,
  field TEXT NOT NULL,
  before TEXT,
  after TEXT,
  PRIMARY KEY (history_id, position)
) STRICT;

CREATE TRIGGER history_no_update BEFORE UPDATE ON history
  BEGIN SELECT RAISE(ABORT, 'history is append-only'); END;
CREATE TRIGGER history_no_delete BEFORE DELETE ON history
  BEGIN SELECT RAISE(ABORT, 'history is append-only'); END;
CREATE TRIGGER history_change_no_update BEFORE UPDATE ON history_change
  BEGIN SELECT RAISE(ABORT, 'history is append-only'); END;
CREATE TRIGGER history_change_no_delete BEFORE DELETE ON history_change
  BEGIN SELECT RAISE(ABORT, 'history is append-only'); END;
`;

const SCHEMA_VERSION = 1;

export type Database = DatabaseSync;

/** `run` の変更をすべて確定するか、すべて取り消す。`run` は同期関数に限る。 */
export function transaction<T>(db: Database, run: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = run();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

/**
 * データベースを開く。空なら、スキーマの作成と `seed` を 1 つのトランザクションで行うため、
 * 初期化の途中で停止しても、次の起動でやり直せる。
 */
export function openDatabase(dataDir: string, seed: (db: Database) => void): Database {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, "cms.sqlite"));
  // 完了を返した操作を電源断でも失わないよう、コミットごとに同期する
  db.exec(
    "PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;",
  );
  transaction(db, () => {
    const current = db.prepare("PRAGMA user_version").get()?.user_version;
    if (current === SCHEMA_VERSION) return;
    if (current !== 0) throw new Error(`未対応のデータ形式です（version ${current}）: ${dataDir}`);
    db.exec(SCHEMA);
    seed(db);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  });
  return db;
}
