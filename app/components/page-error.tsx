import { isRouteErrorResponse, Link } from "react-router";

function describe(error: unknown): string {
  if (isRouteErrorResponse(error) && error.status === 405)
    return "この URL は、要求された操作に対応していません";
  if (isRouteErrorResponse(error))
    return typeof error.data === "string" && error.status < 500 && error.data
      ? error.data
      : "サーバーで問題が発生しました。時間をおいて、もう一度お試しください";
  if (error instanceof TypeError && /fetch|network/i.test(error.message))
    return "サーバーに接続できません。起動しているか確認してから、もう一度お試しください";
  return "画面の表示中に問題が発生しました。再読み込みしてください";
}

export function PageError({ error }: { error: unknown }) {
  return (
    <section>
      <h1>表示できません</h1>
      <div className="notice notice-error" role="alert" data-testid="message-error">
        <p>{describe(error)}</p>
      </div>
      <p>
        <Link to="/entries">エントリ一覧へ戻る</Link>
      </p>
    </section>
  );
}
