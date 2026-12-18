// Who is asking, for the daily limits. The only place that decides it: today a cookie this API sets, after the merge with
// the accounts work (branch `accounts`, lib/account) the account's id, a guest's included.
import { customAlphabet } from "nanoid";

const COOKIE = "le_visitor";
const ID = /^v_[0-9a-z]{16}$/;
const make = customAlphabet("0123456789abcdefghijkmnpqrstuvwxyz", 16);
const YEAR_S = 365 * 24 * 3600;

export interface Asker {
  id: string;
  /** New on this request: the answer has to carry the cookie (see `remember`). */
  fresh: boolean;
}

export function whoIsAsking(request: Request): Asker {
  const cookie = request.headers.get("cookie") ?? "";
  const id = cookie.split(/;\s*/).map((c) => c.split("=")).find(([k]) => k.trim() === COOKIE)?.[1]?.trim();
  return id && ID.test(id) ? { id, fresh: false } : { id: `v_${make()}`, fresh: true };
}

/** Adds the cookie to an answer when the asker is new. */
export function remember(response: Response, asker: Asker): Response {
  if (asker.fresh) response.headers.append("set-cookie", `${COOKIE}=${asker.id}; Path=/; Max-Age=${YEAR_S}; SameSite=Lax; HttpOnly`);
  return response;
}
