import { askerId } from "@/lib/account";
import { getPrefs, savePrefs } from "@/lib/prefs";
import { prefsBodySchema } from "@/lib/learning";
import { HttpError, respond } from "@/lib/sessions";

/** The asker's own settings. */
export const GET = (req: Request) => respond(async () => getPrefs(await askerId(req)));

export const PUT = (req: Request) => respond(async () => {
  const parsed = prefsBodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "This needs {teaching, off}.");
  return savePrefs(parsed.data, await askerId(req));
});
