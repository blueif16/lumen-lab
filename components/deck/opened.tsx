"use client";
// A lesson that was opened on purpose at one place: "Study unit 2" (app/learn/[sessionId]/unit.ts says where that is). The
// place is written where the deck looks for it before the deck does, and the toolbar presses "next" once if the lesson
// there hasn't begun: whoever pressed "Study unit 2" has already said that they want it.
import { createContext, use, useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { readPlay } from "@/lib/client/speech";
import { dayOf, isDue } from "@/lib/recall/schedule";

/** A question from an earlier day that could be asked on the slide that opens (lib/recall/schedule.ts says when it's due). */
export interface Waiting { dueAt: number | null; lastAt: number; offeredAt: number | null }

export interface UnitOpened {
  /** Where the lesson opens. */
  nodeId: string;
  /** Nobody has been on this slide, and he teaches: the lesson begins there, instead of offering to go on. */
  begins: boolean;
  /** Nothing has happened in this session yet, and it opens on its very first slide. That begins without any help. */
  untouched: boolean;
  /** Whether one of these is due depends on when the student's day began, which only their browser knows. */
  waiting: Waiting[];
}

/** Where the deck keeps the student's place in this browser (lib/client/session-store.ts, positionKey). */
const positionKey = (sessionId: string) => `learnease:position:${sessionId}`;

/** Questions from an earlier day come before anything new, so then the lesson waits for them (lib/recall/stream.ts). */
export function bringsBack(waiting: UnitOpened["waiting"], midnight: number, now: number): boolean {
  const day = dayOf(midnight, now);
  return !waiting.some((w) => w.offeredAt !== null && w.offeredAt >= day.from) && waiting.some((w) => isDue(w, day));
}

/** Puts the student at the place in this browser. True: the lesson there is to begin as soon as the deck is there. */
export function takePlace(sessionId: string, at: UnitOpened, now = Date.now()): boolean {
  try {
    // A new session begins on its first slide by itself, as long as nobody has been anywhere in it.
    if (at.untouched && localStorage.getItem(positionKey(sessionId)) === null) return false;
    localStorage.setItem(positionKey(sessionId), at.nodeId);
  } catch {
    return false; // private mode: the deck opens at the furthest slide they've begun
  }
  if (!at.begins || bringsBack(at.waiting, new Date(now).setHours(0, 0, 0, 0), now)) return false;
  // In Play he talks. A page may do that when they have just pressed something, not when it was opened by its address.
  return !readPlay(sessionId).play || !!navigator.userActivation?.hasBeenActive;
}

const Begins = createContext<() => boolean>(() => false);

/** Around the deck. `at` null: it opens as it always does, where they were last. */
export function Opened({ sessionId, at, children }: { sessionId: string; at: UnitOpened | null; children: ReactNode }) {
  const begins = useRef(false), placed = useRef(false);
  // Before the deck reads the place, which it does in an effect. Once: after that it's the student who moves.
  useLayoutEffect(() => {
    if (placed.current) return;
    placed.current = true;
    begins.current = !!at && takePlace(sessionId, at);
  }, [sessionId, at]);
  // Loading the page again keeps them where they are by then, so the unit doesn't stay in the address.
  useEffect(() => { if (location.search) history.replaceState(null, "", location.pathname); }, []);
  const take = useCallback(() => { const yes = begins.current; begins.current = false; return yes; }, []);
  return <Begins value={take}>{children}</Begins>;
}

/** Calls `begin` once, when the deck is there and the lesson at this place hasn't begun. */
export function useBegin(begin: () => void) {
  const take = use(Begins);
  useEffect(() => { if (take()) begin(); }, [take, begin]);
}
