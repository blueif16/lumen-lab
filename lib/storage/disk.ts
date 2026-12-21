// Files under DATA_DIR, as the app always kept them. For local dev and tests.
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { checkFolder, checkKey, type FileInfo, type Storage } from "./index";

/** The same folder as lib/db's DATA_DIR. Tests set LEARNEASE_DATA_DIR to a temp folder. Read on each call, as tests change it. */
const root = () => path.resolve(/* turbopackIgnore: true */ process.env.LEARNEASE_DATA_DIR ?? "data");

/** The key's file. The key can't climb out (checkKey), and this makes sure of it. */
function fileOf(key: string): string {
  const base = root();
  const file = path.resolve(/* turbopackIgnore: true */ base, checkKey(key));
  if (!file.startsWith(base + path.sep)) throw new Error("bad storage key");
  return file;
}

const missing = (e: unknown) => (e as NodeJS.ErrnoException)?.code === "ENOENT" || (e as NodeJS.ErrnoException)?.code === "ENOTDIR";

const infoOf = (s: fs.Stats): FileInfo => ({ size: s.size, modified: s.mtimeMs, etag: `"${s.size.toString(36)}-${Math.round(s.mtimeMs).toString(36)}"` });

export function diskStorage(): Storage {
  return {
    kind: "disk",
    get where() {
      return root();
    },

    async put(key, data, opts) {
      const file = fileOf(key);
      if (opts?.ifAbsent && fs.existsSync(file)) return;
      await fsp.mkdir(path.dirname(file), { recursive: true });
      // Written aside and renamed, so a crash can't leave half a file under the final name.
      const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
      await fsp.writeFile(tmp, data);
      await fsp.rename(tmp, file);
    },

    async get(key) {
      try {
        return await fsp.readFile(fileOf(key));
      } catch (e) {
        if (missing(e) || (e as NodeJS.ErrnoException)?.code === "EISDIR") return null;
        throw e;
      }
    },

    async stat(key) {
      const s = await fsp.stat(fileOf(key)).catch((e) => (missing(e) ? null : Promise.reject(e)));
      return s?.isFile() ? infoOf(s) : null;
    },

    async stream(key) {
      const file = fileOf(key);
      const s = await fsp.stat(file).catch((e) => (missing(e) ? null : Promise.reject(e)));
      if (!s?.isFile()) return null;
      return { body: Readable.toWeb(fs.createReadStream(file)) as ReadableStream<Uint8Array>, size: s.size };
    },

    async list(folder) {
      const dir = fileOf(checkFolder(folder).slice(0, -1));
      const entries = await fsp.readdir(dir, { withFileTypes: true }).catch((e) => (missing(e) ? [] : Promise.reject(e)));
      return entries.filter((e) => e.isFile() && !e.name.endsWith(".tmp")).map((e) => e.name).sort();
    },

    async move(from, to) {
      const [a, b] = [fileOf(from), fileOf(to)];
      await fsp.mkdir(path.dirname(b), { recursive: true });
      await fsp.rename(a, b);
    },

    async remove(keys) {
      await Promise.all(keys.map((k) => fsp.rm(fileOf(k), { force: true })));
    },

    async removeFolder(folder) {
      await fsp.rm(fileOf(checkFolder(folder).slice(0, -1)), { recursive: true, force: true });
    },

    async signedUpload() {
      return null;
    },
  };
}
