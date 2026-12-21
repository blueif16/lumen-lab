import { askerId } from "@/lib/account";
import { copy } from "@/lib/copy";
import { z } from "zod";
import { createCourse, listCourses } from "../../../lib/ingest/courses";
import type { ApiError } from "../../../lib/types";
import { timed } from "@/lib/timing";

const body = z.object({ title: z.string().trim().min(1).max(120) });

/** The courses in the asker's collection. */
async function handleGET(request: Request) {
  return Response.json(await listCourses(await askerId(request)));
}

async function handlePOST(request: Request) {
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: copy.error.courseName } satisfies ApiError, { status: 400 });
  return Response.json(await createCourse(parsed.data.title, null, await askerId(request)), { status: 201 });
}

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const GET = timed("GET /api/courses", handleGET);
export const POST = timed("POST /api/courses", handlePOST);
