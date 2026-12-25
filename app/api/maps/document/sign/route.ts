import { z } from "zod";
import { payerOf, roomFor } from "@/lib/budget";
import { copy } from "@/lib/copy";
import { stagedDocumentKey } from "@/lib/ingest/files";
import { PDF_LIMITS } from "@/lib/ingest/pdf";
import { mapsPerDay } from "@/lib/roadmap/limits";
import { isMaterialFile } from "@/lib/roadmap/source";
import { nextStart, startsOf } from "@/lib/roadmap/store";
import type { NotToday } from "@/lib/roadmap/types";
import { modelAway } from "@/lib/service";
import { ownerOf, whoIsAsking } from "@/lib/roadmap/visitor";
import { maxFileBytes, storage } from "@/lib/storage";
import type { ApiError } from "@/lib/types";

const words = copy.documents;
const refuse = (status: number, error: string) => Response.json({ error } satisfies ApiError, { status });
const asked = z.object({ name: z.string().max(400), size: z.number().int().nonnegative() });

export interface SignedDocument {
  /** null: send the file to POST /api/maps/document as a form, as always (files kept on this server's disk). */
  upload: { path: string; url: string } | null;
}

/**
 * `{name, size}` of a document → SignedDocument: where the browser puts it itself when files are kept in the bucket (Vercel
 * takes request bodies up to 4.5 MB, a document may be 50 MB). Checked as POST /api/maps/document checks it first (this app
 * only, a kind we read by its name, its size, today's limit), so nobody sends 50 MB to be told no; that route then reads it
 * from there, and goes by what is in it.
 */
export async function POST(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return refuse(403, copy.maps.error.elsewhere);
  const body = asked.safeParse(await request.json().catch(() => null));
  if (!body.success) return refuse(400, words.empty);
  const { name, size } = body.data;
  if (!isMaterialFile(name)) return refuse(415, words.kind);
  // They did choose a file, and there is nothing in it.
  if (!size) return refuse(422, words.notTeachable);
  if (size > Math.min(PDF_LIMITS.bytes, maxFileBytes())) return refuse(413, words.tooBig);
  const asker = await whoIsAsking(request);
  const now = Date.now();
  const starts = await startsOf(asker.id, now);
  const at = nextStart(starts, mapsPerDay(), now);
  if (at !== null) return Response.json({ error: copy.maps.error.tooMany(starts.length, copy.maps.wait(at - now)), opensAt: at } satisfies NotToday, { status: 429 });
  const room = await roomFor(payerOf(request, ownerOf(asker.id)), now);
  if (room.state === "none") return Response.json({ error: room.words!, opensAt: room.opensAt! } satisfies NotToday, { status: 429 });
  // Nobody sends 50 MB for a course that can't be written now.
  if (await modelAway()) return refuse(503, copy.maps.error.modelDown);
  if (storage().kind === "disk") return Response.json({ upload: null } satisfies SignedDocument);
  const path = stagedDocumentKey(asker.id);
  return Response.json({ upload: { path, url: (await storage().signedUpload(path))!.url } } satisfies SignedDocument);
}
