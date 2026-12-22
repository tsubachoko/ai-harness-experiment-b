import { data, isRouteErrorResponse } from "react-router";
import { NETWORK_ERROR_MESSAGE, type Notice } from "~/core/notice";

/**
 * 状態コードが 400 以上なら、React Router は loader を読み直さない。拒否された操作は何も変えて
 * いないうえ、接続できないときに読み直すと、その失敗でエラー画面に切り替わり入力が失われる。
 */
const SKIP_REVALIDATION = { status: 400 };

/**
 * clientAction からサーバーの action を呼ぶ。通信に失敗しても画面を切り替えず、入力を残したまま
 * 理由を示す。リダイレクトとサーバーが返したエラーはそのまま通す。
 */
export async function guardNetwork<T extends { ok: boolean }>(serverAction: () => Promise<T>) {
  try {
    const result = await serverAction();
    return result.ok ? result : data(result, SKIP_REVALIDATION);
  } catch (error) {
    if (error instanceof Response || isRouteErrorResponse(error)) throw error;
    const notice: Notice = {
      kind: "error",
      problems: [{ message: NETWORK_ERROR_MESSAGE }],
      seq: Date.now(),
    };
    return data({ ok: false as const, notice }, SKIP_REVALIDATION);
  }
}
