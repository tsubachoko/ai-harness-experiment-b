import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { defineConfig } from "@playwright/test";

// 設定はワーカーごとに読み直されるため、最初に決めた値を環境変数で引き継ぐ
process.env.RUN_ID ??= `e2e-${Date.now()}`;
process.env.E2E_DATA_DIR ??= mkdtempSync(path.join(tmpdir(), "json-cms-e2e-"));
process.env.E2E_ERRORS ??= path.join(process.env.E2E_DATA_DIR, "errors.jsonl");

const PORT = 3100;
const SINK_PORT = 9998;
const chrome = process.env.CHROME_PATH;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  workers: 4,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: [["line"]],
  globalTeardown: "./e2e/teardown.ts",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "off",
    // 無い要素の操作をテストの制限時間まで待つと、失敗の多い実行が何倍も長くなる
    actionTimeout: 10_000,
    launchOptions: {
      args: ["--no-sandbox"],
      ...(chrome && existsSync(chrome) ? { executablePath: chrome } : {}),
    },
  },
  projects: [
    // 0 件の表示を確かめるため、エントリを作る前に実行する
    { name: "empty", testMatch: "empty.spec.ts" },
    { name: "main", testIgnore: "empty.spec.ts", dependencies: ["empty"] },
  ],
  webServer: [
    {
      command: `node scripts/error-sink.mjs ${process.env.E2E_ERRORS} ${SINK_PORT}`,
      url: `http://localhost:${SINK_PORT}/healthz`,
    },
    {
      command: "npm start",
      url: `http://localhost:${PORT}/healthz`,
      env: {
        PORT: String(PORT),
        DATA_DIR: path.join(process.env.E2E_DATA_DIR, "data"),
        ERROR_SINK_URL: `http://localhost:${SINK_PORT}`,
      },
    },
  ],
});
