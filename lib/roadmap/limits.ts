// How many course maps one person may start in a day: the user's rule that everyone can try them without unlimited use. What they
// and everything else may cost is counted in one place, lib/budget.ts.

export const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * New course maps one person may start in any 24 hours. Undecided by the user (docs/design/course-maps.md, "Open"):
 * 3 is our pick, set LEARNEASE_MAPS_PER_DAY to change it. A map that fails while it's being planned doesn't count.
 */
export function mapsPerDay(): number {
  const n = Number(process.env.LEARNEASE_MAPS_PER_DAY);
  return Number.isInteger(n) && n >= 0 ? n : 3;
}
