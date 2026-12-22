import * as Sentry from "@sentry/react";

/** ローカルの収集サーバーへブラウザのエラーを送る。検証時だけ読み込まれる。 */
export function startErrorCollection(config: { dsn: string; runId: string; testStep: string }) {
  Sentry.init({
    dsn: config.dsn,
    integrations: [
      Sentry.browserTracingIntegration(),
      Sentry.captureConsoleIntegration({ levels: ["error"] }),
    ],
    tracesSampleRate: 1.0,
    traceLifecycle: "static",
    tracePropagationTargets: [window.location.origin],
  });
  Sentry.setTag("run_id", config.runId);
  Sentry.setTag("test_step", config.testStep);
}

export const reportError = (error: unknown) => {
  Sentry.captureException(error);
};
