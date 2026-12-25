// Where a request's time goes. Each timed route (timed(), below) and page (timedPage()) counts what it waited on: database
// queries, model calls, his voice, storage and every other service it called. It says so in a Server-Timing header (what
// was known when the answer started) and in one log line when the answer is over, e.g.
//
//   [time] POST /api/sessions/:id/ask 200 head=32 end=1268 db.wait=37/7 db=61/85 db.new=1 model=1/1184 model.ttft=1/859
//          model.gpu=1/64 model.cached%=86 tts=2/910 stt=2/301 storage=4/187 first.out=32 first.model=917 up=1591468 cold
//
// Every time is in ms from the request's start; "n/ms" is how many and their time added up (they may overlap). head: until
// the answer's headers; end: until its last byte; first.<part>: when the first one of them came. db.wait is time spent
// waiting for a connection, db.new the connections opened; model.ttft each call's wait for its first word, model.gpu
// the provider's own part of that wait, model.cached% how much of each prompt was cached. Services called by fetch (storage,
// search, pictures, the Workflow World) are counted until their headers arrive, by their host. cold: the first request
// this instance served; up: how long the instance had been running when it came. Workflow steps log the same way, as
// "step <name>" (lib/jobs/run.ts, timedStep). Outside a timed route nothing is counted, and nothing costs.
//
// Read them with `pnpm timings` (scripts/timings.ts): off Vercel each line is also kept in <data>/timings.log, on Vercel
// it is in the function logs. Nothing is written to the database.
import { AsyncLocalStorage } from "node:async_hooks";
import dc from "node:diagnostics_channel";
import { appendFile } from "node:fs";
import path from "node:path";
import { cache } from "react";

interface Part { n: number; ms: number; list?: number[] }
interface Timing { name: string; t0: number; parts: Map<string, Part>; firsts: Map<string, number>; cold: boolean; up: number; status?: number; head?: number; logged?: boolean }

interface State { als: AsyncLocalStorage<Timing>; served: number; listening: boolean }
// One for every route bundle and hot reload.
const state: State = ((globalThis as unknown as { __lumenTiming?: State }).__lumenTiming ??= { als: new AsyncLocalStorage(), served: 0, listening: false });

const begin = (name: string): Timing => {
  const cold = state.served++ === 0;
  return { name, t0: performance.now(), parts: new Map(), firsts: new Map(), cold, up: Math.round(process.uptime() * 1000) };
};

/** A server page's own counts, once timedPage() has begun them: React keeps one box per request. Outside a page's render
 *  each call gives a new, empty box, so nothing is counted there. */
const pageBox = cache((): { t: Timing | null } => ({ t: null }));

/** This request's counts, if it is being timed. */
export function current(): Timing | undefined {
  const own = state.als.getStore();
  if (own) return own;
  try {
    return pageBox().t ?? undefined;
  } catch {
    return undefined;
  }
}

/** Adds one `part` that took `ms`. keep: also keep this one's own time (model calls, to list each). */
export function note(part: string, ms: number, keep = false, t: Timing | undefined = current()) {
  if (!t) return;
  const p = t.parts.get(part) ?? { n: 0, ms: 0 };
  p.n++;
  p.ms += ms;
  if (keep) (p.list ??= []).push(Math.round(ms));
  t.parts.set(part, p);
}

/** Marks when the first `what` came, from the request's start. */
export function mark(what: string, t: Timing | undefined = current()) {
  if (t && !t.firsts.has(what)) t.firsts.set(what, performance.now() - t.t0);
}

/** Runs `work` and counts its time as `part`. */
export async function timePart<T>(part: string, work: () => Promise<T>): Promise<T> {
  const t = current();
  if (!t) return work();
  const t0 = performance.now();
  try {
    return await work();
  } finally {
    note(part, performance.now() - t0, false, t);
  }
}

/** The counts so far, for a Server-Timing header. */
function serverTiming(t: Timing, head: number): string {
  const parts = [...t.parts].filter(([, p]) => p.ms > 0 || p.n > 0)
    .map(([k, p]) => `${k.replace(/[^\w.-]/g, "_")};dur=${p.ms.toFixed(1)};desc="${p.n}"`);
  return [...parts, `head;dur=${head.toFixed(1)}`, ...(t.cold ? [`cold;dur=${t.up}`] : [])].join(", ");
}

function line(t: Timing, end: number): string {
  const r = (x: number) => Math.round(x);
  const parts = [...t.parts].map(([k, p]) => k.endsWith("%") ? `${k}=${p.list?.join(",")}` : k.endsWith(".new") ? `${k}=${p.n}`
    : p.list && p.n > 1 ? `${k}=${p.n}/${r(p.ms)} (${p.list.join(",")})` : `${k}=${p.n}/${r(p.ms)}`);
  const firsts = [...t.firsts].map(([k, ms]) => `first.${k}=${r(ms)}`);
  return [`[time] ${t.name} ${t.status ?? "-"}`, `head=${r(t.head ?? end)}`, `end=${r(end)}`, ...parts, ...firsts, `up=${t.up}`, ...(t.cold ? ["cold"] : [])].join(" ");
}

/** Where the lines are kept off Vercel, for `pnpm timings local`. */
export const TIMINGS_FILE = path.join(/* turbopackIgnore: true */ process.env.LEARNEASE_DATA_DIR ?? "data", "timings.log");

function say(text: string) {
  console.log(text);
  if (!process.env.VERCEL) appendFile(TIMINGS_FILE, `${new Date().toISOString()} ${text}\n`, () => {});
}

function log(t: Timing) {
  if (t.logged) return;
  t.logged = true;
  if (process.env.VITEST) return;
  say(line(t, performance.now() - t.t0));
}

/**
 * A route handler whose time is counted, said in a Server-Timing header and logged once its answer is over. name: how the
 * log calls it, "POST /api/sessions/:id/ask".
 */
export function timed<A extends unknown[]>(name: string, handler: (...args: A) => Response | Promise<Response>): (...args: A) => Promise<Response> {
  return (...args: A) => {
    const t = begin(name);
    return state.als.run(t, async () => {
      let res: Response;
      try {
        res = await handler(...args);
      } catch (e) {
        t.status = 500;
        log(t);
        throw e;
      }
      t.status = res.status;
      t.head = performance.now() - t.t0;
      const headers = new Headers(res.headers);
      headers.set("Server-Timing", serverTiming(t, t.head));
      if (!res.body) {
        log(t);
        return new Response(null, { status: res.status, statusText: res.statusText, headers });
      }
      // The log line waits for the last byte, and marks the first.
      const body = res.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, c) { mark("out", t); c.enqueue(chunk); },
        flush() { log(t); },
        cancel() { mark("gone", t); log(t); },
      } as Transformer<Uint8Array, Uint8Array>));
      return new Response(body, { status: res.status, statusText: res.statusText, headers });
    });
  };
}

/** Background work (a Workflow step) counted and logged like a route, as "step <name>". extra: more to say on its line. */
export function timedWork<T>(name: string, work: () => Promise<T>, extra = ""): Promise<T> {
  const t = begin(`step ${name}`);
  return state.als.run(t, async () => {
    try {
      const out = await work();
      t.status = 200;
      return out;
    } catch (e) {
      t.status = 500;
      throw e;
    } finally {
      if (!t.logged && !process.env.VITEST) { t.logged = true; say(`${line(t, performance.now() - t.t0)}${extra ? ` ${extra}` : ""}`); }
    }
  });
}

/** For a server page: counts this request's time as `name` and logs it once the page has been sent. */
export async function timedPage(name: string) {
  const box = pageBox();
  if (box.t) return;
  const t = (box.t = begin(`GET ${name}`));
  t.status = 200;
  const { after } = await import("next/server");
  after(() => log(t));
}

/* ---------- what is counted without being asked ---------- */

/** Services called by fetch, by their host; the model's and the voice's are counted where they are called. */
const OWN = /(^|\.)(anthropic\.com|fireworks\.ai|deepgram\.com)$/;
const label = (host: string) => (/supabase\.(co|in)$/.test(host) ? "storage" : /(^|\.)vercel/.test(host) ? `vercel:${host.split(".")[0]}` : host.replace(/^(www|api)\./, ""));

if (!state.listening) {
  state.listening = true;
  const open = new WeakMap<object, { t: Timing; t0: number; part: string }>();
  dc.subscribe("undici:request:create", (m) => {
    const { request } = m as { request: { origin: string } };
    const t = current();
    if (!t) return;
    let host = "";
    try { host = new URL(request.origin).hostname; } catch { return; }
    if (OWN.test(host)) return;
    open.set(request, { t, t0: performance.now(), part: label(host) });
  });
  const done = (m: unknown) => {
    const { request } = m as { request: object };
    const o = open.get(request);
    if (!o) return;
    open.delete(request);
    note(o.part, performance.now() - o.t0, false, o.t);
  };
  dc.subscribe("undici:request:headers", done);
  dc.subscribe("undici:request:error", done);
}
