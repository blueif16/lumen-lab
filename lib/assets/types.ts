// What a lab's assets are (docs/design/lab3d.md): models, textures and sounds by name, and a parts file for each
// model. Shared by the store (./store.ts, server), the route (app/api/lab-assets) and the page (./client.ts), so nothing here
// touches the disk.
import type { PartsFile } from "./parts";

export const ASSET_KINDS = ["model", "texture", "sound"] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

/** The name a lab uses for it: model('heart'). */
export const ASSET_NAME = /^[a-z][a-z0-9-]{0,39}$/;

export const ASSET_LIMITS = {
  /** The largest file of each kind, in bytes. A model is a .glb with its textures inside: a few MB at 2K textures. */
  bytes: { model: 24 * 1024 * 1024, texture: 8 * 1024 * 1024, sound: 8 * 1024 * 1024 } satisfies Record<AssetKind, number>,
  /** One lab names at most this many, and they are handed into its frame together. */
  perLab: 8,
  /** What one lab's frame may be handed, all together. */
  bytesPerLab: 64 * 1024 * 1024,
  /** Of a person's own. */
  perOwner: 50,
  bytesPerOwner: 300 * 1024 * 1024,
} as const;

/** The types we keep, by what the bytes start with, never by what an upload says it is. */
export const ASSET_TYPES: Record<AssetKind, readonly string[]> = {
  model: ["model/gltf-binary"],
  texture: ["image/png", "image/jpeg", "image/webp"],
  sound: ["audio/mp4", "audio/mpeg", "audio/ogg", "audio/wav"],
};

/** Who made it, under which licence. The student sees it under every lab that uses it (./credit.ts). */
export interface AssetCredit {
  title: string;
  author: string;
  /** How its maker asks for the licence to be said, where they do. It follows the author without a comma. */
  licenceWords?: string;
  licence: string;
  url: string;
  /** What we did to it: "compressed with meshopt, textures as 2K WebP". */
  changes?: string;
}

/** One asset, as the list and the page see it. */
export interface AssetInfo {
  name: string;
  kind: AssetKind;
  /** The content type of its bytes. */
  type: string;
  bytes: number;
  /** What it is, in a few words: "Human skull". */
  title: string;
  /** ours: ships with the app and everyone may use it. own: one person's, served only to them. */
  owner: "ours" | "own";
  credit: AssetCredit | null;
  /** Models only, when it has a parts file. */
  parts: PartsFile | null;
}

/** What the page hands into a lab's frame for each asset it names, with the bytes transferred. */
export interface HandedAsset {
  name: string;
  kind: AssetKind;
  type: string;
  bytes: ArrayBuffer;
  parts: PartsFile | null;
}

/** The content type the bytes are, from their first bytes. null: none we keep. */
export function sniffType(head: Uint8Array): string | null {
  const at = (i: number, ...b: number[]) => b.every((x, k) => head[i + k] === x);
  const ascii = (i: number, s: string) => at(i, ...[...s].map((c) => c.charCodeAt(0)));
  if (ascii(0, "glTF")) return "model/gltf-binary";
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (ascii(0, "RIFF") && ascii(8, "WEBP")) return "image/webp";
  if (ascii(0, "RIFF") && ascii(8, "WAVE")) return "audio/wav";
  if (ascii(4, "ftyp")) return "audio/mp4";
  if (ascii(0, "OggS")) return "audio/ogg";
  if (ascii(0, "ID3") || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0)) return "audio/mpeg";
  return null;
}

/** The kind the bytes belong to, or null. */
export const kindOfType = (type: string): AssetKind | null =>
  (Object.keys(ASSET_TYPES) as AssetKind[]).find((k) => ASSET_TYPES[k].includes(type)) ?? null;
