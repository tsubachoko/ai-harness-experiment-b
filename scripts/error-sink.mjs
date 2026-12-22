// Sentry の envelope を受け取り、errors.jsonl に追記するローカル収集サーバー。外部へは何も送らない。
// 使い方: node scripts/error-sink.mjs <出力ファイル> [ポート=9999]
import { appendFileSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";

const [, , output = "test-results/errors.jsonl", port = "9999"] = process.argv;
mkdirSync(path.dirname(output), { recursive: true });

/** @type {Record<string, (body: Buffer) => Buffer>} */
const DECODERS = { gzip: gunzipSync, deflate: inflateSync, br: brotliDecompressSync };

/** @param {Buffer} body */
function parseEnvelope(body) {
  let offset = 0;
  const line = () => {
    const end = body.indexOf(10, offset);
    const text = body.subarray(offset, end < 0 ? body.length : end).toString();
    offset = end < 0 ? body.length : end + 1;
    return text;
  };
  const header = JSON.parse(line());
  const items = [];
  while (offset < body.length) {
    const text = line();
    if (!text) continue;
    const { type, length } = JSON.parse(text);
    if (length === undefined) {
      items.push({ type, payload: line() });
    } else {
      items.push({ type, payload: body.subarray(offset, offset + length).toString() });
      offset += length + 1;
    }
  }
  return { header, items };
}

createServer(async (request, response) => {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Headers", "*");
  const match = /^\/api\/(\d+)\/envelope\//.exec(request.url ?? "");
  if (request.method !== "POST" || !match) {
    response
      .writeHead(request.url === "/healthz" || request.method === "OPTIONS" ? 200 : 404)
      .end();
    return;
  }
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const decode = DECODERS[request.headers["content-encoding"] ?? ""] ?? ((body) => body);
  const { header, items } = parseEnvelope(decode(Buffer.concat(chunks)));
  const source = match[1] === "1" ? "browser" : "server";
  for (const { type, payload } of items) {
    if (type !== "event" && type !== "transaction") continue;
    appendFileSync(output, `${JSON.stringify({ type, source, payload: JSON.parse(payload) })}\n`);
  }
  response.setHeader("Content-Type", "application/json");
  response.end(JSON.stringify({ id: header.event_id }));
}).listen(Number(port), () => console.log(`error-sink: ${output} (port ${port})`));
