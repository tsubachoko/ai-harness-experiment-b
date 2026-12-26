import { useEffect, useRef, useState } from "react";
import { Form, Link, type ShouldRevalidateFunctionArgs, useNavigation } from "react-router";
import { guardNetwork } from "~/components/guard-network";
import { NoticeArea } from "~/components/notice";
import { ReadyFieldset } from "~/components/ready-fieldset";
import { UserFields } from "~/components/user-fields";
import { parseId, runAction, runLoader, success } from "~/web/http.server";
import type { Route } from "./+types/user-edit";

export const loader = (args: Route.LoaderArgs) =>
  runLoader(args, ({ app, token }) => ({
    user: app.users.get(token, parseId(args.params.id)),
    isSelf: app.auth.currentUser(token)?.id === Number(args.params.id),
  }));

export const action = (args: Route.ActionArgs) =>
  runAction(args, async ({ app, token, form }) => {
    const id = parseId(args.params.id);
    const { user, operations } = await app.users.update(token, id, form.version, form);
    const notice = success(
      operations.length > 0
        ? `ユーザー「${user.username}」を保存しました${operations.includes("password") ? "（パスワードも変更しました）" : ""}`
        : "変更はありませんでした",
    );
    return { ok: true as const, notice, user };
  });

export const clientAction = ({ serverAction }: Route.ClientActionArgs) =>
  guardNetwork(serverAction);

/** 他の管理者の更新を見せないまま version だけが進むのを防ぐ（entry-edit と同じ理由）。 */
export const shouldRevalidate = ({ currentParams, nextParams }: ShouldRevalidateFunctionArgs) =>
  currentParams.id !== nextParams.id;

export default function UserEdit(props: Route.ComponentProps) {
  return <Editor key={props.loaderData.user.id} {...props} />;
}

function Editor({ loaderData: { user, isSelf }, actionData }: Route.ComponentProps) {
  const [version, setVersion] = useState(user.version);
  if (actionData?.ok && actionData.user.version > version) setVersion(actionData.user.version);

  const form = useRef<HTMLFormElement>(null);
  const succeeded = actionData?.ok ? actionData.notice.seq : null;
  useEffect(() => {
    const password = form.current?.elements.namedItem("password");
    if (succeeded && password instanceof HTMLInputElement) password.value = "";
  }, [succeeded]);

  const busy = useNavigation().state !== "idle";
  return (
    <>
      <title>{`${user.username} の編集 | JSON CMS`}</title>
      <h1>ユーザーの編集</h1>
      <NoticeArea notices={[actionData?.notice]} />
      {isSelf && (
        <p className="hint">
          これはあなた自身のアカウントです。ロールの変更と無効化はできません。パスワードは変更できます。
        </p>
      )}
      <Form
        ref={form}
        method="post"
        noValidate
        autoComplete="off"
        className="panel narrow"
        replace
        preventScrollReset
      >
        <ReadyFieldset>
          <input type="hidden" name="version" value={version} />
          <UserFields
            mode="edit"
            values={{
              username: user.username,
              role: user.role,
              active: user.active,
            }}
            notice={actionData?.notice}
            passwordHint="変更しない場合は空のままにしてください"
          />
          <div className="actions">
            <button type="submit" className="primary" data-testid="user-save" disabled={busy}>
              保存
            </button>
            <Link to="/users" className="button">
              一覧へ戻る
            </Link>
          </div>
        </ReadyFieldset>
      </Form>
    </>
  );
}
