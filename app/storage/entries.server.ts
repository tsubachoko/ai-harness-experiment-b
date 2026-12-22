import { type Entry, type EntrySummary, OUTPUT_FORMATS } from "~/core/types";
import type { Database } from "./database.server";
import { integer, oneOf, type Row, text } from "./rows.server";

const SUMMARY_COLUMNS =
  "id, name, slug, published, output_format, output_envelope, version, created_at, updated_at, updated_by";

const toSummary = (row: Row): EntrySummary => ({
  id: integer(row, "id"),
  name: text(row, "name"),
  slug: text(row, "slug"),
  published: integer(row, "published") === 1,
  outputFormat: oneOf(row, "output_format", OUTPUT_FORMATS),
  outputEnvelope: integer(row, "output_envelope") === 1,
  version: integer(row, "version"),
  createdAt: text(row, "created_at"),
  updatedAt: text(row, "updated_at"),
  updatedBy: text(row, "updated_by"),
});

const toEntry = (row: Row): Entry => ({
  ...toSummary(row),
  description: text(row, "description"),
  body: text(row, "body"),
});

export function createEntryStore(db: Database) {
  const list = db.prepare(
    `SELECT ${SUMMARY_COLUMNS} FROM entries ORDER BY updated_at DESC, last_history_id DESC`,
  );
  const byId = db.prepare("SELECT * FROM entries WHERE id = ?");
  const bySlug = db.prepare("SELECT * FROM entries WHERE slug = ?");
  const upsert = db.prepare(`
    INSERT INTO entries (id, name, slug, description, body, published, output_format, output_envelope,
      version, created_at, updated_at, updated_by, last_history_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET name = excluded.name, slug = excluded.slug,
      description = excluded.description, body = excluded.body, published = excluded.published,
      output_format = excluded.output_format, output_envelope = excluded.output_envelope,
      version = excluded.version, updated_at = excluded.updated_at, updated_by = excluded.updated_by,
      last_history_id = excluded.last_history_id`);
  const remove = db.prepare("DELETE FROM entries WHERE id = ?");
  // 削除済みの ID を使い回すと別のエントリの履歴と混ざるため、履歴も含めた最大値の次を使う
  const nextId = db.prepare(
    "SELECT coalesce(max(target_id), 0) + 1 AS id FROM history WHERE target_type = 'entry'",
  );

  return {
    list: (): EntrySummary[] => list.all().map(toSummary),
    find(id: number): Entry | null {
      const row = byId.get(id);
      return row ? toEntry(row) : null;
    },
    findBySlug(slug: string): Entry | null {
      const row = bySlug.get(slug);
      return row ? toEntry(row) : null;
    },
    nextId: (): number => integer(nextId.get() ?? {}, "id"),
    save(entry: Entry, historyId: number): void {
      upsert.run(
        entry.id,
        entry.name,
        entry.slug,
        entry.description,
        entry.body,
        Number(entry.published),
        entry.outputFormat,
        Number(entry.outputEnvelope),
        entry.version,
        entry.createdAt,
        entry.updatedAt,
        entry.updatedBy,
        historyId,
      );
    },
    remove(id: number): void {
      remove.run(id);
    },
  };
}
