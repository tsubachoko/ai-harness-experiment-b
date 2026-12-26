import type { Entry, PublicEntry } from "./types";

export const PUBLIC_STATES = ["unpublished", "published", "stale"] as const;
export type PublicState = (typeof PUBLIC_STATES)[number];

/** エントリの公開状態（変更書 3.1）。 */
export function publicState(entry: Pick<Entry, "version" | "publishedVersion">): PublicState {
  if (entry.publishedVersion === null) return "unpublished";
  return entry.publishedVersion === entry.version ? "published" : "stale";
}

/**
 * 応答本文の ETag（F-API-1）。本文を決めるすべての値を並べるので、どれかが変われば必ず変わる。
 * 公開版の内容は `publicationId` と保存日時で表す。内容が同じでも公開し直せば別の値になる（F-API-4）。
 */
export function publicEtag(entry: Omit<PublicEntry, "body">): string {
  const parts = [
    entry.publicationId,
    entry.version,
    Date.parse(entry.updatedAt).toString(36),
    entry.outputFormat,
    entry.outputEnvelope ? "envelope" : "plain",
    entry.slug,
  ];
  return `"${parts.join(".")}"`;
}

/** `If-None-Match` に現在の ETag が含まれるか（RFC 9110 13.1.2。弱い比較）。 */
export function matchesEtag(ifNoneMatch: string | null, etag: string): boolean {
  if (ifNoneMatch === null) return false;
  if (ifNoneMatch.trim() === "*") return true;
  return ifNoneMatch.split(",").some((tag) => tag.trim().replace(/^W\//, "") === etag);
}
