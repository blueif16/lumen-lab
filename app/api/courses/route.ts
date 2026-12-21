import { askerId } from "@/lib/account";
import { copy } from "@/lib/copy";
import { z } from "zod";
import { createCourse, listCourses } from "../../../lib/ingest/courses";
import type { ApiError } from "../../../lib/types";

const body = z.object({ title: z.string().trim().min(1).max(120) });

/** The courses in the asker's collection. */
export async function GET(request: Request) {
  return Response.json(await listCourses(await askerId(request)));
}

export async function POST(request: Request) {
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: copy.error.courseName } satisfies ApiError, { status: 400 });
  return Response.json(await createCourse(parsed.data.title, null, await askerId(request)), { status: 201 });
}
