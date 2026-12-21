// Signing in with Google (lib/account/google.ts, the routes in app/api/account/google, signInWithGoogle in
// lib/account/people.ts). Google's token endpoint and keys are stood in for by a fake fetch; the tokens are signed here with
// a key made for the test, so the real signature check runs.
import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GoogleProfile } from "../../lib/account/google";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-google-"));
vi.mock("../../lib/fireworks", () => import("../orchestrator/fake-model"));

const { db, courses, logins, prefs, sessions, shelf, users } = await import("../../lib/db");
const people = await import("../../lib/account/people");
const google = await import("../../lib/account/google");
const { COOKIE, newToken } = await import("../../lib/account/cookie");
const { createCourse, listCourses } = await import("../../lib/ingest/courses");
const start = await import("../../app/api/account/google/route");
const callback = await import("../../app/api/account/google/callback/route");

const CLIENT = "test-client.apps.googleusercontent.com";
const ORIGIN = "http://localhost:3111";
const NONCE = "the-nonce";

/* ---------- a stand-in Google ---------- */

const keyPair = () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return { privateKey, jwk: publicKey.export({ format: "jwk" }) };
};
const k1 = keyPair(), k2 = keyPair();
let published: { kid: string; jwk: object }[] = [];
let issued = "";
let tokenRequests: URLSearchParams[] = [];
let certFetches = 0;

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
function idToken(claims: Record<string, unknown> = {}, { kid = "k1", key = k1.privateKey as KeyObject, alg = "RS256" } = {}) {
  const t = Math.floor(Date.now() / 1000);
  const body = { iss: "https://accounts.google.com", aud: CLIENT, azp: CLIENT, sub: "1001", email: "ada@gmail.com", email_verified: true, name: "Ada Lovelace", picture: "https://lh3.googleusercontent.com/a/ada=s96-c", iat: t, exp: t + 3600, nonce: NONCE, ...claims };
  const head = `${b64({ alg, kid, typ: "JWT" })}.${b64(body)}`;
  return `${head}.${sign("RSA-SHA256", Buffer.from(head), key).toString("base64url")}`;
}

beforeEach(() => {
  google.forgetKeys();
  published = [{ kid: "k1", jwk: k1.jwk }];
  tokenRequests = [];
  certFetches = 0;
  issued = idToken();
  process.env.GOOGLE_CLIENT_ID = CLIENT;
  process.env.GOOGLE_CLIENT_SECRET = "test-secret";
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === google.CERTS_URL) {
      certFetches++;
      return Response.json({ keys: published.map(({ kid, jwk }) => ({ ...jwk, kid, alg: "RS256", use: "sig" })) }, { headers: { "cache-control": "public, max-age=21600" } });
    }
    if (url === google.TOKEN_URL) {
      const body = new URLSearchParams(String(init?.body));
      tokenRequests.push(body);
      if (body.get("code") !== "good-code") return Response.json({ error: "invalid_grant" }, { status: 400 });
      return Response.json({ access_token: "at", expires_in: 3599, id_token: issued, scope: "openid email profile", token_type: "Bearer" });
    }
    throw new Error(`unexpected fetch ${url}`);
  }));
});
afterEach(() => vi.unstubAllGlobals());

const check = (token: string, nonce = NONCE) => google.verifyIdToken(token, { clientId: CLIENT, nonce });

/* ---------- the ID token ---------- */

describe("the ID token", () => {
  it("is taken when Google signed it for us, with what we need from it", async () => {
    expect(await check(idToken())).toEqual({ sub: "1001", email: "ada@gmail.com", emailVerified: true, name: "Ada Lovelace", picture: "https://lh3.googleusercontent.com/a/ada=s96-c" });
    expect(await check(idToken({ iss: "accounts.google.com" }))).toMatchObject({ sub: "1001" });
    expect(certFetches).toBe(1); // the keys are kept
  });

  it.each([
    ["signed with another key", () => idToken({}, { key: k2.privateKey })],
    ["from another issuer", () => idToken({ iss: "https://evil.example" })],
    ["for another client", () => idToken({ aud: "other.apps.googleusercontent.com" })],
    ["asked for by another client", () => idToken({ azp: "other.apps.googleusercontent.com" })],
    ["expired", () => idToken({ exp: Math.floor(Date.now() / 1000) - 120 })],
    ["issued in the future", () => idToken({ iat: Math.floor(Date.now() / 1000) + 600 })],
    ["with another nonce", () => idToken({ nonce: "someone else's" })],
    ["without a subject", () => idToken({ sub: "" })],
    ["with a key Google doesn't have", () => idToken({}, { kid: "k9" })],
    ["with another algorithm", () => idToken({}, { alg: "HS256" })],
    ["changed after signing", () => { const [h, , s] = idToken().split("."); return `${h}.${b64({ sub: "1002", aud: CLIENT, iss: "accounts.google.com", exp: 9e9, nonce: NONCE })}.${s}`; }],
    ["not a JWT", () => "nonsense"],
  ])("is refused when %s", async (_, make) => {
    await expect(check(make())).rejects.toBeInstanceOf(google.GoogleError);
  });

  it("fetches Google's keys again when it meets a new one, since Google rotates them", async () => {
    await check(idToken());
    published = [{ kid: "k1", jwk: k1.jwk }, { kid: "k2", jwk: k2.jwk }];
    expect(await check(idToken({}, { kid: "k2", key: k2.privateKey }))).toMatchObject({ sub: "1001" });
    expect(certFetches).toBe(2);
  });

  it("keeps an unverified email apart, and only an https picture", async () => {
    expect(await check(idToken({ email_verified: false, picture: "http://x.io/a.png", name: "  " }))).toMatchObject({ emailVerified: false, picture: null, name: null });
    expect(await check(idToken({ email_verified: "true" }))).toMatchObject({ emailVerified: true });
  });
});

/* ---------- the flow ---------- */

describe("the flow", () => {
  it("asks Google for the code with PKCE (S256), a state and a nonce, for openid email profile", () => {
    const { url, flow } = google.startFlow({ id: CLIENT, secret: "s" }, ORIGIN, "/courses?x=1");
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe(google.AUTH_URL);
    expect(Object.fromEntries(u.searchParams)).toMatchObject({
      client_id: CLIENT, redirect_uri: `${ORIGIN}/api/account/google/callback`, response_type: "code", scope: "openid email profile",
      state: flow.state, nonce: flow.nonce, code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(flow.verifier).digest("base64url"),
    });
    expect(flow.verifier).toMatch(/^[\w-]{43}$/);
    expect(flow.back).toBe("/courses?x=1");
  });

  it("goes back only to a page of this site", () => {
    for (const bad of ["//evil.example/x", "/\\evil.example", "https://evil.example", "", null]) expect(google.safeBack(bad)).toBe("/");
    expect(google.safeBack("/learn/s_1?step=2")).toBe("/learn/s_1?step=2");
  });

  it("keeps itself in a cookie only the Google routes see", () => {
    const { flow } = google.startFlow({ id: CLIENT, secret: "s" }, ORIGIN, "/x");
    const cookie = google.flowCookie(flow, true);
    expect(cookie).toMatch(/; Path=\/api\/account\/google; Max-Age=600; HttpOnly; SameSite=Lax; Secure$/);
    const request = new Request(`${ORIGIN}/`, { headers: { cookie: `a=b; ${cookie.split(";")[0]}` } });
    expect(google.flowFrom(request)).toEqual(flow);
    expect(google.flowFrom(new Request(`${ORIGIN}/`, { headers: { cookie: `${google.FLOW_COOKIE}=garbage` } }))).toBeNull();
  });
});

/* ---------- who they become ---------- */

const wipe = async () => { for (const t of [users, logins, shelf, prefs, courses, sessions]) await db.delete(t); };
beforeEach(wipe);

const ada = (over: Partial<GoogleProfile> = {}): GoogleProfile =>
  ({ sub: "1001", email: "ada@gmail.com", emailVerified: true, name: "Ada Lovelace", picture: "https://lh3.googleusercontent.com/a/ada", ...over });
const row = async (id: string) => (await db.select().from(users).where(eq(users.id, id)))[0];
const outcome = async (p: GoogleProfile, token: string | null) => {
  const out = await people.signInWithGoogle(p, token);
  if (out === "conflict") throw new Error("conflict");
  return out;
};

describe("signing in with Google", () => {
  it("turns the guest into an account named from Google that keeps what it made", async () => {
    const token = newToken();
    const guest = await people.personFor(token);
    const course = await createCourse("Mine", null, guest.id);
    const out = await outcome(ada(), token);
    expect(out.person).toMatchObject({ id: guest.id, name: "Ada Lovelace", email: "ada@gmail.com", guest: false, passwordHash: null, googleSub: "1001" });
    expect(out.person.avatar).toEqual({ ...guest.avatar, picture: "https://lh3.googleusercontent.com/a/ada" });
    expect(out.token).not.toBe(token);
    expect(await people.findPerson(token)).toBeNull();
    expect((await people.findPerson(out.token))?.id).toBe(guest.id);
    expect((await listCourses(guest.id)).map((c) => c.id)).toEqual([course.id]);
  });

  it("the next time, from another browser's guest, signs in to that account and the guest's things move to it", async () => {
    const first = await outcome(ada(), newToken());
    const token = newToken();
    const guest = await people.personFor(token);
    const made = await createCourse("Guest's", null, guest.id);
    const out = await outcome(ada({ name: "Another name", email: "new@gmail.com" }), token);
    expect(out.person.id).toBe(first.person.id);
    expect(out.person).toMatchObject({ name: "Ada Lovelace", email: "ada@gmail.com" }); // what they set stays theirs
    expect(out.moved).toMatchObject({ courses: 1 });
    expect((await courses_owner(made.id))).toBe(first.person.id);
    expect(await row(guest.id)).toBeUndefined();
  });

  it("finds an account made with a password by its verified email, links it, and ends that password", async () => {
    const made = await people.signUp({ name: "Ada", email: "Ada@Gmail.com", password: "someone's password" }, newToken());
    if (made === "taken") throw new Error("taken");
    const out = await outcome(ada(), newToken());
    expect(out.person).toMatchObject({ id: made.person.id, name: "Ada", googleSub: "1001", passwordHash: null });
    expect(out.person.avatar.picture).toBe("https://lh3.googleusercontent.com/a/ada");
    // The address was never checked when the password was set, so whoever set it can't get in with it any more.
    expect(await people.signIn("ada@gmail.com", "someone's password", null)).toBe("wrong");
    expect((await outcome(ada(), newToken())).person.id).toBe(made.person.id);
  });

  it("doesn't use an email Google hasn't verified to find or name an account", async () => {
    const made = await people.signUp({ name: "Ada", email: "ada@gmail.com", password: "12345678" }, newToken());
    if (made === "taken") throw new Error("taken");
    const out = await outcome(ada({ emailVerified: false }), newToken());
    expect(out.person.id).not.toBe(made.person.id);
    expect(out.person).toMatchObject({ email: null, googleSub: "1001", name: "Ada Lovelace" });
  });

  it("refuses when the email's account is already linked to another Google account", async () => {
    await outcome(ada(), newToken());
    expect(await people.signInWithGoogle(ada({ sub: "2002" }), newToken())).toBe("conflict");
  });

  it("from someone signed in to another account makes a new account, and nothing moves", async () => {
    const other = await people.signUp({ name: "B", email: "b@x.io", password: "12345678" }, newToken());
    if (other === "taken") throw new Error("taken");
    const theirs = await createCourse("B's", null, other.person.id);
    const out = await outcome(ada(), other.token);
    expect(out.person.id).not.toBe(other.person.id);
    expect(out.moved).toBeUndefined();
    expect(await courses_owner(theirs.id)).toBe(other.person.id);
    expect(await people.findPerson(other.token)).toBeNull();
  });

  it("a password sign-up with an email a Google account has is refused", async () => {
    await outcome(ada(), newToken());
    expect(await people.signUp({ name: "X", email: "ada@gmail.com", password: "12345678" }, newToken())).toBe("taken");
  });
});

async function courses_owner(id: string) {
  return (await db.select().from(courses).where(eq(courses.id, id)))[0]?.ownerId;
}

/* ---------- the routes ---------- */

const flowFromStart = async (back = "/explore") => {
  const res = start.GET(new Request(`${ORIGIN}/api/account/google?back=${encodeURIComponent(back)}`, { headers: { "sec-fetch-site": "same-origin" } }));
  const cookie = res.headers.get("set-cookie")!.split(";")[0];
  return { res, cookie, state: new URL(res.headers.get("location")!).searchParams.get("state")! };
};
const back = (query: string, cookies: string[]) =>
  callback.GET(new Request(`${ORIGIN}/api/account/google/callback?${query}`, { headers: { cookie: cookies.join("; "), "sec-fetch-site": "cross-site" } }));
const setCookies = (res: Response) => res.headers.getSetCookie();

describe("the routes", () => {
  it("start sends the browser to Google with the flow in its cookie", async () => {
    const { res, cookie } = await flowFromStart();
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toMatch(/^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
    expect(cookie.startsWith(`${google.FLOW_COOKIE}=`)).toBe(true);
  });

  it("start goes back with ?signin=failed when Google isn't set up here", async () => {
    delete process.env.GOOGLE_CLIENT_ID;
    const res = start.GET(new Request(`${ORIGIN}/api/account/google?back=/explore`));
    expect(res.headers.get("location")).toBe(`${ORIGIN}/explore?signin=failed`);
  });

  it("the callback trades the code with the verifier, signs the guest in and goes back to the page", async () => {
    const { cookie, state } = await flowFromStart("/explore?q=heart");
    const token = newToken();
    const guest = await people.personFor(token);
    issued = idToken({ nonce: google.flowFrom(new Request(ORIGIN, { headers: { cookie } }))!.nonce });
    const res = await back(`code=good-code&state=${state}`, [cookie, `${COOKIE}=${token}`]);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`${ORIGIN}/explore?q=heart`);
    const who = setCookies(res).find((c) => c.startsWith(`${COOKIE}=`))!;
    const newWho = who.split(";")[0].slice(COOKIE.length + 1);
    expect((await people.findPerson(newWho))).toMatchObject({ id: guest.id, guest: false, googleSub: "1001" });
    expect(setCookies(res).some((c) => c.startsWith(`${google.FLOW_COOKIE}=;`) && c.includes("Max-Age=0"))).toBe(true);
    expect(tokenRequests[0].get("code_verifier")).toMatch(/^[\w-]{43}$/);
    expect(tokenRequests[0].get("redirect_uri")).toBe(`${ORIGIN}/api/account/google/callback`);
  });

  it("the callback refuses a state that isn't the one this browser started with", async () => {
    const { cookie } = await flowFromStart();
    const token = newToken();
    await people.personFor(token);
    const res = await back("code=good-code&state=someone-elses", [cookie, `${COOKIE}=${token}`]);
    expect(res.headers.get("location")).toBe(`${ORIGIN}/explore?signin=failed`);
    expect(setCookies(res).some((c) => c.startsWith(`${COOKIE}=`))).toBe(false);
    expect(tokenRequests).toHaveLength(0);
  });

  it("the callback refuses a token with the wrong nonce, and a code Google won't take", async () => {
    const { cookie, state } = await flowFromStart();
    issued = idToken({ nonce: "not ours" });
    expect((await back(`code=good-code&state=${state}`, [cookie])).headers.get("location")).toBe(`${ORIGIN}/explore?signin=failed`);
    expect((await back(`code=bad-code&state=${state}`, [cookie])).headers.get("location")).toBe(`${ORIGIN}/explore?signin=failed`);
    expect(await db.select().from(users).where(eq(users.guest, false))).toHaveLength(0);
  });

  it("the callback just goes back when they pressed Cancel at Google", async () => {
    const { cookie } = await flowFromStart();
    const res = await back("error=access_denied", [cookie]);
    expect(res.headers.get("location")).toBe(`${ORIGIN}/explore`);
  });
});
