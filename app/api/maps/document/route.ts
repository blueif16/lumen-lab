import { z } from "zod";
import { notNow, pay, payerOf } from "@/lib/budget";
import { copy } from "@/lib/copy";
import { isStagedPdf } from "@/lib/ingest/files";
import { PDF_LIMITS, readPdf } from "@/lib/ingest/pdf";
import { BadFile } from "@/lib/ingest/pptx";
import { cleanText, createDocumentMap, pdfArticle, TEXT_LIMITS, textArticle } from "@/lib/roadmap/document";
import { mapsPerDay } from "@/lib/roadmap/limits";
import { planInBackground } from "@/lib/roadmap/pipeline";
import { nextStart, startsOf } from "@/lib/roadmap/store";
import type { NotToday } from "@/lib/roadmap/types";
import { modelAway } from "@/lib/service";
import { ownerOf, whoIsAsking } from "@/lib/roadmap/visitor";
import { storage } from "@/lib/storage";
import type { ApiError } from "@/lib/types";

const words = copy.documents;
const refuse = (status: number, error: string) => Response.json({ error } satisfies ApiError, { status });
const title = z.string().trim().max(120);
const MB = 1024 * 1024;

/** "week-3_tides.pdf" → "Week 3 tides" */
const nameOf = (file: string) => {
  const base = file.replace(/\.[^.]+$/, "").replace(/[-_.]+/g, " ").replace(/\s+/g, " ").trim();
  return (base.charAt(0).toUpperCase() + base.slice(1)).slice(0, 120);
};

/**
 * A course map made from the student's own material, planned in the background like a map of a topic
 * (GET /api/courses/:id/map). JSON `{text, title?}` for pasted text; multipart `file` (a PDF) and `title?`; or JSON
 * `{staged: {path, name}, title?}` for a PDF the browser already put in storage (POST /api/maps/document/sign).
 * 201 `{courseId}`. 429 NotToday past the daily limit, the same one as for topics. 400, 413, 415, 422 ApiError.
 * A PDF is read here, before the answer, so the map has its material from the start and a restart can't lose it.
 */
export async function POST(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return refuse(403, copy.maps.error.elsewhere);
  const length = Number(request.headers.get("content-length"));
  if (length > PDF_LIMITS.bytes + MB) return refuse(413, words.pdfTooBig);

  let text: string | null = null, file: File | null = null, given = "", staged: { path: string; name: string } | null = null;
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
  const now = Date.now();
  const starts = await startsOf(asker.id, now);
  const at = nextStart(starts, mapsPerDay(), now);
  if (at !== null) return Response.json({ error: copy.maps.error.tooMany(starts.length, copy.maps.wait(at - now)), opensAt: at } satisfies NotToday, { status: 429 });
  // Before anything is made or counted: their text or file stays in the box, and today's course is still theirs.
  if (await modelAway()) {
    if (staged && isStagedPdf(asker.id, staged.path)) await storage().remove([staged.path]).catch((e) => console.error("[documents] removing what was sent:", (e as Error).message));
    return refuse(503, copy.maps.error.modelDown);
  }
  const no = await pay(payerOf(request, ownerOf(asker.id)), "course");
  if (no) return notNow(no);

  if (staged) {
    // One the sign route made for this asker, read once and removed: it's read here as a form's file would be.
    if (!isStagedPdf(asker.id, staged.path)) return refuse(400, words.empty);
    try {
      const size = (await storage().stat(staged.path))?.size ?? 0;
      if (size > PDF_LIMITS.bytes) return refuse(413, words.pdfTooBig);
      const data = size ? await storage().get(staged.path) : null;
      if (!data) return refuse(400, words.empty);
      file = new File([new Uint8Array(data)], staged.name, { type: "application/pdf" });
    } finally {
      await storage().remove([staged.path]).catch((e) => console.error("[documents] removing what was sent:", (e as Error).message));
    }
  }

  let courseId: string;
  if (file) {
    if (file.size > PDF_LIMITS.bytes) return refuse(413, words.pdfTooBig);
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") return refuse(415, words.notPdf);
    let doc;
    try {
      doc = await readPdf(new Uint8Array(await file.arrayBuffer()));
    } catch (e) {
      if (!(e instanceof BadFile)) throw e;
      console.warn("[documents] a PDF couldn't be read:", e.message);
      return refuse(e.message === "too large" ? 413 : 415, e.message === "protected by a password" ? words.locked : e.message === "too large" ? words.pdfTooBig : words.notPdf);
    }
    const chars = doc.blocks.reduce((n, b) => n + b.text.length, 0);
    if (chars < TEXT_LIMITS.min) return refuse(422, doc.scanned.length ? words.scanned : words.notTeachable);
    const name = nameOf(file.name) || doc.title || "PDF";
    courseId = await createDocumentMap({
      owner: asker.id, title: given || doc.title || name, named: !!given, topic: file.name.slice(0, 200), pictures: doc.pictures.map((p) => p.webp),
      article: (urls) => pdfArticle(doc, doc.title || name, urls),
    });
  } else {
    const clean = cleanText(text!);
    if (clean.length < TEXT_LIMITS.min) return refuse(400, words.tooShort(TEXT_LIMITS.min));
    if (clean.length > TEXT_LIMITS.max) return refuse(413, words.tooLong(TEXT_LIMITS.max));
    const name = given || clean.split("\n")[0].replace(/^#+\s*/, "").slice(0, 80);
    courseId = await createDocumentMap({ owner: asker.id, title: name, named: !!given, topic: name, article: () => textArticle(clean, name) });
  }
  await planInBackground(courseId);
  return Response.json({ courseId }, { status: 201 });
}
