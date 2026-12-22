import { StrictMode, startTransition } from "react";
import { hydrateRoot } from "react-dom/client";
import { isRouteErrorResponse } from "react-router";
import { HydratedRouter } from "react-router/dom";

declare global {
  interface Window {
    __documentUrl?: string;
    __reactRouterDataRouter?: unknown;
  }
}

const sink = document.querySelector<HTMLMetaElement>('meta[name="error-sink"]')?.content;
/** 画面のエラー表示に切り替わった例外。React Router が受け止めるため、ここで渡さないと収集されない。 */
let report = (_error: unknown): void => undefined;
if (sink) {
  const browser = await import("./observability/browser");
  browser.startErrorCollection(JSON.parse(sink));
  report = browser.reportError;
}

/** 別の文書へ移る途中か。離れる画面の通信はブラウザが中断するが、不具合ではない。 */
let leaving = false;
addEventListener("beforeunload", () => {
  leaving = true;
});
addEventListener("pageshow", () => {
  leaving = false;
});

function onError(error: unknown) {
  // 404 や権限不足は仕様どおりの応答なので、不具合として扱わない
  if (isRouteErrorResponse(error) && error.status < 500) return;
  if (leaving && error instanceof TypeError) return;
  report(error);
}

/**
 * 再読み込みの直後に「戻る」を押すと、サーバーが描画した画面のデータを持ったまま、URL だけが
 * 変わる。React Router はその時点の URL で画面を組み立てて例外になるので、読み込み直す。
 */
const urlChanged = () => location.pathname + location.search !== window.__documentUrl;
addEventListener("popstate", () => {
  if (urlChanged() && !window.__reactRouterDataRouter) location.reload();
});

if (urlChanged()) location.reload();
else
  startTransition(() => {
    hydrateRoot(
      document,
      <StrictMode>
        <HydratedRouter onError={onError} />
      </StrictMode>,
    );
  });
