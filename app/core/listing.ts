import { PUBLIC_STATES, publicState } from "./publication";
import type { EntrySummary } from "./types";

export const STATE_FILTERS = ["all", ...PUBLIC_STATES] as const;
export type StateFilter = (typeof STATE_FILTERS)[number];

/** `owner` が null なら担当者では絞り込まない。 */
export type EntryFilter = { query: string; state: StateFilter; owner: string | null };

export const parseStateFilter = (raw: string | null): StateFilter =>
  STATE_FILTERS.find((f) => f === raw) ?? "all";

type Listed = Pick<EntrySummary, "name" | "slug" | "version" | "publishedVersion" | "owner">;

/**
 * name / slug の部分一致（大文字小文字を区別しない）、公開状態、担当者のすべてを満たすものに絞り込む
 * （F-LIST-2、F-LIST-3、F-OWN-6）。
 */
export function filterEntries<T extends Listed>(entries: T[], filter: EntryFilter): T[] {
  const needle = filter.query.trim().toLowerCase();
  return entries.filter(
    (entry) =>
      (filter.state === "all" || publicState(entry) === filter.state) &&
      (filter.owner === null || entry.owner === filter.owner) &&
      (entry.name.toLowerCase().includes(needle) || entry.slug.includes(needle)),
  );
}
