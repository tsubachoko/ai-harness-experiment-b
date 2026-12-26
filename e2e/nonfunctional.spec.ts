import { type ChildProcess, spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";
import { createApp } from "~/services/app.server";
import { inspectData } from "~/services/inspect";
import { createEntryStore } from "~/storage/entries.server";
import { expect, test } from "./fixtures";

/** テストごとに独立したサーバー。`npm start` と同じ手順で起動する。 */
class Server {
  readonly dir = mkdtempSync(path.join(tmpdir(), "json-cms-nfr-"));
  readonly origin: string;
  private process: ChildProcess | undefined;

  constructor(private readonly port: number) {
    this.origin = `http://localhost:${port}`;
  }

  /** 起動し、/healthz が 200 を返すまでのミリ秒を返す。 */
  async start(): Promise<number> {
    const started = performance.now();
    this.process = spawn("npm", ["start"], {
      env: { ...process.env, PORT: String(this.port), DATA_DIR: this.dir },
      stdio: "ignore",
      detached: true,
    });
    while (performance.now() - started < 20_000) {
      const ok = await fetch(`${this.origin}/healthz`).then(
        (r) => r.status === 200,
        () => false,
      );
      if (ok) return performance.now() - started;
      await sleep(20);
    }
    throw new Error("サーバーが起動しません");
  }

  /** npm とその子の Node を、後始末の機会を与えずに止める。 */
  async kill() {
    const child = this.process;
    if (!child?.pid) return;
    this.process = undefined;
    const exited = new Promise((resolve) => child.once("exit", resolve));
    process.kill(-child.pid, "SIGKILL");
    await exited;
  }

  async login(username = "editor"): Promise<string> {
    const response = await this.post("/login", "", { username, password: `${username}1234` });
    return response.headers.get("set-cookie")?.split(";")[0] ?? "";
  }

  post(url: string, cookie: string, form: Record<string, string>) {
    return fetch(this.origin + url, {
      method: "POST",
      headers: { Cookie: cookie },
      body: new URLSearchParams(form),
      redirect: "manual",
    });
  }

  async dispose() {
    await this.kill();
    rmSync(this.dir, { recursive: true, force: true });
  }
}

test("書き込み中に強制終了しても、完了した操作は残り、不完全なデータは残らない（N-1、F-HIST-6、F-PUB-3）", async () => {
  const server = new Server(3101);
  try {
    await server.start();
    const cookie = await server.login();
    const ids = [1, 2, 3, 4];
    for (const id of ids)
      await server.post("/entries/new", cookie, { name: "k", slug: `k-${id}`, body: "1" });
    const acknowledged = new Map(ids.map((id) => [id, 1]));
    const published = new Map(ids.map((id) => [id, 0]));

    for (const runFor of [120, 250, 400]) {
      let running = true;
      const writers = ids.map(async (id) => {
        while (running) {
          const version = acknowledged.get(id) ?? 0;
          const form = { intent: "save", name: "k", slug: `k-${id}`, version: String(version) };
          // 本文に次の version を書き、内容と version の食い違いを検出できるようにする
          const body = JSON.stringify({ version: version + 1, padding: "x".repeat(20_000) });
          const ok = await server.post(`/entries/${id}`, cookie, { ...form, body }).then(
            (r) => r.status === 200,
            () => false,
          );
          if (!ok) break;
          acknowledged.set(id, version + 1);
          // 保存と公開を交互に行い、公開の途中でも止まるようにする
          const done = await server
            .post(`/entries/${id}`, cookie, { intent: "publish", version: String(version + 1) })
            .then(
              (r) => r.status === 200,
              () => false,
            );
          if (!done) break;
          published.set(id, version + 1);
        }
      });
      await sleep(runFor);
      await server.kill();
      running = false;
      await Promise.all(writers);
      await server.start();

      const db = new DatabaseSync(path.join(server.dir, "cms.sqlite"), { readOnly: true });
      expect(inspectData(server.dir).problems).toEqual([]);
      for (const id of ids) {
        const entry = createEntryStore(db).find(id);
        const lastSeen = acknowledged.get(id) ?? 0;
        // 応答を受け取る前に止まった最後の 1 件は、保存されていてもいなくてもよい
        expect([lastSeen, lastSeen + 1]).toContain(entry?.version);
        if (entry && entry.version > 1) expect(JSON.parse(entry.body).version).toBe(entry.version);
        const lastPublished = published.get(id) ?? 0;
        expect([lastPublished, lastPublished + 1]).toContain(entry?.publishedVersion ?? 0);
        acknowledged.set(id, entry?.version ?? 0);
        published.set(id, entry?.publishedVersion ?? 0);
      }
      db.close();
    }
    // 再起動をまたいでもセッションが有効で、実際に書き込みが進んでいたこと
    expect((await fetch(`${server.origin}/entries`, { headers: { Cookie: cookie } })).status).toBe(
      200,
    );
    expect(Math.min(...acknowledged.values())).toBeGreaterThan(5);
  } finally {
    await server.dispose();
  }
});

test("500 件・履歴 5000 件でも、起動 10 秒以内、一覧と検索 2 秒以内（N-2、N-3）", async ({
  anonymous,
}, testInfo) => {
  test.setTimeout(60_000);
  const server = new Server(3102);
  const measured: Record<string, number> = {};
  try {
    measured["起動（空の DATA_DIR）"] = await server.start();
    await server.kill();

    const app = await createApp(server.dir);
    const token = await app.auth.login("editor", "editor1234");
    const body = JSON.stringify({ items: Array.from({ length: 40 }, (_, i) => `項目 ${i}`) });
    const input = (i: number) => ({ name: `エントリ ${i}`, slug: `load-${i}`, body });
    const ids = Array.from({ length: 500 }, (_, i) => app.entries.create(token, input(i)).id);
    // 1 件につき作成 1・更新 8・公開 1 の 10 操作。偶数番目は、公開した後にもう 1 度更新する
    for (let version = 1; version < 9; version++)
      for (const [i, id] of ids.entries()) {
        if (version === 8 && i % 2 === 0) app.entries.publish(token, id, "8");
        app.entries.update(token, id, String(version), {
          ...input(i),
          description: `第 ${version} 版`,
        });
        if (version === 8 && i % 2 === 1) app.entries.publish(token, id, "9");
      }
    app.close();
    measured["起動（500 件・履歴 5000 件）"] = await server.start();

    const page = await anonymous();
    const [name = "", value = ""] = (await server.login()).split("=");
    await page.context().addCookies([{ name, value, url: server.origin }]);
    const time = async (label: string, run: () => Promise<unknown>) => {
      const started = performance.now();
      await run();
      measured[label] = performance.now() - started;
    };
    const rows = page.getByTestId("entry-row");
    const history = page.getByTestId("history-row");
    await time("一覧", async () => {
      await page.goto(`${server.origin}/entries`);
      await expect(rows).toHaveCount(500);
    });
    await time("検索", async () => {
      await page.getByTestId("entry-search").fill("LOAD-49");
      await expect(rows).toHaveCount(11);
    });
    await time("公開状態の絞り込み", async () => {
      await page.getByTestId("entry-search").fill("");
      await page.getByTestId("entry-state-filter").selectOption("stale");
      await expect(rows).toHaveCount(250);
    });
    await time("担当者の絞り込み", async () => {
      await page.getByTestId("entry-state-filter").selectOption("all");
      await page.getByTestId("entry-mine").check();
      await expect(rows).toHaveCount(500);
    });
    await time("変更履歴", async () => {
      await page.goto(`${server.origin}/history`);
      await expect(history).toHaveCount(50);
      await expect(page.getByText("5000 件")).toBeVisible();
    });
    await time("変更履歴の絞り込み", async () => {
      await page.getByTestId("history-target").fill("load-499");
      await expect(history).toHaveCount(10);
    });
  } finally {
    await server.dispose();
  }
  const summary = Object.entries(measured).map(([k, v]) => `${k}: ${Math.round(v)} ms`);
  testInfo.annotations.push({ type: "計測", description: summary.join(" / ") });
  console.log(`\n計測 ${summary.join(" / ")}`);
  for (const [label, ms] of Object.entries(measured))
    expect(ms, label).toBeLessThan(label.startsWith("起動") ? 10_000 : 2_000);
});

test("旧版で作ったデータで起動しても、公開 URL の応答が変わらず、以後も操作できる（N-7）", async () => {
  const server = new Server(3103);
  try {
    copyFileSync("fixtures/v1/cms.sqlite", path.join(server.dir, "cms.sqlite"));
    const recorded: Record<string, { status: number; type: string; body: string }> = JSON.parse(
      readFileSync("fixtures/v1/responses.json", "utf8"),
    );
    // 起動のたびに移行が試みられても、結果は変わらない
    for (let boot = 0; boot < 2; boot++) {
      await server.start();
      for (const [slug, expected] of Object.entries(recorded)) {
        const response = await fetch(`${server.origin}/api/public/${slug}`);
        expect({
          status: response.status,
          type: response.headers.get("content-type"),
          body: await response.text(),
        }).toEqual(expected);
      }
      expect(inspectData(server.dir)).toEqual({ problems: [], entries: 7, published: 5 });
      if (boot === 0) await server.kill();
    }
    const admin = await server.login("admin");
    const input = { name: "n", slug: "plain", body: '"新版"' };
    const operations = [
      { intent: "save", version: "2", ...input },
      { intent: "publish", version: "3" },
    ];
    for (const form of operations)
      expect((await server.post("/entries/1", admin, form)).status).toBe(200);
    expect(await (await fetch(`${server.origin}/api/public/plain`)).text()).toBe('"新版"');
    expect(inspectData(server.dir).problems).toEqual([]);
  } finally {
    await server.dispose();
  }
});
