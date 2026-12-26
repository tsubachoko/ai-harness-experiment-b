export const ROLES = ["admin", "editor", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const OUTPUT_FORMATS = ["pretty", "minified"] as const;
export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

/** 出力設定。公開版ではなくエントリに属し、変更は直ちに配信へ反映される（F-ENTRY-6）。 */
export type EntrySettings = {
  outputFormat: OutputFormat;
  outputEnvelope: boolean;
};

export type EntryContent = EntrySettings & {
  name: string;
  slug: string;
  description: string;
  body: string;
};

export type Entry = EntryContent & {
  id: number;
  version: number;
  /** 公開版の version。null は非公開。 */
  publishedVersion: number | null;
  /** 担当者のユーザー名。 */
  owner: string;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
};

/** 公開エンドポイントが返すもの。内容は公開版、出力設定と slug は現在のもの。 */
export type PublicEntry = Pick<Entry, "slug" | "body" | "updatedAt"> &
  EntrySettings & {
    version: number;
    /** 「公開」操作ごとに異なる番号（履歴の ID）。 */
    publicationId: number;
  };

export type EntrySummary = Omit<Entry, "body" | "description">;

export type User = {
  id: number;
  username: string;
  role: Role;
  active: boolean;
  version: number;
  createdAt: string;
};

export type Actor = Pick<User, "id" | "username" | "role">;
