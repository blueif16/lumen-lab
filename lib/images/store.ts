// The pictures we keep: one row each in `images`, the bytes under DATA_DIR/images/<id>.webp. Whose a picture is follows its
// study session, as for boards (lib/board/store.ts).
import fs from "node:fs";
import path from "node:path";
import { and, eq, inArray, sql } from "drizzle-orm";
import { customAlphabet } from "nanoid";
import sharp from "sharp";
import { canSee, type OwnerId } from "../account/owner";
import { DATA_DIR, db, images, sessions } from "../db";
import { HttpError } from "../sessions";
import { ImageError } from "./service";

export type ImageRow = typeof images.$inferSelect;

/**
 * Generated pictures are made sparingly (user, Dec 20: "Don't use it too much"). Each takes tens of seconds and costs a
 * credit; a board is one idea, so three is plenty, and ten over a whole study session. Web pictures cost nothing but
 * Commons' goodwill, so only a high ceiling against loops. Asking again for a picture the session already has is free.
 */
export const IMAGE_LIMITS = { generatedPerBoard: 3, generatedPerSession: 10, webPerBoard: 12 } as const;

const make = customAlphabet("0123456789abcdefghijkmnpqrstuvwxyz", 12);
export const newImageId = () => `img_${make()}`;

const FOLDER = () => path.join(DATA_DIR, "images");
export const fileOf = (id: string) => path.join(FOLDER(), `${id}.webp`);

export const findImage = (id: string): ImageRow | undefined => db.select().from(images).where(eq(images.id, id)).get();

export const sessionExists = (id: string) => !!db.select({ id: sessions.id }).from(sessions).where(eq(sessions.id, id)).get();

/** The latest picture of this session asked for in exactly these words, if there is one that isn't failed. */
export const sameAsked = (sessionId: string, key: string): ImageRow | undefined =>
  db.select().from(images).where(and(eq(images.sessionId, sessionId), eq(images.key, key), inArray(images.status, ["making", "ready"])))
    .orderBy(sql`${images.createdAt} DESC`).limit(1).get();

const counted = (where: ReturnType<typeof and>) =>
  db.select({ n: sql<number>`count(*)` }).from(images).where(and(where, inArray(images.status, ["making", "ready"]))).get()?.n ?? 0;

/** How many pictures count against the limits now. Failed ones don't: they made nothing. */
export function usage(sessionId: string, boardId: string | null) {
  return {
    generatedOnBoard: boardId ? counted(and(eq(images.boardId, boardId), eq(images.source, "generated"))) : 0,
    generatedInSession: counted(and(eq(images.sessionId, sessionId), eq(images.source, "generated"))),
    webOnBoard: boardId ? counted(and(eq(images.boardId, boardId), eq(images.source, "web"))) : 0,
  };
}

/**
 * Checks the limits and starts the row, in one go: better-sqlite3 is synchronous, so two pictures asked for at once can't
 * both take the last place.
 */
export function startImage(row: Pick<ImageRow, "sessionId" | "boardId" | "source" | "request" | "aspect" | "key" | "model">): ImageRow {
  const u = usage(row.sessionId, row.boardId);
  const L = IMAGE_LIMITS;
  if (row.source === "generated" && u.generatedOnBoard >= L.generatedPerBoard)
    throw new ImageError("limit", `This board already has ${L.generatedPerBoard} generated pictures, the most it can have. Use one of them, a web picture, or words.`);
  if (row.source === "generated" && u.generatedInSession >= L.generatedPerSession)
    throw new ImageError("limit", `This study session already has ${L.generatedPerSession} generated pictures, the most it can have. Use a web picture or words.`);
  if (row.source === "web" && u.webOnBoard >= L.webPerBoard)
    throw new ImageError("limit", `This board already has ${L.webPerBoard} web pictures, the most it can have.`);
  const full: ImageRow = {
    ...row, id: newImageId(), status: "making", error: null, requestId: null, file: null, bytes: null, width: null, height: null,
    credit: null, candidates: null, ms: null, createdAt: Date.now(),
  };
  db.insert(images).values(full).run();
  return full;
}

export const setImage = (id: string, patch: Partial<Omit<ImageRow, "id">>) => db.update(images).set(patch).where(eq(images.id, id)).run();

/** Longest side we keep. A generated picture is already its size; a web one is at most Commons' 1600 px thumbnail. */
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
  const full = fileOf(id);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const tmp = `${full}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, out.data);
  fs.renameSync(tmp, full);
  return { file: path.relative(DATA_DIR, full), bytes: out.info.size, width: out.info.width, height: out.info.height };
}

const NO_IMAGE = "This picture doesn't exist.";

/** A ready picture `who` may see: its study session is theirs. Anything else is a 404, as for boards. */
export function ownImage(id: string, who: OwnerId): { row: ImageRow; file: string } {
  const row = /^img_[0-9a-z]{12}$/.test(id) ? findImage(id) : undefined;
  const session = row && db.select({ ownerId: sessions.ownerId }).from(sessions).where(eq(sessions.id, row.sessionId)).get();
  if (!row || !session || !canSee(session.ownerId, who) || row.status !== "ready" || !row.file) throw new HttpError(404, NO_IMAGE);
  const file = path.resolve(DATA_DIR, row.file);
  if (!file.startsWith(FOLDER() + path.sep) || !fs.existsSync(file)) throw new HttpError(404, NO_IMAGE);
  return { row, file };
}
