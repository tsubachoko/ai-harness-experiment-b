import { Outlet } from "react-router";
import { PageError } from "~/components/page-error";
import type { Route } from "./+types/page-boundary";

/** 個々の画面のエラーを、ナビゲーションを残したまま表示する。 */
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return (
    <>
      <title>エラー | JSON CMS</title>
      <PageError error={error} />
    </>
  );
}

export default function PageBoundary() {
  return <Outlet />;
}
