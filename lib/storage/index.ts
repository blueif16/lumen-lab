// Every file the app writes or reads while it runs goes through here, to one of two places:
//   disk:     under DATA_DIR, as always (local dev and tests);
//   supabase: one private Supabase Storage bucket (production: on Vercel the disk is read-only and forgotten).
// Always the bucket on Vercel, and wherever STORAGE=supabase. STORAGE=disk keeps the disk (except on Vercel). With neither,
// the bucket when SUPABASE_URL and SUPABASE_SECRET_KEY are set and this is a production server (`next start`); `next dev`,
// tests and scripts keep the disk, so a dev server never leaves its data folder because the bucket's keys are in .env.local
// (Dec 21: a dev server started before STORAGE=disk was written there went to the bucket, and its pictures went missing).
//
// A key is the file's path relative to DATA_DIR, the same in both places: courses/<id>/uploads/sl_x.pptx, images/img_x.webp,
// speech/<hash>.mp3. Rows that name a file (slides.src_path, images.file) stay right whichever place wrote them, and moving
// a data folder into the bucket is a copy under the same names. On Vercel his recordings are also kept nearer by (./near.ts). Files that ship with the app (public/, samples/, prompts)
// aren't kept here: they are read from the deployment as before.
// Server only.
import { diskStorage } from "./disk";
import { near } from "./near";
import { supabaseStorage } from "./supabase";

export interface FileInfo {
  size: number;
  /** ms since 1970. */
  modified: number;
  /** Changes when the bytes do. Quoted, as in an ETag header. */
  etag: string;
}

export interface PutOptions {
  /** Content type to keep with the file. From the key's ending when not given. */
  type?: string;
  /** Keep what is there already (for files named by the hash of their bytes): no error, nothing written. */
  ifAbsent?: boolean;
}

export interface Storage {
  readonly kind: "disk" | "supabase";
  /** Where, for the log line: the folder, or the bucket. */
  readonly where: string;
  /** Writes the whole file, replacing one of the same key. A reader never sees half of it. */
  put(key: string, data: Uint8Array | string, opts?: PutOptions): Promise<void>;
  /** The bytes, or null when there is no such file. */
  get(key: string): Promise<Buffer | null>;
  stat(key: string): Promise<FileInfo | null>;
  /** For a route that answers with the bytes without holding them all. */
  stream(key: string): Promise<{ body: ReadableStream<Uint8Array>; size: number } | null>;
  /** The names (not keys) of the files directly in `folder`. */
  list(folder: string): Promise<string[]>;
  move(from: string, to: string): Promise<void>;
  /** Missing ones are no error. */
  remove(keys: string[]): Promise<void>;
  /** Everything under `folder`. */
  removeFolder(folder: string): Promise<void>;
  /**
   * An address the browser can PUT the file's bytes to for the next two hours, so a large upload never passes through
   * our functions (Vercel takes request bodies up to 4.5 MB). null on disk: there the browser sends the bytes to us.
   */
  signedUpload(key: string): Promise<{ url: string } | null>;
}

/** Folders and names of our own making: letters, digits, `_`, `-` and `.`, never starting with a dot. */
const KEY = /^(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
export function checkKey(key: string): string {
  if (key.length > 512 || !KEY.test(key)) throw new Error(`bad storage key: ${JSON.stringify(key.slice(0, 80))}`);
  return key;
}
/** A folder is a key prefix; given with or without its last slash. */
export const checkFolder = (folder: string) => `${checkKey(folder.replace(/\/+$/, ""))}/`;

const TYPES: Record<string, string> = {
  webp: "image/webp", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", avif: "image/avif", bmp: "image/bmp",
  svg: "image/svg+xml", ttf: "font/ttf", otf: "font/otf", woff: "font/woff", woff2: "font/woff2", mp4: "video/mp4", webm: "video/webm",
  ogg: "audio/ogg", mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", json: "application/json", html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8", pdf: "application/pdf", glb: "model/gltf-binary",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};
export const typeOfKey = (key: string) => TYPES[/\.([a-z0-9]+)$/i.exec(key)?.[1]?.toLowerCase() ?? ""] ?? "application/octet-stream";

export type StorageKind = Storage["kind"];

/** Which place this server keeps files in. Throws when it should be the bucket and the bucket's keys are missing. */
export function storageKind(env: Record<string, string | undefined> = process.env): StorageKind {
  const asked = env.STORAGE?.trim().toLowerCase() || undefined;
  if (asked && asked !== "disk" && asked !== "supabase") throw new Error(`STORAGE is "${asked}"; it can be disk or supabase`);
  const keys = !!(env.SUPABASE_URL && env.SUPABASE_SECRET_KEY);
  if (env.VERCEL || asked === "supabase" || (keys && !asked && env.NODE_ENV === "production")) {
    if (!keys) throw new Error("Files are kept in Supabase Storage here, and SUPABASE_URL or SUPABASE_SECRET_KEY is not set");
    return "supabase";
  }
  return "disk";
}

// One per process, made on first use (so tests can set the environment first) and kept across hot reloads.
const g = globalThis as unknown as { __learneaseStorage?: Storage };

/** The place files are kept. */
export function storage(): Storage {
  const kind = storageKind();
  if (g.__learneaseStorage?.kind === kind) return g.__learneaseStorage;
  const made = kind !== "supabase" ? diskStorage() : process.env.VERCEL ? near(supabaseStorage()) : supabaseStorage();
  console.log(`[storage] files are kept in ${made.where}`);
  return (g.__learneaseStorage = made);
}

/** For tests: forget the chosen place, so the next storage() reads the environment again. */
export function resetStorage() {
  g.__learneaseStorage = undefined;
}

/**
 * The largest file the place takes. The bucket's: Supabase's Free plan takes at most 50 MB a file and can't be raised (Pro
 * goes to 500 GB); STORAGE_MAX_FILE_MB says otherwise once the project is on Pro.
 */
export function maxFileBytes(): number {
  return storage().kind === "supabase" ? (Number(process.env.STORAGE_MAX_FILE_MB) || 50) * 1024 * 1024 : Infinity;
}

/* ---------- small helpers every caller wants ---------- */

export async function getText(key: string): Promise<string | null> {
  return (await storage().get(key))?.toString("utf8") ?? null;
}

/** Parsed JSON, or null when there is no such file or it isn't JSON. */
export async function getJson<T>(key: string): Promise<T | null> {
  const text = await getText(key);
  if (text === null) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export const putJson = (key: string, value: unknown) => storage().put(key, JSON.stringify(value), { type: "application/json" });
