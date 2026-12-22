import { data, redirect } from "react-router";
import { AppError, type ErrorCode, type Problem } from "~/core/errors";
import type { Notice } from "~/core/notice";
import { type App, getApp } from "~/services/app.server";
import type { SessionToken } from "~/services/context.server";
import { clearSessionCookie, nextSeq, sessionToken } from "./cookies.server";
import { reportError } from "./report.server";

const STATUS: Record<ErrorCode, number> = {
  unauthenticated: 401,
  forbidden: 403,
  notFound: 404,
  validation: 400,
  conflict: 409,
  rule: 400,
  tooLarge: 413,
};

/** 本文 1 MB（URL エンコードで最大 3 倍）と他の項目が収まる大きさ。 */
const MAX_REQUEST_BYTES = 4_000_000;

type Services = { app: App; token: SessionToken };

export const success = (message: string): Notice => ({
  kind: "success",
  problems: [{ message }],
  seq: nextSeq(),
});
export const failure = (problems: Problem[], code?: ErrorCode): Notice => ({
  kind: "error",
  problems,
  seq: nextSeq(),
  ...(code ? { code } : {}),
});

function toLogin(request: Request, returnTo: string | null) {
  const params = new URLSearchParams();
  if (returnTo) params.set("redirectTo", returnTo);
  if (sessionToken(request) === null) return redirect(`/login?${params}`);
  params.set("expired", "1");
  return redirect(`/login?${params}`, { headers: { "Set-Cookie": clearSessionCookie } });
}

/** loader の処理を実行し、拒否をログイン画面への移動またはエラー画面に変える。 */
export async function runLoader<T>(
  { request, url }: { request: Request; url: URL },
  run: (services: Services) => T | Promise<T>,
): Promise<T> {
  try {
    return await run({ app: await getApp(), token: sessionToken(request) });
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    if (error.code === "unauthenticated") throw toLogin(request, url.pathname + url.search);
    throw data(error.message, { status: STATUS[error.code] });
  }
}

/**
 * action の処理を実行し、拒否と想定外の例外を、画面に表示できる結果に変える。
 * エラー画面に切り替えないのは、入力中の内容を失わせないため。
 */
export async function runAction<T extends { ok: true }>(
  { request, url }: { request: Request; url: URL },
  run: (services: Services & { form: Form }) => T | Promise<T>,
) {
  const fail = (problems: Problem[], status: number, code?: ErrorCode) =>
    data({ ok: false as const, notice: failure(problems, code) }, { status });
  try {
    const app = await getApp();
    const token = sessionToken(request);
    return await run({ app, token, form: await readForm(request) });
  } catch (error) {
    if (error instanceof Response) throw error;
    if (!(error instanceof AppError)) {
      reportError(error);
      return fail(
        [
          {
            message:
              "サーバーで問題が発生したため、操作を完了できませんでした。もう一度お試しください",
          },
        ],
        500,
      );
    }
    if (error.code === "unauthenticated") throw toLogin(request, url.pathname);
    return fail(error.problems, STATUS[error.code], error.code);
  }
}

export type Form = { [name: string]: string | undefined };

async function readForm(request: Request): Promise<Form> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  // 上限を超えても最後まで読み捨てる。途中で応答すると、ブラウザは理由を表示できず接続エラーになる
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size <= MAX_REQUEST_BYTES) chunks.push(chunk);
    else chunks.length = 0;
  }
  if (size > MAX_REQUEST_BYTES)
    throw new AppError("tooLarge", [
      {
        field: "body",
        message: "送信された内容が大きすぎます。本文は 1 MB（1,000,000 バイト）以下にしてください",
      },
    ]);
  const parsed = await new Response(Buffer.concat(chunks), {
    headers: { "Content-Type": request.headers.get("Content-Type") ?? "" },
  })
    .formData()
    .catch(() => {
      throw new AppError("validation", "フォームとして解釈できない送信内容です");
    });
  const form: Form = {};
  // 同じ名前が複数あれば最後を使う（チェックボックスの前に置いた「OFF」の値を上書きする）
  for (const [name, value] of parsed) if (typeof value === "string") form[name] = value;
  return form;
}

export function parseId(raw: string | undefined): number {
  if (raw && /^[1-9]\d{0,14}$/.test(raw)) return Number(raw);
  throw new AppError("notFound", "指定された対象は見つかりません");
}
