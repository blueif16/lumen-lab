import { currentUser } from "@/lib/account";
import { erasePerson } from "@/lib/account/erase";
import { isHttps, setCookie } from "@/lib/account/cookie";
import { fromElsewhere, refuse } from "@/lib/account/http";
import { copy } from "@/lib/copy";
import { timed } from "@/lib/timing";

/**
 * Deletes whoever is asking with everything they made here, an account and a guest alike (lib/account/erase.ts) → 204, and
 * this browser is a new visitor's. The page asks them twice; nothing brings it back.
 */
async function handleDELETE(request: Request) {
  if (fromElsewhere(request)) return refuse(403, copy.front.mail.elsewhere);
  const me = await currentUser(request);
  if (!me) return refuse(401, copy.front.mail.elsewhere);
  const token = await erasePerson(me.id);
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store", "Set-Cookie": setCookie(token, isHttps(request)) } });
}

export const DELETE = timed("DELETE /api/account", handleDELETE);
