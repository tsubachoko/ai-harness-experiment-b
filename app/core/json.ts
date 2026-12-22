import type { OutputFormat } from "./types";

/** 構文エラーの説明を返す。正しい JSON なら null。 */
export function describeJsonError(text: string): string | null {
  try {
    JSON.parse(text);
    return null;
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const position = /line (\d+) column (\d+)/.exec(message);
    if (position) return `${position[1]} 行 ${position[2]} 列付近に誤りがあります`;
    if (message.includes("end of JSON input")) return "途中で終わっています";
    return "構文に誤りがあります";
  }
}

const CHUNK_SIZE = 64 * 1024;
const WHITESPACE = new Set([" ", "\t", "\n", "\r"]);
const DELIMITERS = new Set([...WHITESPACE, ",", ":", "{", "}", "[", "]", '"']);

function endOfString(text: string, start: number): number {
  let i = start + 1;
  while (text[i] !== '"') i += text[i] === "\\" ? 2 : 1;
  return i + 1;
}

function endOfLiteral(text: string, start: number): number {
  let i = start;
  while (i < text.length && !DELIMITERS.has(text.charAt(i))) i += 1;
  return i;
}

function skipWhitespace(text: string, start: number): number {
  let i = start;
  while (WHITESPACE.has(text.charAt(i))) i += 1;
  return i;
}

/**
 * 構文的に正しい JSON の空白だけを書き換える。値を作り直さないので、大きな整数・小数の表記・
 * キー順・重複キーが保たれる。深い入れ子の整形結果は入力よりはるかに大きくなるため、分割して返す。
 */
export function* formatJson(text: string, format: OutputFormat): Generator<string> {
  const pretty = format === "pretty";
  let depth = 0;
  let out = "";
  const lineBreak = () => (pretty ? `\n${"  ".repeat(depth)}` : "");

  let i = skipWhitespace(text, 0);
  while (i < text.length) {
    const c = text.charAt(i);
    if (c === "{" || c === "[") {
      const next = skipWhitespace(text, i + 1);
      const following = text.charAt(next);
      if (following === "}" || following === "]") {
        out += c + following;
        i = next + 1;
      } else {
        depth += 1;
        out += c + lineBreak();
        i = next;
      }
    } else if (c === "}" || c === "]") {
      depth -= 1;
      out += lineBreak() + c;
      i += 1;
    } else if (c === ",") {
      out += c + lineBreak();
      i += 1;
    } else if (c === ":") {
      out += pretty ? ": " : ":";
      i += 1;
    } else {
      const end = c === '"' ? endOfString(text, i) : endOfLiteral(text, i);
      out += text.slice(i, end);
      i = end;
    }
    i = skipWhitespace(text, i);
    if (out.length >= CHUNK_SIZE) {
      yield out;
      out = "";
    }
  }
  if (out) yield out;
}
