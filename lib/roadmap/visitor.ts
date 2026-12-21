// Who is asking, for the daily limits and for whose course a map becomes. The only place that decides it: the person of
// lib/account (a guest included), or the install itself for a request with no cookie (a script or a test).
import { askerId } from "../account";

/** The key the limits use for a request with no person behind it. Its courses belong to the install (owner null). */
export const INSTALL = "install";

export interface Asker {
  id: string;
  /** Always false: the account's proxy (proxy.ts) sets the cookie. */
  fresh: boolean;
}

export async function whoIsAsking(request: Request): Promise<Asker> {
  return { id: await askerId(request) ?? INSTALL, fresh: false };
}

/** The course's owner for an asker: the install's own courses have none. */
export const ownerOf = (asker: string) => (asker === INSTALL ? null : asker);
