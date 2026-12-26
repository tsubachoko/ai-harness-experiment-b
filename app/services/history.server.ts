import { AppError } from "~/core/errors";
import type { HistoryFilter } from "~/core/history";
import { canChange } from "~/core/permissions";
import type { Context, SessionToken } from "./context.server";

const PAGE_SIZE = 50;

export function createHistoryService(ctx: Context) {
  const { history } = ctx;
  return {
    list: (token: SessionToken, filter: HistoryFilter, page: number) =>
      ctx.as(token, "history:read", (actor) => {
        const result = history.page(filter, page, PAGE_SIZE);
        const targets = result.items.flatMap((i) => (i.targetType === "entry" ? [i.targetId] : []));
        return {
          ...result,
          actors: history.actors(),
          /** この一覧のエントリのうち、操作者が復元できるもの（F-OWN-2、F-OWN-7）。 */
          restorable: [...new Set(targets)].filter((id) =>
            canChange(actor, "entry:restore", history.lastOwner(id)),
          ),
        };
      }),
    get: (token: SessionToken, id: number) =>
      ctx.as(token, "history:read", () => {
        const item = history.find(id);
        if (!item) throw new AppError("notFound", "履歴が見つかりません");
        return item;
      }),
  };
}
