import { AppError } from "~/core/errors";
import {
  diffContent,
  type EntryOperation,
  type Replayed,
  replay,
  restoredContent,
} from "~/core/history";
import { filterEntries, type PublishFilter } from "~/core/listing";
import type { Entry, EntryContent, EntrySettings, EntrySummary, User } from "~/core/types";
import { parseVersion, type RawInput, validateEntry, validateSettings } from "~/core/validation";
import { accept, type Context, type SessionToken } from "./context.server";

type Saved = { entry: Entry; historyId: number };

export function createEntryService(ctx: Context) {
  const { entries, history } = ctx;

  const require = (id: number): Entry => {
    const entry = entries.find(id);
    if (!entry)
      throw new AppError(
        "notFound",
        "エントリが見つかりません。削除された可能性があります（変更履歴から復元できます）",
      );
    return entry;
  };

  const requireVersion = (entry: Entry, raw: string | undefined) => {
    if (accept(parseVersion(raw)) !== entry.version)
      throw new AppError(
        "conflict",
        `競合: 編集中に ${entry.updatedBy} がこのエントリを更新したため、保存しませんでした（現在の version は ${entry.version}）。最新の内容を確認してから、もう一度編集してください`,
      );
  };

  const requireFreeSlug = (slug: string, ownId: number | null) => {
    const holder = entries.findBySlug(slug);
    if (holder && holder.id !== ownId)
      throw new AppError("validation", [
        {
          field: "slug",
          message: `slug「${slug}」は別のエントリ「${holder.name}」が使用しています`,
        },
      ]);
  };

  /** エントリと履歴を必ず組で書く。 */
  const store = (
    actor: User,
    operation: EntryOperation,
    before: Entry | null,
    after: Entry,
    restoredVersion?: number,
  ): Saved => {
    const historyId = history.append({
      at: after.updatedAt,
      actor: actor.username,
      targetType: "entry",
      targetId: after.id,
      target: after.slug,
      ...(before && before.slug !== after.slug ? { previousTarget: before.slug } : {}),
      operation,
      version: after.version,
      ...(restoredVersion === undefined ? {} : { restoredVersion }),
      changes: diffContent(before, after),
    });
    entries.save(after, historyId);
    return { entry: after, historyId };
  };

  const update = (actor: User, before: Entry, content: EntryContent): Entry =>
    store(actor, "update", before, {
      ...before,
      ...content,
      version: before.version + 1,
      updatedAt: ctx.timestamp(),
      updatedBy: actor.username,
    }).entry;

  return {
    list: (token: SessionToken, query: string, status: PublishFilter) =>
      ctx.as(token, "entry:read", (): { entries: EntrySummary[]; total: number } => {
        const all = entries.list();
        return { entries: filterEntries(all, query, status), total: all.length };
      }),

    get: (token: SessionToken, id: number) => ctx.as(token, "entry:read", () => require(id)),

    /** 新規作成の画面を開けるかどうかだけを確かめる。 */
    assertCanCreate: (token: SessionToken) => ctx.as(token, "entry:create", () => undefined),

    getPublic(slug: string): Entry | null {
      const entry = entries.findBySlug(slug);
      return entry?.published ? entry : null;
    },

    create: (token: SessionToken, raw: RawInput<EntryContent>) =>
      ctx.as(token, "entry:create", (actor): Entry => {
        const content = accept(validateEntry(raw));
        requireFreeSlug(content.slug, null);
        const at = ctx.timestamp();
        return store(actor, "create", null, {
          ...content,
          id: entries.nextId(),
          version: 1,
          createdAt: at,
          updatedAt: at,
          updatedBy: actor.username,
        }).entry;
      }),

    update: (
      token: SessionToken,
      id: number,
      version: string | undefined,
      raw: RawInput<EntryContent>,
    ) =>
      ctx.as(token, "entry:update", (actor): Entry => {
        const before = require(id);
        requireVersion(before, version);
        const content = accept(validateEntry(raw, before));
        requireFreeSlug(content.slug, id);
        return update(actor, before, content);
      }),

    /** 公開設定・出力形式・エンベロープだけを変える（F-ENTRY-6）。 */
    updateSettings: (
      token: SessionToken,
      id: number,
      version: string | undefined,
      raw: RawInput<EntrySettings>,
    ) =>
      ctx.as(token, "entry:update", (actor): Entry => {
        const before = require(id);
        requireVersion(before, version);
        return update(actor, before, { ...before, ...accept(validateSettings(raw, before)) });
      }),

    remove: (token: SessionToken, id: number) =>
      ctx.as(token, "entry:delete", (actor): Entry => {
        const entry = require(id);
        history.append({
          at: ctx.timestamp(),
          actor: actor.username,
          targetType: "entry",
          targetId: id,
          target: entry.slug,
          operation: "delete",
          version: entry.version,
          changes: diffContent(entry, null),
        });
        entries.remove(id);
        return entry;
      }),

    /** 指定した履歴の時点の内容を、新しいバージョンとして保存する（F-HIST-4）。 */
    restore: (token: SessionToken, historyId: number) =>
      ctx.as(token, "entry:restore", (actor) => {
        const point = history.find(historyId);
        if (point?.targetType !== "entry")
          throw new AppError("notFound", "復元元の履歴が見つかりません");
        const id = point.targetId;
        const past = replay(history.entryRecords(id, historyId));
        const alive = entries.find(id);
        const current: Replayed | null = alive
          ? { entry: alive, deleted: false }
          : replay(history.entryRecords(id));
        if (!past || !current) throw new Error(`履歴 ${historyId} を再現できません`);
        const content = restoredContent(past.entry, current);
        const holder = entries.findBySlug(content.slug);
        if (holder && holder.id !== id)
          throw new AppError(
            "conflict",
            `slug「${content.slug}」は別のエントリ「${holder.name}」が使用しているため復元できません`,
          );
        const saved = store(
          actor,
          "restore",
          alive,
          {
            ...content,
            id,
            version: current.entry.version + 1,
            createdAt: current.entry.createdAt,
            updatedAt: ctx.timestamp(),
            updatedBy: actor.username,
          },
          point.version,
        );
        return { entry: saved.entry, restoredVersion: point.version, wasDeleted: !alive };
      }),
  };
}
