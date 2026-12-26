import { type Entry, type EntryContent, OUTPUT_FORMATS } from "./types";

export const TARGET_TYPES = ["entry", "user"] as const;
export type TargetType = (typeof TARGET_TYPES)[number];

export const ENTRY_OPERATIONS = [
  "create",
  "update",
  "delete",
  "restore",
  "publish",
  "unpublish",
  "owner",
  "migrate",
] as const;
export type EntryOperation = (typeof ENTRY_OPERATIONS)[number];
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

/** 履歴に変更前後の値を残す属性。日時・更新者・version は履歴そのものから分かる。 */
type Recorded = EntryContent & Pick<Entry, "publishedVersion" | "owner">;
const RECORDED_FIELDS = [
  "name",
  "slug",
  "description",
  "body",
  "outputFormat",
  "outputEnvelope",
  "publishedVersion",
  "owner",
] as const satisfies readonly (keyof Recorded)[];

/** 変更前後の差分。片方が null なら全属性を記録する（作成・削除・削除済みからの復元）。 */
export function diffEntry(before: Recorded | null, after: Recorded | null): Change[] {
  const recorded = (entry: Recorded | null, field: keyof Recorded) => {
    const value = entry?.[field] ?? null;
    return value === null ? null : String(value);
  };
  return RECORDED_FIELDS.map((field) => ({
    field,
    before: recorded(before, field),
    after: recorded(after, field),
  })).filter((change) => change.before !== change.after);
}

/** 履歴から求めたエントリ。削除後も最後の内容を保持し、復元に使う。 */
export type Replayed = { entry: Entry; deleted: boolean };

/** 担当者を持たなかった旧仕様のエントリの担当者（N-7）。 */
export const LEGACY_OWNER = "admin";

const BLANK: Recorded = {
  name: "",
  slug: "",
  description: "",
  body: "",
  outputFormat: "pretty",
  outputEnvelope: false,
  publishedVersion: null,
  // 新しい履歴は作成時に必ず担当者を記録するため、これが残るのは旧仕様の履歴だけ
  owner: LEGACY_OWNER,
};

function withChange(content: Recorded, { field, after }: Change): Recorded {
  if (field === "publishedVersion")
    return { ...content, publishedVersion: after === null ? null : Number(after) };
  // 旧仕様の公開設定。移行の記録（migrate）が publishedVersion に置き換える
  if (field === "published") return content;
  if (after === null) return content;
  switch (field) {
    case "name":
    case "slug":
    case "description":
    case "body":
    case "owner":
      return { ...content, [field]: after };
    case "outputEnvelope":
      return { ...content, outputEnvelope: after === "true" };
    case "outputFormat":
      return { ...content, outputFormat: OUTPUT_FORMATS.find((f) => f === after) ?? "pretty" };
    default:
      throw new Error(`未知の属性が履歴にあります: ${field}`);
  }
}

/** 内容を保存し、version を増やす操作。それ以外は更新日時と更新者を変えない。 */
const SAVES_CONTENT: ReadonlySet<EntryOperation> = new Set(["create", "update", "restore"]);

export function applyRecord(state: Replayed | null, record: EntryRecord): Replayed {
  if (record.operation === "delete") {
    if (!state) throw new Error("作成されていないエントリの削除が履歴にあります");
    // 削除されたエントリは公開中ではない（F-PUB-5）。担当者は復元の可否に使うため残す
    return { entry: { ...state.entry, publishedVersion: null }, deleted: true };
  }
  const { id, createdAt, version, updatedAt, updatedBy, ...content } = state?.entry ?? {
    ...BLANK,
    id: record.targetId,
    createdAt: record.at,
    version: 0,
    updatedAt: record.at,
    updatedBy: record.actor,
  };
  const saves = SAVES_CONTENT.has(record.operation);
  return {
    entry: {
      ...record.changes.reduce(withChange, content),
      id,
      createdAt,
      version: record.version,
      updatedAt: saves ? record.at : updatedAt,
      updatedBy: saves ? record.actor : updatedBy,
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
 * 過去の内容に復元したときの新しい状態（F-HIST-4）。slug・公開状態・担当者は復元の対象ではない。
 * 削除済みエントリは非公開で戻し、復元した人を担当者にする（F-PUB-6、F-OWN-7）。
 */
export function restoredEntry(past: Entry, current: Replayed, actor: string): Recorded {
  return {
    name: past.name,
    description: past.description,
    body: past.body,
    outputFormat: past.outputFormat,
    outputEnvelope: past.outputEnvelope,
    slug: current.entry.slug,
    publishedVersion: current.entry.publishedVersion,
    owner: current.deleted ? actor : current.entry.owner,
  };
}
