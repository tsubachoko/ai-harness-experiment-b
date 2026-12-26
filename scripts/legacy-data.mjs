// 仕様変更 1 より前のアプリを実際に起動し、HTTP で操作して旧形式のデータを作る（N-7 の確認用）。
// 使い方: node scripts/legacy-data.mjs <旧版の作業ツリー（ビルド済み）> <出力先ディレクトリ>
// 出力先に cms.sqlite と、公開エンドポイントの応答を記録した responses.json を書く。
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";

const [legacy, out] = process.argv.slice(2).map((p) => path.resolve(p));
if (!legacy || !out) throw new Error("旧版の作業ツリーと出力先を指定してください");
if (existsSync(path.join(out, "cms.sqlite"))) throw new Error(`${out} には既にデータがあります`);
mkdirSync(out, { recursive: true });

const origin = "http://localhost:3121";
const server = spawn(
  process.execPath,
  ["node_modules/.bin/react-router-serve", "./build/server/index.js"],
  { cwd: legacy, env: { ...process.env, PORT: "3121", DATA_DIR: out }, stdio: "ignore" },
);
const stopped = new Promise((resolve) => server.once("exit", resolve));

/** @param {string} url @param {string} cookie @param {Record<string, string>} form @param {number} expected */
async function post(url, cookie, form, expected) {
  const response = await fetch(origin + url, {
    method: "POST",
    headers: { Cookie: cookie },
    body: new URLSearchParams(form),
    redirect: "manual",
  });
  if (response.status !== expected)
    throw new Error(`${url} ${JSON.stringify(form)}: ${response.status}`);
  return response;
}
/** @param {string} username @param {string} password */
const login = async (username, password) =>
  (await post("/login", "", { username, password }, 302)).headers
    .get("set-cookie")
    ?.split(";")[0] ?? "";

try {
  for (let i = 0; ; i++) {
    const ok = await fetch(`${origin}/healthz`).then(
      (r) => r.ok,
      () => false,
    );
    if (ok) break;
    if (i > 200) throw new Error("旧版が起動しません");
    await sleep(50);
  }
  const admin = await login("admin", "admin1234");
  const editor = await login("editor", "editor1234");
  await post("/users/new", admin, { username: "bob", password: "bob-1234", role: "editor" }, 302);
  const bob = await login("bob", "bob-1234");

  /** @param {string} cookie @param {Record<string, string>} form */
  const create = async (cookie, form) =>
    (
      await post("/entries/new", cookie, { name: form.slug ?? "", body: "{}", ...form }, 302)
    ).headers.get("location") ?? "";
  /** @param {string} url @param {string} cookie @param {number} version @param {Record<string, string>} form */
  const save = (url, cookie, version, form) =>
    post(url, cookie, { intent: "save", name: "名前", version: String(version), ...form }, 200);
  /** 全体の履歴の先頭（最新）の ID。 @param {string} url */
  const newest = async (url) =>
    /name="historyId" value="(\d+)"/.exec(
      await (await fetch(`${origin}${url}/history`, { headers: { Cookie: editor } })).text(),
    )?.[1] ?? "";

  const numbers = '{ "b": 1.0, "a": [ 12345678901234567890, {} ], "b": 2 }';
  const plain = await create(editor, { slug: "plain", body: "1" });
  await save(plain, editor, 1, { slug: "plain", body: numbers, published: "true" });
  await create(bob, {
    slug: "enveloped",
    body: '{"日本語": "値 😀"}',
    published: "true",
    outputFormat: "minified",
    outputEnvelope: "true",
  });
  await create(admin, {
    slug: "pretty-enveloped",
    body: "[1, [], null]",
    published: "true",
    outputEnvelope: "true",
  });
  await create(editor, { slug: "draft", body: '"下書き"' });
  const closed = await create(editor, { slug: "closed", published: "true" });
  await post(closed, admin, { intent: "settings", version: "1", published: "false" }, 200);
  const gone = await create(editor, { slug: "gone", body: '"消えた"', published: "true" });
  await post(gone, editor, { intent: "delete" }, 302);
  const revived = await create(bob, { slug: "revived", body: '"初版"', published: "true" });
  await post(revived, bob, { intent: "delete" }, 302);
  await post(`${revived}/history`, editor, { historyId: await newest(revived) }, 200);
  await post(revived, editor, { intent: "settings", version: "2", published: "true" }, 200);
  const renamed = await create(editor, { slug: "before-rename", body: '"改名前"' });
  await save(renamed, editor, 1, {
    slug: "after-rename",
    body: '"改名後"',
    published: "true",
    outputEnvelope: "true",
  });
  await save(renamed, bob, 2, { slug: "after-rename", body: '"3 版"' });

  /** @type {Record<string, { status: number, type: string | null, body: string }>} */
  const responses = {};
  for (const slug of [
    ...["plain", "enveloped", "pretty-enveloped", "draft", "closed", "gone", "revived"],
    ...["before-rename", "after-rename", "nowhere"],
  ]) {
    const response = await fetch(`${origin}/api/public/${slug}`);
    responses[slug] = {
      status: response.status,
      type: response.headers.get("content-type"),
      body: await response.text(),
    };
  }
  writeFileSync(path.join(out, "responses.json"), `${JSON.stringify(responses, null, 2)}\n`);
} finally {
  server.kill("SIGKILL");
  await stopped;
}
// WAL に残った変更を取り込み、1 つのファイルにまとめる
const db = new DatabaseSync(path.join(out, "cms.sqlite"));
db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
db.close();
console.log(`旧形式のデータを ${out} に作成しました`);
