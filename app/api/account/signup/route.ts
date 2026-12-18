import { tokenFrom } from "@/lib/account/cookie";
import { answerWith, firstProblem, fromElsewhere, refuse, signUpSchema } from "@/lib/account/http";
import { signUp } from "@/lib/account/people";
import { copy } from "@/lib/copy";

/** { name, email, password } → Me. The guest on this browser becomes the account and keeps what it made; the browser gets a new token. */
export async function POST(request: Request) {
  if (fromElsewhere(request)) return refuse(403, copy.account.elsewhere);
  const parsed = signUpSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return refuse(400, firstProblem(parsed.error, copy.account.needName));
  const result = await signUp(parsed.data, tokenFrom(request));
  if (result === "taken") return refuse(409, copy.account.taken);
  return answerWith(result.person, request, result.token);
}
