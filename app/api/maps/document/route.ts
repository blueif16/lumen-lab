import { z } from "zod";
import { giveBack, notNow, pay, payerOf } from "@/lib/budget";
import { copy } from "@/lib/copy";
import { clearStaged, isStagedDocument } from "@/lib/ingest/files";
import { PDF_LIMITS } from "@/lib/ingest/pdf";
import { createMapFrom, NoMaterial, type Given } from "@/lib/roadmap/document";
import { mapsPerDay } from "@/lib/roadmap/limits";
import { planInBackground } from "@/lib/roadmap/pipeline";
import { nextStart, startsOf } from "@/lib/roadmap/store";
import type { NotToday } from "@/lib/roadmap/types";
import { modelAway } from "@/lib/service";
import { ownerOf, whoIsAsking } from "@/lib/roadmap/visitor";
import { storage } from "@/lib/storage";
import type { ApiError } from "@/lib/types";

/** Seconds. The file is read before the answer, and a book of 900 pages takes half a minute here. */
export const maxDuration = 300;

const words = copy.documents;
const refuse = (status: number, error: string) => Response.json({ error } satisfies ApiError, { status });
const title = z.string().trim().max(120);
const MB = 1024 * 1024;

/** A file the browser put in storage itself (./sign). */
interface Staged { path: string; name: string }

/**
 * A course map made from the student's own material, planned in the background like a map of a topic
 * (GET /api/courses/:id/map). JSON `{text, title?}` for pasted text, which may be nothing but a link; multipart `file` and
 * `title?`; or JSON `{staged: {path, name}, title?}` for a file the browser already put in storage. Every kind of file that
 * createMapFrom reads. `title` only when the student gave it one: the course is named after the document otherwise.
 * 201 `{courseId}`. 429 NotToday past the daily limit, the same one as for topics. 400, 413, 415, 422 ApiError with what is
 * the matter with the material. It is read here, before the answer, so the map has it from the start and a restart can't
 * lose it.
 */
export async function POST(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return refuse(403, copy.maps.error.elsewhere);
  if (Number(request.headers.get("content-length")) > PDF_LIMITS.bytes + MB) return refuse(413, words.tooBig);

  let text: string | null = null, file: File | null = null, given = "", staged: Staged | null = null;
  if ((request.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    const form = await request.formData().catch(() => null);
    const f = form?.get("file");
    const t = form?.get("text");
    file = f && typeof f !== "string" ? f : null;
    text = typeof t === "string" ? t : null;
    const name = title.safeParse(form?.get("title") ?? "");
    if (!name.success) return refuse(400, copy.error.courseName);
    given = name.data;
  } else {
    const body = z.object({
      text: z.string().optional(), staged: z.object({ path: z.string().max(200), name: z.string().max(400) }).optional(), title: title.optional(),
    }).safeParse(await request.json().catch(() => null));
    if (!body.success) return refuse(400, words.empty);
    text = body.data.text ?? null;
    staged = body.data.staged ?? null;
    given = body.data.title ?? "";
  }
  if (!file && !staged && !text?.trim()) return refuse(400, words.empty);

  const asker = await whoIsAsking(request);
  // One the sign route made for this asker, and nobody else's.
  if (staged && !isStagedDocument(asker.id, staged.path)) return refuse(400, words.empty);
  try {
    return await make(request, asker.id, given, async () => {
      if (staged) return { file: await fromStorage(staged) };
      if (file && file.size > PDF_LIMITS.bytes) throw new NoMaterial(413, words.tooBig, "too large");
      return file ? { file: { name: file.name, type: file.type, data: new Uint8Array(await file.arrayBuffer()) } } : { text: text! };
    });
  } finally {
    // Sent for this one request, so it goes with it, whatever came of it.
    if (staged) await clearStaged(asker.id, staged.path).catch((e) => console.error("[documents] removing what was sent:", (e as Error).message));
  }
}

async function fromStorage({ path, name }: Staged) {
  const size = (await storage().stat(path))?.size ?? 0;
  if (size > PDF_LIMITS.bytes) throw new NoMaterial(413, words.tooBig, "too large");
  const data = size ? await storage().get(path) : null;
  if (!data) throw new NoMaterial(400, words.empty, "nothing in storage under that name");
  return { name, data: new Uint8Array(data) };
}

async function make(request: Request, owner: string, title: string, material: () => Promise<Given>): Promise<Response> {
  const now = Date.now();
  const starts = await startsOf(owner, now);
  const at = nextStart(starts, mapsPerDay(), now);
  if (at !== null) return Response.json({ error: copy.maps.error.tooMany(starts.length, copy.maps.wait(at - now)), opensAt: at } satisfies NotToday, { status: 429 });
  // Before anything is made or counted: their text or file stays in the box, and today's course is still theirs.
  if (await modelAway()) return refuse(503, copy.maps.error.modelDown);
  const payer = payerOf(request, ownerOf(owner));
  const no = await pay(payer, "course", 1, now);
  if (no) return notNow(no);

  let courseId: string;
  try {
    courseId = await createMapFrom(await material(), { owner, title });
  } catch (e) {
    await giveBack(payer, "course", 1, now); // no course was made
    if (!(e instanceof NoMaterial)) throw e;
    console.warn("[documents] no course from this:", e.message);
    return refuse(e.status, e.student);
  }
  await planInBackground(courseId);
  return Response.json({ courseId }, { status: 201 });
}
