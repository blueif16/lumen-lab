import { getPrefs, savePrefs } from "@/lib/prefs";
import { HttpError, respond } from "@/lib/sessions";
import { prefsSchema } from "@/lib/types";

export const GET = () => respond(getPrefs);

export const PUT = (req: Request) => respond(async () => {
  const parsed = prefsSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "This needs {teaching, off}.");
  return savePrefs(parsed.data);
});
