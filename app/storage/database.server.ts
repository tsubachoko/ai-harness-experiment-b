import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "./migrations.server";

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
 * データベースを開く。空なら初期化して `seed` を呼び、旧い形式なら移行する。どちらも 1 つの
 * トランザクションで行うため、途中で停止しても、次の起動で元の状態からやり直せる（N-1、N-7）。
 */
export function openDatabase(dataDir: string, now: string, seed: (db: Database) => void): Database {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, "cms.sqlite"));
  // 完了を返した操作を電源断でも失わないよう、コミットごとに同期する
  db.exec(
    "PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;",
  );
  transaction(db, () => {
    if (migrate(db, now).from === 0) seed(db);
  });
  return db;
}
