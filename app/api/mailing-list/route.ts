import { z } from "zod";
import { askerId } from "@/lib/account";
import { email, fromElsewhere, refuse } from "@/lib/account/http";
import { copy } from "@/lib/copy";
import { takeTry } from "@/lib/db/shared";
import { joinMailingList } from "@/lib/mailing-list";
import { timed } from "@/lib/timing";

const body = z.object({ email });
/** More than a person needs for a few typing mistakes. */
const TRIES = 10, WINDOW_MS = 10 * 60_000;

/** { email } → on the list. The answer is the same when it was there already, so nobody can look up who is on it. */
async function handlePOST(request: Request) {
  if (fromElsewhere(request)) return refuse(403, copy.front.mail.elsewhere);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return refuse(400, copy.account.badEmail);
  if (!(await takeTry(`mailing-list:${await askerId(request) ?? "no cookie"}`, TRIES, WINDOW_MS))) return refuse(429, copy.front.mail.tooMany);
  await joinMailingList(parsed.data.email);
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

export const POST = timed("POST /api/mailing-list", handlePOST);
