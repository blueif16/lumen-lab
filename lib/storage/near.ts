// Vercel's Runtime Cache in front of the bucket, for his recordings (speech/…): reading one from the bucket took about 0.3 s, which was
// nearly all the wait before a kept line began to sound (measured Dec 25). The cache is beside our functions, is kept from one deploy to
// the next, and drops what hasn't been used for longest when it is full. The bucket stays the place where everything is.
//
// Only recordings, because their names are hashes of the voice and the words: a name never gets another content, so nothing here can be
// out of date. When the cache is slow, full or away, the bucket answers as before.
import { getCache, waitUntil } from "@vercel/functions";
import type { Storage } from "./index";

const isNear = (key: string) => key.startsWith("speech/");
/** A month. What is taken away in the meantime (somebody erases their account) is taken away here first. */
const TTL_S = 30 * 24 * 3600;
/** Slower than this it's no help. */
const SLOW_MS = 150;
/** It takes 2 MB an entry, and base64 makes a third more of it. */
const MAX_BYTES = 1_400_000;

/** Just what is used of Vercel's, so a test can bring its own. */
export type Near = Pick<ReturnType<typeof getCache>, "get" | "set" | "delete">;
// Vercel would make 32 bits of each key, and among thousands of sentences two would then share one: he'd say the wrong line. Ours are
// hashes already, so they are taken whole. (On a Hobby team all projects share the cache: hence the namespace.)
const vercels = (): Near => getCache({ namespace: "lumen", keyHashFunction: (key) => key.replaceAll("/", "-") });

const quietly = (what: string) => (e: unknown) => { console.warn(`[storage] the near cache couldn't ${what}:`, e instanceof Error ? e.message : e); return null; };

export function near(far: Storage, cache: Near = vercels()): Storage {
  const put = (key: string, data: Uint8Array | string) => {
    const bytes = Buffer.from(data as Uint8Array);
    if (bytes.length > MAX_BYTES) return;
    waitUntil(cache.set(key, bytes.toString("base64"), { ttl: TTL_S, name: "a recording of his" }).catch(quietly("keep a recording")));
  };
  return {
    ...far,
    async get(key) {
      if (!isNear(key)) return far.get(key);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const slow = new Promise<null>((done) => { timer = setTimeout(done, SLOW_MS, null); });
      const there = await Promise.race([cache.get(key).catch(quietly("read a recording")), slow]);
      clearTimeout(timer);
      if (typeof there === "string") return Buffer.from(there, "base64");
      const bytes = await far.get(key);
      if (bytes) put(key, bytes);
      return bytes;
    },
    async put(key, data, opts) {
      await far.put(key, data, opts);
      if (isNear(key)) put(key, data);
    },
    async remove(keys) {
      await Promise.all(keys.filter(isNear).map((key) => cache.delete(key).catch(quietly("drop a recording"))));
      await far.remove(keys);
    },
  };
}
