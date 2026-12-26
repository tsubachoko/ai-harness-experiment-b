import type { Problem } from "./errors";
import { describeJsonError } from "./json";
import { type EntryContent, type EntrySettings, OUTPUT_FORMATS, ROLES, type Role } from "./types";

export type Validated<T> = { ok: true; value: T } | { ok: false; problems: Problem[] };

export const LIMITS = {
  name: 100,
  slug: 64,
  description: 500,
  bodyBytes: 1_000_000,
  passwordMin: 8,
  passwordMax: 72,
} as const;

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const USERNAME = /^[a-z0-9_]{3,32}$/;

/** フォームや直接リクエストから届く、未検証の値。 */
export type RawInput<T> = { [K in keyof T]?: string | undefined };

const characters = (text: string) => [...text].length;
/** フォーム送信時にブラウザが改行を CRLF に変えるため、保存・計数の前に戻す。 */
const normalizeNewlines = (text: string) => text.replace(/\r\n?/g, "\n");

function finish<T>(value: T, problems: Problem[]): Validated<T> {
  return problems.length === 0 ? { ok: true, value } : { ok: false, problems };
}

function checkName(name: string): string | null {
  if (name === "") return "名前は必須です";
  const length = characters(name);
  if (length > LIMITS.name)
    return `名前は ${LIMITS.name} 文字以内で入力してください（現在 ${length} 文字）`;
  return null;
}

function checkSlug(slug: string): string | null {
  if (slug === "") return "slug は必須です";
  if (slug.length > LIMITS.slug)
    return `slug は ${LIMITS.slug} 文字以内で入力してください（現在 ${slug.length} 文字）`;
  if (!SLUG.test(slug))
    return "slug は半角の英小文字・数字を、ハイフン 1 つで区切った形で入力してください（例: site-config）";
  return null;
}

function checkDescription(description: string): string | null {
  const length = characters(description);
  return length > LIMITS.description
    ? `説明は ${LIMITS.description} 文字以内で入力してください（現在 ${length} 文字）`
    : null;
}

function checkBody(body: string): string | null {
  if (body.trim() === "") return "本文は必須です";
  const bytes = new TextEncoder().encode(body).length;
  if (bytes > LIMITS.bodyBytes)
    return `本文は 1 MB（${LIMITS.bodyBytes.toLocaleString("en-US")} バイト）以下にしてください（現在 ${bytes.toLocaleString("en-US")} バイト）`;
  const syntax = describeJsonError(body);
  return syntax ? `本文が正しい JSON ではありません: ${syntax}` : null;
}

function parseBoolean(raw: string | undefined, fallback: boolean): boolean | null {
  if (raw === undefined) return fallback;
  if (raw === "true") return true;
  if (raw === "false") return false;
  return null;
}

/** 出力設定を検証する。送られなかった項目は `current` の値を保つ。 */
export function validateSettings(
  raw: RawInput<EntrySettings>,
  current: EntrySettings,
): Validated<EntrySettings> {
  const problems: Problem[] = [];
  const published = parseBoolean(raw.published, current.published);
  if (published === null) problems.push({ field: "published", message: "公開設定の値が不正です" });
  const outputEnvelope = parseBoolean(raw.outputEnvelope, current.outputEnvelope);
  if (outputEnvelope === null)
    problems.push({ field: "outputEnvelope", message: "エンベロープの値が不正です" });
  const requested = raw.outputFormat ?? current.outputFormat;
  const outputFormat = OUTPUT_FORMATS.find((f) => f === requested);
  if (!outputFormat)
    problems.push({
      field: "outputFormat",
      message: "出力形式は pretty または minified を指定してください",
    });
  return finish(
    {
      published: published ?? current.published,
      outputEnvelope: outputEnvelope ?? current.outputEnvelope,
      outputFormat: outputFormat ?? current.outputFormat,
    },
    problems,
  );
}

export const DEFAULT_SETTINGS: EntrySettings = {
  published: false,
  outputFormat: "pretty",
  outputEnvelope: false,
};

export function validateEntry(
  raw: RawInput<EntryContent>,
  current: EntrySettings = DEFAULT_SETTINGS,
): Validated<EntryContent> {
  const text = {
    name: (raw.name ?? "").trim(),
    slug: raw.slug ?? "",
    description: normalizeNewlines(raw.description ?? ""),
    body: normalizeNewlines(raw.body ?? ""),
  };
  const checks = {
    name: checkName(text.name),
    slug: checkSlug(text.slug),
    description: checkDescription(text.description),
    body: checkBody(text.body),
  };
  const problems: Problem[] = Object.entries(checks).flatMap(([field, message]) =>
    message ? [{ field, message }] : [],
  );
  const settings = validateSettings(raw, current);
  if (!settings.ok) problems.push(...settings.problems);
  return finish({ ...text, ...(settings.ok ? settings.value : current) }, problems);
}

export function parseVersion(raw: string | undefined): Validated<number> {
  return raw !== undefined && /^[1-9]\d{0,14}$/.test(raw)
    ? { ok: true, value: Number(raw) }
    : {
        ok: false,
        problems: [
          { field: "version", message: "編集を始めた時点の version が指定されていません" },
        ],
      };
}

function checkPassword(password: string): string | null {
  if (password === "") return "パスワードは必須です";
  const length = characters(password);
  return length < LIMITS.passwordMin || length > LIMITS.passwordMax
    ? `パスワードは ${LIMITS.passwordMin}〜${LIMITS.passwordMax} 文字で入力してください（現在 ${length} 文字）`
    : null;
}

export type NewUser = { username: string; password: string; role: Role; active: boolean };
/** password が null のときは変更しない。 */
export type UserEdit = { role: Role; active: boolean; password: string | null };

function validateRoleAndActive(
  raw: RawInput<Pick<NewUser, "role" | "active">>,
  current?: Pick<NewUser, "role" | "active">,
) {
  const problems: Problem[] = [];
  const requested = raw.role ?? current?.role;
  const role = ROLES.find((r) => r === requested);
  if (!role)
    problems.push({
      field: "role",
      message: "ロールは admin / editor / viewer から選択してください",
    });
  const active = parseBoolean(raw.active, current?.active ?? true);
  if (active === null) problems.push({ field: "active", message: "有効/無効の値が不正です" });
  return { role: role ?? "viewer", active: active ?? true, problems };
}

export function validateNewUser(raw: RawInput<NewUser>): Validated<NewUser> {
  const username = raw.username ?? "";
  const password = raw.password ?? "";
  const { role, active, problems: rest } = validateRoleAndActive(raw);
  const problems: Problem[] = [];
  if (username === "") problems.push({ field: "username", message: "ユーザー名は必須です" });
  else if (!USERNAME.test(username))
    problems.push({
      field: "username",
      message: "ユーザー名は半角の英小文字・数字・アンダースコア 3〜32 文字で入力してください",
    });
  const passwordProblem = checkPassword(password);
  if (passwordProblem) problems.push({ field: "password", message: passwordProblem });
  return finish({ username, password, role, active }, [...problems, ...rest]);
}

export function validateUserEdit(
  raw: RawInput<Pick<NewUser, "role" | "active" | "password">>,
  current: Pick<NewUser, "role" | "active">,
): Validated<UserEdit> {
  const { role, active, problems } = validateRoleAndActive(raw, current);
  const password = raw.password ? raw.password : null;
  const passwordProblem = password === null ? null : checkPassword(password);
  if (passwordProblem) problems.push({ field: "password", message: passwordProblem });
  return finish({ role, active, password }, problems);
}
