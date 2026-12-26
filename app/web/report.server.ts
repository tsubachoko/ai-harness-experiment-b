/** `instrument.server.mjs` がエラー収集を有効にしたときだけ設定される。 */
export type ErrorSink = {
  capture: (error: unknown) => void;
  tag: (name: string, value: string) => void;
};
const sink = () => (globalThis as { __errorSink?: ErrorSink }).__errorSink;

export function reportError(error: unknown): void {
  console.error(error);
  sink()?.capture(error);
}

export function tagRequest(request: Request): void {
  for (const [tag, header] of [
    ["run_id", "X-Run-Id"],
    ["test_step", "X-Test-Step"],
  ] as const) {
    const value = request.headers.get(header);
    if (value) sink()?.tag(tag, decodeURIComponent(value));
  }
}

/** ブラウザ側のエラー収集の設定。収集しないときは null。 */
export function browserSinkConfig(request: Request) {
  const url = process.env.ERROR_SINK_URL;
  if (!url) return null;
  return {
    dsn: `${url.replace("://", "://k@")}/1`,
    runId: request.headers.get("X-Run-Id") ?? "",
    testStep: decodeURIComponent(request.headers.get("X-Test-Step") ?? ""),
  };
}
export type BrowserSinkConfig = NonNullable<ReturnType<typeof browserSinkConfig>>;
