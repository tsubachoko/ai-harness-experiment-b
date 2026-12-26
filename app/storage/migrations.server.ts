import type { DatabaseSync } from "node:sqlite";
import { LEGACY_OWNER } from "~/core/history";

/** 仕様変更 1 より前の形式。新しいデータベースも、ここから順に移行して作る。 */
export const SCHEMA_V1 = `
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

/**
 * 公開版の分離と担当者の追加（N-7）。
 *
 * - 公開版は `publications` に写しを持つ。行があれば公開中で、削除と同時に消える。
 * - 旧 `published = 1` のエントリは、現在の内容を公開版とする。配信内容は変わらない。
 * - 変わった値を履歴（migrate）に残し、履歴を適用した結果と現在の状態を一致させる（F-HIST-6）。
 *   削除済みのエントリには残さない。担当者の記録が無い履歴は `LEGACY_OWNER` として読む。
 */
const SCHEMA_V2 = `
CREATE TABLE entries_v2 (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  body TEXT NOT NULL,
  output_format TEXT NOT NULL CHECK (output_format IN ('pretty', 'minified')),
  output_envelope INTEGER NOT NULL CHECK (output_envelope IN (0, 1)),
  version INTEGER NOT NULL,
  owner TEXT NOT NULL REFERENCES users (username),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  -- 同じ時刻に更新されたエントリの並び順を決める
  last_history_id INTEGER NOT NULL
) STRICT;

CREATE TABLE publications (
  entry_id INTEGER PRIMARY KEY REFERENCES entries_v2 (id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  body TEXT NOT NULL,
  -- 公開版の内容が保存された日時（公開した日時ではない）
  updated_at TEXT NOT NULL,
  -- 「公開」を記録した履歴。公開のたびに変わる
  history_id INTEGER NOT NULL REFERENCES history (id)
) STRICT;
`;

/** 移行の記録の操作者。ユーザー名には使えない文字を含むため、利用者と混同しない。 */
export const MIGRATION_ACTOR = "（システム）";

function migrateToV2(db: DatabaseSync, now: string) {
  db.exec(SCHEMA_V2);
  db.prepare(`
    INSERT INTO entries_v2 SELECT id, name, slug, description, body, output_format, output_envelope,
      version, ?, created_at, updated_at, updated_by, last_history_id FROM entries`).run(
    LEGACY_OWNER,
  );
  db.prepare(`
    INSERT INTO history (at, actor, target_type, target_id, target, operation, version)
    SELECT ?, ?, 'entry', id, slug, 'migrate', version FROM entries ORDER BY id`).run(
    now,
    MIGRATION_ACTOR,
  );
  db.prepare(`
    INSERT INTO history_change (history_id, position, field, before, after)
    SELECT id, 0, 'owner', NULL, ? FROM history WHERE operation = 'migrate'`).run(LEGACY_OWNER);
  db.exec(`
    INSERT INTO history_change (history_id, position, field, before, after)
    SELECT h.id, 1, 'publishedVersion', NULL, CAST(e.version AS TEXT)
    FROM history h JOIN entries e ON e.id = h.target_id
    WHERE h.operation = 'migrate' AND e.published = 1;

    INSERT INTO publications
    SELECT e.id, e.version, e.body, e.updated_at, h.id
    FROM entries e JOIN history h ON h.target_id = e.id AND h.operation = 'migrate'
    WHERE e.published = 1;

    DROP TABLE entries;
    ALTER TABLE entries_v2 RENAME TO entries;
    CREATE INDEX entries_by_update ON entries (updated_at DESC, last_history_id DESC);
  `);
}

/** n 番目の処理が、形式 n のデータを n + 1 にする。 */
const MIGRATIONS: ((db: DatabaseSync, now: string) => void)[] = [
  (db) => db.exec(SCHEMA_V1),
  migrateToV2,
];

/** 最新の形式にする。呼び出し側のトランザクションの中で実行し、途中で止まれば元のままにする。 */
export function migrate(db: DatabaseSync, now: string): { from: number } {
  const from = Number(db.prepare("PRAGMA user_version").get()?.user_version);
  if (from > MIGRATIONS.length)
    throw new Error(`このアプリより新しいデータ形式です（形式 ${from}）`);
  for (const step of MIGRATIONS.slice(from)) step(db, now);
  if (from < MIGRATIONS.length) db.exec(`PRAGMA user_version = ${MIGRATIONS.length}`);
  return { from };
}
