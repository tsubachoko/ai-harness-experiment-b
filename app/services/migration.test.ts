import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test } from "vitest";
import { renderPublic } from "~/core/output";
import { publicState } from "~/core/publication";
import { type App, createApp } from "./app.server";
import { inspectData } from "./inspect";
import { outcome } from "./test-app";

// fixtures/v1 は、旧版のアプリを実際に動かして作ったデータ（scripts/legacy-data.mjs）
const everything = { targetType: null, targetId: null, target: null, actor: null };
let dir: string;
let app: App;
beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "json-cms-migration-"));
  copyFileSync("fixtures/v1/cms.sqlite", path.join(dir, "cms.sqlite"));
  app = await createApp(dir);
});
afterEach(() => {
  app.close();
  rmSync(dir, { recursive: true, force: true });
});

const dump = () => {
  const db = new DatabaseSync(path.join(dir, "cms.sqlite"), { readOnly: true });
  const tables = ["users", "entries", "publications", "history", "history_change"];
  const rows = tables.map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all());
  db.close();
  return rows;
};
const restart = async () => {
  app.close();
  app = await createApp(dir);
};
const list = async (user = "admin", password = `${user}1234`) => {
  const token = await app.auth.login(user, password);
  return { token, entries: app.entries.list(token).entries };
};

test("公開エンドポイントの応答本文が、旧版と 1 バイトも変わらない（N-7）", () => {
  const recorded: Record<string, { status: number; body: string }> = JSON.parse(
    readFileSync("fixtures/v1/responses.json", "utf8"),
  );
  const served = Object.fromEntries(
    Object.keys(recorded).map((slug) => {
      const entry = app.entries.getPublic(slug);
      return [slug, entry && [...renderPublic(entry)].join("")];
    }),
  );
  expect(served).toEqual(
    Object.fromEntries(
      Object.entries(recorded).map(([slug, r]) => [slug, r.status === 200 ? r.body : null]),
    ),
  );
  expect(Object.values(served).filter((body) => body !== null)).toHaveLength(5);
});

test("公開中は published、非公開は unpublished になり、担当者は admin になる（N-7）", async () => {
  const { entries } = await list();
  const states = Object.fromEntries(entries.map((e) => [e.slug, publicState(e)]));
  expect(states).toEqual({
    plain: "published",
    enveloped: "published",
    "pretty-enveloped": "published",
    draft: "unpublished",
    closed: "unpublished",
    revived: "published",
    "after-rename": "published",
  });
  expect(new Set(entries.map((e) => e.owner))).toEqual(new Set(["admin"]));
});

test("移行後も履歴を適用した結果が現在の状態と一致し、旧い履歴は失われない（F-HIST-6、N-7）", async () => {
  expect(inspectData(dir)).toEqual({ problems: [], entries: 7, published: 5 });
  const count = (file: string) => {
    const db = new DatabaseSync(file, { readOnly: true });
    const rows = db.prepare("SELECT * FROM history WHERE operation <> 'migrate' ORDER BY id").all();
    db.close();
    return rows;
  };
  expect(count(path.join(dir, "cms.sqlite"))).toEqual(count("fixtures/v1/cms.sqlite"));
  const { token } = await list();
  const { items } = app.history.list(token, { ...everything, actor: "（システム）" }, 1);
  expect(items.map((i) => i.operation)).toEqual(Array(7).fill("migrate"));
});

test("2 回目以降の起動で何も変わらない（N-7）", async () => {
  const once = dump();
  await restart();
  await restart();
  expect(dump()).toEqual(once);
});

test("移行の途中で失敗したら、旧いデータのまま残り、次の起動でやり直せる（N-1、N-7）", async () => {
  app.close();
  copyFileSync("fixtures/v1/cms.sqlite", path.join(dir, "cms.sqlite"));
  const db = new DatabaseSync(path.join(dir, "cms.sqlite"));
  // 移行の後半で必ず失敗させる
  db.exec("CREATE VIEW publications AS SELECT 1");
  await expect(createApp(dir)).rejects.toThrow("publications");
  expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 1 });
  expect(db.prepare("SELECT count(*) AS n FROM entries WHERE published = 1").get()).toEqual({
    n: 5,
  });
  db.exec("DROP VIEW publications");
  db.close();
  app = await createApp(dir);
  expect(inspectData(dir)).toEqual({ problems: [], entries: 7, published: 5 });
});

test("移行したデータで、編集・公開・担当者変更・復元が正常に動く（N-7、F-OWN-2、F-OWN-7）", async () => {
  const { token: admin, entries } = await list();
  const { token: editor } = await list("editor");
  const plain = entries.find((e) => e.slug === "plain");
  const id = plain?.id ?? 0;
  const input = { name: "移行後", slug: "plain", body: "9" };
  // 旧版で自分が作ったエントリも、担当者は admin なので変更できない
  expect(await outcome(() => app.entries.update(editor, id, "2", input))).toBe("forbidden");
  app.entries.assignOwner(admin, id, "editor");
  app.entries.update(editor, id, "2", input);
  expect(app.entries.getPublic("plain")).toMatchObject({ version: 2 });
  app.entries.publish(editor, id, "3");
  expect(app.entries.getPublic("plain")).toMatchObject({ version: 3, body: "9" });
  // 移行前の履歴の時点に戻せる
  const first = app.history.list(admin, { ...everything, targetType: "entry", targetId: id }, 1);
  app.entries.restore(editor, first.items.at(-1)?.id ?? 0);
  expect(app.entries.get(editor, id)).toMatchObject({ body: "1", version: 4, publishedVersion: 3 });

  // 移行前に削除されたエントリは、admin だけが復元できる
  const gone = app.history.list(admin, { ...everything, target: "gone" }, 1).items[0]?.id ?? 0;
  expect(await outcome(() => app.entries.restore(editor, gone))).toBe("forbidden");
  expect(app.entries.restore(admin, gone).entry).toMatchObject({
    body: '"消えた"',
    owner: "admin",
    publishedVersion: null,
  });
  expect(inspectData(dir).problems).toEqual([]);
});

test("新しく作ったデータベースと、移行したデータベースのスキーマが同じ", async () => {
  const schema = (file: string) => {
    const db = new DatabaseSync(file, { readOnly: true });
    const rows = db.prepare("SELECT type, name, sql FROM sqlite_schema ORDER BY name").all();
    db.close();
    return rows;
  };
  const fresh = mkdtempSync(path.join(tmpdir(), "json-cms-fresh-"));
  (await createApp(fresh)).close();
  expect(schema(path.join(dir, "cms.sqlite"))).toEqual(schema(path.join(fresh, "cms.sqlite")));
  rmSync(fresh, { recursive: true, force: true });
});

test("新しすぎる形式のデータは、壊さずに起動を拒否する", async () => {
  app.close();
  const db = new DatabaseSync(path.join(dir, "cms.sqlite"));
  db.exec("PRAGMA user_version = 99");
  db.close();
  await expect(createApp(dir)).rejects.toThrow("新しいデータ形式");
});
