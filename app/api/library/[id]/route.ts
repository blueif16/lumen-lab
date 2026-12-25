import { askerId } from "@/lib/account";
import { eraseSaved } from "@/lib/account/erase";
import { HttpError, respond } from "@/lib/sessions";
import { getSaved } from "@/lib/widgets/library";

/** One saved thing of the asker's, with the look of its course: `SavedOne`. Someone else's is a 404. */
export const GET = (req: Request, ctx: RouteContext<"/api/library/[id]">) => respond(async () => {
  const saved = await getSaved((await ctx.params).id, await askerId(req));
  if (!saved) throw new HttpError(404, "There's nothing saved here.");
  return saved;
});

/** Takes it away for good → 204. */
export const DELETE = (req: Request, ctx: RouteContext<"/api/library/[id]">) => respond(async () => {
  if (!(await eraseSaved((await ctx.params).id, await askerId(req)))) throw new HttpError(404, "There's nothing saved here.");
  return new Response(null, { status: 204 });
});
