import { Link } from "react-router";
import { guardNetwork } from "~/components/guard-network";
import { HistoryList, Pagination } from "~/components/history-list";
import { NoticeArea } from "~/components/notice";
import { loadHistory, restoreFromHistory } from "~/web/history.server";
import type { Route } from "./+types/entry-history";

export const loader = (args: Route.LoaderArgs) => loadHistory(args, args.params.id);
export const action = (args: Route.ActionArgs) => restoreFromHistory(args);
export const clientAction = ({ serverAction }: Route.ClientActionArgs) =>
  guardNetwork(serverAction);

export default function EntryHistory({ loaderData, actionData, params }: Route.ComponentProps) {
  const { items, total, page, pages, restorable } = loaderData;
  const slug = items[0]?.target;
  return (
    <>
      <title>{`${slug} の変更履歴 | JSON CMS`}</title>
      <div className="title-row">
        <h1>
          <code>{slug}</code> の変更履歴
        </h1>
        <Link to={`/entries/${params.id}`} className="button">
          エントリへ戻る
        </Link>
      </div>
      <NoticeArea notices={[actionData?.notice]} />
      <p className="count">{total} 件</p>
      <HistoryList items={items} restorable={restorable} />
      <Pagination page={page} pages={pages} params={{}} />
    </>
  );
}
