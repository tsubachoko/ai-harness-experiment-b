export type ErrorCode =
  "unauthenticated" | "forbidden" | "notFound" | "validation" | "conflict" | "rule" | "tooLarge";

export type Problem = { field?: string; message: string };

/** 利用者に理由を示して拒否する操作。それ以外の例外は想定外の不具合として扱う。 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly problems: Problem[];

  constructor(code: ErrorCode, problems: Problem[] | string) {
    const list = typeof problems === "string" ? [{ message: problems }] : problems;
    super(list.map((p) => p.message).join(" / "));
    this.name = "AppError";
    this.code = code;
    this.problems = list;
  }
}
