// How each service we need is doing: the model, his voice, listening, pictures and web search. Nobody checks them on a
// timer: every call we make anyway says here how it went (worked, failed), so the state is as true as the last call.
//
//   working       the last call came through
//   slow          it answers, but the last few took far longer than usual (SLOW_MS)
//   refused       it answers no to everything: the plan ended, the key is wrong, the account is closed. Only the owner can help
//   limited       it turned us away for asking too much
//   unreachable   no answer, or it broke, several times in a row
//
// A change is written to Postgres (`services`) under a lock, so all servers see the same one, and whoever wrote it tells the
// owner once: a line in the log, and a call to SERVICE_WEBHOOK_URL when that is set. What the student is told is chosen in
// the page (lib/client/away.ts); GET /api/health says the state to both. Server-side only.
import { eq, max } from "drizzle-orm";
import { waitUntil } from "@vercel/functions";
import { calls, db, services } from "./db";
import { locked, takeLease } from "./db/shared";

export const SERVICES = ["model", "speechIn", "speechOut", "pictures", "search"] as const;
export type ServiceName = (typeof SERVICES)[number];
export type ServiceState = "working" | "slow" | "refused" | "limited" | "unreachable";
/** The states in which it can't be used. */
export type Away = Exclude<ServiceState, "working" | "slow">;
export const isAway = (state: ServiceState | undefined | null): state is Away => !!state && state !== "working" && state !== "slow";

/** This many failures in a row, over at least this long, and it counts as unreachable (or limited): one hiccup is no outage. */
const IN_A_ROW = 3;
const OVER_MS = 5_000;
/** The average of the last SLOW_CALLS over this is slow, and under half of it is quick again. What we measured: the model's
 *  first word comes after 1.1 s on average and 3 of 1,148 took over 4 s; his voice begins after 0.2 s. */
const SLOW_MS: Partial<Record<ServiceName, number>> = { model: 4_000, speechOut: 2_000, speechIn: 6_000 };
const SLOW_CALLS = 5;
/** While nothing changes, a service's row is written at most this often. */
const NOTE_EVERY_MS = 60_000;
/** A 429 that asks us to wait longer than this isn't worth trying again for. */
const LONG_WAIT_MS = 10_000;
/** While the model is away, somebody waiting for it may have it asked again this often, over all servers. */
const ASK_AGAIN_MS = 20_000;
/** A call that has just failed has answered the question already, so nobody is kept waiting for the same no once more. */
const JUST_NOW_MS = 3_000;
/** A call that has waited this long for its first word (1.1 s on average) may be the first to meet an outage. */
const STUCK_MS = 5_000;
/** While the model works, this server looks this often whether slides still wait to be read again (lib/ingest/redigest.ts). */
const LEFT_OVER_MS = 3600_000;

/* ---------- what an answer means ---------- */

/** What went wrong with a call. status undefined: no answer at all. */
export interface Trouble { status?: number; text?: string; retryAfterMs?: number | null }

/** The provider's own word for a no that stands until somebody pays or waits long, where the status alone doesn't say it. */
const USED_UP = /quota|billing|credit|payment|insufficient|usage limit|monthly|spend/i;

/** What this says about the service. null: nothing, it was about this one request (too long, not allowed, badly formed). */
export function meaning({ status, text = "", retryAfterMs }: Trouble): { state: Away; stands: boolean } | null {
  if (status === undefined || status === 0 || status === 408) return { state: "unreachable", stands: false };
  if (status === 401 || status === 402 || status === 403 || status === 404 || status === 412) return { state: "refused", stands: true };
  if (status === 429) return { state: "limited", stands: USED_UP.test(text) || (retryAfterMs ?? 0) > LONG_WAIT_MS };
  // 501: it doesn't do what this one call asked for.
  if (status >= 500 && status !== 501) return { state: "unreachable", stands: false };
  return null;
}

/** Whether asking the same again a moment later can help. Not when the no stands, and not while we know it's away. */
export function worthRetrying(name: ServiceName, trouble: Trouble): boolean {
  const what = meaning(trouble);
  return !!what && !what.stands && !isAway(known(name));
}

/**
 * A call that failed because of the service, not the request. Its message begins with the service and the state, because a
 * Workflow step hands on nothing but an error's message (awayFrom reads it back). fatal: Workflow doesn't try such a step again.
 */
export class ServiceError extends Error {
  readonly fatal: boolean;
  constructor(readonly service: ServiceName, readonly state: Away, readonly status: number | undefined, text: string, stands: boolean, cause?: unknown) {
    super(`${service} ${state}: ${scrubbed(text)}`, { cause });
    this.name = "ServiceError";
    this.fatal = stands;
  }
}
/** Which service was away, read from an error or from what is left of its message. */
export function awayFrom(e: unknown): { service: ServiceName; state: Away } | null {
  if (e instanceof ServiceError) return { service: e.service, state: e.state };
  const m = /\b(model|speechIn|speechOut|pictures|search) (refused|limited|unreachable):/.exec(typeof e === "string" ? e : String((e as Error)?.message ?? ""));
  return m ? { service: m[1] as ServiceName, state: m[2] as Away } : null;
}

/** A provider's words without anything that could be a key: long runs of letters and digits, and our own keys. One line. */
export function scrubbed(text: string): string {
  let out = text.replace(/\s+/g, " ");
  for (const [name, value] of Object.entries(process.env)) if (value && value.length >= 8 && /KEY|SECRET|TOKEN|PASSWORD/.test(name)) out = out.replaceAll(value, "…");
  return out.replace(/[A-Za-z0-9_*-]{20,}/g, "…").trim().slice(0, 200);
}

/* ---------- what this server knows ---------- */

export interface ServiceHealth { state: ServiceState; since: number; lastWorked: number | null; lastFailed: number | null; status: number | null }

/** failures: in a row, the first at firstFailure and the last, of this kind, at lastFailure. open: when each call was made that hasn't begun to be answered. */
interface Mine { open: Set<{ at: number }>; state: ServiceState | null; since: number; noted: number; failures: number; firstFailure: number; lastFailure: number; kind: Away | null; took: number[] }
const fresh = (): Mine => ({ open: new Set(), state: null, since: 0, noted: 0, failures: 0, firstFailure: 0, lastFailure: 0, kind: null, took: [] });
// One for every route bundle and hot reload.
const g = globalThis as unknown as { __lumenServices?: Partial<Record<ServiceName, Mine>>; __lumenLeftOver?: number };
const mine = (name: ServiceName): Mine => ((g.__lumenServices ??= {})[name] ??= fresh());
// What an earlier version of this file left there may lack something this one keeps.
for (const m of Object.values(g.__lumenServices ?? {})) Object.assign(m, { ...fresh(), ...m });
/** Its state as far as this server knows, without asking the database. null: it hasn't heard yet. */
export const known = (name: ServiceName): ServiceState | null => mine(name).state;
/** For tests. */
export const forgetServices = () => { g.__lumenServices = {}; };

/** On Vercel a server may stop once its answer is over: this keeps it until `work` is done. */
const inBackground = (work: Promise<unknown>) => waitUntil(work.catch((e: unknown) => console.error("[service] what comes after a call failed:", e instanceof Error ? e.message : e)));

/** A call is being made. Returns what says that it began to be answered, or is over. */
export function asking(name: ServiceName): () => void {
  const m = mine(name), call = { at: Date.now() };
  m.open.add(call);
  return () => void m.open.delete(call);
}

/** A call came through. began: when it was made (ms), took: how long until it began to answer. Never waits and never throws. */
export function worked(name: ServiceName, began: number, took?: number): void {
  const m = mine(name);
  // It was made before the service went away, so it says nothing about now.
  if (isAway(m.state) && began < m.since) return;
  m.failures = 0;
  const slowAt = SLOW_MS[name];
  if (took !== undefined && slowAt) m.took = [...m.took, took].slice(-SLOW_CALLS);
  const average = m.took.length === SLOW_CALLS ? m.took.reduce((a, b) => a + b, 0) / SLOW_CALLS : null;
  let state: ServiceState = "working";
  if (slowAt && average !== null && average > slowAt) state = "slow";
  else if (m.state === "slow" && (average === null || average > slowAt! / 2)) state = "slow";
  const now = Date.now();
  if (state === m.state && now - m.noted < NOTE_EVERY_MS) return;
  inBackground(settle(name, state, { began, now }));
}

/**
 * A call didn't come through. Says what is known then: the error to throw when it was the service's fault, or null when it
 * was about this one request. A change of state is written before this resolves, so whoever asks next already hears it.
 * sure: this call was made to find out, so one failure is enough.
 */
export async function failed(name: ServiceName, trouble: Trouble, { cause, sure = false }: { cause?: unknown; sure?: boolean } = {}): Promise<ServiceError | null> {
  const what = meaning(trouble);
  if (!what) return null;
  const m = mine(name), now = Date.now();
  // A provider in trouble says 429 and 503 by turns. Once it's away, that is one outage and one message to the owner, and what
  // it's called changes only when the other kind goes on.
  const already = isAway(m.state);
  if (!m.failures || (already && what.state !== m.kind)) [m.failures, m.firstFailure] = [0, now];
  m.failures++;
  [m.lastFailure, m.kind] = [now, what.state];
  const text = `${trouble.status || "no answer"} ${trouble.text ?? ""}`.trim();
  const settled = what.stands || what.state === m.state || (sure && !already) || (m.failures >= IN_A_ROW && now - m.firstFailure >= OVER_MS);
  if (settled && (what.state !== m.state || now - m.noted >= NOTE_EVERY_MS)) {
    await settle(name, what.state, { now, status: trouble.status, text }).catch((e: unknown) => console.error("[service] keeping the state failed:", e instanceof Error ? e.message : e));
  }
  return new ServiceError(name, what.state, trouble.status, text, what.stands, cause);
}

/** Writes the state, and tells the owner if this is what changed it. */
async function settle(name: ServiceName, state: ServiceState, { began, now, status, text = "" }: { began?: number; now: number; status?: number; text?: string }) {
  const m = mine(name);
  const before = { ...m };
  // Said here first: more calls may end while this is being written.
  Object.assign(m, { state, noted: now, since: state === m.state ? m.since : now });
  const away = isAway(state);
  let was: ServiceHealth | null | undefined, lastWorked: number | null = null;
  try {
    was = await locked(`service:${name}`, async (tx) => {
      const [row] = await tx.select().from(services).where(eq(services.name, name));
      // Another server knows of an outage that began after this call did.
      if (row && !away && isAway(row.state) && began !== undefined && began < row.since) {
        Object.assign(m, { state: row.state, since: row.since });
        return undefined;
      }
      // From before this was counted here, every model call is in `calls`.
      const lastCall = name === "model" && away && !row?.lastWorked ? (await tx.select({ at: max(calls.createdAt) }).from(calls).where(eq(calls.status, "ok")))[0]?.at ?? null : null;
      const next = {
        state, since: row?.state === state ? row.since : now,
        lastWorked: away ? row?.lastWorked ?? lastCall : now, lastFailed: away ? now : row?.lastFailed ?? null, status: away ? status ?? null : null,
      };
      await tx.insert(services).values({ name, ...next }).onConflictDoUpdate({ target: services.name, set: next });
      m.since = next.since;
      lastWorked = next.lastWorked;
      return row ?? null;
    });
  } catch (e) {
    // Without the database this server still knows, and says so once.
    if (before.state !== state) announce(name, before.state, state, { now, lastWorked: null, text });
    throw e;
  }
  if (was === undefined) return;
  // Slides that were read in while it was away get a proper digest now. Also the first time: nobody knows what was before.
  // And now and then after that, for what a run had to leave: an import was still going on, or the server stopped.
  if (name === "model" && !away) {
    const back = !was || isAway(was.state);
    if (back || now - (g.__lumenLeftOver ?? 0) >= LEFT_OVER_MS) {
      g.__lumenLeftOver = now;
      inBackground(import("./ingest/redigest").then((r) => (back ? r.digestAgain() : r.digestLeftOver())));
    }
  }
  // The first time it's seen working is no news.
  if (was ? was.state !== state : away) announce(name, was?.state ?? null, state, { now, lastWorked, text });
}

/* ---------- telling the owner ---------- */

const CALLED: Record<ServiceName, string> = { model: "the model", speechIn: "listening", speechOut: "his voice", pictures: "making pictures", search: "web search" };
const at = (ms: number) => `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;

function announce(service: ServiceName, from: ServiceState | null, to: ServiceState, { now, lastWorked, text }: { now: number; lastWorked: number | null; text: string }) {
  const where = process.env.VERCEL_ENV ?? "local";
  const said = `${CALLED[service]} is ${to}${text ? ` (${scrubbed(text)})` : ""}${isAway(to) && lastWorked ? `, last worked ${at(lastWorked)}` : ""}${to === "refused" ? ". Only you can put this right: the plan, the credits or the key" : ""}`;
  const line = `[service] ${service}: ${from ?? "new"} -> ${to}. ${said[0].toUpperCase()}${said.slice(1)}.`;
  if (isAway(to)) console.error(line);
  else console.log(line);
  const hook = process.env.SERVICE_WEBHOOK_URL?.trim();
  if (!hook) return;
  const message = `Lumen (${where}): ${said}.`;
  // Slack reads `text`, Discord `content`; anything else can read the fields.
  const body = JSON.stringify({ text: message, content: message, service, from, to, where, at: new Date(now).toISOString() });
  const call = () => fetch(hook, { method: "POST", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(5_000) })
    .then((res) => { if (!res.ok) throw new Error(`it answered ${res.status}`); });
  // Never the address itself: it is a secret of its own, and an error of fetch may quote it.
  waitUntil(call().catch(call).catch((e: unknown) => console.error(`[service] the webhook wasn't reached: ${/^it answered \d+$/.test((e as Error)?.message) ? (e as Error).message : (e as Error)?.name ?? "no answer"}`)));
}

/* ---------- asking ---------- */

/** Every service as the servers have it. One that was never called isn't in it. */
export async function readServices(): Promise<Partial<Record<ServiceName, ServiceHealth>>> {
  const rows = await db.select().from(services);
  for (const { name, state, since } of rows) {
    // What another server found out. This one's own newer word stands: its row is on its way.
    const m = mine(name);
    if (since >= m.since) Object.assign(m, { state, since });
  }
  return Object.fromEntries(rows.map(({ name, ...health }) => [name, health]));
}

/**
 * Whether the model can be used right now: null when it can, else why not. If it was away, its last call here failed or one
 * has waited long for its first word, it is asked first, with one token and at most every ASK_AGAIN_MS over all servers, so nobody is told of an outage that is over.
 */
export async function modelAway(): Promise<Away | null> {
  const m = mine("model");
  if (isAway(m.state) && Date.now() - m.lastFailure < JUST_NOW_MS) return m.state;
  const row = (await readServices()).model;
  const isStuck = [...m.open].some((call) => Date.now() - call.at > STUCK_MS);
  if (!isAway(row?.state) && !m.failures && !isStuck) return null;
  if (await takeLease("service:model:ask", ASK_AGAIN_MS, crypto.randomUUID())) {
    const { callModel } = await import("./fireworks");
    try {
      await callModel({ role: "warmup", system: "You are a check.", user: "ROLE: warmup", affinityKey: "service:check", check: true });
      return null;
    } catch (e) {
      return awayFrom(e)?.state ?? null;
    }
  }
  if (isAway(row?.state)) return row.state;
  if (isAway(m.state)) return m.state;
  // Somebody has asked it within these seconds, and a call failed here within them too: what was found out may be from before that.
  return m.failures && Date.now() - m.lastFailure < ASK_AGAIN_MS ? m.kind : null;
}
