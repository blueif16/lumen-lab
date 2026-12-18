// The cookie that says who is using this browser. It holds a random token; the database keeps only the token's SHA-256.
// No Node-only imports: proxy.ts uses this too.

export const COOKIE = "learnease_who";
/** As long as browsers keep a cookie (400 days). How long a sign-in lasts is decided on the server (lib/account/people.ts). */
export const COOKIE_DAYS = 400;

/** 32 random bytes in base64url. */
export function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const isToken = (value: string | null | undefined): value is string => !!value && /^[A-Za-z0-9_-]{43}$/.test(value);

/** The token in a request's Cookie header, if it's one of ours. */
export function tokenFrom(request: Request): string | null {
  for (const part of request.headers.get("cookie")?.split(";") ?? []) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === COOKIE) {
      const value = part.slice(at + 1).trim();
      return isToken(value) ? value : null;
    }
  }
  return null;
}

/** Secure over https only, so it also works on http://localhost. */
export const isHttps = (request: Request) =>
  new URL(request.url).protocol === "https:" || request.headers.get("x-forwarded-proto")?.split(",")[0].trim() === "https";

export const cookieOptions = (secure: boolean) =>
  ({ httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: COOKIE_DAYS * 24 * 3600 }) as const;

/** A Set-Cookie header value for a route handler's response. */
export const setCookie = (token: string, secure: boolean) =>
  `${COOKIE}=${token}; Path=/; Max-Age=${COOKIE_DAYS * 24 * 3600}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
