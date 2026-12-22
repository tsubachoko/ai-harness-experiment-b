import { useEffect, useState } from "react";
import {
  data,
  Form,
  Link,
  redirect,
  type ShouldRevalidateFunctionArgs,
  useFetcher,
  useNavigation,
  useSubmit,
} from "react-router";
import { DateTime } from "~/components/date-time";
import { EntryFields } from "~/components/entry-fields";
import { SettingsFields } from "~/components/entry-settings";
import { guardNetwork } from "~/components/guard-network";
import { NoticeArea } from "~/components/notice";
import { ReadyFieldset } from "~/components/ready-fieldset";
import { AppError } from "~/core/errors";
import { ENTRY_INTENTS, type EntryIntent } from "~/core/forms";
import { can } from "~/core/permissions";
import type { Entry, EntrySettings } from "~/core/types";
import { flashCookie, takeFlash } from "~/web/cookies.server";
import { parseId, runAction, runLoader, success } from "~/web/http.server";
import type { Route } from "./+types/entry-edit";

export const loader = (args: Route.LoaderArgs) =>
  runLoader(args, ({ app, token }) => {
    const entry = app.entries.get(token, parseId(args.params.id));
    const role = app.auth.currentUser(token)?.role;
    const canEdit = role !== undefined && can(role, "entry:update");
    const { flash, headers } = takeFlash(args.request);
    return data({ entry, canEdit, flash }, { headers });
  });

type Saved = EntrySettings & Pick<Entry, "version" | "updatedAt" | "updatedBy" | "slug" | "name">;

const savedState = (entry: Entry): Saved => ({
  published: entry.published,
  outputFormat: entry.outputFormat,
  outputEnvelope: entry.outputEnvelope,
  version: entry.version,
  updatedAt: entry.updatedAt,
  updatedBy: entry.updatedBy,
  slug: entry.slug,
  name: entry.name,
});

export const action = (args: Route.ActionArgs) =>
  runAction(args, ({ app, token, form }) => {
    const id = parseId(args.params.id);
    const intent: EntryIntent | undefined = ENTRY_INTENTS.find((i) => i === form.intent);
    switch (intent) {
      case "save": {
        const entry = app.entries.update(token, id, form.version, form);
        const notice = success(`保存しました（version ${entry.version}）`);
        return { ok: true as const, notice, saved: savedState(entry) };
      }
      case "settings": {
        const entry = app.entries.updateSettings(token, id, form.version, form);
        const notice = success(
          `公開と出力の設定を反映しました（${entry.published ? "公開" : "非公開"}、version ${entry.version}）`,
        );
        return { ok: true as const, notice, saved: savedState(entry) };
      }
      case "delete":
        app.entries.remove(token, id);
        throw redirect("/entries", { headers: { "Set-Cookie": flashCookie("entry-deleted") } });
      default:
        throw new AppError("validation", "操作の種類が指定されていません");
    }
  });

export const clientAction = ({ serverAction }: Route.ClientActionArgs) =>
  guardNetwork(serverAction);

/**
 * 保存後に読み直さない。読み直すと、他者の更新を画面に出さないまま version だけが新しくなり、
 * 次の保存で競合を検出できずに上書きしてしまう（F-ENTRY-3）。
 */
export const shouldRevalidate = ({ currentParams, nextParams }: ShouldRevalidateFunctionArgs) =>
  currentParams.id !== nextParams.id;

export default function EntryPage(props: Route.ComponentProps) {
  const { entry, canEdit } = props.loaderData;
  return canEdit ? <Editor key={entry.id} {...props} /> : <Viewer entry={entry} />;
}

const sameSettings = (a: EntrySettings, b: EntrySettings) =>
  a.published === b.published &&
  a.outputFormat === b.outputFormat &&
  a.outputEnvelope === b.outputEnvelope;

function Editor({ loaderData, actionData }: Route.ComponentProps) {
  const { entry, flash } = loaderData;
  const [saved, setSaved] = useState<Saved>(() => savedState(entry));
  const [settings, setSettings] = useState<EntrySettings>(saved);
  const [handledFailure, setHandledFailure] = useState(0);

  const submit = useSubmit();
  const navigating = useNavigation().state !== "idle";
  const settingsFetcher = useFetcher<typeof clientAction>();
  const settingsResult = settingsFetcher.data;

  for (const result of [actionData, settingsResult])
    if (result?.ok && result.saved.version > saved.version) setSaved(result.saved);
  if (settingsResult && !settingsResult.ok && settingsResult.notice.seq > handledFailure) {
    setHandledFailure(settingsResult.notice.seq);
    setSettings(saved);
  }

  const settingsPending = !sameSettings(settings, saved);
  const idle = !navigating && settingsFetcher.state === "idle";
  // 設定の変更は即座に反映する。続けて変更されたときは、前の保存が終わってから最後の値を送る
  useEffect(() => {
    if (!idle || !settingsPending) return;
    settingsFetcher.submit(
      {
        intent: "settings" satisfies EntryIntent,
        version: saved.version,
        published: settings.published,
        outputFormat: settings.outputFormat,
        outputEnvelope: settings.outputEnvelope,
      },
      { method: "post" },
    );
  }, [idle, settingsPending, settings, saved.version, settingsFetcher.submit]);

  const remove = () => {
    if (window.confirm(`エントリ「${saved.name}」を削除しますか？`))
      submit({ intent: "delete" satisfies EntryIntent }, { method: "post", replace: true });
  };

  return (
    <>
      <title>{`${saved.name} の編集 | JSON CMS`}</title>
      <div className="title-row">
        <h1>エントリの編集</h1>
        <Link to="history" className="button" data-testid="entry-history">
          このエントリの履歴
        </Link>
      </div>
      <SavedInfo saved={saved} />
      <NoticeArea notices={[flash, actionData?.notice, settingsResult?.notice]} />
      <Form
        method="post"
        noValidate
        autoComplete="off"
        className="editor"
        replace
        preventScrollReset
      >
        <ReadyFieldset>
          <input type="hidden" name="intent" value={"save" satisfies EntryIntent} />
          <input type="hidden" name="version" value={saved.version} />
          <div className="panel">
            <EntryFields values={entry} notice={actionData?.notice} />
          </div>
          <aside className="panel" aria-busy={settingsPending}>
            <h2>公開と出力</h2>
            <p className="hint">変更すると、保存ボタンを押さなくても直ちに反映されます。</p>
            <SettingsFields value={settings} onChange={setSettings} />
            <PublicUrl saved={saved} />
          </aside>
          <div className="actions">
            <button
              type="submit"
              className="primary"
              data-testid="entry-save"
              disabled={!idle || settingsPending}
            >
              保存
            </button>
            <Link to="/entries" className="button">
              一覧へ戻る
            </Link>
            <button
              type="button"
              className="danger"
              data-testid="entry-delete"
              disabled={!idle}
              onClick={remove}
            >
              削除
            </button>
          </div>
        </ReadyFieldset>
      </Form>
    </>
  );
}

function Viewer({ entry }: { entry: Entry }) {
  return (
    <>
      <title>{`${entry.name} | JSON CMS`}</title>
      <div className="title-row">
        <h1>エントリの内容</h1>
        <Link to="history" className="button" data-testid="entry-history">
          このエントリの履歴
        </Link>
      </div>
      <SavedInfo saved={entry} />
      <div className="editor">
        <div className="panel">
          <EntryFields values={entry} readOnly />
        </div>
        <aside className="panel">
          <h2>公開と出力</h2>
          <dl>
            <dt>公開状態</dt>
            <dd>{entry.published ? "公開" : "非公開"}</dd>
            <dt>出力形式</dt>
            <dd>{entry.outputFormat}</dd>
            <dt>エンベロープ</dt>
            <dd>{entry.outputEnvelope ? "あり" : "なし"}</dd>
          </dl>
          <PublicUrl saved={entry} />
        </aside>
      </div>
    </>
  );
}

function SavedInfo({ saved }: { saved: Pick<Saved, "version" | "updatedAt" | "updatedBy"> }) {
  return (
    <p className="meta" data-testid="entry-meta">
      version <span data-testid="entry-version">{saved.version}</span>・最終更新{" "}
      <DateTime iso={saved.updatedAt} />（{saved.updatedBy}）
    </p>
  );
}

function PublicUrl({ saved }: { saved: Pick<Saved, "published" | "slug"> }) {
  const path = `/api/public/${saved.slug}`;
  return saved.published ? (
    <p>
      公開 URL:{" "}
      <a href={path} target="_blank" rel="noreferrer">
        {path}
      </a>
    </p>
  ) : (
    <p className="hint">非公開のため、{path} は 404 を返します。</p>
  );
}
