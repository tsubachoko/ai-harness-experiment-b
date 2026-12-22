import type { ErrorCode, Problem } from "./errors";

/** 操作結果の表示。`seq` が大きいものほど新しい。 */
export type Notice = {
  kind: "success" | "error";
  problems: Problem[];
  seq: number;
  code?: ErrorCode;
};

export function latestNotice(...notices: (Notice | null | undefined)[]): Notice | null {
  return notices.reduce<Notice | null>(
    (latest, notice) => (notice && (!latest || notice.seq > latest.seq) ? notice : latest),
    null,
  );
}

export const NETWORK_ERROR_MESSAGE =
  "サーバーに接続できないため、操作を完了できませんでした。入力内容は画面に残っています。接続を確認してから、もう一度お試しください";
