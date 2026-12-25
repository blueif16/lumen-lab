// The named store of lab assets (docs/design/lab3d.md). Two places, one list of names:
//   ours: ship with the app (./shared.ts, public/lab-assets/), for everyone, read from the deployment's disk;
//   own:  a person's, in our storage (lib/storage) under lab-assets/<their id>/, served only to them, as the board routes
//         check boards.
// A name is one or the other: a person can't take one of ours. Server only.
import fs from "node:fs";
import path from "node:path";
import type { OwnerId } from "../account/owner";
import { HttpError } from "../sessions";
import { getJson, getText, putJson, storage } from "../storage";
import { readPartsFile, type PartsFile } from "./parts";
import { SHARED_ASSETS, SHARED_FOLDER, sharedAsset } from "./shared";
import { ASSET_LIMITS, ASSET_NAME, kindOfType, sniffType, type AssetInfo, type AssetKind } from "./types";

/** Where an asset's bytes are, and what it is. */
export interface FoundAsset {
  info: AssetInfo;
  /** One of ours: its file on the deployment's disk. */
  file?: string;
  /** A person's own: its key in our storage. */
  key?: string;
  /** For the browser's cache: changes when the bytes do. */
  etag: string;
}

const EXT: Record<string, string> = {
  "model/gltf-binary": "glb", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp",
  "audio/mp4": "m4a", "audio/mpeg": "mp3", "audio/ogg": "ogg", "audio/wav": "wav",
};

// Not traced from here (that would put the whole project in the route): next.config.ts adds public/lab-assets itself.
const sharedFolder = () => path.join(/* turbopackIgnore: true */ process.cwd(), SHARED_FOLDER);
/** A person's folder in our storage. Ids are ours (u_…), but the name goes into a key, so it is checked anyway. */
function ownFolder(who: string): string {
  if (!/^[a-z]{1,8}_[0-9a-z]{4,40}$/.test(who)) throw new HttpError(400, "That isn't a person's id.");
  return `lab-assets/${who}`;
}
const base = (file: string) => file.replace(/\.[^.]+$/, "");
const etagOf = (file: string) => {
  const s = fs.statSync(file);
  return `"${s.size.toString(36)}-${Math.round(s.mtimeMs).toString(36)}"`;
};

function readParts(file: string): PartsFile | null {
  if (!fs.existsSync(file)) return null;
  return checkParts(fs.readFileSync(file, "utf8"), file);
}
/** A file of an asset that can't be read as what it is. */
class FaultyFile extends Error {}
function checkParts(text: string, file: string): PartsFile {
  const read = readPartsFile(text);
  // Ours are checked by tests/lab3d/assets.test.ts and a person's when they are saved, so this is a file changed by hand.
  if (!read.ok) throw new FaultyFile(`${file} doesn't pass: ${read.issues.join("; ")}`);
  return read.parts;
}
/**
 * One asset with a faulty file is left out, as if it weren't there, and the log says which and why. The others stay: a lab that
 * doesn't use it has nothing to do with it. Anything else, such as a storage that doesn't answer, isn't the asset's fault.
 */
async function usable(find: () => FoundAsset | null | Promise<FoundAsset | null>): Promise<FoundAsset | null> {
  try {
    return await find();
  } catch (e) {
    if (!(e instanceof FaultyFile)) throw e;
    console.error("lab asset left out:", e.message);
    return null;
  }
}

/* ---------- ours ---------- */

function findShared(name: string): FoundAsset | null {
  const a = sharedAsset(name);
  if (!a) return null;
  const file = path.join(sharedFolder(), a.file);
  if (!fs.existsSync(file)) return null;
  const head = Buffer.alloc(16);
  const fd = fs.openSync(file, "r");
  try {
    fs.readSync(fd, head, 0, 16, 0);
  } finally {
    fs.closeSync(fd);
  }
  const type = sniffType(head) ?? "application/octet-stream";
  const parts = a.kind === "model" ? readParts(path.join(sharedFolder(), `${base(a.file)}.parts.json`)) : null;
  return {
    info: { name: a.name, kind: a.kind, type, bytes: fs.statSync(file).size, title: a.title, owner: "ours", credit: a.credit, parts },
    file,
    etag: etagOf(file),
  };
}

/* ---------- a person's own ---------- */

interface OwnMeta {
  name: string;
  kind: AssetKind;
  type: string;
  bytes: number;
  title: string;
  /** The bytes' name in the person's folder. */
  file: string;
  createdAt: number;
}

async function ownMetas(who: string): Promise<OwnMeta[]> {
  const dir = ownFolder(who);
  const names = (await storage().list(dir)).filter((f) => f.endsWith(".json") && !f.endsWith(".parts.json"));
  const metas = await Promise.all(names.map((f) => getJson<OwnMeta>(`${dir}/${f}`)));
  return metas.filter((m) => m !== null).sort((a, b) => a.createdAt - b.createdAt);
}

/** What we know of one of theirs, and the key of its bytes. */
async function ownMeta(name: string, who: string): Promise<{ meta: OwnMeta; key: string } | null> {
  const dir = ownFolder(who);
  const meta = await getJson<OwnMeta>(`${dir}/${name}.json`);
  return meta && /^[a-z][a-z0-9-]{0,39}\.[0-9a-z]+\.[a-z0-9]{2,4}$/.test(meta.file) ? { meta, key: `${dir}/${meta.file}` } : null;
}

/** One of theirs. Whether its bytes are still there is the reader's to find out (one call to the bucket instead of two). */
async function findOwn(name: string, who: string): Promise<FoundAsset | null> {
  const dir = ownFolder(who);
  const there = await ownMeta(name, who);
  if (!there) return null;
  const { meta, key } = there;
  const partsFile = `${dir}/${name}.parts.json`;
  const partsText = meta.kind === "model" ? await getText(partsFile) : null;
  const parts = partsText === null ? null : checkParts(partsText, partsFile);
  return {
    info: { name, kind: meta.kind, type: meta.type, bytes: meta.bytes, title: meta.title, owner: "own", credit: null, parts },
    key,
    // Each save gives the bytes a new name and time.
    etag: `"${meta.bytes.toString(36)}-${meta.createdAt.toString(36)}"`,
  };
}

/* ---------- what the routes use ---------- */

/** An asset `who` may use: one of ours, or one of theirs. Anyone else's is not found, as if it didn't exist. */
export async function findAsset(name: string, who: OwnerId): Promise<FoundAsset | null> {
  if (!ASSET_NAME.test(name)) return null;
  if (sharedAsset(name)) return usable(() => findShared(name));
  return who ? usable(() => findOwn(name, who)) : null;
}

/** Every asset `who` may use: ours first, then theirs. */
export async function listAssets(who: OwnerId): Promise<AssetInfo[]> {
  const own = who ? await ownMetas(who) : [];
  const found = await Promise.all([...SHARED_ASSETS.map((a) => usable(() => findShared(a.name))), ...own.map((m) => usable(() => findOwn(m.name, who!)))]);
  return found.flatMap((a) => (a ? [a.info] : []));
}

export interface NewAsset {
  name: string;
  bytes: Uint8Array;
  title?: string | null;
  /** A model's parts file, as its text. */
  parts?: string | null;
}

/**
 * Keeps an asset of `who`'s, or replaces theirs of the same name. What it is comes from its bytes, never from what the upload
 * says. Throws an HttpError that says what to change.
 */
export async function saveAsset(who: OwnerId, input: NewAsset): Promise<AssetInfo> {
  if (!who) throw new HttpError(401, "Keeping an asset needs to know who you are, and this request came without the cookie.");
  const { name, bytes } = input;
  if (!ASSET_NAME.test(name)) throw new HttpError(400, 'A name is lowercase letters, digits and -, starting with a letter, up to 40: "heart-open".');
  if (sharedAsset(name)) throw new HttpError(409, `"${name}" is one of ours. Choose another name.`);
  const type = sniffType(bytes.subarray(0, 16));
  const kind = type ? kindOfType(type) : null;
  if (!type || !kind) throw new HttpError(415, "This isn't a file we keep: a model as .glb, a texture as PNG, JPEG or WebP, or a sound as M4A, MP3, Ogg or WAV.");
  const most = ASSET_LIMITS.bytes[kind];
  if (bytes.byteLength > most) throw new HttpError(413, `A ${kind} is at most ${most / 1024 / 1024} MB, and this one is ${(bytes.byteLength / 1024 / 1024).toFixed(1)} MB.`);
  let parts: PartsFile | null = null;
  if (input.parts) {
    if (kind !== "model") throw new HttpError(400, "Only a model has a parts file.");
    const read = readPartsFile(input.parts);
    if (!read.ok) throw new HttpError(400, `The parts file doesn't pass: ${read.issues.join("; ")}`);
    parts = read.parts;
  }
  const others = (await ownMetas(who)).filter((m) => m.name !== name);
  if (others.length >= ASSET_LIMITS.perOwner) throw new HttpError(413, `You already have ${ASSET_LIMITS.perOwner} assets, the most one person can keep. Remove one first.`);
  const used = others.reduce((sum, m) => sum + m.bytes, 0);
  if (used + bytes.byteLength > ASSET_LIMITS.bytesPerOwner) throw new HttpError(413, `Your assets would come to more than ${ASSET_LIMITS.bytesPerOwner / 1024 / 1024} MB together. Remove some first.`);

  const dir = ownFolder(who);
  // A new name for the bytes each time, so a cached copy of the old ones is never taken for the new.
  const file = `${name}.${Date.now().toString(36)}.${EXT[type]}`;
  const old = await ownMeta(name, who);
  // The bytes and the parts file first: the meta file is what makes the asset there, so it comes last.
  await storage().put(`${dir}/${file}`, bytes, { type });
  if (parts) await putJson(`${dir}/${name}.parts.json`, parts);
  else await storage().remove([`${dir}/${name}.parts.json`]);
  const meta: OwnMeta = { name, kind, type, bytes: bytes.byteLength, title: input.title?.trim().slice(0, 80) || name, file, createdAt: Date.now() };
  await putJson(`${dir}/${name}.json`, meta);
  if (old && old.key !== `${dir}/${file}`) await storage().remove([old.key]);
  return (await findOwn(name, who))!.info;
}

/** Removes one of `who`'s. One of ours can't be removed, and someone else's isn't found. */
export async function deleteAsset(who: OwnerId, name: string): Promise<void> {
  if (!who || !ASSET_NAME.test(name) || sharedAsset(name)) throw new HttpError(404, "There's no asset of yours by that name.");
  const found = await ownMeta(name, who);
  if (!found) throw new HttpError(404, "There's no asset of yours by that name.");
  const dir = ownFolder(who);
  // The meta file first: without it the asset is gone, even if removing the rest fails.
  await storage().remove([`${dir}/${name}.json`]);
  await storage().remove([found.key, `${dir}/${name}.parts.json`]);
}

/** What's wrong with the assets a lab names, for `who`: names that aren't there, too many, too big together. */
export async function labAssetIssues(names: readonly string[], who: OwnerId): Promise<string[]> {
  const issues: string[] = [];
  if (names.length > ASSET_LIMITS.perLab) issues.push(`a lab names at most ${ASSET_LIMITS.perLab} assets`);
  let total = 0;
  for (const name of names) {
    const found = await findAsset(name, who);
    if (!found) issues.push(`there is no asset "${name}"`);
    else total += found.info.bytes;
  }
  if (total > ASSET_LIMITS.bytesPerLab) issues.push(`its assets come to ${(total / 1024 / 1024).toFixed(0)} MB, and a lab may have ${ASSET_LIMITS.bytesPerLab / 1024 / 1024} MB`);
  return issues;
}
