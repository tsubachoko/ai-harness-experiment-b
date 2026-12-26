import { Links, Meta, Outlet, Scripts, ScrollRestoration } from "react-router";
import { PageError } from "~/components/page-error";
import { browserSinkConfig, tagRequest } from "~/web/report.server";
import type { Route } from "./+types/root";
import "./app.css";

export const middleware: Route.MiddlewareFunction[] = [({ request }) => tagRequest(request)];

export function loader({ request }: Route.LoaderArgs) {
  return {
    // ローカルで使う前提なので、サーバーの時間帯を利用者の時間帯とみなす
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    errorSink: browserSinkConfig(request),
  };
}

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link
          rel="icon"
          href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'><rect width='16' height='16' rx='3' fill='%231f4e79'/><path d='M6 4C4 4 5 8 3 8c2 0 1 4 3 4M10 4c2 0 1 4 3 4-2 0-1 4-3 4' stroke='white' fill='none'/></svg>"
        />
        {/* サーバーが描画した URL。entry.client.tsx が、起動までに URL が変わったかを調べるのに使う */}
        <script suppressHydrationWarning>
          {"window.__documentUrl=location.pathname+location.search"}
        </script>
        <Meta />
        <Links />
      </head>
      <body>
        <noscript>
          <p className="notice notice-error">この画面の利用には JavaScript が必要です。</p>
        </noscript>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function Root({ loaderData }: Route.ComponentProps) {
  const { errorSink } = loaderData;
  return (
    <>
      {errorSink && <meta name="error-sink" content={JSON.stringify(errorSink)} />}
      <Outlet />
    </>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return (
    <main className="page">
      <title>エラー | JSON CMS</title>
      <PageError error={error} />
    </main>
  );
}
