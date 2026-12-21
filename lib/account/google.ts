// Signing in with Google: OpenID Connect's code flow with PKCE, and the check of the ID token that comes back
// (https://developers.google.com/identity/openid-connect/openid-connect, read Dec 20, 2026). The routes are
// app/api/account/google (start) and app/api/account/google/callback; what happens to the person is in ./people.ts.
//
// The client is the one the VAS app uses (Google project 788350659249). Each address the callback can be reached at must be
// listed on that client in Google Cloud Console: <origin>/api/account/google/callback.
import { createHash, createPublicKey, randomBytes, verify, type KeyObject } from "node:crypto";

export const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const TOKEN_URL = "https://oauth2.googleapis.com/token";
export const CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
/** How far our clock and Google's may disagree. */
const SKEW_S = 60;

/** Holds what the start gave Google, until Google sends the browser back. Only the two Google routes see it. */
export const FLOW_COOKIE = "learnease_google";
export const FLOW_PATH = "/api/account/google";
const FLOW_S = 600;

export const callbackPath = `${FLOW_PATH}/callback`;
export const redirectUri = (origin: string) => `${origin}${callbackPath}`;

export interface GoogleClient { id: string; secret: string }
/** The OAuth client from the environment, or null when it isn't set up here. */
export function googleClient(): GoogleClient | null {
  const id = process.env.GOOGLE_CLIENT_ID?.trim(), secret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  return id && secret ? { id, secret } : null;
}

const b64url = (bytes: Buffer) => bytes.toString("base64url");

/** What the start keeps in its cookie: the state and nonce it sent, the PKCE verifier, and the page to go back to. */
export interface Flow { state: string; nonce: string; verifier: string; back: string }

/** Only a path on this site: "/x", never "//x" or "/\x", which a browser would read as another site. */
export function safeBack(back: string | null | undefined): string {
  return back && back.startsWith("/") && !back.startsWith("//") && !back.startsWith("/\\") && back.length <= 500 ? back : "/";
}

/** The address to send the browser to at Google, and the flow to keep in the cookie. */
export function startFlow(client: GoogleClient, origin: string, back: string | null): { url: string; flow: Flow } {
  const flow: Flow = { state: b64url(randomBytes(32)), nonce: b64url(randomBytes(32)), verifier: b64url(randomBytes(32)), back: safeBack(back) };
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: client.id,
    redirect_uri: redirectUri(origin),
    response_type: "code",
    scope: "openid email profile",
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: b64url(createHash("sha256").update(flow.verifier).digest()),
    code_challenge_method: "S256",
    prompt: "select_account", // someone with two Google accounts picks which
  }).toString();
  return { url: url.toString(), flow };
}

export const flowCookie = (flow: Flow, secure: boolean) =>
  `${FLOW_COOKIE}=${b64url(Buffer.from(JSON.stringify(flow)))}; Path=${FLOW_PATH}; Max-Age=${FLOW_S}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
export const clearFlowCookie = (secure: boolean) =>
  `${FLOW_COOKIE}=; Path=${FLOW_PATH}; Max-Age=0; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;

/** The flow in a request's cookie, if it is a whole one. */
export function flowFrom(request: Request): Flow | null {
  for (const part of request.headers.get("cookie")?.split(";") ?? []) {
    const at = part.indexOf("=");
    if (at <= 0 || part.slice(0, at).trim() !== FLOW_COOKIE) continue;
    try {
      const f = JSON.parse(Buffer.from(part.slice(at + 1).trim(), "base64url").toString("utf8")) as Partial<Flow>;
      if ([f.state, f.nonce, f.verifier, f.back].every((v) => typeof v === "string" && v)) return { ...(f as Flow), back: safeBack(f.back) };
    } catch { /* not ours */ }
  }
  return null;
}

/* ---------- the code, for an ID token ---------- */

export class GoogleError extends Error {}

/** Trades the code Google sent back for the person's ID token, at Google's token endpoint. */
export async function exchangeCode(client: GoogleClient, code: string, verifier: string, origin: string): Promise<string> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: client.id, client_secret: client.secret, redirect_uri: redirectUri(origin), grant_type: "authorization_code", code_verifier: verifier }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => null)) as { id_token?: unknown; error?: unknown } | null;
  if (!res.ok || typeof body?.id_token !== "string") throw new GoogleError(`token endpoint: ${res.status} ${String(body?.error ?? "")}`.trim());
  return body.id_token;
}

/* ---------- checking the ID token ---------- */

/** What we take from a checked ID token. */
export interface GoogleProfile {
  /** Google's id for the person: never changes, never reused. */
  sub: string;
  email: string | null;
  /** Google says the address is theirs. Only then is it used to find or make an account. */
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
}

interface Jwk { kid: string; kty: string; alg?: string; n: string; e: string }
// Google's signing keys, kept as long as its Cache-Control says. Across route bundles and hot reloads.
const keyCache = ((globalThis as unknown as { __learneaseGoogleKeys?: { keys: Map<string, KeyObject>; until: number } }).__learneaseGoogleKeys ??= { keys: new Map(), until: 0 });

async function fetchKeys(now: number): Promise<void> {
  const res = await fetch(CERTS_URL, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new GoogleError(`certs: ${res.status}`);
  const body = (await res.json()) as { keys?: Jwk[] };
  keyCache.keys = new Map((body.keys ?? []).filter((k) => k.kty === "RSA" && k.kid).map((k) => [k.kid, createPublicKey({ key: { kty: k.kty, n: k.n, e: k.e }, format: "jwk" })]));
  const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get("cache-control") ?? "")?.[1] ?? 0);
  keyCache.until = now + Math.min(Math.max(maxAge, 60), 24 * 3600) * 1000;
}

/** The key Google signed with. A key we don't know yet makes us fetch Google's keys again, once: Google rotates them. */
async function keyFor(kid: string, now: number): Promise<KeyObject> {
  if (now >= keyCache.until || !keyCache.keys.has(kid)) await fetchKeys(now);
  const key = keyCache.keys.get(kid);
  if (!key) throw new GoogleError("unknown signing key");
  return key;
}

/** For the tests: forget the keys. */
export const forgetKeys = () => { keyCache.keys = new Map(); keyCache.until = 0; };

const part = <T>(s: string): T => JSON.parse(Buffer.from(s, "base64url").toString("utf8")) as T;

/**
 * Checks an ID token as Google says to: signed with one of Google's keys (RS256), issued by Google, for our client, not
 * expired, and carrying the nonce our start sent. Throws a GoogleError if any of it fails.
 */
export async function verifyIdToken(idToken: string, { clientId, nonce, now = Date.now() }: { clientId: string; nonce: string; now?: number }): Promise<GoogleProfile> {
  const parts = idToken.split(".");
  if (parts.length !== 3) throw new GoogleError("not a JWT");
  const [h, p, s] = parts;
  let header: { alg?: string; kid?: string }, claims: Record<string, unknown>;
  try { header = part(h); claims = part(p); } catch { throw new GoogleError("unreadable token"); }
  if (header.alg !== "RS256" || typeof header.kid !== "string") throw new GoogleError(`unexpected alg ${header.alg}`);
  if (!verify("RSA-SHA256", Buffer.from(`${h}.${p}`), await keyFor(header.kid, now), Buffer.from(s, "base64url"))) throw new GoogleError("bad signature");

  const t = now / 1000;
  if (!ISSUERS.includes(claims.iss as string)) throw new GoogleError(`issuer ${String(claims.iss)}`);
  const aud = claims.aud;
  if (!(aud === clientId || (Array.isArray(aud) && aud.includes(clientId)))) throw new GoogleError("not for our client");
  if (claims.azp !== undefined && claims.azp !== clientId) throw new GoogleError("asked for by another client");
  if (typeof claims.exp !== "number" || claims.exp + SKEW_S < t) throw new GoogleError("expired");
  if (typeof claims.iat === "number" && claims.iat - SKEW_S > t) throw new GoogleError("issued in the future");
  if (claims.nonce !== nonce) throw new GoogleError("nonce");
  if (typeof claims.sub !== "string" || !claims.sub) throw new GoogleError("no subject");

  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const picture = str(claims.picture);
  return {
    sub: claims.sub,
    email: str(claims.email),
    emailVerified: claims.email_verified === true || claims.email_verified === "true",
    name: str(claims.name)?.slice(0, 60) ?? null,
    picture: picture?.startsWith("https://") ? picture : null,
  };
}

/* ---------- answers ---------- */

/** The page to go back to, with ?signin=failed so its panel says it didn't work (components/site/Avatar.tsx). */
export function withFailed(back: string): string {
  const url = new URL(back, "http://x");
  url.searchParams.set("signin", "failed");
  return url.pathname + url.search + url.hash;
}

/** A redirect that a browser follows with GET, never cached, with any cookies to set. */
export function redirectTo(to: string | URL, ...cookies: string[]): Response {
  const headers = new Headers({ Location: String(to), "Cache-Control": "no-store" });
  for (const c of cookies) headers.append("Set-Cookie", c);
  return new Response(null, { status: 303, headers });
}
