// One way to ask who it is, for route handlers and server pages (docs/design/accounts.md).
//
//   Route handler:  const who = await askerId(request)  // the id to own and filter by
//                   const me = await currentUser(request)
//   Server page:    const me = await currentUser()       // reads the cookie with next/headers
//
// null means the request came without our cookie. proxy.ts gives every browser one before any page or route runs, so that
// is only scripts and tests: they see the install's own rows, as before accounts.
import { COOKIE, isToken, tokenFrom } from "./cookie";
import type { OwnerId } from "./owner";
import { personFor, toMe } from "./people";
import type { Me } from "./types";

export { canSee, visibleTo, type OwnerId } from "./owner";

async function tokenOfPage(): Promise<string | null> {
  const { cookies } = await import("next/headers");
  const value = (await cookies()).get(COOKIE)?.value;
  return isToken(value) ? value : null;
}

/** Who is asking: the person for this request's cookie, made as a guest the first time the cookie is seen. */
export async function currentUser(request?: Request): Promise<Me | null> {
  const token = request ? tokenFrom(request) : await tokenOfPage();
  return token ? toMe(await personFor(token)) : null;
}

/** For a server page: the id of whoever is looking, for what they may see. */
export const viewerId = async (): Promise<OwnerId> => (await currentUser())?.id ?? null;

/** The id of whoever is asking, for ownership: what they make is theirs, and lists show theirs. */
export async function askerId(request: Request): Promise<OwnerId> {
  const token = tokenFrom(request);
  return token ? (await personFor(token)).id : null;
}
