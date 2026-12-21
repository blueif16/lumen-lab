// The pictures we keep: one row each in `images`, the bytes under DATA_DIR/images/<id>.webp. Whose a picture is follows its
// study session, as for boards (lib/board/store.ts). Since Dec 20 only generated pictures are kept: a web one is its address.
import fs from "node:fs";
import path from "node:path";
import { and, eq, inArray, sql } from "drizzle-orm";
import { customAlphabet } from "nanoid";
import sharp from "sharp";
import { canSee, type OwnerId } from "../account/owner";
import { DATA_DIR, db, first, images, sessions } from "../db";
import { HttpError } from "../sessions";
import { IMAGE_LIMITS } from "./schema";
import { ImageError } from "./service";

export { IMAGE_LIMITS } from "./schema";

export type ImageRow = typeof images.$inferSelect;


const make = customAlphabet("0123456789abcdefghijkmnpqrstuvwxyz", 12);
export const newImageId = () => `img_${make()}`;

const FOLDER = () => path.join(DATA_DIR, "images");
export const fileOf = (id: string) => path.join(FOLDER(), `${id}.webp`);

export const findImage = async (id: string): Promise<ImageRow | undefined> => first(db.select().from(images).where(eq(images.id, id)).limit(1));

export const sessionExists = async (id: string) => !!(await first(db.select({ id: sessions.id }).from(sessions).where(eq(sessions.id, id)).limit(1)));

/** The latest picture of this session asked for in exactly these words, if there is one that isn't failed. */
export const sameAsked = async (sessionId: string, key: string): Promise<ImageRow | undefined> =>
  first(db.select().from(images).where(and(eq(images.sessionId, sessionId), eq(images.key, key), inArray(images.status, ["making", "ready"])))
    .orderBy(sql`${images.createdAt} DESC`).limit(1));

// Synchronous: startImage counts inside its transaction (better-sqlite3's can't wait).
const counted = (where: ReturnType<typeof and>) =>
  Number(db.select({ n: sql<number>`count(*)` }).from(images).where(and(where, inArray(images.status, ["making", "ready"]))).get()?.n ?? 0);
const usageNow = (sessionId: string, boardId: string | null) => ({
  generatedOnBoard: boardId ? counted(and(eq(images.boardId, boardId), eq(images.source, "generated"))) : 0,
  generatedInSession: counted(and(eq(images.sessionId, sessionId), eq(images.source, "generated"))),
});

/** How many pictures count against the limits now. Failed ones don't: they made nothing. */
export const usage = async (sessionId: string, boardId: string | null) => usageNow(sessionId, boardId);

/** Checks the limits and starts the row, in one transaction, so two pictures asked for at once can't both take the last place. */
export async function startImage(row: Pick<ImageRow, "sessionId" | "boardId" | "source" | "request" | "aspect" | "key" | "model">): Promise<ImageRow> {
  return db.transaction(() => {
    const u = usageNow(row.sessionId, row.boardId);
    const L = IMAGE_LIMITS;
    if (row.source === "generated" && u.generatedOnBoard >= L.generatedPerBoard)
      throw new ImageError("limit", `This board already has ${L.generatedPerBoard} generated pictures, the most it can have. Use one of them, a web picture, or words.`);
    if (row.source === "generated" && u.generatedInSession >= L.generatedPerSession)
      throw new ImageError("limit", `This study session already has ${L.generatedPerSession} generated pictures, the most it can have. Use a web picture or words.`);
    const full: ImageRow = {
      ...row, id: newImageId(), status: "making", error: null, requestId: null, file: null, bytes: null, width: null, height: null,
      credit: null, candidates: null, ms: null, createdAt: Date.now(),
    };
    db.insert(images).values(full).run();
    return full;
  }, { behavior: "immediate" });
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
  const full = fileOf(id);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const tmp = `${full}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, out.data);
  fs.renameSync(tmp, full);
  return { file: path.relative(DATA_DIR, full), bytes: out.info.size, width: out.info.width, height: out.info.height };
}

const NO_IMAGE = "This picture doesn't exist.";

/** A ready picture `who` may see: its study session is theirs. Anything else is a 404, as for boards. */
export async function ownImage(id: string, who: OwnerId): Promise<{ row: ImageRow; file: string }> {
  const row = /^img_[0-9a-z]{12}$/.test(id) ? await findImage(id) : undefined;
  const session = row && await first(db.select({ ownerId: sessions.ownerId }).from(sessions).where(eq(sessions.id, row.sessionId)).limit(1));
  if (!row || !session || !canSee(session.ownerId, who) || row.status !== "ready" || !row.file) throw new HttpError(404, NO_IMAGE);
  const file = path.resolve(DATA_DIR, row.file);
  if (!file.startsWith(FOLDER() + path.sep) || !fs.existsSync(file)) throw new HttpError(404, NO_IMAGE);
  return { row, file };
}
