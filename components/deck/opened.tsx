"use client";
// A lesson that was opened on purpose at one place: "Study unit 2", or a slide (app/learn/[sessionId]/unit.ts says where that is). The
// deck asks here where it opens, and whether the lesson begins there: whoever pressed "Study unit 2" has already said that
// they want it (docs/design/return.md, "A unit is opened").
import { createContext, use, useCallback, useEffect, type ReactNode } from "react";
import type { StartHere } from "@/lib/client/session-store";
import { dayOf, dueToday } from "@/lib/recall/schedule";

/** A question from an earlier day that could be asked on the slide that opens (lib/recall/schedule.ts says when it's due). */
export interface Waiting { dueAt: number | null; lastAt: number; offeredAt: number | null }

export interface UnitOpened {
  /** Where the lesson opens. */
  nodeId: string;
  /** Nobody has been on this slide, and he teaches: the lesson begins there, instead of offering to go on. */
  begins: boolean;
  /** Nothing has happened in this session yet, and it opens on its very first slide. That begins as every new session does. */
  untouched: boolean;
  /** Whether one of these is due depends on when the student's day began, which only their browser knows. */
  waiting: Waiting[];
}

/** Questions from an earlier day come before anything new, so then the lesson waits for them (lib/recall/stream.ts). */
export function bringsBack(waiting: UnitOpened["waiting"], midnight: number, now: number): boolean {
  return dueToday(waiting, dayOf(midnight, now)).length > 0;
}

export const startOf = (at: UnitOpened, now = Date.now()): StartHere => ({
  nodeId: at.nodeId,
  begins: !at.begins ? null : {
    // A page may talk when they have just pressed something, and not when it was opened by its address.
    pressed: !at.untouched && !!navigator.userActivation?.hasBeenActive,
    due: bringsBack(at.waiting, new Date(now).setHours(0, 0, 0, 0), now),
  },
});

const StartsAt = createContext<(() => StartHere) | null>(null);
/** For the deck's store. null: it opens as it always does, where they were last. */
export const useStartsAt = () => use(StartsAt);

/** Around the deck. */
export function Opened({ at, children }: { at: UnitOpened | null; children: ReactNode }) {
  // Loading the page again keeps them where they are by then, so the unit or the slide doesn't stay in the address.
  useEffect(() => { if (location.search) history.replaceState(null, "", location.pathname); }, []);
  const start = useCallback(() => startOf(at!), [at]);
  return <StartsAt value={at && start}>{children}</StartsAt>;
}
