import { z } from "zod";
import { askerId } from "@/lib/account";
import { payerOf, roomFor } from "@/lib/budget";
import { copy } from "@/lib/copy";
import { stagedKey } from "@/lib/ingest/files";
import { canAddSlides, courseOpenTo } from "@/lib/ingest/courses";
import { UPLOAD_LIMITS } from "@/lib/ingest/pipeline";
import { maxFileBytes, storage } from "@/lib/storage";
import type { ApiError } from "@/lib/types";

const refuse = (status: number, error: string) => Response.json({ error } satisfies ApiError, { status });
const asked = z.object({ files: z.array(z.object({ name: z.string().max(400), size: z.number().int().nonnegative() })).min(1) });

export interface SignedUploads {
  /** null: send the files to POST /api/courses/:id/uploads as a form, as always (files kept on this server's disk). */
  uploads: { i: number; name: string; path: string; url: string }[] | null;
  /** Files that aren't slides we can read, or are too large. The others can go. */
  skipped: string[];
}

/**
 * `{files: [{name, size}]}` → SignedUploads, `i` being the file's place in `files`. Where the browser puts each file itself when files are kept in the bucket:
 * Vercel takes request bodies up to 4.5 MB, and a deck may be 150 MB. The checks are the upload's own (this app only, a
 * course of the asker's, a kind and size we take); POST /api/courses/:id/uploads with `{staged: [{name, path}]}` then
 * checks the files again as they are, and makes their slides.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return refuse(403, copy.error.uploadElsewhere);
  const { id } = await params;
  const who = await askerId(request);
  const course = await courseOpenTo(id, who);
  if (!course) return refuse(404, copy.error.noCourse);
  if (!canAddSlides(course)) return refuse(403, copy.error.catalogShared);
  const body = asked.safeParse(await request.json().catch(() => null));
  if (!body.success) return refuse(400, copy.error.uploadEmpty);
  const { files } = body.data;
  if (files.length > UPLOAD_LIMITS.files) return refuse(413, copy.error.uploadTooBig);
  // Told now, not after they have sent 150 MB. The upload itself pays.
  const room = await roomFor(payerOf(request, who));
  if (room.state === "none") return refuse(429, room.words!);
  if (storage().kind === "disk") return Response.json({ uploads: null, skipped: [] } satisfies SignedUploads);

  const most = maxFileBytes();
  const kindOf = (name: string) => (/\.pptx$/i.test(name) ? "pptx" : /\.html?$/i.test(name) ? "html" : null);
  const fits = ({ name, size }: { name: string; size: number }) => {
    const ext = kindOf(name);
    return !!ext && size > 0 && size <= Math.min(UPLOAD_LIMITS[ext], most);
  };
  const uploads = await Promise.all(files.map((f, i) => ({ ...f, i })).filter(fits).map(async ({ name, i }) => {
    const path = stagedKey(id, kindOf(name)!);
    return { i, name, path, url: (await storage().signedUpload(path))!.url };
  }));
  return Response.json({ uploads, skipped: files.filter((f) => !fits(f)).map((f) => f.name) } satisfies SignedUploads);
}
