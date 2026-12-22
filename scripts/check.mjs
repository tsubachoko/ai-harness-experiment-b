// L1（型・Lint）・L2（層の依存）・L3（ユニット）を並列に実行する。成功した項目の出力は省く。
import { spawn } from "node:child_process";

/** @type {[string, string][]} */
const TASKS = [
  ["types", "react-router typegen && tsc --noEmit"],
  ["lint", "biome check ."],
  ["architecture", "depcruise app --config .dependency-cruiser.cjs"],
  ["unit", "vitest run"],
];

const started = Date.now();
const results = await Promise.all(
  TASKS.map(
    ([name, command]) =>
      new Promise((resolve) => {
        const child = spawn(command, { shell: true, env: { ...process.env, FORCE_COLOR: "0" } });
        let output = "";
        const append = (/** @type {Buffer} */ chunk) => {
          output += chunk;
        };
        child.stdout.on("data", append);
        child.stderr.on("data", append);
        child.on("close", (code) => {
          const seconds = ((Date.now() - started) / 1000).toFixed(1);
          console.log(`${code === 0 ? "OK  " : "FAIL"} ${name} (${seconds}s)`);
          if (code !== 0) console.log(output);
          resolve(code === 0);
        });
      }),
  ),
);
process.exit(results.every(Boolean) ? 0 : 1);
