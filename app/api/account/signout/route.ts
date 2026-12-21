import { isHttps, setCookie, tokenFrom } from "@/lib/account/cookie";
import { fromElsewhere, refuse } from "@/lib/account/http";
import { signOut } from "@/lib/account/people";
import { copy } from "@/lib/copy";

/** → 204, and a new guest takes over this browser. A guest stays as it is: signing out would lose what it made. */
export async function POST(request: Request) {
  if (fromElsewhere(request)) return refuse(403, copy.account.elsewhere);
  const next = await signOut(tokenFrom(request));
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (next) headers.append("Set-Cookie", setCookie(next.token, isHttps(request)));
  return new Response(null, { status: 204, headers });
}
