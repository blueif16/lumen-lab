// `next build` loads every route in one process, with no database where the app is built (Dockerfile). That is fine until one asks it something.
import { afterEach, expect, it, vi } from "vitest";

const g = globalThis as unknown as { __lumenDb?: unknown; __lumenOwnDb?: unknown };
const kept = { db: g.__lumenDb, own: g.__lumenOwnDb };
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); [g.__lumenDb, g.__lumenOwnDb] = [kept.db, kept.own]; });

it("the app loads without a database, more than once, and only a query says that there is none", async () => {
  [g.__lumenDb, g.__lumenOwnDb] = [undefined, undefined];
  vi.stubEnv("DATABASE_URL", undefined);
  vi.stubEnv("VERCEL", undefined);
  vi.resetModules();
  await import("../../lib/db");
  vi.resetModules();
  const { db } = await import("../../lib/db");
  expect(() => db.select()).toThrow("DATABASE_URL is not set");
});
