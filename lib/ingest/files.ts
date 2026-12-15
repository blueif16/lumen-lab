// Where uploads and extracted files live: DATA_DIR/courses/<courseId>/{uploads,assets,style}.
// No name from an upload ever becomes part of a path: files are named by our own ids or by the hash of their bytes.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "../db";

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

function courseDir(courseId: string, kind: "uploads" | "assets" | "style"): string {
  if (!ID.test(courseId)) throw new Error("bad course id");
  return path.join(DATA_DIR, "courses", courseId, kind);
}

function write(file: string, data: Uint8Array | string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Written aside and renamed, so a crash can't leave half a file under the final name.
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

/* ---------- originals ---------- */

/** `srcPath` is relative to DATA_DIR. For a deck it also says which slide: `…/sl_abc.pptx#3`. */
export function saveUpload(courseId: string, fileId: string, ext: "pptx" | "html", data: Uint8Array): string {
  if (!ID.test(fileId)) throw new Error("bad file id");
  const file = path.join(courseDir(courseId, "uploads"), `${fileId}.${ext}`);
  write(file, data);
  return path.relative(DATA_DIR, file);
}

/** What we learned about an upload before its slides were made, kept beside it: `…/sl_abc.html` → `…/sl_abc.html.json`. */
export function saveUploadInfo(file: string, info: unknown) {
  write(`${uploadPath(file)}.json`, JSON.stringify(info));
}
export function readUploadInfo<T>(file: string): T | null {
  try { return JSON.parse(fs.readFileSync(`${uploadPath(file)}.json`, "utf8")) as T; } catch { return null; }
}

export function parseSrcPath(srcPath: string): { file: string; slide: number } {
  const [file, slide = "1"] = srcPath.split("#");
  return { file, slide: Number(slide) };
}

function uploadPath(file: string): string {
  const full = path.resolve(DATA_DIR, file);
  if (!full.startsWith(path.join(DATA_DIR, "courses") + path.sep)) throw new Error("bad upload path");
  return full;
}
export const readUpload = (file: string): Buffer => fs.readFileSync(uploadPath(file));

/* ---------- extracted files ---------- */

/** Saves the bytes once per course and returns the URL slides use, or null for a type we don't serve. */
export function saveAsset(courseId: string, data: Uint8Array, contentType: string): string | null {
  const ext = EXTENSIONS[contentType.split(";")[0].trim().toLowerCase()];
  if (!ext) return null;
  const name = `${createHash("sha256").update(data).digest("hex").slice(0, 24)}.${ext}`;
  const file = path.join(courseDir(courseId, "assets"), name);
  if (!fs.existsSync(file)) write(file, data);
  return `/api/assets/${courseId}/${name}`;
}

/** The file behind /api/assets/<courseId>/<name>, or null when the name isn't exactly one of ours. */
export function findAsset(courseId: string, name: string): { file: string; contentType: string; size: number } | null {
  const ext = /^[0-9a-f]{24}\.([a-z0-9]{2,5})$/.exec(name)?.[1];
  if (!ext || !Object.hasOwn(TYPES, ext) || !ID.test(courseId)) return null;
  const file = path.join(courseDir(courseId, "assets"), name);
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  return stat?.isFile() ? { file, contentType: TYPES[ext], size: stat.size } : null;
}

/* ---------- style samples: what each slide looks like, kept until the style guide is frozen ---------- */

export function saveStyleSample(courseId: string, slideId: string, sample: unknown) {
  if (!ID.test(slideId)) throw new Error("bad slide id");
  write(path.join(courseDir(courseId, "style"), `${slideId}.json`), JSON.stringify(sample));
}

export function readStyleSample<T>(courseId: string, slideId: string): T | null {
  if (!ID.test(slideId)) return null;
  try {
    return JSON.parse(fs.readFileSync(path.join(courseDir(courseId, "style"), `${slideId}.json`), "utf8")) as T;
  } catch {
    return null;
  }
}
