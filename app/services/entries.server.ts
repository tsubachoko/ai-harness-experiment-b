import { AppError } from "~/core/errors";
import {
  diffEntry,
  type EntryOperation,
  type Replayed,
  replay,
  restoredEntry,
} from "~/core/history";
import { filterEntries, type StateFilter } from "~/core/listing";
import { canChange, canOwn, type Operation } from "~/core/permissions";
import type {
  Entry,
  EntryContent,
  EntrySettings,
  EntrySummary,
  PublicEntry,
  User,
} from "~/core/types";
import { parseVersion, type RawInput, validateEntry, validateSettings } from "~/core/validation";
import { accept, type Context, type SessionToken } from "./context.server";

/** `mine` なら、操作者が担当するものに絞り込む（F-OWN-6）。 */
export type ListRequest = { query: string; state: StateFilter; mine: boolean };

export function createEntryService(ctx: Context) {
  const { entries, history, users } = ctx;

  const require = (id: number): Entry => {
    const entry = entries.find(id);
    if (!entry)
      throw new AppError(
        "notFound",
        "エントリが見つかりません。削除された可能性があります（変更履歴から復元できます）",
      );
    return entry;
  };

  /** 担当者（または admin）だけに変更を認める（F-OWN-2）。 */
  const requireOwnership = (actor: User, operation: Operation, owner: string) => {
    if (!canChange(actor, operation, owner))
      throw new AppError(
        "forbidden",
        `この操作を行う権限がありません。このエントリの担当者は ${owner} です。変更できるのは担当者と admin だけです`,
      );
  };

  /** 変更する既存のエントリを読み、担当者を確かめる。 */
  const requireOwned = (actor: User, operation: Operation, id: number): Entry => {
    const entry = require(id);
    requireOwnership(actor, operation, entry.owner);
    return entry;
  };

  const requireVersion = (
    entry: Entry,
    raw: string | undefined,
    outcome = "保存しませんでした",
  ) => {
    if (accept(parseVersion(raw)) !== entry.version)
      throw new AppError(
        "conflict",
        `競合: 編集中に ${entry.updatedBy} がこのエントリを更新したため、${outcome}（現在の version は ${entry.version}）。最新の内容を確認してから、もう一度操作してください`,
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

  /** 変更前後の差分を履歴に残し、その ID を返す。`after` が null なら削除。 */
  const record = (
    actor: User,
    operation: EntryOperation,
    before: Entry | null,
    after: Entry | null,
    options: { at?: string; restoredVersion?: number } = {},
  ): number => {
    const subject = after ?? before;
    if (!subject) throw new Error("変更前後のどちらかが必要です");
    const { at = ctx.timestamp(), restoredVersion } = options;
    return history.append({
      at,
      actor: actor.username,
      targetType: "entry",
      targetId: subject.id,
      target: subject.slug,
      ...(before && after && before.slug !== after.slug ? { previousTarget: before.slug } : {}),
      operation,
      version: subject.version,
      ...(restoredVersion === undefined ? {} : { restoredVersion }),
      changes: diffEntry(before, after),
    });
  };

  /** 編集中の内容の保存。エントリと履歴を必ず組で書く。 */
  const store = (
    actor: User,
    operation: "create" | "update" | "restore",
    before: Entry | null,
    after: Entry,
    restoredVersion?: number,
  ): Entry => {
    const options = restoredVersion === undefined ? {} : { restoredVersion };
    entries.save(
      after,
      record(actor, operation, before, after, { at: after.updatedAt, ...options }),
    );
    return after;
  };

  const update = (actor: User, before: Entry, content: EntrySettings | EntryContent): Entry =>
    store(actor, "update", before, {
      ...before,
      ...content,
      version: before.version + 1,
      updatedAt: ctx.timestamp(),
      updatedBy: actor.username,
    });

  return {
    list: (
      token: SessionToken,
      { query = "", state = "all", mine = false }: Partial<ListRequest> = {},
    ) =>
      ctx.as(token, "entry:read", (actor): { entries: EntrySummary[]; total: number } => {
        const all = entries.list();
        const owner = mine ? actor.username : null;
        return { entries: filterEntries(all, { query, state, owner }), total: all.length };
      }),

    get: (token: SessionToken, id: number) => ctx.as(token, "entry:read", () => require(id)),

    /** 新規作成の画面を開けるかどうかだけを確かめる。 */
    assertCanCreate: (token: SessionToken) => ctx.as(token, "entry:create", () => undefined),

    getPublic: (slug: string): PublicEntry | null => entries.findPublic(slug),

    create: (token: SessionToken, raw: RawInput<EntryContent>) =>
      ctx.as(token, "entry:create", (actor): Entry => {
        const content = accept(validateEntry(raw));
        requireFreeSlug(content.slug, null);
        const at = ctx.timestamp();
        return store(actor, "create", null, {
          ...content,
          id: entries.nextId(),
          version: 1,
          publishedVersion: null,
          owner: actor.username,
          createdAt: at,
          updatedAt: at,
          updatedBy: actor.username,
        });
      }),

    update: (
      token: SessionToken,
      id: number,
      version: string | undefined,
      raw: RawInput<EntryContent>,
    ) =>
      ctx.as(token, "entry:update", (actor): Entry => {
        const before = requireOwned(actor, "entry:update", id);
        requireVersion(before, version);
        const content = accept(validateEntry(raw, before));
        requireFreeSlug(content.slug, id);
        return update(actor, before, content);
      }),

    /** 出力形式・エンベロープだけを変える（F-ENTRY-6）。 */
    updateSettings: (
      token: SessionToken,
      id: number,
      version: string | undefined,
      raw: RawInput<EntrySettings>,
    ) =>
      ctx.as(token, "entry:update", (actor): Entry => {
        const before = requireOwned(actor, "entry:update", id);
        requireVersion(before, version);
        return update(actor, before, accept(validateSettings(raw, before)));
      }),

    /**
     * 現在の内容を公開版にする（F-PUB-1、F-PUB-4）。見ていない内容を公開させないため version を
     * 照合する。version・更新日時・更新者は変えない。
     */
    publish: (token: SessionToken, id: number, version: string | undefined) =>
      ctx.as(token, "entry:publish", (actor): Entry => {
        const before = requireOwned(actor, "entry:publish", id);
        requireVersion(before, version, "公開しませんでした");
        const after = { ...before, publishedVersion: before.version };
        entries.publish(id, record(actor, "publish", before, after));
        return after;
      }),

    /** 非公開にする（F-PUB-2）。既に非公開なら、何も変えず履歴にも残さない。 */
    unpublish: (token: SessionToken, id: number) =>
      ctx.as(token, "entry:unpublish", (actor): { entry: Entry; changed: boolean } => {
        const before = requireOwned(actor, "entry:unpublish", id);
        if (before.publishedVersion === null) return { entry: before, changed: false };
        const after = { ...before, publishedVersion: null };
        record(actor, "unpublish", before, after);
        entries.unpublish(id);
        return { entry: after, changed: true };
      }),

    /** 担当者に指定できるユーザー名（F-OWN-3）。 */
    ownerCandidates: (token: SessionToken) =>
      ctx.as(token, "entry:assign", () =>
        users
          .list()
          .filter(canOwn)
          .map((user) => user.username),
      ),

    /** 担当者を変える（F-OWN-3、F-OWN-4）。version は増えない。 */
    assignOwner: (token: SessionToken, id: number, owner: string | undefined) =>
      ctx.as(token, "entry:assign", (actor): { entry: Entry; changed: boolean } => {
        const before = require(id);
        const next = users.list().find((user) => user.username === owner);
        if (!next || !canOwn(next))
          throw new AppError("validation", [
            {
              field: "owner",
              message: `担当者には、有効な editor または admin を指定してください${owner ? `（指定された値: ${owner}）` : ""}`,
            },
          ]);
        if (next.username === before.owner) return { entry: before, changed: false };
        const after = { ...before, owner: next.username };
        record(actor, "owner", before, after);
        entries.setOwner(id, after.owner);
        return { entry: after, changed: true };
      }),

    remove: (token: SessionToken, id: number) =>
      ctx.as(token, "entry:delete", (actor): Entry => {
        const entry = requireOwned(actor, "entry:delete", id);
        record(actor, "delete", entry, null);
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
        const alive = entries.find(id);
        requireOwnership(actor, "entry:restore", alive?.owner ?? history.lastOwner(id));
        const past = replay(history.entryRecords(id, historyId));
        const current: Replayed | null = alive
          ? { entry: alive, deleted: false }
          : replay(history.entryRecords(id));
        if (!past || !current) throw new Error(`履歴 ${historyId} を再現できません`);
        const content = restoredEntry(past.entry, current, actor.username);
        const holder = entries.findBySlug(content.slug);
        if (holder && holder.id !== id)
          throw new AppError(
            "conflict",
            `slug「${content.slug}」は別のエントリ「${holder.name}」が使用しているため復元できません`,
          );
        const entry = store(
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
        return { entry, restoredVersion: point.version, wasDeleted: !alive };
      }),
  };
}
