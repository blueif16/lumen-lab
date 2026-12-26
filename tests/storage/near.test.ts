// His recordings, kept nearer by than the bucket: a kept one is read there, a taken one is gone from both, and without the cache nothing is lost.
import { beforeEach, expect, it, vi } from "vitest";
import type { Storage } from "../../lib/storage";
import { near, type Near } from "../../lib/storage/near";

const files = new Map<string, Buffer>(), kept = new Map<string, unknown>();
let reads: string[] = [];
const far = {
  kind: "supabase", where: "a bucket",
  get: async (key: string) => { reads.push(key); return files.get(key) ?? null; },
  put: async (key: string, data: Uint8Array | string) => void files.set(key, Buffer.from(data as Uint8Array)),
  remove: async (keys: string[]) => keys.forEach((k) => files.delete(k)),
} as unknown as Storage;
const cache: Near = { get: async (k) => kept.get(k) ?? null, set: async (k, v) => void kept.set(k, v), delete: async (k) => void kept.delete(k) };
const SOUND = Buffer.from([0xff, 0xf3, 0, 1, 2, 250]);
beforeEach(() => { files.clear(); kept.clear(); reads = []; vi.spyOn(console, "warn").mockImplementation(() => {}); });

it("a recording is read from the bucket once, and then nearer by, byte for byte", async () => {
  files.set("speech/a.mp3", SOUND);
  const s = near(far, cache);
  for (let i = 0; i < 3; i++) expect(await s.get("speech/a.mp3")).toEqual(SOUND);
  expect(reads).toEqual(["speech/a.mp3"]);
  await s.put("speech/b.json", '{"é":1}');
  expect((await s.get("speech/b.json"))!.toString()).toBe('{"é":1}');
  expect(reads).toEqual(["speech/a.mp3"]);
});

it("one that is taken away is gone from both, and nothing is kept for one that isn't there", async () => {
  const s = near(far, cache);
  await s.put("speech/a.mp3", SOUND);
  await s.remove(["speech/a.mp3", "courses/c/x.png"]);
  expect([files.size, kept.size]).toEqual([0, 0]);
  expect(await s.get("speech/a.mp3")).toBeNull();
  expect(kept.size).toBe(0);
});

it("keeps only recordings: any other file may change under its name", async () => {
  const s = near(far, cache);
  await s.put("courses/c/notes.json", "1");
  await s.get("courses/c/notes.json");
  expect(kept.size).toBe(0);
  expect(reads).toEqual(["courses/c/notes.json"]);
});

it("when the cache is away or doesn't answer, the bucket does", async () => {
  files.set("speech/a.mp3", SOUND);
  const no = async () => { throw new Error("away"); };
  expect(await near(far, { get: no, set: no, delete: no }).get("speech/a.mp3")).toEqual(SOUND);
  expect(await near(far, { ...cache, get: () => new Promise(() => {}) }).get("speech/a.mp3")).toEqual(SOUND);
  await near(far, { get: no, set: no, delete: no }).remove(["speech/a.mp3"]);
  expect(files.size).toBe(0);
});
