import { renderPublic } from "~/core/output";
import { matchesEtag, publicEtag } from "~/core/publication";
import { getApp } from "~/services/app.server";
import type { Route } from "./+types/public-entry";

const HEADERS = {
  "Content-Type": "application/json",
  // 保存してもよいが、使う前に必ず問い合わせさせる。変更は即座に反映される（F-ENTRY-6、F-API-2）
  "Cache-Control": "no-cache",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Expose-Headers": "ETag",
  "X-Content-Type-Options": "nosniff",
};

export async function loader({ params, request }: Route.LoaderArgs) {
  const entry = (await getApp()).entries.getPublic(params.slug);
  if (!entry)
    return new Response(JSON.stringify({ error: "not_found" }), { status: 404, headers: HEADERS });

  const headers = { ...HEADERS, ETag: publicEtag(entry) };
  if (matchesEtag(request.headers.get("If-None-Match"), headers.ETag))
    return new Response(null, { status: 304, headers });

  const chunks = renderPublic(entry);
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const { done, value } = chunks.next();
      if (done) controller.close();
      else controller.enqueue(encoder.encode(value));
    },
  });
  return new Response(body, { headers });
}
