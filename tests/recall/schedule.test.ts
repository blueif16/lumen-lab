import { describe, expect, it } from "vitest";
import { choose, DAY_MS, dayOf, gapAfter, isDue, standingOf, todays, WISHED } from "../../lib/recall/schedule";
import type { Asking } from "../../lib/recall/types";

const NOW = 100 * DAY_MS;
const ask = (day: number, right: boolean, over: Partial<Asking> = {}): Asking => ({ at: day * DAY_MS, picked: null, right, tries: 1, solved: right, helped: false, from: {}, ...over });
const again = { again: true };

describe("when it comes back", () => {
  it.each<[string, Asking[], number | null, number]>([
    ["a miss: the next day", [ask(0, false)], null, 1],
    ["right in the lesson: in three days", [ask(0, true)], null, 3],
    ["right and alone on a later day: further apart", [ask(0, true), ask(3, true, again)], 3, 7],
    ["and further", [ask(0, true), ask(3, true, again), ask(10, true, again)], 7, 21],
    ["at most sixty days", [ask(0, true), ask(80, true, again)], 60, 60],
    ["a miss on a later day: the next day again", [ask(0, true), ask(3, true, again), ask(10, false, again)], 7, 1],
    ["with help it doesn't widen", [ask(0, true), ask(3, true, { ...again, helped: true })], 3, 3],
    ["nor does asking twice in one hour", [ask(3, true), ask(3.04, true, again)], 3, 3],
    ["nor a lesson they take again", [ask(0, true), ask(5, true)], 3, 3],
  ])("%s", (_, askings, gap, days) => expect(gapAfter(askings, gap)).toBe(days));
});

describe("what it says about them", () => {
  it.each<[string, Asking[], string]>([
    ["right in the lesson isn't proof yet", [ask(0, true)], "new"],
    ["right alone on a later day is", [ask(0, false), ask(1, true, again)], "solid"],
    ["a miss since then takes it back", [ask(0, true), ask(3, true, again), ask(10, false, again)], "shaky"],
    ["right with help isn't knowing it", [ask(0, true, { helped: true })], "shaky"],
  ])("%s", (_, askings, want) => expect(standingOf({ askings, dueAt: 0 })).toBe(want));
  it("takes their word for it", () => expect(standingOf({ askings: [ask(0, false)], dueAt: null })).toBe("known"));
});

describe("their day", () => {
  const morning = dayOf(NOW, NOW + 9 * 3_600_000);
  it("brings back at breakfast what was missed the evening before", () => {
    expect(isDue({ dueAt: NOW - 3_600_000 + DAY_MS, lastAt: NOW - 3_600_000, offeredAt: null }, morning)).toBe(true);
  });
  it("never the same day, never twice a day, and never what they know", () => {
    expect(isDue({ dueAt: NOW, lastAt: NOW + 1, offeredAt: null }, morning)).toBe(false);
    expect(isDue({ dueAt: NOW, lastAt: NOW - DAY_MS, offeredAt: NOW + 5 }, morning)).toBe(false);
    expect(isDue({ dueAt: null, lastAt: 0, offeredAt: null }, morning)).toBe(false);
  });
  it("leaves out a midnight that can't be today's", () => expect(dayOf(NOW - 5 * DAY_MS, NOW).from).toBe(NOW - DAY_MS + 1));
});

describe("which ones", () => {
  const row = (id: string, slideId: string, askings: Asking[], dueAt = 1) => ({ id, slideId, askings, dueAt, lastAt: askings.at(-1)!.at });
  it("takes what they missed first, one for each slide, and starts with the one they'll most likely know", () => {
    const rows = [row("known", "a", [ask(0, true)]), row("missed", "b", [ask(0, false)]), row("sure", "c", [ask(0, false, { sure: true })]), row("same slide", "c", [ask(0, false)])];
    expect(choose(rows).map((r) => r.id)).toEqual(["known", "missed", "sure"]);
    expect(choose(rows, 2).map((r) => r.id)).toEqual(["missed", "sure"]);
    expect(choose(rows, 2, "c").map((r) => r.id)).toEqual(["known", "missed"]);
  });
  it("puts what they asked for first, once a day for the rest, and never more than three", () => {
    const day = dayOf(NOW, NOW + 9 * 3_600_000);
    const all = [
      ...[1, 2, 3, 4].map((i) => ({ ...row(`due ${i}`, `s${i}`, [ask(90, false)]), dueAt: 91 * DAY_MS, offeredAt: null as number | null })),
      { ...row("wished", "s1", [ask(100, true)]), dueAt: WISHED, offeredAt: null },
    ];
    const names = (rows: typeof all) => todays(rows, day).map((r) => r.id);
    expect(names(all)).toEqual(["wished", "due 1"]);
    expect(names(all.map((r, i) => (i === 3 ? { ...r, offeredAt: NOW - DAY_MS } : r)))).toHaveLength(3);
    expect(names(all.map((r, i) => (i === 3 ? { ...r, offeredAt: NOW + 1 } : r)))).toEqual(["wished"]);
  });
});
