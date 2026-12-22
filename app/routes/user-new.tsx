import { Form, Link, redirect, useNavigation } from "react-router";
import { guardNetwork } from "~/components/guard-network";
import { NoticeArea } from "~/components/notice";
import { ReadyFieldset } from "~/components/ready-fieldset";
import { UserFields } from "~/components/user-fields";
import { flashCookie } from "~/web/cookies.server";
import { runAction, runLoader } from "~/web/http.server";
import type { Route } from "./+types/user-new";

export const loader = (args: Route.LoaderArgs) =>
  runLoader(args, ({ app, token }) => {
    app.users.assertCanCreate(token);
    return null;
  });

export const action = (args: Route.ActionArgs) =>
  runAction(args, async ({ app, token, form }) => {
    await app.users.create(token, form);
    throw redirect("/users", { headers: { "Set-Cookie": flashCookie("user-created") } });
  });

export const clientAction = ({ serverAction }: Route.ClientActionArgs) =>
  guardNetwork(serverAction);

export default function UserNew({ actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  return (
    <>
      <title>ユーザーの新規作成 | JSON CMS</title>
      <h1>ユーザーの新規作成</h1>
      <NoticeArea notices={[actionData?.notice]} />
      <Form method="post" noValidate autoComplete="off" className="panel narrow">
        <ReadyFieldset>
          <UserFields mode="new" values={{ active: true }} notice={actionData?.notice} />
          <div className="actions">
            <button type="submit" className="primary" data-testid="user-save" disabled={busy}>
              作成
            </button>
            <Link to="/users" className="button">
              キャンセル
            </Link>
          </div>
        </ReadyFieldset>
      </Form>
    </>
  );
}
