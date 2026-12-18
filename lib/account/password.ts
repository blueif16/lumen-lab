// Passwords are kept as scrypt hashes, each with its own random salt. The settings are stored with the hash, so they can be
// raised later without breaking the old ones. A password is never logged, returned or kept anywhere else.
import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

const N = 2 ** 15, R = 8, P = 1, KEY = 64;
/** scrypt needs 128 · N · r bytes: 32 MiB here, more than Node's default limit. */
const MAXMEM = 64 * 1024 * 1024;
export const PASSWORD = { min: 8, max: 200 } as const;

const derive = (password: string, salt: Buffer, length: number, options: ScryptOptions) =>
  new Promise<Buffer>((done, fail) => scrypt(password.normalize("NFKC"), salt, length, { ...options, maxmem: MAXMEM }, (e, key) => (e ? fail(e) : done(key))));

/** `scrypt$N$r$p$salt$key`, salt and key in base64url. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, KEY, { N, r: R, p: P });
  return ["scrypt", N, R, P, salt.toString("base64url"), key.toString("base64url")].join("$");
}

/** A dummy to compare against when there's no such person, so an unknown email takes as long as a wrong password. */
let dummy: Promise<string> | null = null;

/** Compares in constant time. With no hash it still does the work, and says no. */
export async function checkPassword(password: string, stored: string | null): Promise<boolean> {
  const hash = stored ?? (await (dummy ??= hashPassword(randomBytes(12).toString("base64url"))));
  const [kind, n, r, p, salt, key] = hash.split("$");
  if (kind !== "scrypt" || !salt || !key) return false;
  const want = Buffer.from(key, "base64url");
  const got = await derive(password, Buffer.from(salt, "base64url"), want.length, { N: Number(n), r: Number(r), p: Number(p) });
  return timingSafeEqual(got, want) && stored !== null;
}
