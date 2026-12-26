import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { type EntryRecord, type Replayed, replay } from "~/core/history";
import { createEntryStore } from "~/storage/entries.server";
import { createHistoryStore } from "~/storage/history.server";

/**
 * 保存されているデータの矛盾を列挙する。テスト専用。アプリとは別の接続で読む。
 *
 * - 履歴を古い順に適用した結果が、現在の状態（公開版の version と担当者を含む）と一致する（F-HIST-6）
 * - 公開版の本文と日時が、「公開」した時点の内容と一致し、編集中の内容より新しくない（F-PUB-3）
 */
export function inspectData(dir: string): {
  problems: string[];
  entries: number;
  published: number;
} {
  const db = new DatabaseSync(`${dir}/cms.sqlite`, { readOnly: true });
  try {
    const problems: string[] = [];
    const check = (ok: boolean, message: string) => {
      if (!ok) problems.push(message);
    };
    const integrity = db.prepare("PRAGMA integrity_check").get()?.integrity_check;
    check(integrity === "ok", `データベースの破損: ${integrity}`);
    check(db.prepare("PRAGMA foreign_key_check").all().length === 0, "参照先の無い行がある");

    const entries = createEntryStore(db);
    const history = createHistoryStore(db);
    const describe = (state: Replayed | null) => JSON.stringify(state)?.slice(0, 500);
    const ids = db
      .prepare("SELECT DISTINCT target_id AS id FROM history WHERE target_type = 'entry'")
      .all()
      .map((row) => Number(row.id));
    for (const id of ids) {
      const records: EntryRecord[] = [...history.entryRecords(id)];
      const replayed = replay(records);
      const stored = entries.find(id);
      check(
        stored
          ? isDeepStrictEqual(replayed, { entry: stored, deleted: false })
          : !!replayed?.deleted,
        `エントリ ${id}: 履歴を適用した結果が現在の状態と違う: ${describe(replayed)}`,
      );
      check(
        history.lastOwner(id) === replayed?.entry.owner,
        `エントリ ${id}: 最後の担当者が履歴と違う`,
      );
    }
    const live = entries.list();
    check(
      live.every((entry) => ids.includes(entry.id)),
      "履歴の無いエントリがある",
    );

    const publications = db.prepare("SELECT * FROM publications").all();
    for (const row of publications) {
      const id = Number(row.entry_id);
      const operation = history.find(Number(row.history_id))?.operation;
      const at = replay(history.entryRecords(id, Number(row.history_id)))?.entry;
      check(operation === "publish" || operation === "migrate", `公開版 ${id}: 公開の履歴が無い`);
      check(
        isDeepStrictEqual(
          [at?.version, at?.body, at?.updatedAt],
          [row.version, row.body, row.updated_at],
        ),
        `公開版 ${id}: 公開した時点の内容と違う`,
      );
      check(
        Number(row.version) <= (entries.find(id)?.version ?? 0),
        `公開版 ${id}: 編集中の内容より新しい`,
      );
    }
    return { problems, entries: live.length, published: publications.length };
  } finally {
    db.close();
  }
}
