// When a page looks again whether something has changed that it waits for. Pure but for the clock and the page it is given.
import type { News } from "./next";

/** The first look, and how far apart they get. */
const SOON_MS = 4_000, SELDOM_MS = 20_000;
/** What a timer can hold. */
const TIMER_MAX = 2 ** 31 - 1;
/** The longer nothing has changed, the less often it looks: after a tenth of the time it has waited already. */
const nextAfter = (waited: number) => Math.min(SELDOM_MS, Math.max(SOON_MS, waited / 10));

/** `busy`: it may change at any moment. `at`: it changes then. */
export interface WaitsFor { busy: boolean; at: number | null }

/** The cards that change by themselves, of all those on a page by their course's id: what each says now, and when they may change. */
export function waitingIn(cards: Record<string, Pick<News, "line" | "busy" | "opensAt">>): WaitsFor & { lines: Record<string, string> } {
  const waiting = Object.entries(cards).filter(([, c]) => c.busy || c.opensAt !== null);
  const hours = waiting.flatMap(([, c]) => c.opensAt ?? []);
  return { lines: Object.fromEntries(waiting.map(([id, c]) => [id, c.line])), busy: waiting.some(([, c]) => c.busy), at: hours.length ? Math.min(...hours) : null };
}

/** How long until the next look. `since`: when it began to wait. */
export function untilLook({ busy, at }: WaitsFor, since: number, now: number): number {
  const soon = busy ? nextAfter(now - since) : Infinity;
  // Our clock and the server's may differ, so it goes on looking after that hour.
  const then = at === null ? Infinity : now < at ? at - now : nextAfter(now - at);
  return Math.min(soon, then, TIMER_MAX);
}

type Page = Pick<Document, "hidden" | "addEventListener" | "removeEventListener">;

/** Looks again and again, one look after the other. Not while nobody has the page in front of them: then it looks when they come back. Returns how to stop. */
export function keepUp(look: () => Promise<unknown>, what: WaitsFor, page: Page = document): () => void {
  const since = Date.now();
  let timer: ReturnType<typeof setTimeout>, over = false, looking = false, missed = false, lookedAt = since;
  const wait = () => { clearTimeout(timer); timer = setTimeout(go, untilLook(what, since, Date.now())); };
  const go = async () => {
    if (looking || over) return;
    missed = page.hidden;
    if (missed) return;
    looking = true;
    await look().catch(() => {});
    looking = false;
    lookedAt = Date.now();
    if (!over) wait();
  };
  const back = () => { if (!page.hidden && (missed || Date.now() - lookedAt >= SOON_MS)) void go(); };
  page.addEventListener("visibilitychange", back);
  wait();
  return () => { over = true; clearTimeout(timer); page.removeEventListener("visibilitychange", back); };
}
