// Where uploads and extracted files live: courses/<courseId>/{uploads,assets,style,incoming} in our storage (lib/storage:
// DATA_DIR on disk locally, the bucket on Vercel). No name from an upload ever becomes part of a key: files are named by
// our own ids or by the hash of their bytes.
import { createHash } from "node:crypto";
import { getJson, putJson, storage } from "../storage";

const ID = /^[a-z]{1,4}_[0-9a-z]{6,40}$/;

/** What we store and serve, by extension. Nothing here may be HTML. */
const TYPES: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", bmp: "image/bmp",
  svg: "image/svg+xml", ttf: "font/ttf", otf: "font/otf", woff: "font/woff", woff2: "font/woff2",
  mp4: "video/mp4", webm: "video/webm", ogg: "audio/ogg", mp3: "audio/mpeg", wav: "audio/wav",
};
const EXTENSIONS: Record<string, string> = {
  ...Object.fromEntries(Object.entries(TYPES).map(([ext, type]) => [type, ext])), "audio/mp4": "mp4",
};

function courseDir(courseId: string, kind: "uploads" | "assets" | "style" | "incoming"): string {
  if (!ID.test(courseId)) throw new Error("bad course id");
  return `courses/${courseId}/${kind}`;
}

/* ---------- originals ---------- */

/**
 * `srcPath` is the key. For a deck it also says which slide: `…/sl_abc.pptx#3`. `staged`: the same bytes, already in
 * storage under `incoming/` (sent straight there by the browser); they are moved instead of written again.
 */
export async function saveUpload(courseId: string, fileId: string, ext: "pptx" | "html", data: Uint8Array, staged?: string): Promise<string> {
  if (!ID.test(fileId)) throw new Error("bad file id");
  const key = `${courseDir(courseId, "uploads")}/${fileId}.${ext}`;
  if (staged && isStaged(courseId, staged)) await storage().move(staged, key);
  else await storage().put(key, data);
  return key;
}

/** What we learned about an upload before its slides were made, kept beside it: `…/sl_abc.html` → `…/sl_abc.html.json`. */
export async function saveUploadInfo(file: string, info: unknown) {
  await putJson(`${uploadPath(file)}.json`, info);
}
export const readUploadInfo = async <T>(file: string): Promise<T | null> => getJson<T>(`${uploadPath(file)}.json`);

export function parseSrcPath(srcPath: string): { file: string; slide: number } {
  const [file, slide = "1"] = srcPath.split("#");
  return { file, slide: Number(slide) };
}

function uploadPath(file: string): string {
  if (!/^courses\/[a-z]{1,4}_[0-9a-z]{6,40}\/uploads\/[a-z]{1,4}_[0-9a-z]{6,40}\.(pptx|html)$/.test(file)) throw new Error("bad upload path");
  return file;
}
export async function readUpload(file: string): Promise<Buffer> {
  const data = await storage().get(uploadPath(file));
  if (!data) throw new Error("the upload is gone");
  return data;
}

/**
 * A learner's own document as they gave it, kept with its course (and deleted with it) so that pages without text can be
 * looked at as pictures (lib/passages/look.ts).
 */
export async function saveOriginal(courseId: string, data: Uint8Array, ext: "pdf"): Promise<string> {
  const key = `${courseDir(courseId, "uploads")}/original.${ext}`;
  await storage().put(key, data, { type: "application/pdf" });
  return key;
}
export async function readOriginal(key: string): Promise<Buffer | null> {
  if (!/^courses\/[a-z]{1,4}_[0-9a-z]{6,40}\/uploads\/original\.pdf$/.test(key)) throw new Error("bad path of an original");
  return storage().get(key);
}

/* ---------- uploads the browser sent straight to storage ---------- */

const STAGED = /^courses\/([a-z]{1,4}_[0-9a-z]{6,40})\/incoming\/[0-9a-v]{16}\.(pptx|html)$/;
const fresh = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => "0123456789abcdefghijklmnopqrstuv"[b & 31]).join("");

/** Where the browser may put one file for this course: a new name each time, with the file's kind as its ending. */
export function stagedKey(courseId: string, ext: "pptx" | "html"): string {
  return `${courseDir(courseId, "incoming")}/${fresh()}.${ext}`;
}
/** A key stagedKey made for this course, and no other. */
export const isStaged = (courseId: string, key: string) => STAGED.exec(key)?.[1] === courseId;

/**
 * A document to make a course from (POST /api/maps/document) has no course yet, so it waits under the asker's id. Its key has
 * no ending: what kind of file it is shows in its bytes (./material-file.ts).
 */
const STAGED_DOCUMENT = /^incoming\/([a-z0-9_-]{1,48})\/[0-9a-v]{16}$/;
export function stagedDocumentKey(asker: string): string {
  if (!/^[a-z0-9_-]{1,48}$/.test(asker)) throw new Error("bad asker id");
  return `incoming/${asker}/${fresh()}`;
}
export const isStagedDocument = (asker: string, key: string) => STAGED_DOCUMENT.exec(key)?.[1] === asker;
/** A file is read right after it has arrived, and that takes five minutes at most. */
const UNCLAIMED_MS = 60 * 60_000;
/** Removes a document once it is read, and with it what the same person sent before and nobody read, because the page was closed on the way. */
export async function clearStaged(asker: string, key: string): Promise<void> {
  const folder = `incoming/${asker}`;
  const others = (await storage().list(folder)).map((name) => `${folder}/${name}`).filter((k) => k !== key);
  const sent = await Promise.all(others.map(async (k) => [k, (await storage().stat(k))?.modified] as const));
  await storage().remove([key, ...sent.flatMap(([k, at]) => (at && at < Date.now() - UNCLAIMED_MS ? [k] : []))]);
}

/* ---------- extracted files ---------- */

/** Saves the bytes once per course and returns the URL slides use, or null for a type we don't serve. */
export async function saveAsset(courseId: string, data: Uint8Array, contentType: string): Promise<string | null> {
  const ext = EXTENSIONS[contentType.split(";")[0].trim().toLowerCase()];
  if (!ext) return null;
  const name = `${createHash("sha256").update(data).digest("hex").slice(0, 24)}.${ext}`;
  await storage().put(`${courseDir(courseId, "assets")}/${name}`, data, { type: TYPES[ext], ifAbsent: true });
  return `/api/assets/${courseId}/${name}`;
}

/**
 * The key behind /api/assets/<courseId>/<name>, or null when the name isn't exactly one of ours. Whether the file is there
 * is the reader's to find out (one call to the bucket instead of two).
 */
export function assetKey(courseId: string, name: string): { key: string; contentType: string } | null {
  const ext = /^[0-9a-f]{24}\.([a-z0-9]{2,5})$/.exec(name)?.[1];
  if (!ext || !Object.hasOwn(TYPES, ext) || !ID.test(courseId)) return null;
  return { key: `${courseDir(courseId, "assets")}/${name}`, contentType: TYPES[ext] };
}

/** The file behind /api/assets/<courseId>/<name> with its size, or null when it isn't one of ours or isn't there. */
export async function findAsset(courseId: string, name: string): Promise<{ key: string; contentType: string; size: number } | null> {
  const asset = assetKey(courseId, name);
  const info = asset && await storage().stat(asset.key);
  return asset && info ? { ...asset, size: info.size } : null;
}

/** The bytes behind an /api/assets/… URL, or null. */
export async function assetBytes(url: string): Promise<Buffer | null> {
  const [, courseId, name] = /^\/api\/assets\/([^/]+)\/([^/]+)$/.exec(url) ?? [];
  const asset = name ? assetKey(courseId, name) : null;
  return asset ? storage().get(asset.key) : null;
}

/* ---------- style samples: what each slide looks like, kept until the style guide is frozen ---------- */

export async function saveStyleSample(courseId: string, slideId: string, sample: unknown) {
  if (!ID.test(slideId)) throw new Error("bad slide id");
  await putJson(`${courseDir(courseId, "style")}/${slideId}.json`, sample);
}

export async function readStyleSample<T>(courseId: string, slideId: string): Promise<T | null> {
  if (!ID.test(slideId) || !ID.test(courseId)) return null;
  return getJson<T>(`${courseDir(courseId, "style")}/${slideId}.json`);
}
