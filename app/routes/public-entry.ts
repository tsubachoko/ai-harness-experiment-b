import { renderPublic } from "~/core/output";
import { getApp } from "~/services/app.server";
import type { Route } from "./+types/public-entry";

const HEADERS = {
  "Content-Type": "application/json",
  // 公開設定の変更を即座に反映する（F-ENTRY-6）
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "X-Content-Type-Options": "nosniff",
};

export async function loader({ params }: Route.LoaderArgs) {
  const entry = (await getApp()).entries.getPublic(params.slug);
  if (!entry)
    return new Response(JSON.stringify({ error: "not_found" }), { status: 404, headers: HEADERS });

  const chunks = renderPublic(entry);
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const { done, value } = chunks.next();
      if (done) controller.close();
      else controller.enqueue(encoder.encode(value));
    },
  });
  return new Response(body, { headers: HEADERS });
}
