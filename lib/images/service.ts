// Our image service (magic·art, OpenAI-compatible), as /home/ran/3d_director/qingming/tools/shyfai_image.py calls it:
// POST /images/generations with one Idempotency-Key across retries, so a retry after a timeout, 429, 488 (too many at once)
// or 5xx picks up the same task instead of paying for a new one; 401, 499 and a content-policy 400 are not retried. Any other
// 400 is asked once more under a new key: the service sometimes answers 400 with a chat reply in words instead of making the
// picture, and the same prompt sent again makes it (seen Dec 20, two out of two). A truly bad request fails again at once.
// A task that is still running is polled at /images/tasks/{id}. Result URLs need no key and expire, so they are downloaded at
// once. The key never leaves the server: not in a log, a file, an error or a response.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { failed, worked, worthRetrying } from "../service";

const API = process.env.SHYFAI_API_BASE || "https://agent3.shyfai.cn/v1";
/** The newest GPT image model our key lists (`shyfai_image.py --list-models`, Dec 20: gpt-image-2.6). */
export const IMAGE_MODEL = process.env.IMAGE_MODEL || "gpt-image-2.6";

const RETRY = new Set([408, 429, 466, 488, 500, 502, 503, 504]);
const DONE = new Set(["completed", "failed", "cancelled"]);
const ATTEMPTS = 4;
/**
 * One request waits for the picture. A picture is made in a Workflow step (lib/agents/board-job-flow.ts), whose function has
 * 300 s: the whole thing gives up after DEADLINE_MS, which leaves time to download and store it. A step tried again after
 * that picks up the same task by its request id (lib/images/resolve.ts) and waits for it once more.
 */
const POST_TIMEOUT_MS = 200_000;
export const DEADLINE_MS = 200_000;
const POLL_MS = 3_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;
/** A picture larger than this is not one we asked for. */
const MAX_BYTES = 30 * 1024 * 1024;

export class ImageError extends Error {
  constructor(
    /** limit: over the per-board or per-session limit. policy: the service refused the prompt. no_match: no usable web picture. */
    public code: "limit" | "policy" | "service" | "no_match" | "fetch" | "bad_spec" | "config",
    message: string,
  ) {
    super(message);
  }
}

/** What the image service calls go through, so tests can replace them. */
export const imageDeps = {
  fetch: (input: string, init?: RequestInit) => globalThis.fetch(input, init),
  sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
  now: () => Date.now(),
  /** $SHYFAI_API_KEY, else the first line of ~/.shyfai_key (kept out of the project). Read on each call, never kept. */
  key: (): string => {
    const env = process.env.SHYFAI_API_KEY?.trim();
    if (env) return env;
    const file = path.join(os.homedir(), ".shyfai_key");
    const line = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n")[0].trim() : "";
    if (!line) throw new ImageError("config", "The image service has no key on this server (SHYFAI_API_KEY).");
    return line;
  },
};

interface Task {
  request_id?: string;
  status?: string;
  data?: { url?: string }[];
  error?: { message?: string; code?: string; request_id?: string } | string | null;
  usage?: unknown;
}

/** For him, when making pictures is away altogether: another prompt won't help, a picture from the web may. */
const AWAY = "Pictures can't be made right now, whatever the prompt: the image service is away. Pictures from the web still work.";

const errText = (t: Task) => {
  const e = t.error;
  const text = typeof e === "string" ? e : e?.message || e?.code || "";
  // One line, and short: it goes to him as the reason.
  return text.replace(/\s+/g, " ").slice(0, 200);
};

async function call(method: "GET" | "POST", route: string, body: unknown, headers: Record<string, string>, timeoutMs: number)
  : Promise<{ code: number; task: Task; retryAfterMs?: number | null }> {
  try {
    const res = await imageDeps.fetch(API + route, {
      method,
      headers: { authorization: `Bearer ${imageDeps.key()}`, "content-type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const raw = await res.text();
    let task: Task;
    try { task = JSON.parse(raw) as Task; } catch { task = { error: { message: raw.slice(0, 200) } }; }
    const wait = res.headers.get("retry-after");
    return { code: res.status, task, retryAfterMs: wait === null ? null : Number(wait) * 1000 };
  } catch (e) {
    if (e instanceof ImageError) throw e;
    return { code: 0, task: { error: { message: `network: ${(e as Error).name}` } } };
  }
}

/** Waits for a task to be completed, failed or cancelled. */
export async function pollTask(requestId: string, until: number): Promise<Task> {
  while (imageDeps.now() < until) {
    const { code, task } = await call("GET", `/images/tasks/${encodeURIComponent(requestId)}`, undefined, {}, 30_000);
    if (code === 200 && DONE.has(task.status ?? "")) return task;
    if (code !== 0 && code !== 200 && !RETRY.has(code)) throw new ImageError("service", `The image service answered ${code} for task ${requestId}: ${errText(task)}`);
    await imageDeps.sleep(POLL_MS);
  }
  throw new ImageError("service", `The picture wasn't ready after ${Math.round(DEADLINE_MS / 1000)} s.`);
}

export interface GenerateRequest { prompt: string; width: number; height: number; reference: string }
export interface Generated { bytes: Buffer; requestId: string | null; attempts: number; model: string }

/**
 * Makes one picture and downloads it. `onTask` is told the service's request id as soon as there is one, so it can be kept
 * and picked up again after a restart.
 */
export async function generate(req: GenerateRequest, onTask?: (requestId: string) => void): Promise<Generated> {
  const until = imageDeps.now() + DEADLINE_MS;
  const body = {
    model: IMAGE_MODEL, prompt: req.prompt, n: 1, size: `${req.width}x${req.height}`, quality: "auto",
    response_format: "url", output_format: "png", client_reference: req.reference,
  };
  let idem = crypto.randomUUID();
  let last = "";
  let askedAgain = false;
  for (let i = 0; i < ATTEMPTS && imageDeps.now() < until; i++) {
    const began = Date.now();
    const { code, task, retryAfterMs } = await call("POST", "/images/generations", body, { "idempotency-key": idem },
      Math.max(1_000, Math.min(POST_TIMEOUT_MS, until - imageDeps.now())));
    const err = typeof task.error === "object" && task.error ? task.error : {};
    const rid = task.request_id || err.request_id || null;
    if (rid) onTask?.(rid);
    // It took the task, whatever becomes of the picture.
    if (rid && code >= 200 && code < 300) worked("pictures", began);
    if (code === 200 && DONE.has(task.status ?? "")) return { ...(await finish(task)), requestId: rid, attempts: i + 1, model: IMAGE_MODEL };
    if (rid && ([200, 202, 408, 504].includes(code) || err.code === "task_still_running_query_by_request_id")) {
      return { ...(await finish(await pollTask(rid, until))), requestId: rid, attempts: i + 1, model: IMAGE_MODEL };
    }
    last = `${code || "no answer"} ${errText(task)}`.trim();
    if (code === 400 && /policy|safety|moderation/i.test(JSON.stringify(task.error ?? ""))) {
      throw new ImageError("policy", `The image service refused this prompt: ${errText(task)}`);
    }
    if (code === 400 && !askedAgain) {
      // Under the same key it would hand back the same answer.
      askedAgain = true;
      idem = crypto.randomUUID();
      continue;
    }
    // The plan or the key is refused, or it is known to be away (lib/service.ts): asked no more, and he gets words he can pass on.
    const trouble = { status: code, text: errText(task), retryAfterMs };
    const away = await failed("pictures", trouble);
    if (away?.fatal) throw new ImageError("service", AWAY);
    if (code && !RETRY.has(code)) throw new ImageError("service", `The image service answered ${last}`);
    if (away && !worthRetrying("pictures", trouble)) throw new ImageError("service", AWAY);
    if (i + 1 < ATTEMPTS) await imageDeps.sleep(5_000 * 2 ** i);
  }
  throw new ImageError("service", `The image service didn't make the picture (${last || "out of time"}).`);
}

/** Downloads a finished task's picture. */
export async function finish(task: Task): Promise<{ bytes: Buffer }> {
  if (task.status !== "completed") throw new ImageError("service", `The picture ${task.status ?? "didn't come"}: ${errText(task)}`);
  const url = task.data?.[0]?.url;
  if (!url || !/^https:\/\//.test(url)) throw new ImageError("service", "The image service gave no picture.");
  // No key here: the result URL needs none, and it is another host.
  const res = await imageDeps.fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) }).catch(() => null);
  if (!res?.ok) throw new ImageError("service", `The picture couldn't be downloaded (${res?.status ?? "no answer"}).`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw new ImageError("service", "The picture is far larger than asked for.");
  return { bytes };
}
