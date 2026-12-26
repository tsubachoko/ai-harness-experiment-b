import { Link } from "react-router";
import { latestNotice, type Notice } from "~/core/notice";

/** 操作結果。複数の結果のうち最新のものだけを、画面の同じ場所に表示する。 */
export function NoticeArea({ notices }: { notices: (Notice | null | undefined)[] }) {
  const notice = latestNotice(...notices);
  return (
    <div className="notice-area" aria-live="polite">
      {notice && (
        <div
          key={notice.seq}
          className={`notice notice-${notice.kind}`}
          role={notice.kind === "error" ? "alert" : "status"}
          data-testid={notice.kind === "error" ? "message-error" : "message-success"}
        >
          {notice.problems.length === 1 ? (
            <p>{notice.problems[0]?.message}</p>
          ) : (
            <ul>
              {notice.problems.map((problem) => (
                <li key={problem.message}>{problem.message}</li>
              ))}
            </ul>
          )}
          {notice.code === "conflict" && (
            <p>
              <Link to="." reloadDocument>
                最新の内容を読み込む
              </Link>
              （入力中の内容は破棄されます）
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** 最新の結果が失敗なら、その項目の説明を返す。 */
export function problemFor(field: string, ...notices: (Notice | null | undefined)[]) {
  const notice = latestNotice(...notices);
  return notice?.kind === "error"
    ? notice.problems.find((p) => p.field === field)?.message
    : undefined;
}
