// Every test file gets a Postgres of its own: PGlite in memory, made when the file first imports lib/db and migrated before
// its first query. Its hooks wait for that, so the first test isn't the one that pays for it.
import { beforeAll } from "vitest";
import { pgliteReady, onPglite } from "../../lib/db/pglite";

onPglite();
beforeAll(() => pgliteReady(), 60_000);
