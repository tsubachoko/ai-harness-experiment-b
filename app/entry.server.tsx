import { PassThrough } from "node:stream";
import { createReadableStreamFromReadable } from "@react-router/node";
import { isbot } from "isbot";
import { renderToPipeableStream } from "react-dom/server";
import {
  type EntryContext,
  type HandleErrorFunction,
  isRouteErrorResponse,
  ServerRouter,
} from "react-router";
import { getApp } from "~/services/app.server";
import { reportError } from "~/web/report.server";

// 待ち受けを始める前にデータを初期化する。失敗したら起動しない（/healthz が 200 を返さない）
await getApp();

const RENDER_TIMEOUT_MS = 6_000;

export const handleError: HandleErrorFunction = (error, { request }) => {
  // 対応していないメソッドなど、利用者側の誤りは不具合として扱わない
  const clientError = isRouteErrorResponse(error) && error.status < 500;
  if (!request.signal.aborted && !clientError) reportError(error);
};

export default function handleRequest(
  request: Request,
  status: number,
  headers: Headers,
  routerContext: EntryContext,
) {
  headers.set("Content-Type", "text/html; charset=utf-8");
  // ログアウト後に「戻る」で保護された画面を見せない
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "same-origin");
  if (request.method === "HEAD") return new Response(null, { status, headers });

  return new Promise<Response>((resolve, reject) => {
    let responseStatus = status;
    let shellRendered = false;
    const timeout = setTimeout(() => abort(), RENDER_TIMEOUT_MS);
    const ready = isbot(request.headers.get("User-Agent")) ? "onAllReady" : "onShellReady";
    const { pipe, abort } = renderToPipeableStream(
      <ServerRouter context={routerContext} url={request.url} />,
      {
        [ready]() {
          shellRendered = true;
          const body = new PassThrough({
            final(callback) {
              clearTimeout(timeout);
              callback();
            },
          });
          pipe(body);
          resolve(
            new Response(createReadableStreamFromReadable(body), {
              headers,
              status: responseStatus,
            }),
          );
        },
        onShellError: reject,
        onError(error: unknown) {
          responseStatus = 500;
          if (shellRendered) reportError(error);
        },
      },
    );
  });
}
