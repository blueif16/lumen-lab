// Import this first: it points the database at a temp folder before lib/db opens it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll } from "vitest";

export const dir = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-ingest-"));
process.env.LEARNEASE_DATA_DIR = dir;
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
export const fixture = (name: string) => fs.readFileSync(path.join(import.meta.dirname, "../fixtures", name));
