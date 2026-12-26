/** フォームの項目名とサーバー側の解釈で共有する、操作の種類。 */
export const ENTRY_INTENTS = [
  "save",
  "settings",
  "publish",
  "unpublish",
  "owner",
  "delete",
] as const;
export type EntryIntent = (typeof ENTRY_INTENTS)[number];

/** ログイン後の移動先。外部サイトへの誘導を防ぐため、このサイト内のパスだけを認める。 */
export function safeRedirectPath(raw: string | null): string {
  const fallback = "/entries";
  if (!raw?.startsWith("/")) return fallback;
  const base = "http://internal.invalid";
  const url = URL.canParse(raw, base) ? new URL(raw, base) : null;
  return url?.origin === base ? url.pathname + url.search : fallback;
}
