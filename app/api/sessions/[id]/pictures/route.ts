import { startPicture } from "@/lib/picture";
import { getNode, getSession, HttpError, respond } from "@/lib/sessions";
import { pictureRequestSchema } from "@/lib/types";

/** Answers before the picture is finished: whoever needs it waits for it. */
export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const { id } = await params;
  const parsed = pictureRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "A picture needs {nodeId, html, bbox, strokes}.");
  const { nodeId, html, bbox, strokes } = parsed.data;
  const node = getNode(nodeId);
  if (node.sessionId !== getSession(id).id) throw new HttpError(404, "This slide isn't part of this study session.");
  return { id: startPicture({ html, source: node.kind === "trunk" ? "upload" : "generated", bbox, strokes }) };
});
