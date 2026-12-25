// The pictures we keep: one row each in `images`, the bytes in our storage at images/<id>.webp. Whose a picture is follows its
// study session, as for boards (lib/board/store.ts). Since Dec 20 only generated pictures are kept: a web one is its address.
import { and, eq, inArray, sql } from "drizzle-orm";
import { customAlphabet } from "nanoid";
import sharp from "sharp";
import { canSee, type OwnerId } from "../account/owner";
import { db, first, images, library, sessions, type Executor } from "../db";
import { locked } from "../db/shared";
import { HttpError } from "../sessions";
import { storage } from "../storage";
import { IMAGE_LIMITS } from "./schema";
import { ImageError } from "./service";

export { IMAGE_LIMITS } from "./schema";

export type ImageRow = typeof images.$inferSelect;


const make = customAlphabet("0123456789abcdefghijkmnpqrstuvwxyz", 12);
export const newImageId = () => `img_${make()}`;

/** Where a picture's bytes are kept (lib/storage), as its row's `file` says. */
export const imageKey = (id: string) => `images/${id}.webp`;
const KEY = /^images\/img_[0-9a-z]{12}\.webp$/;

export const findImage = async (id: string): Promise<ImageRow | undefined> => first(db.select().from(images).where(eq(images.id, id)).limit(1));

export const sessionExists = async (id: string) => !!(await first(db.select({ id: sessions.id }).from(sessions).where(eq(sessions.id, id)).limit(1)));

/** The latest picture of this session asked for in exactly these words, if there is one that isn't failed. */
export const sameAsked = async (sessionId: string, key: string, ex: Executor = db): Promise<ImageRow | undefined> =>
  first(ex.select().from(images).where(and(eq(images.sessionId, sessionId), eq(images.key, key), inArray(images.status, ["making", "ready"])))
    .orderBy(sql`${images.createdAt} DESC`).limit(1));

const counted = async (where: ReturnType<typeof and>, ex: Executor) =>
  (await ex.select({ n: sql<number>`count(*)::int` }).from(images).where(and(where, inArray(images.status, ["making", "ready"]))))[0]?.n ?? 0;

/** How many pictures count against the limits now. Failed ones don't: they made nothing. */
export const usage = async (sessionId: string, boardId: string | null, ex: Executor = db) => ({
  generatedOnBoard: boardId ? await counted(and(eq(images.boardId, boardId), eq(images.source, "generated")), ex) : 0,
  generatedInSession: await counted(and(eq(images.sessionId, sessionId), eq(images.source, "generated")), ex),
});

/**
 * Checks the limits and starts the row. The session's pictures are started one at a time, across servers, so two asked for
 * at once can't both take the last place, and the same picture asked for twice is started once: null when one with this key
 * was started meanwhile (it is that one's to make).
 */
export async function startImage(row: Pick<ImageRow, "sessionId" | "boardId" | "source" | "request" | "aspect" | "key" | "model">): Promise<ImageRow | null> {
  return locked(`images:${row.sessionId}`, async (tx) => {
    if (await sameAsked(row.sessionId, row.key, tx)) return null;
    const u = await usage(row.sessionId, row.boardId, tx);
    const L = IMAGE_LIMITS;
    if (row.source === "generated" && u.generatedOnBoard >= L.generatedPerBoard)
      throw new ImageError("limit", `This board already has ${L.generatedPerBoard} generated pictures, the most it can have. Use one of them, a web picture, or words.`);
    if (row.source === "generated" && u.generatedInSession >= L.generatedPerSession)
      throw new ImageError("limit", `This study session already has ${L.generatedPerSession} generated pictures, the most it can have. Use a web picture or words.`);
    const full: ImageRow = {
      ...row, id: newImageId(), status: "making", error: null, requestId: null, file: null, bytes: null, width: null, height: null,
      credit: null, candidates: null, ms: null, createdAt: Date.now(),
    };
    await tx.insert(images).values(full);
    return full;
  });
}

export const setImage = async (id: string, patch: Partial<Omit<ImageRow, "id">>) => {
  await db.update(images).set(patch).where(eq(images.id, id));
};

/** Longest side we keep. A generated picture is already its size. */
const MAX_SIDE = 1600;

const encode = (input: Buffer) => sharp(input, { limitInputPixels: 80_000_000 }).rotate()
  .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
  .webp({ quality: 86 }).toBuffer({ resolveWithObject: true });

/** Writes the picture as WebP (one type to serve, no metadata kept) and returns its size. Fails on anything not a picture. */
export async function savePicture(id: string, input: Buffer): Promise<{ file: string; bytes: number; width: number; height: number }> {
  let out: Awaited<ReturnType<typeof encode>>;
  try {
    out = await encode(input);
  } catch {
    throw new ImageError("fetch", "What came back wasn't a picture we can read.");
  }
  const key = imageKey(id);
  await storage().put(key, out.data, { type: "image/webp" });
  return { file: key, bytes: out.info.size, width: out.info.width, height: out.info.height };
}

const NO_IMAGE = "This picture doesn't exist.";

/** Whether something `who` saved shows this picture. A saved thing outlives its course (lib/account/erase.ts), so its picture does too. */
const isSaved = async (id: string, who: OwnerId) => !!who
  && !!(await first(db.select({ id: library.id }).from(library).where(and(eq(library.ownerId, who), sql`strpos(${library.widget}::text, ${id}) > 0`)).limit(1)));

/**
 * A ready picture `who` may see: its study session is theirs. Anything else is a 404, as for boards. `key` is where its bytes
 * are kept; whether they are still there is the reader's to find out.
 */
export async function ownImage(id: string, who: OwnerId): Promise<{ row: ImageRow; key: string }> {
  const row = /^img_[0-9a-z]{12}$/.test(id) ? await findImage(id) : undefined;
  const session = row && await first(db.select({ ownerId: sessions.ownerId }).from(sessions).where(eq(sessions.id, row.sessionId)).limit(1));
  const open = row && (session ? canSee(session.ownerId, who) : await isSaved(id, who));
  if (!row || !open || row.status !== "ready" || !row.file) throw new HttpError(404, NO_IMAGE);
  if (!KEY.test(row.file)) throw new HttpError(404, NO_IMAGE);
  return { row, key: row.file };
}
