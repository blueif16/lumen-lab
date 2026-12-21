/**
 * Copies a data folder's files into the Supabase Storage bucket (SUPABASE_BUCKET) under the same keys lib/storage uses: the
 * path relative to the data folder (courses/<id>/uploads/sl_x.pptx, speech/<hash>.mp3). A file the bucket doesn't have is
 * written; one it has with another size is written again (the data folder is the newer copy); nothing is ever removed from
 * the bucket. The database files at the folder's top (learnease.db*) aren't files of the app's and stay behind, as does a
 * name lib/storage couldn't hold (listed).
 *
 *   pnpm tsx --env-file=.env.local scripts/copy-data-to-bucket.ts [data folder] [--dry]
 *   default folder: data-light next to this worktree, as scripts/copy-sqlite-to-postgres.ts
 */
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { checkKey } from "../lib/storage";
import { supabaseStorage } from "../lib/storage/supabase";

const args = process.argv.slice(2);
const dry = args.includes("--dry");
const dir = path.resolve(args.find((a) => !a.startsWith("--")) ?? path.join(import.meta.dirname, "../../data-light"));
const AT_ONCE = 12;

const base = `${process.env.SUPABASE_URL?.replace(/\/+$/, "")}/storage/v1`;
const secret = process.env.SUPABASE_SECRET_KEY;
const bucket = process.env.SUPABASE_BUCKET?.trim() || "lumen";
if (!process.env.SUPABASE_URL || !secret) throw new Error("Set SUPABASE_URL and SUPABASE_SECRET_KEY.");

/** Every file under the folder, as key → size, and the names lib/storage couldn't hold. */
async function local(): Promise<{ files: Map<string, number>; odd: string[] }> {
  const files = new Map<string, number>();
  const odd: string[] = [];
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const key = path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join("/");
    if (!key.includes("/")) continue; // learnease.db and its -wal/-shm
    try {
      checkKey(key);
    } catch {
      odd.push(key);
      continue;
    }
    files.set(key, (await stat(path.join(dir, key))).size);
  }
  return { files, odd };
}

/** Every key in the bucket under `prefix`, with its size. */
async function remote(prefix: string, out = new Map<string, number>()): Promise<Map<string, number>> {
  for (let offset = 0; ; offset += 1000) {
    const res = await fetch(`${base}/object/list/${bucket}`, {
      method: "POST",
      headers: { apikey: secret!, Authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: "name", order: "asc" } }),
    });
    if (!res.ok) throw new Error(`listing ${prefix || "the bucket"}: ${res.status} ${(await res.text()).slice(0, 200)}`);
    const rows = (await res.json()) as { name: string; id: string | null; metadata?: { size?: number } | null }[];
    for (const r of rows) {
      if (r.id) out.set(`${prefix}${r.name}`, r.metadata?.size ?? -1);
      else await remote(`${prefix}${r.name}/`, out); // a folder has no id
    }
    if (rows.length < 1000) return out;
  }
}

async function main() {
  const { files, odd } = await local();
  const tops = [...new Set([...files.keys()].map((k) => k.split("/")[0]))];
  const there = new Map<string, number>();
  for (const top of tops) await remote(`${top}/`, there);
  const missing = [...files.keys()].filter((k) => !there.has(k));
  const changed = [...files.keys()].filter((k) => there.has(k) && there.get(k) !== files.get(k));
  console.log(`${dir}: ${files.size} files in ${tops.join(", ")}; the bucket "${bucket}" has ${there.size} of their folders' keys`);
  console.log(`  missing from the bucket: ${missing.length}; there with another size: ${changed.length}${odd.length ? `; names left out: ${odd.join(", ")}` : ""}`);
  if (dry) return;

  const store = supabaseStorage();
  const todo = [...missing.map((k) => ({ key: k, ifAbsent: true })), ...changed.map((k) => ({ key: k, ifAbsent: false }))];
  let done = 0;
  const failed: string[] = [];
  const work = async () => {
    for (let job = todo.shift(); job; job = todo.shift()) {
      try {
        await store.put(job.key, await readFile(path.join(dir, job.key)), { ifAbsent: job.ifAbsent });
      } catch (e) {
        failed.push(`${job.key}: ${(e as Error).message}`);
      }
      if (++done % 250 === 0) console.log(`  ${done} written`);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  console.log(`written: ${done - failed.length}; failed: ${failed.length}`);
  for (const f of failed.slice(0, 20)) console.log(`  ${f}`);

  const after = new Map<string, number>();
  for (const top of tops) await remote(`${top}/`, after);
  const still = [...files.keys()].filter((k) => after.get(k) !== files.get(k));
  console.log(`after: every file of the folder in the bucket with its size: ${still.length ? `no, ${still.length} not (${still.slice(0, 5).join(", ")})` : "yes"}`);
  if (failed.length || still.length) process.exit(1);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
