import { askerId } from "@/lib/account";
import { eraseCourse } from "@/lib/account/erase";
import { fromElsewhere, refuse } from "@/lib/account/http";
import { copy } from "@/lib/copy";
import { getCourse } from "../../../../lib/ingest/courses";
import type { ApiError } from "../../../../lib/types";
import { timed } from "@/lib/timing";

/** Someone else's course is a 404, as if it didn't exist. */
async function handleGET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const detail = await getCourse((await params).id, await askerId(request));
  return detail ? Response.json(detail) : Response.json({ error: copy.error.noCourse } satisfies ApiError, { status: 404 });
}

// COPY: a course they want to delete while its slides are still being read.
const STILL_MADE = "This course is still being made. You can delete it once it's done, which usually takes a few minutes.";

/**
 * Their own course: gone for good, with its slides, files and everything they did in it. One from the library: out of their
 * collection, with everything they did in it. → 204; 409 while it's being made.
 */
async function handleDELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (fromElsewhere(request)) return refuse(403, copy.front.mail.elsewhere);
  const done = await eraseCourse((await params).id, await askerId(request));
  if (done === "making") return refuse(409, STILL_MADE);
  return done ? new Response(null, { status: 204 }) : refuse(404, copy.error.noCourse);
}

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const GET = timed("GET /api/courses/:id", handleGET);
export const DELETE = timed("DELETE /api/courses/:id", handleDELETE);
