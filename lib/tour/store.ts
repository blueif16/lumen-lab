// The tour as the pages share it: kept on this computer, so it goes on across a reload and from the deck to the home page.
import { useSyncExternalStore } from "react";
import type { Snap } from "./snapshot";
import { advance, parseTour, type TourInput, type TourState } from "./steps";

const KEY = "learnease.tour";
/** The invitation on the home page was answered, either way. */
const ASKED_KEY = "learnease.tour.asked";

const listeners = new Set<() => void>();
let cached: { raw: string | null; tour: TourState | null } = { raw: null, tour: null };

function read(): TourState | null {
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); } catch { /* private mode: no tour across pages */ }
  if (raw !== cached.raw) cached = { raw, tour: parseTour(raw) };
  return cached.tour;
}

function write(tour: TourState | null) {
  const raw = tour ? JSON.stringify(tour) : null;
  try {
    if (raw) localStorage.setItem(KEY, raw);
    else localStorage.removeItem(KEY);
  } catch { /* private mode */ }
  cached = { raw, tour };
  for (const f of listeners) f();
}

function subscribe(f: () => void) {
  listeners.add(f);
  // Another tab moved it on.
  const onStorage = (e: StorageEvent) => { if (e.key === KEY || e.key === ASKED_KEY) f(); };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(f);
    window.removeEventListener("storage", onStorage);
  };
}

export const tourStore = {
  get: read,
  set: write,
  subscribe,
  /** Applies what happened, and keeps the result. */
  apply(input: TourInput, snap?: Snap, now = Date.now()) {
    const t = read();
    if (!t) return null;
    const next = advance(t, input, now, snap);
    if (next !== t) write(next);
    return next;
  },
  wasAsked(): boolean {
    try { return localStorage.getItem(ASKED_KEY) !== null; } catch { return true; }
  },
  answered(answer: "yes" | "no") {
    try { localStorage.setItem(ASKED_KEY, answer); } catch { /* private mode: it asks again next time */ }
    for (const f of listeners) f();
  },
};

/** The tour, in a component. null on the server and when there is none. */
export function useTour(): TourState | null {
  return useSyncExternalStore(subscribe, read, () => null);
}
