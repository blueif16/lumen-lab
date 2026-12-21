import { assetKey } from "../../../../../lib/ingest/files";
import { storage } from "../../../../../lib/storage";

/**
 * Pictures and fonts taken from slides. The slide frame has no origin of its own, so it needs the CORS header for fonts.
 * The bytes are streamed from our storage rather than sent by a redirect to the bucket: the frame takes pictures and fonts
 * only from us, and the headers below (the SVG sandbox above all) must come with them. The name is a hash of the bytes,
 * so the browser and Vercel's CDN keep each one for good, and the bucket is asked once per file and CDN region.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ courseId: string; file: string }> }) {
  const { courseId, file } = await params;
  const asset = assetKey(courseId, file);
  const found = asset && await storage().stream(asset.key);
  if (!asset || !found) return new Response(null, { status: 404 });
  return new Response(found.body, {
    headers: {
      "Content-Type": asset.contentType,
      "Content-Length": String(found.size),
      "Cache-Control": "public, max-age=31536000, immutable", // the name is a hash of the content
      "Vercel-CDN-Cache-Control": "max-age=31536000",
      "Access-Control-Allow-Origin": "*",
      "Cross-Origin-Resource-Policy": "cross-origin",
      // An SVG opened on its own is a document. This keeps anything inside it from running as us.
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:",
    },
  });
}
