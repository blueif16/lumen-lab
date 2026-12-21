/**
 * PGlite, Postgres compiled to WebAssembly and run inside this process: the database for tests, and for a script that wants
 * one of its own. `onPglite` has to run before lib/db is first imported; lib/db then makes it on first use, in memory or in
 * `dataDir`, and it is migrated before anything else reaches it. Nothing the app's server loads imports this file.
 */
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Chosen, Db } from "./index";
import { MIGRATIONS } from "./migrate";
import * as schema from "./schema";

const g = globalThis as unknown as { __lumenDb?: Chosen; __lumenOwnDb?: () => Chosen; __lumenDbReady?: Promise<void> };

export function onPglite(dataDir?: string) {
  delete g.__lumenDb;
  g.__lumenOwnDb = () => {
    const raw = new PGlite(dataDir);
    const ready = migrate(drizzle({ client: raw }), MIGRATIONS).then(() => raw.exec("SET search_path TO lumen")).then(() => undefined);
    g.__lumenDbReady = ready;
    // Every query waits for the migrations.
    const waits = new Set<PropertyKey>(["query", "exec", "transaction"]);
    const client = new Proxy(raw, {
      get(target, key) {
        const value = Reflect.get(target, key, target);
        if (typeof value !== "function") return value;
        return waits.has(key) ? async (...args: unknown[]) => { await ready; return value.apply(target, args); } : value.bind(target);
      },
    });
    return { db: drizzle({ client, schema }) as unknown as Db, where: `PGlite (${dataDir ?? "in memory"})` };
  };
}

/** Settles when the database made by `onPglite` is migrated; at once when none was made. */
export const pgliteReady = () => g.__lumenDbReady ?? Promise.resolve();
