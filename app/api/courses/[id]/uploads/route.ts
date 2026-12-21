import { askerId } from "@/lib/account";
import { copy } from "@/lib/copy";
import { canAddSlides, courseOpenTo } from "../../../../../lib/ingest/courses";
import { addUploads, UPLOAD_LIMITS } from "../../../../../lib/ingest/pipeline";
import type { ApiError } from "../../../../../lib/types";

const refuse = (status: number, error: string) => Response.json({ error } satisfies ApiError, { status });

/** multipart `files` → `{slideIds, skipped}`. The slides are made in the background; GET /api/courses/:id shows how far they are. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  // A form can be posted from any website without asking first, so only pages of this app may.
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return refuse(403, copy.error.uploadElsewhere);
  const { id } = await params;
  const course = await courseOpenTo(id, await askerId(request));
  if (!course) return refuse(404, copy.error.noCourse);
  if (!canAddSlides(course)) return refuse(403, copy.error.catalogShared);
  const length = Number(request.headers.get("content-length"));
  if (!length) return refuse(411, copy.error.uploadNoSize);
  if (length > UPLOAD_LIMITS.request) return refuse(413, copy.error.uploadTooBig);
  const form = await request.formData().catch(() => null);
  const files = form?.getAll("files").filter((f): f is File => typeof f !== "string") ?? [];
  if (!files.length) return refuse(400, copy.error.uploadEmpty);
  if (files.length > UPLOAD_LIMITS.files) return refuse(413, copy.error.uploadTooBig);
  const result = await addUploads(id, await Promise.all(files.map(async (f) => ({ name: f.name, data: Buffer.from(await f.arrayBuffer()) }))));
  return Response.json(result, { status: result.slideIds.length ? 202 : 415 });
}
