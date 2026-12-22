import { AppError } from "~/core/errors";
import type { HistoryFilter } from "~/core/history";
import type { Context, SessionToken } from "./context.server";

const PAGE_SIZE = 50;

export function createHistoryService(ctx: Context) {
  const { history } = ctx;
  return {
    list: (token: SessionToken, filter: HistoryFilter, page: number) =>
      ctx.as(token, "history:read", () => ({
        ...history.page(filter, page, PAGE_SIZE),
        actors: history.actors(),
      })),
    get: (token: SessionToken, id: number) =>
      ctx.as(token, "history:read", () => {
        const item = history.find(id);
        if (!item) throw new AppError("notFound", "履歴が見つかりません");
        return item;
      }),
  };
}
