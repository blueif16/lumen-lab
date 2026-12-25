// Whether he can think at all right now, for the page. Nothing asks while all is well: only after something has failed does
// the page ask GET /api/health, once for everything that failed together, and from then on every AGAIN_MS until it works.
// What is said about it is in copy.away. The state itself is kept by lib/service.ts on the server.
import { copy } from "../copy";

/** offline: not even our own server answers, or it answers with an error of its own. */
export type Away = "refused" | "limited" | "unreachable" | "offline";
const STATES: string[] = ["refused", "limited", "unreachable"] satisfies Away[];

/** That he's away, heard this short a time ago, still counts: a slide's lesson and a question often fail together. */
const FRESH_MS = 2_000;
/** The server may ask the model first, which takes it 5 s at most (lib/fireworks.ts). */
const LIMIT_MS = 8_000;
const AGAIN_MS = 20_000;

let away: Away | null = null;
let askedAt = -Infinity;
let asking: Promise<Away | null> | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
/** before: what the look before this one had found. */
type Listener = (away: Away | null, before: Away | null) => void;
const listeners = new Set<Listener>();

/** What the last look found. null: he can think, as far as anybody knows. */
export const awayNow = () => away;

async function ask(): Promise<Away | null> {
  try {
    const res = await fetch("/api/health?for=page", { cache: "no-store", signal: AbortSignal.timeout(LIMIT_MS) });
    const body = (await res.json()) as { services?: { model?: { state?: string } } } | null;
    if (!res.ok) return "offline";
    const state = body?.services?.model?.state;
    return state && STATES.includes(state) ? (state as Away) : null;
  } catch {
    // No answer, or not one of ours: a gateway's error page, a network's sign-in page. That is no word that he can think again.
    return "offline";
  }
}

/**
 * Looks whether he can think. Never throws. That he can't is still true a moment later. That he could says nothing about what
 * has failed since, so then it's asked once more, also when a look was under way already.
 */
export async function look(): Promise<Away | null> {
  if (away && performance.now() - askedAt < FRESH_MS) return away;
  if (asking) {
    const before = await asking;
    if (before) return before;
  }
  return (asking ??= ask().then((now) => { asking = null; found(now); return now; }));
}
function found(now: Away | null) {
  askedAt = performance.now();
  const before = away;
  away = now;
  if (now !== before) for (const l of listeners) l(now, before);
  keepLooking();
}
/** The server said with a failure that the model is away. That's as good as a look, and nobody waits for one. */
export const heardAway = (why: Away) => found(why);

function keepLooking() {
  clearTimeout(timer);
  if (!away || !listeners.size) return;
  // Nobody is looking at a hidden page, so it asks when it's opened again.
  timer = setTimeout(() => (typeof document !== "undefined" && document.hidden ? keepLooking() : void look()), AGAIN_MS);
}
const lookNow = () => { if (away && !(typeof document !== "undefined" && document.hidden)) void look(); };

/** Hears of every change, and keeps looking while he is away. Returns how to stop. */
export function onAway(listener: Listener): () => void {
  listeners.add(listener);
  if (listeners.size === 1 && typeof window !== "undefined") {
    window.addEventListener("online", lookNow);
    document.addEventListener("visibilitychange", lookNow);
  }
  keepLooking();
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    clearTimeout(timer);
    if (typeof window === "undefined") return;
    window.removeEventListener("online", lookNow);
    document.removeEventListener("visibilitychange", lookNow);
  };
}
/** Calls `then` when he can think again, once. Does nothing while he can. Returns how to give up on it. */
export function onceBack(then: () => void): () => void {
  if (!away) return () => {};
  const stop = onAway((now) => { if (!now) { stop(); then(); } });
  return stop;
}
/** For tests. */
export function forgetAway() {
  clearTimeout(timer);
  away = null;
  askedAt = -Infinity;
  asking = null;
}

/* ---------- his words ---------- */

/** Slides whose lesson the server wouldn't write now, with its words for why (lib/budget.ts). Told once each. */
const notNow = new Map<string, string>();
export const noteNotNow = (nodeId: string, words: string) => void notNow.set(nodeId, words);
export function takeNotNow(nodeId: string): string | undefined {
  const words = notNow.get(nodeId);
  notNow.delete(nodeId);
  return words;
}

/** In place of a slide's lesson. again: he has said it on another slide already, so this time it's short. told: he has explained something here before, which they can go back to. */
export const lessonWords = (why: Away | null, { again = false, told = false } = {}): string =>
  !why ? copy.away.lessonOnce : again ? copy.away.lessonAgain : why === "offline" ? copy.away.lessonOffline : told ? copy.away.lessonTold : copy.away.lesson;
/** Is this the long line, the first time he says that he can't think? */
export const isLongLesson = (say: string | undefined): boolean => say !== undefined && [copy.away.lesson, copy.away.lessonTold, copy.away.lessonOffline].some((x) => x === say);
export const questionWords = (why: Away): string => (why === "offline" ? copy.away.questionOffline : copy.away.question);
/** About something else they pressed, which isn't kept: a slide once more, an answer made into a slide. */
export const pressWords = (why: Away): string => (why === "offline" ? copy.away.pressOffline : copy.away.press);
/** What he says on a board in place of an answer. failed: it went wrong. Otherwise it's how things stand, said like anything else he says. */
export interface Notice { text: string; failed: boolean }
/** About a turn that came to nothing: that he can't think at all, or else the server's line. */
export async function boardNotice(otherwise: string): Promise<Notice> {
  const why = await look();
  return !why ? { text: otherwise, failed: true } : { text: why === "offline" ? copy.away.boardOffline : copy.away.board, failed: false };
}
