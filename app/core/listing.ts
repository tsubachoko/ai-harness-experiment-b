import type { EntrySummary } from "./types";

export const PUBLISH_FILTERS = ["all", "published", "unpublished"] as const;
export type PublishFilter = (typeof PUBLISH_FILTERS)[number];

export const parsePublishFilter = (raw: string | null): PublishFilter =>
  PUBLISH_FILTERS.find((f) => f === raw) ?? "all";

/** name / slug の部分一致（大文字小文字を区別しない）と公開状態での絞り込み（F-LIST-2、F-LIST-3）。 */
export function filterEntries<T extends Pick<EntrySummary, "name" | "slug" | "published">>(
  entries: T[],
  query: string,
  status: PublishFilter,
): T[] {
  const needle = query.trim().toLowerCase();
  return entries.filter(
    (entry) =>
      (status === "all" || entry.published === (status === "published")) &&
      (entry.name.toLowerCase().includes(needle) || entry.slug.includes(needle)),
  );
}
