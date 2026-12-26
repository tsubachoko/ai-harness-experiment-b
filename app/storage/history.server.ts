import {
  type Change,
  ENTRY_OPERATIONS,
  type EntryOperation,
  type EntryRecord,
  type HistoryFilter,
  type HistoryItem,
  type HistoryPage,
  LEGACY_OWNER,
  TARGET_TYPES,
  type TargetType,
  type UserOperation,
} from "~/core/history";
import type { Database } from "./database.server";
import { integer, nullableText, oneOf, type Row, text } from "./rows.server";

const ALL_OPERATIONS = [...ENTRY_OPERATIONS, "role", "activate", "deactivate", "password"] as const;

/** 一覧に載せる値の長さ。本文は 1 件で最大 1 MB あるため、全文は詳細画面で読む。 */
const PREVIEW_LENGTH = 400;

export type NewRecord = {
  at: string;
  actor: string;
  targetType: TargetType;
  targetId: number;
  target: string;
  previousTarget?: string;
  operation: EntryOperation | UserOperation;
  version: number;
  restoredVersion?: number;
  changes: Change[];
};

const toItem = (row: Row, changes: HistoryItem["changes"]): HistoryItem => ({
  id: integer(row, "id"),
  at: text(row, "at"),
  actor: text(row, "actor"),
  targetType: oneOf(row, "target_type", TARGET_TYPES),
  targetId: integer(row, "target_id"),
  target: text(row, "target"),
  previousTarget: nullableText(row, "previous_target"),
  operation: oneOf(row, "operation", ALL_OPERATIONS),
  version: integer(row, "version"),
  restoredVersion: row.restored_version === null ? null : integer(row, "restored_version"),
  changes,
});

export function createHistoryStore(db: Database) {
  const insert = db.prepare(`
    INSERT INTO history (at, actor, target_type, target_id, target, previous_target, operation, version, restored_version)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insertChange = db.prepare(
    "INSERT INTO history_change (history_id, position, field, before, after) VALUES (?, ?, ?, ?, ?)",
  );
  const byId = db.prepare("SELECT * FROM history WHERE id = ?");
  const changesOf = db.prepare(
    "SELECT field, before, after FROM history_change WHERE history_id = ? ORDER BY position",
  );
  const previewsOf = db.prepare(`
    SELECT field, substr(before, 1, :size) AS before, substr(after, 1, :size) AS after,
      coalesce(length(before), 0) > :size OR coalesce(length(after), 0) > :size AS truncated
    FROM history_change WHERE history_id = :id ORDER BY position`);
  const entryRecords = db.prepare(
    "SELECT * FROM history WHERE target_type = 'entry' AND target_id = ? AND id <= ? ORDER BY id",
  );
  // 削除の記録では after が null になるため、最後に担当者だった人は before に残る
  const lastOwner = db.prepare(`
    SELECT coalesce(c.after, c.before) AS owner
    FROM history h JOIN history_change c ON c.history_id = h.id
    WHERE h.target_type = 'entry' AND h.target_id = ? AND c.field = 'owner'
    ORDER BY h.id DESC LIMIT 1`);
  const FILTER = `
    FROM history WHERE (:type IS NULL OR target_type = :type)
      AND (:targetId IS NULL OR target_id = :targetId)
      AND (:actor IS NULL OR actor = :actor)
      AND (:target IS NULL OR instr(target, :target) > 0 OR instr(previous_target, :target) > 0)`;
  const count = db.prepare(`SELECT count(*) AS n ${FILTER}`);
  const page = db.prepare(`SELECT * ${FILTER} ORDER BY id DESC LIMIT :limit OFFSET :offset`);
  const actors = db.prepare("SELECT DISTINCT actor FROM history ORDER BY actor");

  const readChanges = (id: number): Change[] =>
    changesOf.all(id).map((row) => ({
      field: text(row, "field"),
      before: nullableText(row, "before"),
      after: nullableText(row, "after"),
    }));
  const readPreviews = (id: number): HistoryItem["changes"] =>
    previewsOf.all({ id, size: PREVIEW_LENGTH }).map((row) => ({
      field: text(row, "field"),
      before: nullableText(row, "before"),
      after: nullableText(row, "after"),
      truncated: integer(row, "truncated") === 1,
    }));

  return {
    append(record: NewRecord): number {
      const { lastInsertRowid } = insert.run(
        record.at,
        record.actor,
        record.targetType,
        record.targetId,
        record.target,
        record.previousTarget ?? null,
        record.operation,
        record.version,
        record.restoredVersion ?? null,
      );
      const id = Number(lastInsertRowid);
      record.changes.forEach((change, position) => {
        insertChange.run(id, position, change.field, change.before, change.after);
      });
      return id;
    },
    find(id: number): HistoryItem | null {
      const row = byId.get(id);
      const changes = row ? readChanges(id).map((c) => ({ ...c, truncated: false })) : [];
      return row ? toItem(row, changes) : null;
    },
    page(filter: HistoryFilter, pageNumber: number, pageSize: number): HistoryPage {
      const where = {
        type: filter.targetType,
        targetId: filter.targetId,
        actor: filter.actor,
        target: filter.target,
      };
      const total = integer(count.get(where) ?? {}, "n");
      const pages = Math.max(1, Math.ceil(total / pageSize));
      const current = Math.min(pageNumber, pages);
      const rows = page.all({ ...where, limit: pageSize, offset: (current - 1) * pageSize });
      return {
        items: rows.map((row) => toItem(row, readPreviews(integer(row, "id")))),
        total,
        page: current,
        pages,
      };
    },
    actors: (): string[] => actors.all().map((row) => text(row, "actor")),
    /** 最後の担当者。削除済みのエントリでは、削除された時点の担当者。 */
    lastOwner(entryId: number): string {
      const row = lastOwner.get(entryId);
      return row ? text(row, "owner") : LEGACY_OWNER;
    },
    /** エントリの履歴を古い順に 1 件ずつ読む。`until` の履歴までを対象にする。 */
    *entryRecords(entryId: number, until = Number.MAX_SAFE_INTEGER): Generator<EntryRecord> {
      for (const row of entryRecords.iterate(entryId, until)) {
        yield {
          at: text(row, "at"),
          actor: text(row, "actor"),
          targetId: entryId,
          operation: oneOf(row, "operation", ENTRY_OPERATIONS),
          version: integer(row, "version"),
          changes: readChanges(integer(row, "id")),
        };
      }
    },
  };
}
