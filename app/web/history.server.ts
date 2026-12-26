import { AppError } from "~/core/errors";
import { type HistoryFilter, TARGET_TYPES } from "~/core/history";
import { can } from "~/core/permissions";
import { parseId, runAction, runLoader, success } from "./http.server";

type Args = { request: Request; url: URL };

export type HistoryQuery = { type: string; target: string; actor: string };

/** 全体の履歴と、エントリごとの履歴の両方で使う。 */
export const loadHistory = (args: Args, entryParam: string | null) =>
  runLoader(args, ({ app, token }) => {
    const entryId = entryParam === null ? null : parseId(entryParam);
    const get = (name: string) => args.url.searchParams.get(name)?.trim() ?? "";
    const query: HistoryQuery = { type: get("type"), target: get("target"), actor: get("actor") };
    const filter: HistoryFilter = {
      targetType: entryId ? "entry" : (TARGET_TYPES.find((t) => t === query.type) ?? null),
      targetId: entryId,
      // slug もユーザー名も小文字だけなので、大文字で入力されても一致させる
      target: query.target.toLowerCase() || null,
      actor: query.actor || null,
    };
    const page = Math.trunc(Number(get("page")));
    const result = app.history.list(token, filter, page >= 1 && page < 1e9 ? page : 1);
    if (entryId && result.total === 0)
      throw new AppError("notFound", "このエントリの履歴は見つかりません");
    const role = app.auth.currentUser(token)?.role ?? "viewer";
    return { ...result, query, canRestore: can(role, "entry:restore") };
  });

export const restoreFromHistory = (args: Args) =>
  runAction(args, ({ app, token, form }) => {
    const { entry, restoredVersion, wasDeleted } = app.entries.restore(
      token,
      Number(form.historyId) || 0,
    );
    return {
      ok: true as const,
      notice: success(
        `「${entry.slug}」を version ${restoredVersion} の内容に復元し、version ${entry.version} として保存しました${wasDeleted ? "。削除済みだったため、非公開の状態で戻しています" : ""}`,
      ),
    };
  });
