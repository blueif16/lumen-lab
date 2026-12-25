import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { askerId } from "@/lib/account";
import { notNow, pay, payerOf, type Payer } from "@/lib/budget";
import { copy } from "@/lib/copy";
import { db, slides } from "@/lib/db";
import { isStaged, parseSrcPath } from "@/lib/ingest/files";
import { storage } from "@/lib/storage";
import { canAddSlides, courseOpenTo } from "../../../../../lib/ingest/courses";
import { addUploads, UPLOAD_LIMITS, type UploadFile, type UploadResult } from "../../../../../lib/ingest/pipeline";
import type { ApiError } from "../../../../../lib/types";
import { timed } from "@/lib/timing";

const refuse = (status: number, error: string) => Response.json({ error } satisfies ApiError, { status });
const stagedBody = z.object({ staged: z.array(z.object({ name: z.string().max(400), path: z.string().max(200) })).min(1) });

/**
 * Adds the files and pays for the slides in them. How many there are is only known once a file has been opened, and then the
 * first of them are being read already. Slides far past what may be spent are taken out again with their files, so that a few
 * files of 300 slides each can't cost without an end (lib/budget.ts).
 */
async function add(id: string, files: UploadFile[], payer: Payer): Promise<UploadResult | Response> {
  const result = await addUploads(id, files);
  const no = result.slideIds.length ? await pay(payer, "readSlide", result.slideIds.length) : null;
  if (!no) return result;
  const gone = await db.delete(slides).where(and(eq(slides.courseId, id), inArray(slides.id, result.slideIds))).returning({ src: slides.srcPath });
  await storage().remove([...new Set(gone.map((s) => parseSrcPath(s.src).file))].flatMap((f) => [f, `${f}.json`]))
    .catch((e: unknown) => console.error("[uploads] removing what won't be read:", (e as Error).message));
  return notNow(no);
}

/**
 * multipart `files`, or JSON `{staged: [{name, path}]}` for files the browser already put in storage (POST …/uploads/sign)
 * → `{slideIds, skipped}`. The slides are made in the background; GET /api/courses/:id shows how far they are.
 */
async function handlePOST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  // A form can be posted from any website without asking first, so only pages of this app may.
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return refuse(403, copy.error.uploadElsewhere);
  const { id } = await params;
  const who = await askerId(request), payer = payerOf(request, who);
  const course = await courseOpenTo(id, who);
  if (!course) return refuse(404, copy.error.noCourse);
  if (!canAddSlides(course)) return refuse(403, copy.error.catalogShared);
  if ((request.headers.get("content-type") ?? "").startsWith("application/json")) return fromStorage(id, request, payer);
  const length = Number(request.headers.get("content-length"));
  if (!length) return refuse(411, copy.error.uploadNoSize);
  if (length > UPLOAD_LIMITS.request) return refuse(413, copy.error.uploadTooBig);
  const form = await request.formData().catch(() => null);
  const files = form?.getAll("files").filter((f): f is File => typeof f !== "string") ?? [];
  if (!files.length) return refuse(400, copy.error.uploadEmpty);
  if (files.length > UPLOAD_LIMITS.files) return refuse(413, copy.error.uploadTooBig);
  const no = await pay(payer, "upload", files.length);
  if (no) return notNow(no);
  const result = await add(id, await Promise.all(files.map(async (f) => ({ name: f.name, data: Buffer.from(await f.arrayBuffer()) }))), payer);
  if (result instanceof Response) return result;
  return Response.json(result, { status: result.slideIds.length ? 202 : 415 });
}

/**
 * Files the browser sent straight to storage. Each path must be one the sign route made for this course, and the file is
 * checked again as it is (its size, then its bytes, as a form's are); it's then moved to the course's uploads, and what
 * isn't used is removed.
 */
async function fromStorage(id: string, request: Request, payer: Payer) {
  const body = stagedBody.safeParse(await request.json().catch(() => null));
  if (!body.success) return refuse(400, copy.error.uploadEmpty);
  const { staged } = body.data;
  if (staged.length > UPLOAD_LIMITS.files) return refuse(413, copy.error.uploadTooBig);
  const kindOf = (name: string) => (/\.pptx$/i.test(name) ? "pptx" : /\.html?$/i.test(name) ? "html" : null);
  const files: UploadFile[] = [];
  const skipped: string[] = [];
  const mine = staged.filter(({ path }) => isStaged(id, path));
  try {
    const no = await pay(payer, "upload", staged.length);
    if (no) return notNow(no);
    for (const { name, path } of staged) {
      const ext = kindOf(name);
      // The kind is the path's, which the sign route chose from the name: a name that says otherwise isn't the same file.
      if (!ext || !isStaged(id, path) || !path.endsWith(`.${ext}`)) {
        skipped.push(name);
        continue;
      }
      const size = (await storage().stat(path))?.size ?? 0;
      const data = size && size <= UPLOAD_LIMITS[ext] ? await storage().get(path) : null;
      if (data) files.push({ name, data, staged: path });
      else skipped.push(name);
    }
    const result = files.length ? await add(id, files, payer) : { slideIds: [], skipped: [] };
    if (result instanceof Response) return result;
    result.skipped = [...skipped, ...result.skipped];
    return Response.json(result, { status: result.slideIds.length ? 202 : 415 });
  } finally {
    // The ones moved to the course's uploads are gone from here already.
    await storage().remove(mine.map((s) => s.path)).catch((e) => console.error("[uploads] removing what was sent:", (e as Error).message));
  }
}

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/courses/:id/uploads", handlePOST);
