import { askerId } from "@/lib/account";
import { HttpError, respond } from "@/lib/sessions";
import { getSavedWidget } from "@/lib/widgets/library";

/** One saved widget of the asker's, with the look of its course: `SavedWidget`. Someone else's is a 404. */
export const GET = (req: Request, ctx: RouteContext<"/api/library/[id]">) => respond(async () => {
  const saved = getSavedWidget((await ctx.params).id, askerId(req));
  if (!saved) throw new HttpError(404, "There's nothing saved here.");
  return saved;
});
