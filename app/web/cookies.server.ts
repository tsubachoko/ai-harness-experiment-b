import type { Notice } from "~/core/notice";
import { SESSION_SECONDS } from "~/services/auth.server";
import type { SessionToken } from "~/services/context.server";

const SESSION = "session";
const FLASH = "flash";
const ATTRIBUTES = "Path=/; HttpOnly; SameSite=Lax";

/** 別の画面へ移動した先で 1 度だけ表示する結果。Cookie には種類だけを入れる。 */
const FLASHES = {
  "entry-created": "エントリを作成しました",
  "entry-deleted": "エントリを削除しました。変更履歴から復元できます",
  "user-created": "ユーザーを作成しました",
  "logged-out": "ログアウトしました",
} as const;
export type FlashKey = keyof typeof FLASHES;

function readCookie(request: Request, name: string): string | null {
  for (const pair of (request.headers.get("Cookie") ?? "").split(";")) {
    const [key, ...value] = pair.trim().split("=");
    if (key === name) return value.join("=") || null;
  }
  return null;
}

export const sessionToken = (request: Request): SessionToken => readCookie(request, SESSION);
export const sessionCookie = (token: string) =>
  `${SESSION}=${token}; ${ATTRIBUTES}; Max-Age=${SESSION_SECONDS}`;
export const clearSessionCookie = `${SESSION}=; ${ATTRIBUTES}; Max-Age=0`;

let lastSeq = 0;
/** 時刻順に必ず増える番号。画面側で、どの結果が最新かを決める。 */
export function nextSeq(): number {
  lastSeq = Math.max(lastSeq + 1, Date.now());
  return lastSeq;
}

export const flashCookie = (key: FlashKey) =>
  `${FLASH}=${key}.${nextSeq()}; ${ATTRIBUTES}; Max-Age=60`;

/** フラッシュを読み出す。`headers` を応答に付けると、次の表示では消える。 */
export function takeFlash(request: Request): { flash: Notice | null; headers: HeadersInit } {
  const [key = "", seq] = (readCookie(request, FLASH) ?? "").split(".");
  const message = Object.hasOwn(FLASHES, key) ? FLASHES[key as FlashKey] : null;
  if (!message) return { flash: null, headers: {} };
  return {
    flash: { kind: "success", problems: [{ message }], seq: Number(seq) || 0 },
    headers: { "Set-Cookie": `${FLASH}=; ${ATTRIBUTES}; Max-Age=0` },
  };
}
