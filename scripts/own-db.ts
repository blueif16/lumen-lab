// A live check's own database: PGlite in LEARNEASE_DATA_DIR/pglite, as the folder's learnease.db was before Postgres, so a
// run never writes into the dev server's courses. With LEARNEASE_SHARED_DB=1 the run uses the dev server's (DATABASE_URL),
// for a check that talks to that server over HTTP. Import it before anything that imports lib/db.
import path from "node:path";
import { onPglite } from "../lib/db/pglite";

if (!process.env.LEARNEASE_DATA_DIR) throw new Error("Set LEARNEASE_DATA_DIR to a folder of its own first");
if (process.env.LEARNEASE_SHARED_DB !== "1") onPglite(path.join(path.resolve(process.env.LEARNEASE_DATA_DIR), "pglite"));
