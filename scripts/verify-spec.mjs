// Quint モデルを検査する。既定の Rust 評価器は初回に外部取得を行うため typescript を指定する。
// ランダム探索 1000 サンプルは、時間を縮めるため乱数の異なる 250 サンプル × 4 に分けて並列に走らせる。
import { spawn } from "node:child_process";
import { availableParallelism } from "node:os";

const SHARDS = 4;
const SAMPLES = 1000;

/** @param {string[]} args @returns {Promise<{ label: string, code: number | null, output: string }>} */
const quint = (args) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, ["node_modules/.bin/quint", ...args]);
    let output = "";
    const append = (/** @type {Buffer} */ chunk) => {
      output += chunk;
    };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.on("close", (code) => resolve({ label: args.join(" "), code, output }));
  });

const files = ["entries", "users", "sessions"].map((model) => `spec/${model}.qnt`);
const jobs = files.flatMap((file) => [
  ["typecheck", file],
  ["test", "--backend=typescript", file],
  ...Array.from({ length: SHARDS }, () => [
    "run",
    "--backend=typescript",
    "--invariant=inv",
    "--max-steps=30",
    `--max-samples=${SAMPLES / SHARDS}`,
    file,
  ]),
]);

let failed = 0;
const worker = async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const { label, code, output } = await quint(job);
    console.log(`${code === 0 ? "OK  " : "FAIL"} quint ${label}`);
    if (code !== 0) {
      failed += 1;
      console.log(output);
    }
  }
};
await Promise.all(Array.from({ length: Math.min(SHARDS, availableParallelism()) }, worker));
process.exit(failed === 0 ? 0 : 1);
