import { describe, expect, test } from "vitest";
import { matchesEtag, publicEtag } from "./publication";

const base = {
  slug: "site",
  version: 3,
  publicationId: 10,
  updatedAt: "2026-01-02T03:04:05.678Z",
  outputFormat: "pretty",
  outputEnvelope: false,
} as const;

describe("ETag", () => {
  test("引用符で囲んだ、ヘッダーに使える文字だけの値", () => {
    expect(publicEtag(base)).toMatch(/^"[\x21\x23-\x7e]+"$/);
    expect(publicEtag({ ...base })).toBe(publicEtag(base));
  });
  test.each([
    { publicationId: 11 },
    { version: 4 },
    { updatedAt: "2026-01-02T03:04:05.679Z" },
    { outputFormat: "minified" as const },
    { outputEnvelope: true },
    { slug: "site-2" },
  ])("%o が変わると値も変わる（F-API-1、F-API-4）", (change) => {
    expect(publicEtag({ ...base, ...change })).not.toBe(publicEtag(base));
  });
});

test.each([
  [null, false],
  ["", false],
  ['"a"', true],
  ['W/"a"', true],
  ['"b", W/"c" , "a"', true],
  ["*", true],
  ['"b"', false],
  ['"A"', false],
  ["a", false],
  ['"aa"', false],
])("If-None-Match: %s（F-API-2）", (header, expected) => {
  expect(matchesEtag(header, '"a"')).toBe(expected);
});
