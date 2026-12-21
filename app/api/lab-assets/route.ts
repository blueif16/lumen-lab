import { askerId } from "@/lib/account";
import { findAsset, listAssets, saveAsset } from "@/lib/assets/store";
import { ASSET_LIMITS } from "@/lib/assets/types";
import { HttpError, respond } from "@/lib/sessions";

/**
 * The lab assets the asker may use (lib/assets): ours and their own, `{assets: AssetInfo[]}`. With `?names=a,b` only those,
 * and `missing` names the ones that aren't there for them.
 */
export const GET = (req: Request) => respond(async () => {
  const who = await askerId(req);
  const asked = new URL(req.url).searchParams.get("names");
  if (asked === null) return { assets: await listAssets(who) };
  const names = [...new Set(asked.split(",").map((n) => n.trim()).filter(Boolean))];
  if (names.length > ASSET_LIMITS.perLab) throw new HttpError(400, `A lab names at most ${ASSET_LIMITS.perLab} assets.`);
  const found = await Promise.all(names.map((n) => findAsset(n, who)));
  return { assets: found.filter((f) => f !== null).map((f) => f.info), missing: names.filter((_, i) => !found[i]) };
});

/** Keeps one of the asker's own: a form with `name`, `file`, and for a model optionally `parts` (its parts file) and `title`. */
export const POST = (req: Request) => respond(async () => {
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof Blob)) throw new HttpError(400, "Send a form with the asset's name and its file.");
  const parts = form.get("parts");
  const bytes = new Uint8Array(await file.arrayBuffer());
  // A .glb says how long it is. Shorter means it was cut on the way (the proxy keeps at most 10 MB of a body).
  if (bytes.byteLength >= 12 && new TextDecoder().decode(bytes.subarray(0, 4)) === "glTF") {
    const declared = new DataView(bytes.buffer, bytes.byteOffset).getUint32(8, true);
    if (declared !== bytes.byteLength) throw new HttpError(400, `The model arrived with ${bytes.byteLength} of its ${declared} bytes.`);
  }
  return saveAsset(await askerId(req), {
    name: String(form.get("name") ?? ""),
    bytes,
    title: typeof form.get("title") === "string" ? String(form.get("title")) : null,
    parts: parts instanceof Blob ? await parts.text() : typeof parts === "string" ? parts : null,
  });
});
