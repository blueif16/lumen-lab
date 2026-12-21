import { eq } from "drizzle-orm";
import { askerId } from "@/lib/account";
import { copy } from "@/lib/copy";
import { db, first, slides } from "@/lib/db";
import { courseOpenTo } from "@/lib/ingest/courses";
import { slideStill } from "@/lib/roadmap/still";
import type { ApiError } from "@/lib/types";

/**
 * A webp picture of the slide as the student sees it, made on the first request and kept. 404 when there's no such slide yet.
 * Sent from here rather than by a redirect to the bucket, so the course check and the URL stay ours; a still never changes
 * once made, so the browser keeps it for good.
 */
export async function GET(request: Request, { params }: RouteContext<"/api/slides/[id]/still">) {
  const { id } = await params;
  // Only for someone who may open the slide's course.
  const course = (await first(db.select({ courseId: slides.courseId }).from(slides).where(eq(slides.id, id)).limit(1)))?.courseId;
  const still = course && await courseOpenTo(course, await askerId(request)) ? await slideStill(id) : null;
  if (still === null) return Response.json({ error: copy.maps.error.noSlide } satisfies ApiError, { status: 404, headers: { "cache-control": "no-store" } });
  if (still === "failed") return Response.json({ error: copy.error.unexpected } satisfies ApiError, { status: 503, headers: { "cache-control": "no-store" } });
  return new Response(new Uint8Array(still), { headers: { "content-type": "image/webp", "cache-control": "private, max-age=31536000, immutable" } });
}
