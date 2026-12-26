import { data, Form, Link } from "react-router";
import { DateTime } from "~/components/date-time";
import { useAutoSubmit } from "~/components/hooks";
import { NoticeArea } from "~/components/notice";
import { PublicStateBadge, STATE_LABELS } from "~/components/public-state";
import { ReadyFieldset } from "~/components/ready-fieldset";
import { parseStateFilter, STATE_FILTERS } from "~/core/listing";
import { can } from "~/core/permissions";
import { publicState } from "~/core/publication";
import { takeFlash } from "~/web/cookies.server";
import { runLoader } from "~/web/http.server";
import type { Route } from "./+types/entry-list";

export const loader = (args: Route.LoaderArgs) =>
  runLoader(args, ({ app, token }) => {
    const query = args.url.searchParams.get("q") ?? "";
    const state = parseStateFilter(args.url.searchParams.get("state"));
    const mine = args.url.searchParams.get("mine") === "1";
    const result = app.entries.list(token, { query, state, mine });
    const role = app.auth.currentUser(token)?.role;
    const canCreate = role !== undefined && can(role, "entry:create");
    const { flash, headers } = takeFlash(args.request);
    return data({ ...result, query, state, mine, canCreate, flash }, { headers });
  });

const FILTER_LABELS = { all: "すべて", ...STATE_LABELS };

export default function EntryList({ loaderData }: Route.ComponentProps) {
  const { entries, total, query, state, mine, canCreate, flash } = loaderData;
  return (
    <>
      <title>エントリ一覧 | JSON CMS</title>
      <div className="title-row">
        <h1>エントリ</h1>
        {canCreate && (
          <Link to="/entries/new" className="button primary" data-testid="entry-new">
            新規作成
          </Link>
        )}
      </div>
      <NoticeArea notices={[flash]} />
      <Form method="get" className="filters" {...useAutoSubmit()}>
        <ReadyFieldset>
          <div className="field">
            <label htmlFor="q">検索（名前・slug）</label>
            <input id="q" name="q" type="search" defaultValue={query} data-testid="entry-search" />
          </div>
          <div className="field">
            <label htmlFor="state">公開状態</label>
            <select id="state" name="state" defaultValue={state} data-testid="entry-state-filter">
              {STATE_FILTERS.map((value) => (
                <option key={value} value={value}>
                  {FILTER_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
          <div className="check">
            <input
              type="checkbox"
              id="mine"
              name="mine"
              value="1"
              defaultChecked={mine}
              data-testid="entry-mine"
            />
            <label htmlFor="mine">自分の担当のみ</label>
          </div>
          <button type="submit">絞り込む</button>
        </ReadyFieldset>
      </Form>
      <p className="count" role="status">
        {total === entries.length ? `${total} 件` : `${total} 件中 ${entries.length} 件を表示`}
      </p>
      <div className="table-wrap" data-testid="entry-list">
        {entries.length === 0 ? (
          <p className="empty" data-testid="entry-empty">
            {total === 0
              ? `エントリはまだありません。${canCreate ? "「新規作成」から登録できます。" : ""}`
              : "条件に一致するエントリはありません。"}
          </p>
        ) : (
          <table>
            <thead>
              <tr>
                <th scope="col">名前</th>
                <th scope="col">slug</th>
                <th scope="col">公開状態</th>
                <th scope="col">担当者</th>
                <th scope="col">更新日時</th>
                <th scope="col">更新者</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr
                  key={entry.id}
                  className="linked"
                  data-testid="entry-row"
                  data-slug={entry.slug}
                  data-state={publicState(entry)}
                  data-owner={entry.owner}
                >
                  <th scope="row">
                    <Link to={`/entries/${entry.id}`}>{entry.name}</Link>
                  </th>
                  <td>
                    <code>{entry.slug}</code>
                  </td>
                  <td>
                    <PublicStateBadge entry={entry} />
                  </td>
                  <td>{entry.owner}</td>
                  <td>
                    <DateTime iso={entry.updatedAt} />
                  </td>
                  <td>{entry.updatedBy}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
