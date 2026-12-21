import { askerId } from "@/lib/account";
import { ownImage } from "@/lib/images/store";
import { HttpError, respond } from "@/lib/sessions";
import { storage } from "@/lib/storage";
import { timed } from "@/lib/timing";

/**
 * A picture on a board (lib/images): only for the owner of its study session, as the board routes check; anyone else gets a
 * 404. An id's bytes never change, so the browser keeps it for good, privately. Streamed from our storage, not a redirect
 * to the bucket: the URL, the owner check and the headers stay ours, and each browser asks once.
 */
const handleGET = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const { row, key } = await ownImage((await params).id, await askerId(req));
  const found = await storage().stream(key);
  if (!found) throw new HttpError(404, "This picture doesn't exist.");
  return new Response(found.body, {
    headers: {
      "Content-Type": "image/webp",
      "Content-Length": String(found.size),
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `inline; filename="${row.id}.webp"`,
    },
  });
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const GET = timed("GET /api/images/:id", handleGET);
