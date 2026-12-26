import { type Entry, type EntryContent, OUTPUT_FORMATS } from "./types";

export const TARGET_TYPES = ["entry", "user"] as const;
export type TargetType = (typeof TARGET_TYPES)[number];

export type EntryOperation = "create" | "update" | "delete" | "restore";
export type UserOperation = "create" | "role" | "activate" | "deactivate" | "password";

/** 属性 1 つの変更。値は文字列にして記録し、存在しない側は null。 */
export type Change = { field: string; before: string | null; after: string | null };

export type EntryRecord = {
  at: string;
  actor: string;
  targetId: number;
  operation: EntryOperation;
  version: number;
  changes: Change[];
};

/** 履歴画面に表示する 1 件。`truncated` は値を途中まで載せていることを示す。 */
export type HistoryItem = {
  id: number;
  at: string;
  actor: string;
  targetType: TargetType;
  targetId: number;
  target: string;
  previousTarget: string | null;
  operation: EntryOperation | UserOperation;
  version: number;
  restoredVersion: number | null;
  changes: (Change & { truncated: boolean })[];
};
export type HistoryPage = { items: HistoryItem[]; total: number; page: number; pages: number };
/** null の条件では絞り込まない。 */
export type HistoryFilter = {
  targetType: TargetType | null;
  targetId: number | null;
  target: string | null;
  actor: string | null;
};

export const CONTENT_FIELDS = [
  "name",
  "slug",
  "description",
  "body",
  "published",
  "outputFormat",
  "outputEnvelope",
] as const satisfies readonly (keyof EntryContent)[];

/** 変更前後の差分。片方が null なら全属性を記録する（作成・削除・削除済みからの復元）。 */
export function diffContent(before: EntryContent | null, after: EntryContent | null): Change[] {
  return CONTENT_FIELDS.map((field) => ({
    field,
    before: before ? String(before[field]) : null,
    after: after ? String(after[field]) : null,
  })).filter((change) => change.before !== change.after);
}

/** 履歴から求めたエントリ。削除後も最後の内容を保持し、復元に使う。 */
export type Replayed = { entry: Entry; deleted: boolean };

const BLANK: EntryContent = {
  name: "",
  slug: "",
  description: "",
  body: "",
  published: false,
  outputFormat: "pretty",
  outputEnvelope: false,
};

function withChange(content: EntryContent, { field, after }: Change): EntryContent {
  if (after === null) return content;
  switch (field) {
    case "name":
    case "slug":
    case "description":
    case "body":
      return { ...content, [field]: after };
    case "published":
    case "outputEnvelope":
      return { ...content, [field]: after === "true" };
    case "outputFormat":
      return { ...content, outputFormat: OUTPUT_FORMATS.find((f) => f === after) ?? "pretty" };
    default:
      throw new Error(`未知の属性が履歴にあります: ${field}`);
  }
}

export function applyRecord(state: Replayed | null, record: EntryRecord): Replayed {
  if (record.operation === "delete") {
    if (!state) throw new Error("作成されていないエントリの削除が履歴にあります");
    return { ...state, deleted: true };
  }
  const { id, createdAt, version, updatedAt, updatedBy, ...content } = state?.entry ?? {
    ...BLANK,
    id: record.targetId,
    createdAt: record.at,
    version: 0,
    updatedAt: record.at,
    updatedBy: record.actor,
  };
  return {
    entry: {
      ...record.changes.reduce(withChange, content),
      id,
      createdAt,
      version: record.version,
      updatedAt: record.at,
      updatedBy: record.actor,
    },
    deleted: false,
  };
}

/** 履歴を古い順に適用する（F-HIST-6）。 */
export function replay(records: Iterable<EntryRecord>): Replayed | null {
  let state: Replayed | null = null;
  for (const record of records) state = applyRecord(state, record);
  return state;
}

/**
 * 過去の内容に復元したときの新しい内容（F-HIST-4）。slug と公開設定は復元の対象ではない。
 * 削除済みエントリは、意図しない再公開を避けるため非公開で戻す。
 */
export function restoredContent(past: Entry, current: Replayed): EntryContent {
  return {
    name: past.name,
    description: past.description,
    body: past.body,
    outputFormat: past.outputFormat,
    outputEnvelope: past.outputEnvelope,
    slug: current.entry.slug,
    published: current.deleted ? false : current.entry.published,
  };
}
