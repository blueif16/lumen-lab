import { copy } from "@/lib/copy";
import { slideStill } from "@/lib/roadmap/still";
import type { ApiError } from "@/lib/types";

/** A webp picture of the slide as the student sees it, made on the first request and kept. 404 when there's no such slide yet. */
export async function GET(_request: Request, { params }: RouteContext<"/api/slides/[id]/still">) {
  const still = await slideStill((await params).id);
  if (still === null) return Response.json({ error: copy.maps.error.noSlide } satisfies ApiError, { status: 404, headers: { "cache-control": "no-store" } });
  if (still === "failed") return Response.json({ error: copy.error.unexpected } satisfies ApiError, { status: 503, headers: { "cache-control": "no-store" } });
  return new Response(new Uint8Array(still), { headers: { "content-type": "image/webp", "cache-control": "public, max-age=86400" } });
}
