import { askerId } from "@/lib/account";
import { getPrefs, savePrefs } from "@/lib/prefs";
import { prefsBodySchema } from "@/lib/learning";
import { HttpError, respond } from "@/lib/sessions";
import { timed } from "@/lib/timing";

/** The asker's own settings. */
const handleGET = (req: Request) => respond(async () => getPrefs(await askerId(req)));

const handlePUT = (req: Request) => respond(async () => {
  const parsed = prefsBodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "This needs {teaching, off}.");
  return savePrefs(parsed.data, await askerId(req));
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const GET = timed("GET /api/prefs", handleGET);
export const PUT = timed("PUT /api/prefs", handlePUT);
