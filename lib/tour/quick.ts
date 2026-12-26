// The short tour: the buttons, shown on the slide they're on, in their own lesson. Nothing is written or made for it: its lines are
// ours (lib/copy.ts, `tour.quick`), and the one thing it takes from the slide is a thing to drop him on. docs/design/tour.md, "The short one".
import type { Target } from "../types";
import { startTour } from "./steps";
import { tourStore } from "./store";

/** Begins it in this session. He has to be talking: its first task is to stop him. */
export function showButtons(sessionId: string, courseId: string) {
  tourStore.answered("yes");
  tourStore.set(startTour(sessionId, courseId, Date.now(), "quick"));
}

type Thing = Pick<Target, "kind" | "text">;
/** What people drop him on: a part of a drawing whose name is written there to be read, then any other part, a box, and the title when there's nothing else. */
const KINDS: ((t: Thing, all: Thing[]) => boolean)[] = [
  (t) => t.kind === "label",
  (t, all) => (t.kind === "text" || t.kind === "box") && all.some((f) => f.kind === "figure" && f.text.trim() === t.text.trim()),
  (t) => t.kind === "figure",
  (t) => t.kind === "box",
  (t) => t.kind === "title",
];
/** A longer name doesn't fit the card. */
const LONGEST_NAME = 32;

/**
 * Something on this slide to drop him on, with a name short enough to say: the first of its kind in reading order. `isInSight`: a phone
 * shows only a part of the slide, and his words may lie over another, so the spot he would land on has to be free. `now`: what the card names already, which stays while it's in
 * sight. null: there's nothing like that (a still picture).
 */
export function thingToTry<T extends Thing>(targets: T[] | undefined, isInSight: (t: T) => boolean = () => true, now: T | null = null): T | null {
  const named = (targets ?? []).filter((t) => t.text.trim().length > 1 && t.text.trim().length <= LONGEST_NAME && isInSight(t));
  if (now && named.includes(now)) return now;
  for (const isOne of KINDS) {
    const found = named.find((t) => isOne(t, targets ?? []));
    if (found) return found;
  }
  return null;
}
