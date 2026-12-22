export const ROLES = ["admin", "editor", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const OUTPUT_FORMATS = ["pretty", "minified"] as const;
export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

export type EntrySettings = {
  published: boolean;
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
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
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
