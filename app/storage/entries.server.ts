import {
  type Entry,
  type EntrySettings,
  type EntrySummary,
  OUTPUT_FORMATS,
  type PublicEntry,
} from "~/core/types";
import type { Database } from "./database.server";
import { integer, nullableInteger, oneOf, type Row, text } from "./rows.server";

const SUMMARY_COLUMNS =
  "e.id, e.name, e.slug, e.output_format, e.output_envelope, e.version, e.owner, e.created_at, e.updated_at, e.updated_by, p.version AS published_version";
const WITH_PUBLICATION = "FROM entries e LEFT JOIN publications p ON p.entry_id = e.id";

const toSettings = (row: Row): EntrySettings => ({
  outputFormat: oneOf(row, "output_format", OUTPUT_FORMATS),
  outputEnvelope: integer(row, "output_envelope") === 1,
});

const toSummary = (row: Row): EntrySummary => ({
  id: integer(row, "id"),
  name: text(row, "name"),
  slug: text(row, "slug"),
  ...toSettings(row),
  version: integer(row, "version"),
  publishedVersion: nullableInteger(row, "published_version"),
  owner: text(row, "owner"),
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
    `SELECT ${SUMMARY_COLUMNS} ${WITH_PUBLICATION} ORDER BY e.updated_at DESC, e.last_history_id DESC`,
  );
  const find = (where: string) =>
    db.prepare(
      `SELECT ${SUMMARY_COLUMNS}, e.description, e.body ${WITH_PUBLICATION} WHERE ${where} = ?`,
    );
  const byId = find("e.id");
  const bySlug = find("e.slug");
  const published = db.prepare(`
    SELECT e.slug, e.output_format, e.output_envelope, p.body, p.version, p.updated_at, p.history_id
    FROM entries e JOIN publications p ON p.entry_id = e.id WHERE e.slug = ?`);
  const upsert = db.prepare(`
    INSERT INTO entries (id, name, slug, description, body, output_format, output_envelope,
      version, owner, created_at, updated_at, updated_by, last_history_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET name = excluded.name, slug = excluded.slug,
      description = excluded.description, body = excluded.body,
      output_format = excluded.output_format, output_envelope = excluded.output_envelope,
      version = excluded.version, updated_at = excluded.updated_at, updated_by = excluded.updated_by,
      last_history_id = excluded.last_history_id`);
  const publish = db.prepare(`
    INSERT OR REPLACE INTO publications (entry_id, version, body, updated_at, history_id)
    SELECT id, version, body, updated_at, ? FROM entries WHERE id = ?`);
  const unpublish = db.prepare("DELETE FROM publications WHERE entry_id = ?");
  const setOwner = db.prepare("UPDATE entries SET owner = ? WHERE id = ?");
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
    /** 公開中なら、公開版の内容と現在の出力設定を返す。 */
    findPublic(slug: string): PublicEntry | null {
      const row = published.get(slug);
      return row
        ? {
            slug: text(row, "slug"),
            ...toSettings(row),
            body: text(row, "body"),
            version: integer(row, "version"),
            updatedAt: text(row, "updated_at"),
            publicationId: integer(row, "history_id"),
          }
        : null;
    },
    nextId: (): number => integer(nextId.get() ?? {}, "id"),
    /** 編集中の内容を書く。既存のエントリの公開版と担当者は変えない。 */
    save(entry: Entry, historyId: number): void {
      upsert.run(
        entry.id,
        entry.name,
        entry.slug,
        entry.description,
        entry.body,
        entry.outputFormat,
        Number(entry.outputEnvelope),
        entry.version,
        entry.owner,
        entry.createdAt,
        entry.updatedAt,
        entry.updatedBy,
        historyId,
      );
    },
    /** 保存されている現在の内容を公開版にする。 */
    publish(id: number, historyId: number): void {
      publish.run(historyId, id);
    },
    unpublish(id: number): void {
      unpublish.run(id);
    },
    setOwner(id: number, owner: string): void {
      setOwner.run(owner, id);
    },
    /** 公開版も同時に消える。 */
    remove(id: number): void {
      remove.run(id);
    },
  };
}
