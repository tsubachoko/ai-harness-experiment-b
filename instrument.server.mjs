// `node --import` で最初に読み込む。ERROR_SINK_URL が無ければ何もしない（通常の起動）。
const url = process.env.ERROR_SINK_URL;
if (url) {
  const Sentry = await import("@sentry/node");
  Sentry.init({
    dsn: `${url.replace("://", "://k@")}/2`,
    tracesSampleRate: 1.0,
    // 既定の stream では run_id の付いたトランザクションが送られず、収集が動いているか確かめられない
    traceLifecycle: "static",
    serverName: "json-cms",
  });
  /** @type {{ __errorSink?: import("./app/web/report.server").ErrorSink }} */ (
    globalThis
  ).__errorSink = {
    capture: (error) => {
      Sentry.captureException(error);
    },
    tag: (name, value) => {
      Sentry.getIsolationScope().setTag(name, value);
    },
  };
}
