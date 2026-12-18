import { askerId } from "@/lib/account";
import { getPrefs, savePrefs } from "@/lib/prefs";
import { HttpError, respond } from "@/lib/sessions";
import { prefsSchema } from "@/lib/types";

/** The asker's own settings. */
export const GET = (req: Request) => respond(() => getPrefs(askerId(req)));

export const PUT = (req: Request) => respond(async () => {
  const parsed = prefsSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "This needs {teaching, off}.");
  return savePrefs(parsed.data, askerId(req));
});
