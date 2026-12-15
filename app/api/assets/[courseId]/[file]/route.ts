import fs from "node:fs";
import { Readable } from "node:stream";
import { findAsset } from "../../../../../lib/ingest/files";

/** Pictures and fonts taken from slides. The slide frame has no origin of its own, so it needs the CORS header for fonts. */
export async function GET(_request: Request, { params }: { params: Promise<{ courseId: string; file: string }> }) {
  const { courseId, file } = await params;
  const asset = findAsset(courseId, file);
  if (!asset) return new Response(null, { status: 404 });
  return new Response(Readable.toWeb(fs.createReadStream(asset.file)) as ReadableStream, {
    headers: {
      "Content-Type": asset.contentType,
      "Content-Length": String(asset.size),
      "Cache-Control": "public, max-age=31536000, immutable", // the name is a hash of the content
      "Access-Control-Allow-Origin": "*",
      "Cross-Origin-Resource-Policy": "cross-origin",
      // An SVG opened on its own is a document. This keeps anything inside it from running as us.
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:",
    },
  });
}
