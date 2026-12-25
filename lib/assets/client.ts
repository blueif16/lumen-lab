// The page's side of a lab's assets (docs/design/lab3d.md): it fetches what a 3D lab names, from our own route,
// and WidgetFrame hands the bytes into the lab's frame, transferred. The frame itself fetches nothing.
import { creditsOf, type CreditLine } from "./credit";
import { ASSET_LIMITS, type AssetInfo, type HandedAsset } from "./types";

/** Says what went wrong in words the lab's failure can carry. */
export class AssetError extends Error {}

async function asJson(res: Response): Promise<{ assets?: AssetInfo[]; missing?: string[]; error?: string }> {
  return res.json().catch(() => ({}));
}

export interface LabAssets {
  /** For the frame. */
  assets: HandedAsset[];
  /** For the page, which names their makers under the lab. */
  credits: CreditLine[];
}

/**
 * Every asset `names` lists, ready to hand over, and who made them. The bytes are fetched at the same time as what each asset is, and the
 * browser keeps them (the route sends an ETag), so a second lab with the same model takes it from the cache.
 */
export async function fetchLabAssets(names: readonly string[], signal?: AbortSignal): Promise<LabAssets> {
  if (!names.length) return { assets: [], credits: [] };
  if (names.length > ASSET_LIMITS.perLab) throw new AssetError(`A lab may name ${ASSET_LIMITS.perLab} assets, and this one names ${names.length}.`);
  const infoCall = fetch(`/api/lab-assets?names=${names.map(encodeURIComponent).join(",")}`, { signal });
  // Started together; a failure is looked at only once what the assets are is known, so it is never left unhandled.
  const byteCalls = names.map((n) => fetch(`/api/lab-assets/${encodeURIComponent(n)}`, { signal }).catch((e: unknown) => e));
  const infoRes = await infoCall;
  const info = await asJson(infoRes);
  if (!infoRes.ok) throw new AssetError(info.error ?? `The lab's assets couldn't be looked up (${infoRes.status}).`);
  if (info.missing?.length) throw new AssetError(`There is no asset ${info.missing.map((n) => `"${n}"`).join(", ")}.`);
  const known = new Map((info.assets ?? []).map((a) => [a.name, a]));
  const total = [...known.values()].reduce((sum, a) => sum + a.bytes, 0);
  if (total > ASSET_LIMITS.bytesPerLab) throw new AssetError(`The lab's assets come to ${Math.round(total / 1024 / 1024)} MB, and a lab may have ${ASSET_LIMITS.bytesPerLab / 1024 / 1024} MB.`);
  const assets = await Promise.all(names.map(async (name, i): Promise<HandedAsset> => {
    const a = known.get(name);
    const res = await byteCalls[i];
    if (!(res instanceof Response)) throw res;
    if (!a || !res.ok) throw new AssetError(`The asset "${name}" couldn't be fetched (${res.status}).`);
    const bytes = await res.arrayBuffer();
    if (bytes.byteLength !== a.bytes || bytes.byteLength > ASSET_LIMITS.bytes[a.kind]) throw new AssetError(`The asset "${name}" arrived with ${bytes.byteLength} bytes instead of ${a.bytes}.`);
    return { name, kind: a.kind, type: a.type, bytes, parts: a.parts };
  }));
  return { assets, credits: creditsOf(names.flatMap((name) => known.get(name) ?? [])) };
}
