import { Form, Link, useNavigation } from "react-router";
import type { HistoryItem } from "~/core/history";
import { DateTime } from "./date-time";

export const TARGET_LABELS = { entry: "エントリ", user: "ユーザー" } as const;
const OPERATION_LABELS: Record<HistoryItem["operation"], string> = {
  create: "作成",
  update: "更新",
  delete: "削除",
  restore: "復元",
  role: "ロール変更",
  activate: "有効化",
  deactivate: "無効化",
  password: "パスワード変更",
  publish: "公開",
  unpublish: "非公開",
  owner: "担当者変更",
  migrate: "データ移行",
};
const FIELD_LABELS: Record<string, string> = {
  name: "名前",
  slug: "slug",
  description: "説明",
  body: "本文",
  published: "公開（旧設定）",
  publishedVersion: "公開版の version",
  owner: "担当者",
  outputFormat: "出力形式",
  outputEnvelope: "エンベロープ",
  role: "ロール",
  active: "有効",
};

export function HistorySummary({ item }: { item: HistoryItem }) {
  return (
    <p className="history-summary">
      <DateTime iso={item.at} />
      <span className={`badge op-${item.operation}`}>{OPERATION_LABELS[item.operation]}</span>
      <span>
        {TARGET_LABELS[item.targetType]}{" "}
        <code>{item.previousTarget ? `${item.previousTarget} → ${item.target}` : item.target}</code>
      </span>
      {item.targetType === "entry" && <span>version {item.version}</span>}
      {item.restoredVersion !== null && (
        <span>（version {item.restoredVersion} の内容に復元）</span>
      )}
      {item.operation === "owner" &&
        item.changes.map((change) => (
          <span key={change.field}>
            （{change.before} → {change.after}）
          </span>
        ))}
      <span>操作者: {item.actor}</span>
    </p>
  );
}

export function HistoryChanges({ item }: { item: HistoryItem }) {
  if (item.changes.length === 0)
    return (
      <p className="hint">
        {item.operation === "password"
          ? "パスワードの値は記録していません。"
          : "値の変更はありません。"}
      </p>
    );
  return (
    <div className="table-wrap">
      <table className="changes">
        <thead>
          <tr>
            <th scope="col">属性</th>
            <th scope="col">変更前</th>
            <th scope="col">変更後</th>
          </tr>
        </thead>
        <tbody>
          {item.changes.map((change) => (
            <tr key={change.field}>
              <th scope="row">{FIELD_LABELS[change.field] ?? change.field}</th>
              <td>
                <ChangeValue value={change.before} />
              </td>
              <td>
                <ChangeValue value={change.after} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {item.changes.some((c) => c.truncated) && (
        <p>
          長い値は途中まで表示しています。<Link to={`/history/${item.id}`}>全文を表示</Link>
        </p>
      )}
    </div>
  );
}

function ChangeValue({ value }: { value: string | null }) {
  if (value === null) return <span className="hint">（なし）</span>;
  if (value === "") return <span className="hint">（空）</span>;
  return <pre>{value}</pre>;
}

const restoreLabel = (item: HistoryItem) =>
  item.operation === "delete" ? "削除前の内容に復元" : "この内容に復元";

export function HistoryList({
  items,
  restorable,
}: {
  items: HistoryItem[];
  /** 復元の操作を表示するエントリの ID。 */
  restorable: number[];
}) {
  const busy = useNavigation().state !== "idle";
  if (items.length === 0)
    return (
      <p className="empty" data-testid="history-list">
        該当する変更履歴はありません。
      </p>
    );
  return (
    <ol className="history" data-testid="history-list">
      {items.map((item) => (
        <li key={item.id} className="panel" data-testid="history-row">
          <div className="history-head">
            <HistorySummary item={item} />
            {item.targetType === "entry" && restorable.includes(item.targetId) && (
              <Form method="post" replace>
                <input type="hidden" name="historyId" value={item.id} />
                <button
                  type="submit"
                  data-testid="history-restore"
                  disabled={busy}
                  aria-label={`${restoreLabel(item)}（${item.target} version ${item.version}）`}
                >
                  {restoreLabel(item)}
                </button>
              </Form>
            )}
          </div>
          <details>
            <summary>詳細（変更前後の値）</summary>
            <HistoryChanges item={item} />
          </details>
        </li>
      ))}
    </ol>
  );
}

export function Pagination({
  page,
  pages,
  params,
}: {
  page: number;
  pages: number;
  params: Record<string, string>;
}) {
  if (pages <= 1) return null;
  const to = (target: number) => `?${new URLSearchParams({ ...params, page: String(target) })}`;
  return (
    <nav className="pagination" aria-label="ページ">
      {page > 1 && <Link to={to(page - 1)}>← 新しい履歴</Link>}
      <span>
        {page} / {pages} ページ
      </span>
      {page < pages && <Link to={to(page + 1)}>古い履歴 →</Link>}
    </nav>
  );
}
