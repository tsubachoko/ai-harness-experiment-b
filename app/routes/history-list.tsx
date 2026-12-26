import { Form } from "react-router";
import { guardNetwork } from "~/components/guard-network";
import { HistoryList, Pagination, TARGET_LABELS } from "~/components/history-list";
import { useAutoSubmit } from "~/components/hooks";
import { NoticeArea } from "~/components/notice";
import { ReadyFieldset } from "~/components/ready-fieldset";
import { loadHistory, restoreFromHistory } from "~/web/history.server";
import type { Route } from "./+types/history-list";

export const loader = (args: Route.LoaderArgs) => loadHistory(args, null);
export const action = (args: Route.ActionArgs) => restoreFromHistory(args);
export const clientAction = ({ serverAction }: Route.ClientActionArgs) =>
  guardNetwork(serverAction);

export default function HistoryPage({ loaderData, actionData }: Route.ComponentProps) {
  const { items, total, page, pages, actors, query, restorable } = loaderData;
  return (
    <>
      <title>変更履歴 | JSON CMS</title>
      <h1>変更履歴</h1>
      <NoticeArea notices={[actionData?.notice]} />
      <Form method="get" className="filters" {...useAutoSubmit()}>
        <ReadyFieldset>
          <div className="field">
            <label htmlFor="type">対象の種別</label>
            <select id="type" name="type" defaultValue={query.type} data-testid="history-type">
              <option value="">すべて</option>
              {Object.entries(TARGET_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="target">対象（slug・ユーザー名）</label>
            <input
              id="target"
              name="target"
              type="search"
              defaultValue={query.target}
              data-testid="history-target"
            />
          </div>
          <div className="field">
            <label htmlFor="actor">操作者</label>
            <select id="actor" name="actor" defaultValue={query.actor} data-testid="history-actor">
              <option value="">すべて</option>
              {actors.map((actor) => (
                <option key={actor}>{actor}</option>
              ))}
            </select>
          </div>
          <button type="submit">絞り込む</button>
        </ReadyFieldset>
      </Form>
      <p className="count" role="status">
        {total} 件
      </p>
      <HistoryList items={items} restorable={restorable} />
      <Pagination page={page} pages={pages} params={query} />
    </>
  );
}
