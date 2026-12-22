import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { describeJsonError, formatJson } from "./json";

const format = (text: string, style: "pretty" | "minified") =>
  [...formatJson(text, style)].join("");

describe("formatJson", () => {
  test("任意の値で JSON.stringify と同じ整形になる", () => {
    fc.assert(
      fc.property(fc.jsonValue(), fc.constantFrom(0, 1, 4, "\t"), (value, indent) => {
        const text = JSON.stringify(value, null, indent);
        expect(format(text, "pretty")).toBe(JSON.stringify(value, null, 2));
        expect(format(text, "minified")).toBe(JSON.stringify(value));
      }),
    );
  });

  test.each([
    ["大きな整数", "12345678901234567890"],
    ["小数の表記", "[1.0,1e3,-0]"],
    ["数字のキーの順序", '{"b":1,"2":2,"1":3}'],
    ["重複キー", '{"a":1,"a":2}'],
    ["エスケープ", String.raw`"\u0041\"\\ { [ , : "`],
  ])("%sを変えない", (_, text) => {
    expect(format(text, "minified")).toBe(text);
  });

  test("空のオブジェクト・配列は 1 行のまま", () => {
    expect(format('{ "a": { }, "b": [ \n ] }', "pretty")).toBe('{\n  "a": {},\n  "b": []\n}');
  });

  test("極端に深い入れ子も、メモリに溜めずに順に返す", () => {
    const depth = 100_000;
    const chunks = formatJson("[".repeat(depth) + "]".repeat(depth), "pretty");
    expect(chunks.next().value?.startsWith("[\n  [\n    [")).toBe(true);
    expect(format("[".repeat(depth) + "]".repeat(depth), "minified")).toHaveLength(depth * 2);
  });
});

describe("describeJsonError", () => {
  test.each(['{"a":1}', "[]", "1", '"x"', "null", "true", " \n1 "])("%s は正しい", (text) => {
    expect(describeJsonError(text)).toBeNull();
  });
  test("誤りの位置を示す", () => {
    expect(describeJsonError('{\n  "a": 1,\n}')).toContain("3 行 1 列");
    expect(describeJsonError('{"a":')).toContain("途中で終わって");
    expect(describeJsonError("abc")).not.toBeNull();
  });
});
