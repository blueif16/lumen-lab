import { after } from "next/server";
import { askerId } from "@/lib/account";
import { noteMarked } from "@/lib/account/marked";
import { notNow, pay, payerOf } from "@/lib/budget";
import { keepingPicture, startPicture } from "@/lib/picture";
import { getNode, HttpError, ownSession, respond } from "@/lib/sessions";
import { pictureRequestSchema } from "@/lib/types";
import { timed } from "@/lib/timing";

/**
 * Answers before the picture is finished: whoever needs it waits for it. The question may go to another server, which reads
 * the picture from storage, so this function stays alive until it is written there.
 */
const handlePOST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const who = await askerId(req);
  const { id } = await ownSession((await params).id, who);
  const parsed = pictureRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "A picture needs {nodeId, html, bbox, strokes}.");
  const { nodeId, html, bbox, strokes } = parsed.data;
  const [node, no] = await Promise.all([getNode(nodeId), pay(payerOf(req, who), "picture")]);
  if (node.sessionId !== id) throw new HttpError(404, "This slide isn't part of this study session.");
  if (no) return notNow(no);
  const picture = startPicture({ html, source: node.kind === "trunk" ? "upload" : "generated", bbox, strokes });
  const noted = noteMarked(id, picture); // beside the picture: nobody waits for it
  try {
    after(() => Promise.all([keepingPicture(picture), noted]));
  } catch {
    // Called outside a request (a test calling the handler): the work goes on by itself.
  }
  return { id: picture };
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/sessions/:id/pictures", handlePOST);
