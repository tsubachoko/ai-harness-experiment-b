import { data, Form, Link } from "react-router";
import { DateTime } from "~/components/date-time";
import { useAutoSubmit } from "~/components/hooks";
import { NoticeArea } from "~/components/notice";
import { ReadyFieldset } from "~/components/ready-fieldset";
import { type PublishFilter, parsePublishFilter } from "~/core/listing";
import { can } from "~/core/permissions";
import { takeFlash } from "~/web/cookies.server";
import { runLoader } from "~/web/http.server";
import type { Route } from "./+types/entry-list";

export const loader = (args: Route.LoaderArgs) =>
  runLoader(args, ({ app, token }) => {
    const query = args.url.searchParams.get("q") ?? "";
    const status = parsePublishFilter(args.url.searchParams.get("status"));
    const result = app.entries.list(token, query, status);
    const role = app.auth.currentUser(token)?.role;
    const canCreate = role !== undefined && can(role, "entry:create");
    const { flash, headers } = takeFlash(args.request);
    return data({ ...result, query, status, canCreate, flash }, { headers });
  });

const STATUS_LABELS: Record<PublishFilter, string> = {
  all: "すべて",
  published: "公開のみ",
  unpublished: "非公開のみ",
};

export default function EntryList({ loaderData }: Route.ComponentProps) {
  const { entries, total, query, status, canCreate, flash } = loaderData;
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
            <label htmlFor="status">公開状態</label>
            <select id="status" name="status" defaultValue={status} data-testid="entry-status">
              {Object.entries(STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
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
                >
                  <th scope="row">
                    <Link to={`/entries/${entry.id}`}>{entry.name}</Link>
                  </th>
                  <td>
                    <code>{entry.slug}</code>
                  </td>
                  <td>
                    <span className={`badge ${entry.published ? "on" : "off"}`}>
                      {entry.published ? "公開" : "非公開"}
                    </span>
                  </td>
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
