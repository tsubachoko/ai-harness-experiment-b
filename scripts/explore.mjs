// 探索テスト: ロールごとに独立したサーバーを起動し、Bombadil を並列に走らせる。
// 違反の一覧と、エラー収集（errors.jsonl）の結果を run_id で突き合わせて表示する。
// 時間は EXPLORE_TIME で変えられる（既定 60s）。
import { execFile, spawn } from "node:child_process";
import { globSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { chromium } from "@playwright/test";
import { readEvents } from "./error-report.mjs";

const TIME_LIMIT = process.env.EXPLORE_TIME ?? "60s";
const SINK_PORT = 9997;
const runs = path.join("bombadil-runs", new Date().toISOString().replace(/[:.]/g, "-"));
mkdirSync(runs, { recursive: true });
const errorFile = path.join(runs, "errors.jsonl");
const data = mkdtempSync(path.join(tmpdir(), "json-cms-explore-"));

// 通常版の Chrome は、パスワード欄のあるフォームの送信中にキー入力があると、以降のクリックを
// すべて無視することがある（アプリを含まない静的なページでも再現する。worklog #15）。
// ブラウザ自身の UI を持たない headless-shell では起きない。E2E もこちらを使っている。
const chrome =
  process.env.HEADLESS_SHELL_PATH ??
  globSync(
    path.resolve(
      chromium.executablePath(),
      "../../../chromium_headless_shell-*/*/{chrome-headless-shell,headless_shell}",
    ),
  ).at(-1);
if (!chrome)
  throw new Error(
    "headless-shell がありません。`npx playwright install chromium` を実行してください",
  );

/** 効かないクリックがこの回数続いたら、操作できない状態で止まっていたとみなす。 */
const MAX_DEAD_CLICKS = 60;
/** アプリの外にいた状態がこの割合を超えたら、探索できていなかったとみなす。 */
const MAX_OUTSIDE = 0.1;

/** @type {import("node:child_process").ChildProcess[]} */
const children = [];
/** @param {string[]} args @param {Record<string, string>} env */
const start = (args, env) => {
  const child = spawn(process.execPath, args, {
    env: { ...process.env, ...env },
    stdio: "ignore",
  });
  children.push(child);
};
/** @param {string} origin */
async function ready(origin) {
  for (let i = 0; i < 200; i++) {
    if (
      await fetch(`${origin}/healthz`).then(
        (r) => r.ok,
        () => false,
      )
    )
      return;
    await sleep(50);
  }
  throw new Error(`${origin} が起動しません`);
}

/** @param {string} role @param {number} port */
async function explore(role, port) {
  const origin = `http://localhost:${port}`;
  const runId = `explore-${path.basename(runs)}-${role}`;
  start(
    [
      "--disable-warning=ExperimentalWarning",
      "--import",
      "./instrument.server.mjs",
      "node_modules/.bin/react-router-serve",
      "./build/server/index.js",
    ],
    {
      PORT: String(port),
      DATA_DIR: path.join(data, role),
      ERROR_SINK_URL: `http://localhost:${SINK_PORT}`,
    },
  );
  await ready(origin);
  /** @param {string} url @param {string} cookie @param {Record<string, string>} form */
  const post = (url, cookie, form) =>
    fetch(origin + url, {
      method: "POST",
      headers: { Cookie: cookie },
      body: new URLSearchParams(form),
      redirect: "manual",
    });
  /** @param {string} username */
  const login = async (username) =>
    (await post("/login", "", { username, password: `${username}1234` })).headers
      .get("set-cookie")
      ?.split(";")[0] ?? "";
  const editor = await login("editor");
  for (let i = 1; i <= 3; i++)
    await post("/entries/new", editor, { name: `種 ${i}`, slug: `seed-${i}`, body: `[${i}]` });
  await post("/entries/3", editor, { intent: "delete" });
  // 3 つの公開状態と、担当でないエントリがそろった状態から始める
  await post("/entries/1", editor, { intent: "publish", version: "1" });
  await post("/entries/2", editor, { intent: "publish", version: "1" });
  await post("/entries/2", editor, { intent: "settings", version: "1", outputFormat: "minified" });
  const admin = await login("admin");
  await post("/entries/new", admin, { name: "他人の担当", slug: "seed-admin", body: "4" });

  const trace = path.join(runs, `${role}.bin`);
  const args = ["bombadil", "browser", "test", "--chrome-variant", "headless-shell"];
  args.push("--no-sandbox", "--no-screenshots");
  args.push("--time-limit", TIME_LIMIT, "--output-path", trace, "--cookie", await login(role));
  args.push("--header", `X-Run-Id=${runId}`, `${origin}/entries`, "bombadil/spec.ts");
  const run = promisify(execFile);
  const options = {
    maxBuffer: 1 << 30,
    env: { ...process.env, CHROME: chrome },
  };
  const result = await run("npx", args, options).then(
    () => ({ code: 0, output: "" }),
    (error) => ({ code: error.code, output: `${error.stdout}\n${error.stderr}` }),
  );
  const { stdout } = await run("npx", ["bombadil", "trace", trace, "--json"], options);
  // 最後の行は終了理由で、状態を持たない
  const states = stdout
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter((record) => record.metadata);
  return { role, runId, trace, states, ...result };
}

/** 探索が狙った画面や結果に到達したかを数える。到達していない性質は、確かめたことにならない。 */
/** @param {any[]} states */
function reached(states) {
  const counts = { 成功表示: 0, エラー表示: 0, 編集画面: 0, 公開: 0, stale: 0, ログアウト: 0 };
  for (const { metadata } of states) {
    const page = metadata.snapshots?.find((/** @type {any} */ s) => s.name === "page")?.value;
    if (page?.success) counts.成功表示 += 1;
    if (page?.error) counts.エラー表示 += 1;
    if (page?.version) counts.編集画面 += 1;
    if (/公開しました|非公開に/.test(page?.success ?? "")) counts.公開 += 1;
    if (page?.publicState === "stale") counts.stale += 1;
    if (metadata.action?.Click?.fingerprint?.test_id === "logout") counts.ログアウト += 1;
  }
  return counts;
}

/**
 * 効かないクリックが最も長く続いた回数。testid のある要素をクリックしたのに、フォーカスも URL も
 * 変わらなければ「効かない」と数える。
 */
/** @param {any[]} states */
function longestDeadClicks(states) {
  let [longest, run, url] = [0, 0, ""];
  for (const { metadata } of states) {
    const testId = metadata.action?.Click?.fingerprint?.test_id;
    const page = metadata.snapshots?.find((/** @type {any} */ s) => s.name === "page")?.value;
    if (testId) {
      run = page?.focused === testId || metadata.state.url !== url ? 0 : run + 1;
      longest = Math.max(longest, run);
    }
    url = metadata.state.url;
  }
  return longest;
}

/** アプリの外にいた状態の数。外にいる間は何も確かめていない。 */
/** @param {any[]} states */
const outside = (states) =>
  states.filter(({ metadata }) => !/^https?:/.test(metadata.state.url)).length;

/** 違反した性質と、直前の操作を示す。 */
/** @param {any[]} states */
function violations(states) {
  return states.flatMap(({ index, metadata }, i) =>
    (metadata.violations ?? []).map((/** @type {any} */ violation) => ({
      property: violation.name,
      state: index,
      page: metadata.snapshots?.find((/** @type {any} */ s) => s.name === "page")?.value,
      actions: states.slice(Math.max(0, i - 6), i + 1).map((s) => s.metadata.action),
    })),
  );
}

let failed = false;
try {
  start(["scripts/error-sink.mjs", errorFile, String(SINK_PORT)], {});
  const results = await Promise.all([
    explore("viewer", 3111),
    explore("editor", 3112),
    explore("admin", 3113),
  ]);
  await sleep(1000);
  for (const { role, runId, trace, states, code, output } of results) {
    const { errors, transactions } = readEvents(errorFile, runId);
    const deadClicks = longestDeadClicks(states);
    const alive = deadClicks < MAX_DEAD_CLICKS;
    const away = outside(states);
    const inside = away <= states.length * MAX_OUTSIDE;
    const ok = code === 0 && errors.length === 0 && transactions > 0 && alive && inside;
    failed ||= !ok;
    console.log(
      `${ok ? "OK  " : "FAIL"} ${role}: ${states.length} 状態、終了コード ${code}、実行時エラー ${errors.length} 件（トランザクション ${transactions} 件）  ${trace}`,
    );
    console.log(`     到達した状態: ${JSON.stringify(reached(states))}`);
    console.log(`     効かないクリックの連続: 最大 ${deadClicks} 回${alive ? "" : "（操作不能）"}`);
    console.log(`     アプリの外にいた状態: ${away} 件${inside ? "" : "（探索できていない）"}`);
    const found = violations(states);
    // 1 つの不具合が続けて数百件になることがあるため、性質ごとに最初の 1 件だけを詳しく示す
    for (const property of new Set(found.map((violation) => violation.property))) {
      const group = found.filter((violation) => violation.property === property);
      console.log(`${property}: ${group.length} 件\n${JSON.stringify(group[0], null, 2)}`);
    }
    if (code !== 0 && found.length === 0) console.log(output.slice(-3000));
    for (const error of errors) console.log(JSON.stringify(error));
  }
} finally {
  for (const child of children) child.kill();
  rmSync(data, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
