import { expect, test } from "vitest";
import { renderPublic } from "./output";

const entry = {
  slug: "site",
  version: 3,
  updatedAt: "2026-01-02T03:04:05.678Z",
  body: '{ "a": [1, 2] }',
};
const render = (body: string, outputFormat: "pretty" | "minified", outputEnvelope: boolean) =>
  [...renderPublic({ ...entry, body, outputFormat, outputEnvelope })].join("");
const enveloped = (data: unknown) => ({
  slug: "site",
  version: 3,
  updatedAt: "2026-01-02T03:04:05.678Z",
  data,
});

test.each(['{ "a": [1, 2] }', "null", "0", '"text"', "true", "[]"])(
  "%s を 4 通りの設定で出力する",
  (body) => {
    const value = JSON.parse(body);
    expect(render(body, "pretty", false)).toBe(JSON.stringify(value, null, 2));
    expect(render(body, "minified", false)).toBe(JSON.stringify(value));
    expect(render(body, "pretty", true)).toBe(JSON.stringify(enveloped(value), null, 2));
    expect(render(body, "minified", true)).toBe(JSON.stringify(enveloped(value)));
  },
);
