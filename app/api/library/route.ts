import { z } from "zod";
import { askerId } from "@/lib/account";
import { HttpError, respond } from "@/lib/sessions";
import { LibraryError, listSaved, saveThing } from "@/lib/widgets/library";
import { timed } from "@/lib/timing";

const saveSchema = z.object({
  /** A SavedThing (lib/widgets/saved.ts): text he wrote, a drawing, or a widget. */
  thing: z.unknown().optional(),
  /** A widget's spec alone: the same as `thing: {type: "widget", widget}`. */
  widget: z.unknown().optional(),
  boardId: z.string().max(64).nullish(),
  thingId: z.string().max(64).nullish(),
}).refine((b) => b.thing !== undefined || b.widget !== undefined);

/** Saves a thing for the asker: `{thing, boardId?, thingId?}` (or `{widget, …}`) → `{id}`. */
const handlePOST = (req: Request) => respond(async () => {
  const parsed = saveSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "This needs {thing, boardId?, thingId?}.");
  try {
    return await saveThing(parsed.data, await askerId(req));
  } catch (e) {
    throw e instanceof LibraryError ? new HttpError(e.status, e.message) : e;
  }
});

/**
 * What the asker has saved, newest first: `{widgets: SavedItem[]}`. Everything on a board is a widget with one outside
 * (docs/design/widgets.md), so text he wrote and drawings are listed here too, with their own kind (heading, text, formula, note, sketch).
 */
const handleGET = (req: Request) => respond(async () => ({ widgets: await listSaved(await askerId(req)) }));

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/library", handlePOST);
export const GET = timed("GET /api/library", handleGET);
