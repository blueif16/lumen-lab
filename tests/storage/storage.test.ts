// The storage module, the same checks on both places. The bucket's run only when its keys are in the environment
// (`set -a; . ./.env.local; set +a` first); it works under test/<random>/ and removes that at the end.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { diskStorage } from "../../lib/storage/disk";
import { checkKey, getJson, putJson, resetStorage, storage, storageKind, type Storage } from "../../lib/storage";
import { supabaseStorage } from "../../lib/storage/supabase";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-storage-"));
process.env.LEARNEASE_DATA_DIR = dir;
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const bucket = !!(process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY);

describe("which place", () => {
  it("is always the bucket on Vercel; elsewhere what STORAGE says, or the bucket for a production server with its keys", () => {
    const keys = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SECRET_KEY: "k" };
    expect(storageKind({})).toBe("disk");
    expect(storageKind({ STORAGE: "disk" })).toBe("disk");
    expect(storageKind({ ...keys, NODE_ENV: "production" })).toBe("supabase");
    expect(storageKind({ ...keys, NODE_ENV: "development" })).toBe("disk"); // next dev keeps its data folder
    expect(storageKind({ ...keys, NODE_ENV: "test" })).toBe("disk");
    expect(storageKind({ ...keys })).toBe("disk"); // scripts
    expect(storageKind({ ...keys, STORAGE: "disk", NODE_ENV: "production" })).toBe("disk");
    expect(storageKind({ ...keys, STORAGE: "supabase", NODE_ENV: "development" })).toBe("supabase");
    expect(storageKind({ ...keys, STORAGE: "supabase" })).toBe("supabase");
    expect(storageKind({ ...keys, STORAGE: "disk", VERCEL: "1" })).toBe("supabase");
    expect(() => storageKind({ VERCEL: "1" })).toThrow(/SUPABASE_URL/);
    expect(() => storageKind({ STORAGE: "supabase" })).toThrow(/SUPABASE_URL/);
    expect(() => storageKind({ STORAGE: "s3" })).toThrow(/disk or supabase/);
  });

  it("says once where files are kept", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const env = { STORAGE: process.env.STORAGE };
    process.env.STORAGE = "disk";
    resetStorage();
    expect(storage().kind).toBe("disk");
    storage();
    expect(log.mock.calls.filter(([l]) => String(l).startsWith("[storage]"))).toHaveLength(1);
    process.env.STORAGE = env.STORAGE;
    log.mockRestore();
  });

  it("takes only keys of our own making", () => {
    for (const ok of ["a", "courses/c_abc123/uploads/sl_x.pptx", "speech/0af3.mp3", "lab-assets/u_x/heart.lm3.glb", "a_b/C-d.e"]) expect(checkKey(ok)).toBe(ok);
    for (const bad of ["", "/a", "a/", "../a", "a/../b", "a/./b", ".env", "a//b", "a\\b", "a b", "a/\0b", "é", "a/.hidden", "x".repeat(513)])
      expect(() => checkKey(bad), JSON.stringify(bad)).toThrow();
  });
});

function suite(name: string, make: () => Storage, root: string) {
  describe(name, () => {
    let s: Storage;
    beforeAll(() => { s = make(); });
    const k = (rest: string) => `${root}${rest}`;
    afterAll(async () => { await s?.removeFolder(root); });

    it("writes, reads, sizes, streams and removes", async () => {
      expect(await s.get(k("a/none.txt"))).toBeNull();
      expect(await s.stat(k("a/none.txt"))).toBeNull();
      expect(await s.stream(k("a/none.txt"))).toBeNull();
      await s.put(k("a/one.txt"), "first");
      await s.put(k("a/one.txt"), "second"); // replaces
      expect((await s.get(k("a/one.txt")))!.toString()).toBe("second");
      const info = (await s.stat(k("a/one.txt")))!;
      expect(info.size).toBe(6);
      expect(info.etag).toMatch(/^".+"$/);
      expect(info.modified).toBeGreaterThan(Date.now() - 10 * 60_000);
      const streamed = (await s.stream(k("a/one.txt")))!;
      expect(streamed.size).toBe(6);
      expect(Buffer.from(await new Response(streamed.body).arrayBuffer()).toString()).toBe("second");
      await s.remove([k("a/one.txt"), k("a/never.txt")]);
      expect(await s.get(k("a/one.txt"))).toBeNull();
    });

    it("keeps bytes exactly", async () => {
      const bytes = randomBytes(300_000);
      await s.put(k("b/pic.webp"), bytes);
      expect(Buffer.compare((await s.get(k("b/pic.webp")))!, bytes)).toBe(0);
    });

    it("keeps what is there when asked to (files named by their hash)", async () => {
      await s.put(k("c/h.png"), "one", { ifAbsent: true });
      await s.put(k("c/h.png"), "two", { ifAbsent: true });
      expect((await s.get(k("c/h.png")))!.toString()).toBe("one");
    });

    it("lists a folder's files, moves one, and removes a folder with what is under it", async () => {
      await Promise.all(["d/x.json", "d/y.json", "d/sub/z.json"].map((f) => s.put(k(f), "{}")));
      expect(await s.list(k("d"))).toEqual(["x.json", "y.json"]);
      expect(await s.list(k("d/"))).toEqual(["x.json", "y.json"]);
      expect(await s.list(k("nothing"))).toEqual([]);
      await s.move(k("d/x.json"), k("e/moved.json"));
      expect(await s.list(k("d"))).toEqual(["y.json"]);
      expect((await s.get(k("e/moved.json")))!.toString()).toBe("{}");
      await s.removeFolder(k("d"));
      expect(await s.list(k("d"))).toEqual([]);
      expect(await s.list(k("d/sub"))).toEqual([]);
      expect(await s.get(k("e/moved.json"))).not.toBeNull();
    });

    it("refuses a key that climbs out", async () => {
      await expect(s.get("../learnease.db")).rejects.toThrow(/bad storage key/);
      await expect(s.put("a/../../x", "x")).rejects.toThrow(/bad storage key/);
    });
  });
}

suite("on disk", diskStorage, `t${randomBytes(4).toString("hex")}/`);

describe("on disk only", () => {
  it("keeps files under DATA_DIR at their keys, as the app always did", async () => {
    await diskStorage().put("images/img_test00000000.webp", "x");
    expect(fs.readFileSync(path.join(dir, "images", "img_test00000000.webp"), "utf8")).toBe("x");
    expect(await diskStorage().signedUpload("courses/c_x/incoming/a.pptx")).toBeNull();
  });

  it("reads JSON helpers back, and null for a file that isn't JSON", async () => {
    process.env.STORAGE = "disk";
    resetStorage();
    vi.spyOn(console, "log").mockImplementation(() => {});
    await putJson("j/a.json", { n: 1 });
    expect(await getJson("j/a.json")).toEqual({ n: 1 });
    await storage().put("j/b.json", "{not json");
    expect(await getJson("j/b.json")).toBeNull();
    expect(await getJson("j/none.json")).toBeNull();
  });
});

describe.skipIf(!bucket)("in the bucket", () => {
  suite("the same checks", supabaseStorage, `test/${randomBytes(6).toString("hex")}/`);

  it("hands out an address the browser PUTs to without our key, for a file over Vercel's 4.5 MB", async () => {
    const s = supabaseStorage();
    const key = `test/${randomBytes(6).toString("hex")}/big.pptx`;
    try {
      const { url } = (await s.signedUpload(key))!;
      expect(url).toMatch(/\/storage\/v1\/object\/upload\/sign\/.+\?token=/);
      expect(url).not.toContain(process.env.SUPABASE_SECRET_KEY!);
      const bytes = randomBytes(6 * 1024 * 1024);
      const res = await fetch(url, { method: "PUT", body: bytes, headers: { "content-type": "application/octet-stream" } });
      expect(res.status).toBe(200);
      expect((await s.stat(key))!.size).toBe(bytes.length);
      expect(Buffer.compare((await s.get(key))!, bytes)).toBe(0);
      // The address is for that one key: it can't write another.
      const other = await fetch(url.replace("big.pptx", "other.pptx"), { method: "PUT", body: "x" });
      expect(other.ok).toBe(false);
    } finally {
      await s.remove([key]);
    }
  }, 120_000);
});
