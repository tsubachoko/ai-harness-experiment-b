import { data, Link } from "react-router";
import { DateTime } from "~/components/date-time";
import { NoticeArea } from "~/components/notice";
import { takeFlash } from "~/web/cookies.server";
import { runLoader } from "~/web/http.server";
import type { Route } from "./+types/user-list";

export const loader = (args: Route.LoaderArgs) =>
  runLoader(args, ({ app, token }) => {
    const users = app.users.list(token);
    const { flash, headers } = takeFlash(args.request);
    return data({ users, flash }, { headers });
  });

export default function UserList({ loaderData: { users, flash } }: Route.ComponentProps) {
  return (
    <>
      <title>ユーザー管理 | JSON CMS</title>
      <div className="title-row">
        <h1>ユーザー管理</h1>
        <Link to="/users/new" className="button primary" data-testid="user-new">
          新規作成
        </Link>
      </div>
      <NoticeArea notices={[flash]} />
      <div className="table-wrap" data-testid="user-list">
        <table>
          <thead>
            <tr>
              <th scope="col">ユーザー名</th>
              <th scope="col">ロール</th>
              <th scope="col">状態</th>
              <th scope="col">作成日時</th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => (
              <tr
                key={user.id}
                className="linked"
                data-testid="user-row"
                data-username={user.username}
              >
                <th scope="row">
                  <Link to={`/users/${user.id}`}>{user.username}</Link>
                </th>
                <td>{user.role}</td>
                <td>
                  <span className={`badge ${user.active ? "on" : "off"}`}>
                    {user.active ? "有効" : "無効"}
                  </span>
                </td>
                <td>
                  <DateTime iso={user.createdAt} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
