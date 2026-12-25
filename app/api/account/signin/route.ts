import { tokenFrom } from "@/lib/account/cookie";
import { answerWith, fromElsewhere, refuse, signInSchema } from "@/lib/account/http";
import { signIn } from "@/lib/account/people";
import { addressOf } from "@/lib/budget";
import { copy } from "@/lib/copy";

/** { email, password } → Me. A guest on this browser gives the account what it made, and the browser gets a new token. */
export async function POST(request: Request) {
  if (fromElsewhere(request)) return refuse(403, copy.account.elsewhere);
  const parsed = signInSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return refuse(401, copy.account.wrong);
  const result = await signIn(parsed.data.email, parsed.data.password, tokenFrom(request), Date.now(), addressOf(request));
  if (result === "tooMany") return refuse(429, copy.account.tooMany);
  if (result === "wrong") return refuse(401, copy.account.wrong);
  return answerWith(result.person, request, result.token);
}
