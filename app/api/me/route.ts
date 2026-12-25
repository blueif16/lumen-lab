import { currentUser } from "@/lib/account";
import { newToken } from "@/lib/account/cookie";
import { answerWith, changeSchema, firstProblem, fromElsewhere, refuse } from "@/lib/account/http";
import { updatePerson, visitorOf } from "@/lib/account/people";
import { copy } from "@/lib/copy";
import { timed } from "@/lib/timing";

/** Who this browser is. There is always someone: without our cookie, it comes back with the answer. Asking writes nothing down. */
async function handleGET(request: Request) {
  const me = await currentUser(request);
  if (me) return answerWith(me, request);
  const token = newToken();
  return answerWith(visitorOf(token), request, token);
}

/** { name?, avatar? } → Me. A guest may give a name and pick a colour too. */
async function handlePATCH(request: Request) {
  if (fromElsewhere(request)) return refuse(403, copy.account.elsewhere);
  const parsed = changeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return refuse(400, firstProblem(parsed.error, copy.account.badName));
  const me = await currentUser(request);
  if (!me) return refuse(401, copy.error.unexpected);
  return answerWith(await updatePerson(me.id, parsed.data), request);
}

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const GET = timed("GET /api/me", handleGET);
export const PATCH = timed("PATCH /api/me", handlePATCH);
