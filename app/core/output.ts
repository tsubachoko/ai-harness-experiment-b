import { formatJson } from "./json";
import type { PublicEntry } from "./types";

/** 公開エンドポイントの応答本文（仕様 4.2）。 */
export function renderPublic(entry: Omit<PublicEntry, "publicationId">): Generator<string> {
  const text = entry.outputEnvelope
    ? `{"slug":${JSON.stringify(entry.slug)},"version":${entry.version},"updatedAt":${JSON.stringify(entry.updatedAt)},"data":${entry.body}}`
    : entry.body;
  return formatJson(text, entry.outputFormat);
}
