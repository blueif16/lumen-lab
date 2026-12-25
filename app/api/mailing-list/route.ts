import { z } from "zod";
import { email, fromElsewhere, refuse } from "@/lib/account/http";
import { addressOf } from "@/lib/budget";
import { copy } from "@/lib/copy";
import { takeTry } from "@/lib/db/shared";
import { joinMailingList } from "@/lib/mailing-list";
import { timed } from "@/lib/timing";

const body = z.object({ email });
/** For each address: more than a class needs, with a few typing mistakes. Leaving an email makes nobody a guest. */
const TRIES = 60, WINDOW_MS = 10 * 60_000;

/** { email } → on the list. The answer is the same when it was there already, so nobody can look up who is on it. */
async function handlePOST(request: Request) {
  if (fromElsewhere(request)) return refuse(403, copy.front.mail.elsewhere);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return refuse(400, copy.account.badEmail);
  if (!(await takeTry(`mailing-list:${addressOf(request) ?? "here"}`, TRIES, WINDOW_MS))) return refuse(429, copy.front.mail.tooMany);
  await joinMailingList(parsed.data.email);
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

export const POST = timed("POST /api/mailing-list", handlePOST);
