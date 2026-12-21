// Files in one private Supabase Storage bucket (SUPABASE_BUCKET, "lumen"), through its REST API: no client library, and the
// secret key never leaves the server. Checked against the live API on Dec 21: a missing object answers 400 with
// {"statusCode":"404"}; a second write without x-upsert answers 400 with {"statusCode":"409"}; a signed upload address takes
// a PUT of the bytes with no key, from any origin, for two hours.
import { checkFolder, checkKey, typeOfKey, type FileInfo, type Storage } from "./index";

const SHORT_MS = 60_000;
/** A 150 MB deck, either way. */
const LONG_MS = 10 * 60_000;

class StorageError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

export function supabaseStorage(env: Record<string, string | undefined> = process.env): Storage {
  const base = `${env.SUPABASE_URL!.replace(/\/+$/, "")}/storage/v1`;
  const secret = env.SUPABASE_SECRET_KEY!;
  const bucket = env.SUPABASE_BUCKET?.trim() || "lumen";
  const auth = { apikey: secret, Authorization: `Bearer ${secret}` };
  const at = (key: string) => checkKey(key).split("/").map(encodeURIComponent).join("/");

  /** One call. A network failure or a 5xx is tried once more when `again` (reads, and writes that replace). */
  async function call(path: string, init: RequestInit & { timeout?: number; again?: boolean } = {}): Promise<Response> {
    const { timeout = SHORT_MS, again = false, ...rest } = init;
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await fetch(`${base}${path}`, { ...rest, headers: { ...auth, ...rest.headers }, signal: AbortSignal.timeout(timeout) });
      } catch (e) {
        if (again && attempt === 0) continue;
        throw new Error(`Supabase Storage didn't answer (${(e as Error).message})`);
      }
      if (res.status >= 500 && again && attempt === 0) {
        await res.body?.cancel();
        continue;
      }
      return res;
    }
  }

  /** The error a failed answer carries. Its body says what the HTTP status doesn't (a missing object is a 400). */
  async function failure(res: Response, what: string): Promise<StorageError> {
    const body = (await res.json().catch(() => null)) as { statusCode?: string; error?: string; code?: string; message?: string } | null;
    const status = Number(body?.statusCode) || res.status;
    return new StorageError(status, body?.code ?? body?.error ?? "", `Supabase Storage: ${what} failed, ${status} ${body?.message ?? res.statusText}`);
  }

  let made: Promise<void> | null = null;
  /** The bucket, made private if it isn't there yet. Once per process, and only after a write found it missing. */
  const makeBucket = () => (made ??= (async () => {
    const res = await call("/bucket", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: bucket, name: bucket, public: false }) });
    if (!res.ok) {
      const e = await failure(res, "making the bucket");
      if (e.status !== 409) throw e;
    }
    console.log(`[storage] made the bucket "${bucket}"`);
  })().finally(() => { made = null; }));

  async function info(key: string): Promise<FileInfo | null> {
    const res = await call(`/object/info/authenticated/${bucket}/${at(key)}`, { again: true });
    if (!res.ok) {
      const e = await failure(res, "reading a file's size");
      if (e.status === 404) return null;
      throw e;
    }
    const s = (await res.json()) as { size: number; last_modified?: string; created_at?: string; etag?: string };
    const modified = Date.parse(s.last_modified ?? s.created_at ?? "") || 0;
    return { size: s.size, modified, etag: s.etag ?? `"${s.size.toString(36)}-${modified.toString(36)}"` };
  }

  /** Every key under `prefix` (a folder ending in "/"), through its subfolders. */
  async function keysUnder(prefix: string, deep: boolean): Promise<string[]> {
    const out: string[] = [];
    for (let offset = 0; ; offset += 1000) {
      const res = await call(`/object/list/${bucket}`, {
        method: "POST", headers: { "content-type": "application/json" }, again: true,
        body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: "name", order: "asc" } }),
      });
      if (!res.ok) throw await failure(res, "listing a folder");
      const rows = (await res.json()) as { name: string; id: string | null }[];
      for (const r of rows) {
        // A folder has no id.
        if (r.id) out.push(`${prefix}${r.name}`);
        else if (deep) out.push(...(await keysUnder(`${prefix}${r.name}/`, true)));
      }
      if (rows.length < 1000) return out;
    }
  }

  async function remove(keys: string[]) {
    for (let i = 0; i < keys.length; i += 1000) {
      const prefixes = keys.slice(i, i + 1000).map(checkKey);
      const res = await call(`/object/${bucket}`, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ prefixes }), again: true });
      if (!res.ok) throw await failure(res, "removing files");
    }
  }

  return {
    kind: "supabase",
    where: `the Supabase Storage bucket "${bucket}"`,

    async put(key, data, opts) {
      const body = typeof data === "string" ? Buffer.from(data) : data;
      const send = () => call(`/object/${bucket}/${at(key)}`, {
        method: "POST", body: body as BodyInit, timeout: body.byteLength > 8 * 1024 * 1024 ? LONG_MS : SHORT_MS, again: !opts?.ifAbsent,
        headers: { "content-type": opts?.type ?? typeOfKey(key), "x-upsert": opts?.ifAbsent ? "false" : "true", "cache-control": "max-age=31536000" },
      });
      let res = await send();
      if (!res.ok) {
        let e = await failure(res, "writing a file");
        if (e.code === "NoSuchBucket" || /bucket not found/i.test(e.message)) {
          await makeBucket();
          res = await send();
          if (res.ok) return;
          e = await failure(res, "writing a file");
        }
        if (e.status === 409 && opts?.ifAbsent) return;
        throw e;
      }
    },

    async get(key) {
      const res = await call(`/object/authenticated/${bucket}/${at(key)}`, { again: true, timeout: LONG_MS });
      if (!res.ok) {
        const e = await failure(res, "reading a file");
        if (e.status === 404) return null;
        throw e;
      }
      return Buffer.from(await res.arrayBuffer());
    },

    stat: info,

    async stream(key) {
      const res = await call(`/object/authenticated/${bucket}/${at(key)}`, { again: true, timeout: LONG_MS });
      if (!res.ok) {
        const e = await failure(res, "reading a file");
        if (e.status === 404) return null;
        throw e;
      }
      const size = Number(res.headers.get("content-length"));
      if (!res.body || !Number.isFinite(size)) {
        const bytes = new Uint8Array(await res.arrayBuffer());
        return { body: new Blob([bytes]).stream(), size: bytes.byteLength };
      }
      return { body: res.body, size };
    },

    async list(folder) {
      const prefix = checkFolder(folder);
      return (await keysUnder(prefix, false)).map((k) => k.slice(prefix.length));
    },

    async move(from, to) {
      const res = await call("/object/move", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ bucketId: bucket, sourceKey: checkKey(from), destinationKey: checkKey(to) }),
      });
      if (!res.ok) throw await failure(res, "moving a file");
    },

    remove,

    async removeFolder(folder) {
      const keys = await keysUnder(checkFolder(folder), true);
      if (keys.length) await remove(keys);
    },

    async signedUpload(key) {
      const res = await call(`/object/upload/sign/${bucket}/${at(key)}`, { method: "POST" });
      if (!res.ok) throw await failure(res, "making an upload address");
      const { url } = (await res.json()) as { url: string };
      return { url: `${base}${url}` };
    },
  };
}
