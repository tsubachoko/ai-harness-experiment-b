import { useState } from "react";
import { Form, Link, redirect, useNavigation } from "react-router";
import { EntryFields } from "~/components/entry-fields";
import { SettingsFields } from "~/components/entry-settings";
import { guardNetwork } from "~/components/guard-network";
import { NoticeArea } from "~/components/notice";
import { ReadyFieldset } from "~/components/ready-fieldset";
import { DEFAULT_SETTINGS } from "~/core/validation";
import { flashCookie } from "~/web/cookies.server";
import { runAction, runLoader } from "~/web/http.server";
import type { Route } from "./+types/entry-new";

export const loader = (args: Route.LoaderArgs) =>
  runLoader(args, ({ app, token }) => {
    app.entries.assertCanCreate(token);
    return null;
  });

export const action = (args: Route.ActionArgs) =>
  runAction(args, ({ app, token, form }) => {
    const { id } = app.entries.create(token, form);
    throw redirect(`/entries/${id}`, { headers: { "Set-Cookie": flashCookie("entry-created") } });
  });

export const clientAction = ({ serverAction }: Route.ClientActionArgs) =>
  guardNetwork(serverAction);

export default function EntryNew({ actionData }: Route.ComponentProps) {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const busy = useNavigation().state !== "idle";
  return (
    <>
      <title>エントリの新規作成 | JSON CMS</title>
      <h1>エントリの新規作成</h1>
      <NoticeArea notices={[actionData?.notice]} />
      <Form method="post" noValidate autoComplete="off" className="editor">
        <ReadyFieldset>
          <div className="panel">
            <EntryFields values={{}} notice={actionData?.notice} />
          </div>
          <aside className="panel">
            <h2>出力</h2>
            <p className="hint">作成した時点では非公開です。作成後の画面で公開できます。</p>
            <SettingsFields value={settings} onChange={setSettings} />
          </aside>
          <div className="actions">
            <button type="submit" className="primary" data-testid="entry-save" disabled={busy}>
              {busy ? "保存中…" : "作成"}
            </button>
            <Link to="/entries" className="button">
              キャンセル
            </Link>
          </div>
        </ReadyFieldset>
      </Form>
    </>
  );
}
