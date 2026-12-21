import fs from "node:fs";
import { Readable } from "node:stream";
import { askerId } from "@/lib/account";
import { deleteAsset, findAsset } from "@/lib/assets/store";
import { HttpError, respond } from "@/lib/sessions";
import { storage } from "@/lib/storage";

/**
 * An asset's bytes, for the page to hand into a lab's frame: ours to anyone, a person's own only to them (anyone else gets a
 * 404, as for boards). The page fetches it; nothing inside a frame does. Ours come from the deployment's disk; a person's
 * own are streamed from our storage (not a redirect to the bucket: the owner check, the ETag and the headers stay ours).
 */
export const GET = (req: Request, ctx: RouteContext<"/api/lab-assets/[name]">) => respond(async () => {
  const found = await findAsset((await ctx.params).name, await askerId(req));
  if (!found) throw new HttpError(404, "There's no asset by that name.");
  const headers = {
    "Content-Type": found.info.type,
    // Ours are the same for everyone; a person's own stay in their browser.
    "Cache-Control": `${found.info.owner === "ours" ? "public" : "private"}, max-age=600, must-revalidate`,
    ETag: found.etag,
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": "attachment",
    "Content-Security-Policy": "sandbox; default-src 'none'",
  };
  if (req.headers.get("if-none-match") === found.etag) return new Response(null, { status: 304, headers });
  const bytes = found.key
    ? await storage().stream(found.key)
    : { body: Readable.toWeb(fs.createReadStream(found.file!)) as ReadableStream<Uint8Array>, size: found.info.bytes };
  if (!bytes) throw new HttpError(404, "There's no asset by that name.");
  return new Response(bytes.body, { headers: { ...headers, "Content-Length": String(bytes.size) } });
});

/** Removes one of the asker's own. */
export const DELETE = (req: Request, ctx: RouteContext<"/api/lab-assets/[name]">) => respond(async () => {
  await deleteAsset(await askerId(req), (await ctx.params).name);
  return { ok: true };
});
