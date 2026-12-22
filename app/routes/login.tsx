import { data, Form, redirect, useNavigation } from "react-router";
import { Field } from "~/components/field";
import { guardNetwork } from "~/components/guard-network";
import { NoticeArea } from "~/components/notice";
import { safeRedirectPath } from "~/core/forms";
import { getApp } from "~/services/app.server";
import { sessionCookie, sessionToken, takeFlash } from "~/web/cookies.server";
import { failure, runAction } from "~/web/http.server";
import type { Route } from "./+types/login";

export async function loader({ request, url }: Route.LoaderArgs) {
  if ((await getApp()).auth.currentUser(sessionToken(request))) throw redirect("/entries");
  const { flash, headers } = takeFlash(request);
  const expired = url.searchParams.has("expired")
    ? failure([
        {
          message:
            "セッションが無効になりました。直前の操作は行われていません。もう一度ログインしてください（アカウントが無効化された場合はログインできません）",
        },
      ])
    : null;
  return data({ notice: flash ?? expired }, { headers });
}

export const action = (args: Route.ActionArgs) =>
  runAction(args, async ({ app, form }) => {
    const token = await app.auth.login(form.username ?? "", form.password ?? "");
    throw redirect(safeRedirectPath(args.url.searchParams.get("redirectTo")), {
      headers: { "Set-Cookie": sessionCookie(token) },
    });
  });

export const clientAction = ({ serverAction }: Route.ClientActionArgs) =>
  guardNetwork(serverAction);

export default function Login({ loaderData, actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  return (
    <main className="page login">
      <title>ログイン | JSON CMS</title>
      <h1>JSON CMS にログイン</h1>
      <NoticeArea notices={[loaderData.notice, actionData?.notice]} />
      <Form method="post" noValidate className="panel">
        <Field name="username" label="ユーザー名">
          {(props) => (
            <input
              {...props}
              data-testid="login-username"
              autoComplete="username"
              autoCapitalize="none"
            />
          )}
        </Field>
        <Field name="password" label="パスワード">
          {(props) => (
            <input
              {...props}
              type="password"
              data-testid="login-password"
              autoComplete="current-password"
            />
          )}
        </Field>
        <button type="submit" className="primary" data-testid="login-submit" disabled={busy}>
          ログイン
        </button>
      </Form>
    </main>
  );
}
