import { describe, expect, it } from "vitest";
import { COOKIE, isHttps, isToken, newToken, setCookie, tokenFrom } from "../../lib/account/cookie";
import { checkPassword, hashPassword } from "../../lib/account/password";

describe("passwords", () => {
  it("are kept as salted scrypt hashes and checked against them", async () => {
    const a = await hashPassword("correct horse battery");
    const b = await hashPassword("correct horse battery");
    expect(a).toMatch(/^scrypt\$32768\$8\$1\$[\w-]{22}\$[\w-]{86}$/);
    expect(a).not.toBe(b); // a new salt each time
    expect(a).not.toContain("horse");
    expect(await checkPassword("correct horse battery", a)).toBe(true);
    expect(await checkPassword("correct horse batterY", a)).toBe(false);
    expect(await checkPassword("", a)).toBe(false);
  });

  it("say no without a hash, after doing the same work", async () => {
    expect(await checkPassword("anything at all", null)).toBe(false);
  });

  it("say no to a hash that was tampered with or isn't ours", async () => {
    const hash = await hashPassword("a long enough one");
    const [kind, n, r, p, salt, key] = hash.split("$");
    const flipped = (key[0] === "A" ? "B" : "A") + key.slice(1);
    expect(await checkPassword("a long enough one", [kind, n, r, p, salt, flipped].join("$"))).toBe(false);
    expect(await checkPassword("a long enough one", "bcrypt$whatever")).toBe(false);
  });
});

describe("the cookie", () => {
  it("holds 32 random bytes in base64url", () => {
    const tokens = new Set(Array.from({ length: 50 }, newToken));
    expect(tokens.size).toBe(50);
    for (const t of tokens) expect(isToken(t)).toBe(true);
    expect(isToken("short")).toBe(false);
    expect(isToken(`${"a".repeat(42)}=`)).toBe(false);
    expect(isToken(null)).toBe(false);
  });

  it("is read from the Cookie header among others, and only when it's one of ours", () => {
    const token = newToken();
    const with_ = (cookie: string) => new Request("http://x/", { headers: { cookie } });
    expect(tokenFrom(with_(`theme=dark; ${COOKIE}=${token}; other=1`))).toBe(token);
    expect(tokenFrom(with_(`${COOKIE}=nope`))).toBeNull();
    expect(tokenFrom(with_(`x${COOKIE}=${token}`))).toBeNull();
    expect(tokenFrom(new Request("http://x/"))).toBeNull();
  });

  it("is httpOnly and SameSite=Lax, and Secure only over https", () => {
    const token = newToken();
    const plain = setCookie(token, false);
    expect(plain).toBe(`${COOKIE}=${token}; Path=/; Max-Age=34560000; HttpOnly; SameSite=Lax`);
    expect(setCookie(token, true)).toBe(`${plain}; Secure`);
    expect(isHttps(new Request("https://learnease.app/"))).toBe(true);
    expect(isHttps(new Request("http://localhost:3000/"))).toBe(false);
    expect(isHttps(new Request("http://10.0.0.2/", { headers: { "x-forwarded-proto": "https" } }))).toBe(true);
  });
});
