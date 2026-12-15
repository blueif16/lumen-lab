import { z } from "zod";
import { createCourse, listCourses } from "../../../lib/ingest/courses";
import type { ApiError } from "../../../lib/types";

const body = z.object({ title: z.string().trim().min(1).max(120) });

export function GET() {
  return Response.json(listCourses());
}

export async function POST(request: Request) {
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Give the course a name of up to 120 characters." } satisfies ApiError, { status: 400 }); // COPY:
  return Response.json(createCourse(parsed.data.title), { status: 201 });
}
