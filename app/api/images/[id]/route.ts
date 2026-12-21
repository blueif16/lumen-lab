import fs from "node:fs";
import { Readable } from "node:stream";
import { askerId } from "@/lib/account";
import { ownImage } from "@/lib/images/store";
import { respond } from "@/lib/sessions";

/**
 * A picture on a board (lib/images): only for the owner of its study session, as the board routes check; anyone else gets a
 * 404. An id's bytes never change, so the browser keeps it for good, privately.
 */
export const GET = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const { row, file } = await ownImage((await params).id, await askerId(req));
  return new Response(Readable.toWeb(fs.createReadStream(file)) as ReadableStream, {
    headers: {
      "Content-Type": "image/webp",
      "Content-Length": String(fs.statSync(file).size),
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `inline; filename="${row.id}.webp"`,
    },
  });
});
