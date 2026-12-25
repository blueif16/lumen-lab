// One way to ask who it is, for route handlers and server pages (docs/design/accounts.md).
//
//   Route handler:  const who = await askerId(request)  // the id to own and filter by
//                   const me = await currentUser(request)
//   Server page:    const me = await currentUser()       // reads the cookie with next/headers
//
// null means the request came without our cookie. proxy.ts gives every browser one before any page or route runs, so that
// is only scripts and tests: they see the install's own rows, as before accounts.
//
// Asking makes nobody. A page or a GET only looks, so whoever isn't known yet is a visitor (visitorOf in ./people.ts), with an
// id that owns nothing. Any other method does something, so it makes them a guest first: what they make has an owner. Only our
// own checks are made at once, on the request that carries their mark (./check.ts).
import { CHECK_HEADER, checkLabel } from "./check";
import { COOKIE, isToken, tokenFrom } from "./cookie";
import type { OwnerId } from "./owner";
import { findPerson, personFor, toMe, visitorOf } from "./people";
import type { Me } from "./types";

export { canSee, visibleTo, type OwnerId } from "./owner";

async function tokenOfPage(): Promise<string | null> {
  const { cookies } = await import("next/headers");
  const value = (await cookies()).get(COOKIE)?.value;
  return isToken(value) ? value : null;
}

/** Whether a request does something, or only looks. */
const does = (request: Request) => !["GET", "HEAD", "OPTIONS"].includes(request.method) || !!checkLabel(request.headers.get(CHECK_HEADER));

/** Who holds this token. `making`: they're doing something, so they become a guest if they were only a visitor. */
async function holderOf(token: string, making: boolean): Promise<Me> {
  if (making) return toMe(await personFor(token));
  const person = await findPerson(token);
  return person ? toMe(person) : visitorOf(token);
}

/** Who is asking: the person for this request's cookie, or a visitor who hasn't done anything yet. */
export async function currentUser(request?: Request): Promise<Me | null> {
  const token = request ? tokenFrom(request) : await tokenOfPage();
  return token ? holderOf(token, !!request && does(request)) : null;
}

/** For a server page: the id of whoever is looking, for what they may see. */
export const viewerId = async (): Promise<OwnerId> => (await currentUser())?.id ?? null;

/** The id of whoever is asking, for ownership: what they make is theirs, and lists show theirs. */
export const askerId = async (request: Request): Promise<OwnerId> => (await currentUser(request))?.id ?? null;
