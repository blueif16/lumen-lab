import { z } from "zod";
import { askerId } from "@/lib/account";
import { HttpError, respond } from "@/lib/sessions";
import { LibraryError, listSaved, saveThing } from "@/lib/widgets/library";

const saveSchema = z.object({
  /** A SavedThing (lib/widgets/saved.ts): text he wrote, or a widget. */
  thing: z.unknown().optional(),
  /** A widget's spec alone: the same as `thing: {type: "widget", widget}`. */
  widget: z.unknown().optional(),
  boardId: z.string().max(64).nullish(),
  thingId: z.string().max(64).nullish(),
}).refine((b) => b.thing !== undefined || b.widget !== undefined);

/** Saves a thing for the asker: `{thing, boardId?, thingId?}` (or `{widget, …}`) → `{id}`. */
export const POST = (req: Request) => respond(async () => {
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
 * (docs/design/widgets.md), so text he wrote is listed here too, with its own kind (heading, text, formula, note).
 */
export const GET = (req: Request) => respond(async () => ({ widgets: await listSaved(await askerId(req)) }));
