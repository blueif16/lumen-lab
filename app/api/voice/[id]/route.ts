import { HttpError, respond } from "@/lib/sessions";
import { hear, hush } from "@/lib/voice";

type Context = { params: Promise<{ id: string }> };
/** About 8 seconds of sound. The browser sends a tenth of a second at a time. */
const MOST = 256_000;

export const POST = (req: Request, { params }: Context) => respond(async () => {
  const sound = await req.arrayBuffer();
  if (!sound.byteLength || sound.byteLength % 2 || sound.byteLength > MOST) throw new HttpError(400, "This needs 16-bit sound.");
  if (!hear((await params).id, sound)) throw new HttpError(410, "Nobody is listening any more.");
  return new Response(null, { status: 204 });
});

export const DELETE = (_req: Request, { params }: Context) => respond(async () => {
  hush((await params).id);
  return new Response(null, { status: 204 });
});
