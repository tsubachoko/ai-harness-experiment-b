import { Link } from "react-router";
import { HistoryChanges, HistorySummary } from "~/components/history-list";
import { parseId, runLoader } from "~/web/http.server";
import type { Route } from "./+types/history-detail";

export const loader = (args: Route.LoaderArgs) =>
  runLoader(args, ({ app, token }) => app.history.get(token, parseId(args.params.id)));

export default function HistoryDetail({ loaderData: item }: Route.ComponentProps) {
  return (
    <>
      <title>変更履歴の詳細 | JSON CMS</title>
      <h1>変更履歴の詳細</h1>
      <HistorySummary item={item} />
      <HistoryChanges item={item} />
      <p>
        <Link to="/history">変更履歴一覧へ戻る</Link>
      </p>
    </>
  );
}
