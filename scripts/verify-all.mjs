// すべての検証を実行する。CPU を使い切る L1〜L4 とビルドを先に、ブラウザを使う L5・L7 を後にまとめ、
// 各段の中は並列に走らせる。1 つでも失敗したら、残りも実行したうえで終了コード 1。
import { spawn } from "node:child_process";

const STAGES = [
  ["check", "verify:spec", "build"],
  ["test:e2e", "test:explore"],
];

/** @param {string} script @returns {Promise<boolean>} */
const run = (script) =>
  new Promise((resolve) => {
    const started = Date.now();
    const child = spawn("npm", ["run", "--silent", script]);
    let output = "";
    const append = (/** @type {Buffer} */ chunk) => {
      output += chunk;
    };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.on("close", (code) => {
      const seconds = Math.round((Date.now() - started) / 1000);
      console.log(`===== ${code === 0 ? "OK" : "FAIL"} ${script} (${seconds}s)`);
      console.log(script === "build" && code === 0 ? "" : output);
      resolve(code === 0);
    });
  });

let ok = true;
for (const stage of STAGES) {
  const results = await Promise.all(stage.map(run));
  ok &&= results.every(Boolean);
}
console.log(ok ? "すべての検証に成功しました" : "失敗した検証があります");
process.exit(ok ? 0 : 1);
