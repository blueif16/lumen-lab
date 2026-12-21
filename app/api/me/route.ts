import { currentUser } from "@/lib/account";
import { tokenFrom } from "@/lib/account/cookie";
import { answerWith, changeSchema, firstProblem, fromElsewhere, refuse } from "@/lib/account/http";
import { makeGuest, personFor, updatePerson } from "@/lib/account/people";
import { copy } from "@/lib/copy";

/** Who this browser is. There is always someone: without our cookie, a guest is made here and the cookie comes back with it. */
export async function GET(request: Request) {
  const token = tokenFrom(request);
  if (token) return answerWith(await personFor(token), request);
  const guest = await makeGuest();
  return answerWith(guest.person, request, guest.token);
}

/** { name?, avatar? } → Me. A guest may give a name and pick a colour too. */
export async function PATCH(request: Request) {
  if (fromElsewhere(request)) return refuse(403, copy.account.elsewhere);
  const parsed = changeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return refuse(400, firstProblem(parsed.error, copy.account.badName));
  const me = await currentUser(request);
  if (!me) return refuse(401, copy.error.unexpected);
  return answerWith(await updatePerson(me.id, parsed.data), request);
}
