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
import { PublicationStatus } from "~/components/public-state";
import { ReadyFieldset } from "~/components/ready-fieldset";
import { AppError } from "~/core/errors";
import { ENTRY_INTENTS, type EntryIntent } from "~/core/forms";
import { can, canChange } from "~/core/permissions";
import type { Entry, EntrySettings } from "~/core/types";
import { flashCookie, takeFlash } from "~/web/cookies.server";
import { parseId, runAction, runLoader, success } from "~/web/http.server";
import type { Route } from "./+types/entry-edit";

export const loader = (args: Route.LoaderArgs) =>
  runLoader(args, ({ app, token }) => {
    const entry = app.entries.get(token, parseId(args.params.id));
    const user = app.auth.currentUser(token);
    const { flash, headers } = takeFlash(args.request);
    return data(
      {
        entry,
        canEdit: user !== null && canChange(user, "entry:update", entry.owner),
        /** 編集できるロールなのに、担当者ではないために編集できない。 */
        othersEntry: user !== null && can(user.role, "entry:update") && user.role !== "admin",
        ownerCandidates:
          user && can(user.role, "entry:assign") ? app.entries.ownerCandidates(token) : null,
        flash,
      },
      { headers },
    );
  });

type Saved = EntrySettings &
  Pick<
    Entry,
    "version" | "publishedVersion" | "owner" | "updatedAt" | "updatedBy" | "slug" | "name"
  >;

const savedState = (entry: Entry): Saved => ({
  outputFormat: entry.outputFormat,
  outputEnvelope: entry.outputEnvelope,
  version: entry.version,
  publishedVersion: entry.publishedVersion,
  owner: entry.owner,
  updatedAt: entry.updatedAt,
  updatedBy: entry.updatedBy,
  slug: entry.slug,
  name: entry.name,
});

/**
 * `saved` には、画面に取り込んでよい値だけを入れる。version を照合しない操作（非公開・担当者変更）で
 * version まで返すと、他者の更新を画面に出さないまま、次の保存で上書きしてしまう（F-ENTRY-3）。
 */
const done = (message: string, saved: Partial<Saved>) => ({
  ok: true as const,
  notice: success(message),
  saved,
});

export const action = (args: Route.ActionArgs) =>
  runAction(args, ({ app, token, form }) => {
    const id = parseId(args.params.id);
    const intent: EntryIntent | undefined = ENTRY_INTENTS.find((i) => i === form.intent);
    switch (intent) {
      case "save": {
        const entry = app.entries.update(token, id, form.version, form);
        return done(`保存しました（version ${entry.version}）`, savedState(entry));
      }
      case "settings": {
        const entry = app.entries.updateSettings(token, id, form.version, form);
        return done(`出力の設定を反映しました（version ${entry.version}）`, savedState(entry));
      }
      case "publish": {
        const { version, publishedVersion } = app.entries.publish(token, id, form.version);
        return done(`公開しました（version ${version}）`, { publishedVersion });
      }
      case "unpublish": {
        const { entry, changed } = app.entries.unpublish(token, id);
        const { publishedVersion } = entry;
        return done(changed ? "非公開にしました" : "既に非公開になっています", {
          publishedVersion,
        });
      }
      case "owner": {
        const { entry, changed } = app.entries.assignOwner(token, id, form.owner);
        const { owner } = entry;
        return done(changed ? `担当者を ${owner} に変更しました` : `担当者は既に ${owner} です`, {
          owner,
        });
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
  const { entry, canEdit, othersEntry } = props.loaderData;
  return canEdit ? (
    <Editor key={entry.id} {...props} />
  ) : (
    <Viewer entry={entry} othersEntry={othersEntry} />
  );
}

const sameSettings = (a: EntrySettings, b: EntrySettings) =>
  a.outputFormat === b.outputFormat && a.outputEnvelope === b.outputEnvelope;

function Editor({ loaderData, actionData }: Route.ComponentProps) {
  const { entry, ownerCandidates, flash } = loaderData;
  const [saved, setSaved] = useState<Saved>(() => savedState(entry));
  const [settings, setSettings] = useState<EntrySettings>(saved);
  const [handled, setHandled] = useState(0);
  // 文字入力の回数。最後に保存できた時点から増えていれば、保存していない入力がある
  const [edits, setEdits] = useState({ made: 0, submitted: 0, saved: 0 });

  const submit = useSubmit();
  const navigating = useNavigation().state !== "idle";
  const settingsFetcher = useFetcher<typeof clientAction>();
  const operationFetcher = useFetcher<typeof clientAction>();
  const settingsResult = settingsFetcher.data;

  // 届いた結果を、サーバーが処理した順に 1 度だけ画面へ取り込む
  const results = [actionData, settingsResult, operationFetcher.data]
    .filter((result) => result !== undefined)
    .filter((result) => result.notice.seq > handled)
    .sort((a, b) => a.notice.seq - b.notice.seq);
  const latest = results.at(-1);
  if (latest) {
    setHandled(latest.notice.seq);
    const next: Saved = Object.assign({}, saved, ...results.map((r) => (r.ok ? r.saved : {})));
    setSaved(next);
    for (const result of results) {
      if (result === settingsResult && !result.ok) setSettings(next);
      if (result === actionData && result.ok) setEdits((e) => ({ ...e, saved: e.submitted }));
    }
  }

  const settingsPending = !sameSettings(settings, saved);
  const idle = !navigating && settingsFetcher.state === "idle" && operationFetcher.state === "idle";
  // 設定の変更は即座に反映する。続けて変更されたときは、前の保存が終わってから最後の値を送る
  useEffect(() => {
    if (!idle || !settingsPending) return;
    settingsFetcher.submit(
      {
        intent: "settings" satisfies EntryIntent,
        version: saved.version,
        outputFormat: settings.outputFormat,
        outputEnvelope: settings.outputEnvelope,
      },
      { method: "post" },
    );
  }, [idle, settingsPending, settings, saved.version, settingsFetcher.submit]);

  const operate = (intent: EntryIntent, values: Record<string, string | number> = {}) =>
    operationFetcher.submit({ intent, ...values }, { method: "post" });
  const busy = !idle || settingsPending;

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
      <NoticeArea
        notices={[flash, actionData?.notice, settingsResult?.notice, operationFetcher.data?.notice]}
      />
      <Form
        method="post"
        noValidate
        autoComplete="off"
        className="editor"
        replace
        preventScrollReset
        onSubmit={() => setEdits((e) => ({ ...e, submitted: e.made }))}
      >
        <ReadyFieldset>
          <input type="hidden" name="intent" value={"save" satisfies EntryIntent} />
          <input type="hidden" name="version" value={saved.version} />
          <div className="panel" onInput={() => setEdits((e) => ({ ...e, made: e.made + 1 }))}>
            <EntryFields values={entry} notice={actionData?.notice} />
          </div>
          <div className="side" aria-busy={busy}>
            <section className="panel">
              <h2>公開</h2>
              <PublicationStatus entry={saved} />
              {edits.made > edits.saved && (
                <p className="problem">
                  保存していない入力があります。公開されるのは、保存済みの version {saved.version}{" "}
                  の内容です。
                </p>
              )}
              <div className="actions">
                <button
                  type="button"
                  data-testid="entry-publish"
                  disabled={busy}
                  onClick={() => operate("publish", { version: saved.version })}
                >
                  公開
                </button>
                <button
                  type="button"
                  data-testid="entry-unpublish"
                  disabled={busy || saved.publishedVersion === null}
                  onClick={() => operate("unpublish")}
                >
                  非公開にする
                </button>
              </div>
            </section>
            <section className="panel">
              <h2>出力</h2>
              <p className="hint">
                変更すると、保存や公開をしなくても、配信中の内容に直ちに反映されます。
              </p>
              <SettingsFields value={settings} onChange={setSettings} />
            </section>
            {ownerCandidates && (
              <section className="panel">
                <OwnerField
                  owner={String(operationFetcher.formData?.get("owner") ?? saved.owner)}
                  candidates={ownerCandidates}
                  disabled={busy}
                  onChange={(owner) => operate("owner", { owner })}
                />
              </section>
            )}
          </div>
          <div className="actions">
            <button type="submit" className="primary" data-testid="entry-save" disabled={busy}>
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

/** 担当者の選択。選んだ瞬間に反映する（F-OWN-3）。 */
function OwnerField(props: {
  owner: string;
  candidates: string[];
  disabled: boolean;
  onChange: (owner: string) => void;
}) {
  const { owner, candidates, disabled, onChange } = props;
  return (
    <div className="field">
      <label htmlFor="owner">担当者</label>
      <select
        id="owner"
        data-testid="entry-owner"
        value={owner}
        disabled={disabled}
        aria-describedby="owner-hint"
        onChange={(e) => onChange(e.target.value)}
      >
        {/* 無効化・降格された担当者は、選び直すことはできないが、現在の値として表示する */}
        {!candidates.includes(owner) && (
          <option value={owner} disabled>
            {owner}（現在は編集できないユーザー）
          </option>
        )}
        {candidates.map((username) => (
          <option key={username}>{username}</option>
        ))}
      </select>
      <p className="hint" id="owner-hint">
        選ぶと直ちに反映されます。このエントリを変更できる editor は、担当者だけです。
      </p>
    </div>
  );
}

function Viewer({ entry, othersEntry }: { entry: Entry; othersEntry: boolean }) {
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
      {othersEntry && (
        <p className="panel" data-testid="entry-readonly-reason">
          担当者は {entry.owner} です。変更できるのは担当者と admin だけのため、閲覧のみできます。
        </p>
      )}
      <div className="editor">
        <div className="panel">
          <EntryFields values={entry} readOnly />
        </div>
        <aside className="panel">
          <h2>公開と出力</h2>
          <PublicationStatus entry={entry} />
          <dl>
            <dt>出力形式</dt>
            <dd>{entry.outputFormat}</dd>
            <dt>エンベロープ</dt>
            <dd>{entry.outputEnvelope ? "あり" : "なし"}</dd>
          </dl>
        </aside>
      </div>
    </>
  );
}

function SavedInfo({
  saved,
}: {
  saved: Pick<Saved, "version" | "updatedAt" | "updatedBy" | "owner">;
}) {
  return (
    <p className="meta" data-testid="entry-meta">
      version <span data-testid="entry-version">{saved.version}</span>・最終更新{" "}
      <DateTime iso={saved.updatedAt} />（{saved.updatedBy}）・担当者 {saved.owner}
    </p>
  );
}
