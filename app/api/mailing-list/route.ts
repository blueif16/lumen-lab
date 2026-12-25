import { z } from "zod";
import { email, fromElsewhere, refuse } from "@/lib/account/http";
import { addressOf } from "@/lib/budget";
import { copy } from "@/lib/copy";
import { takeTry } from "@/lib/db/shared";
import { joinMailingList, leaveMailingList } from "@/lib/mailing-list";
import { timed } from "@/lib/timing";

const body = z.object({ email });
/** For each address: more than a class needs, with a few typing mistakes. Leaving an email makes nobody a guest. */
const TRIES = 60, WINDOW_MS = 10 * 60_000;

/** `change` with the email in the body. The answer is always the same, so nobody can look up who is on the list. */
const changing = (change: (email: string) => Promise<unknown>) => async (request: Request) => {
  if (fromElsewhere(request)) return refuse(403, copy.front.mail.elsewhere);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return refuse(400, copy.account.badEmail);
  if (!(await takeTry(`mailing-list:${addressOf(request) ?? "here"}`, TRIES, WINDOW_MS))) return refuse(429, copy.front.mail.tooMany);
  await change(parsed.data.email);
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
};

/** { email } → on the list. */
export const POST = timed("POST /api/mailing-list", changing((email) => joinMailingList(email)));
/** { email } → off it. */
export const DELETE = timed("DELETE /api/mailing-list", changing(leaveMailingList));
