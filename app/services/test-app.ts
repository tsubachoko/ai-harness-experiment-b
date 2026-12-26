import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { AppError } from "~/core/errors";
import { createApp } from "./app.server";

/** 一時ディレクトリに本物のデータベースを作る。テスト専用。 */
export async function createTestApp() {
  const dir = mkdtempSync(path.join(tmpdir(), "json-cms-test-"));
  const app = await createApp(dir);
  const [admin, editor, viewer] = await Promise.all([
    app.auth.login("admin", "admin1234"),
    app.auth.login("editor", "editor1234"),
    app.auth.login("viewer", "viewer1234"),
  ]);
  const dispose = () => {
    app.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { ...app, dir, admin, editor, viewer, dispose };
}
export type TestApp = Awaited<ReturnType<typeof createTestApp>>;

/** 拒否された操作の種類と理由。成功したら "ok"。 */
export async function outcome(run: () => unknown): Promise<string> {
  try {
    await run();
    return "ok";
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
}
