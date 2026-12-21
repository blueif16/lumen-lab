import { z } from "zod";
import { askerId } from "@/lib/account";
import { HttpError, respond } from "@/lib/sessions";
import { LibraryError, listWidgets, saveWidget } from "@/lib/widgets/library";

const saveSchema = z.object({
  widget: z.unknown(),
  boardId: z.string().max(64).nullish(),
  thingId: z.string().max(64).nullish(),
});

/** Saves a widget for the asker: `{widget, boardId?, thingId?}` → `{id}`. */
export const POST = (req: Request) => respond(async () => {
  const parsed = saveSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "This needs {widget, boardId?, thingId?}.");
  try {
    return saveWidget(parsed.data, askerId(req));
  } catch (e) {
    throw e instanceof LibraryError ? new HttpError(e.status, e.message) : e;
  }
});

/** What the asker has saved, newest first: `{widgets: SavedWidgetItem[]}`. */
export const GET = (req: Request) => respond(() => ({ widgets: listWidgets(askerId(req)) }));
