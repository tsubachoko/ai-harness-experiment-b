import { Form, NavLink, Outlet, useNavigation } from "react-router";
import { AppError } from "~/core/errors";
import { can } from "~/core/permissions";
import { runLoader } from "~/web/http.server";
import type { Route } from "./+types/app-layout";

export const loader = (args: Route.LoaderArgs) =>
  runLoader(args, ({ app, token }) => {
    const user = app.auth.currentUser(token);
    if (!user) throw new AppError("unauthenticated", "ログインしてください");
    return { user };
  });

export default function AppLayout({ loaderData: { user } }: Route.ComponentProps) {
  const navigation = useNavigation();
  return (
    <>
      <a className="skip-link" href="#main">
        本文へ移動
      </a>
      <header className="app-header">
        <strong className="brand">JSON CMS</strong>
        <nav aria-label="メイン">
          <NavLink to="/entries" data-testid="nav-entries">
            エントリ
          </NavLink>
          <NavLink to="/history" data-testid="nav-history">
            変更履歴
          </NavLink>
          {can(user.role, "user:read") && (
            <NavLink to="/users" data-testid="nav-users">
              ユーザー管理
            </NavLink>
          )}
        </nav>
        <Form method="post" action="/logout" className="session">
          <span>
            {user.username}
            <span className="badge">{user.role}</span>
          </span>
          <button type="submit" className="ghost" data-testid="logout">
            ログアウト
          </button>
        </Form>
      </header>
      <main id="main" className="page" tabIndex={-1} aria-busy={navigation.state !== "idle"}>
        <Outlet />
      </main>
    </>
  );
}
