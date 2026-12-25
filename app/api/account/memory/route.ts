import { askerId } from "@/lib/account";
import { forget } from "@/lib/account/erase";
import { fromElsewhere, refuse } from "@/lib/account/http";
import { copy } from "@/lib/copy";
import { timed } from "@/lib/timing";

/** He forgets them: what they wrote about how he should teach, what he remembered, and the questions they were asked → 204. */
async function handleDELETE(request: Request) {
  if (fromElsewhere(request)) return refuse(403, copy.front.mail.elsewhere);
  await forget(await askerId(request));
  return new Response(null, { status: 204 });
}

export const DELETE = timed("DELETE /api/account/memory", handleDELETE);
