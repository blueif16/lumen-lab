// The timeline's reading of dates (lib/widgets/kinds/timeline.ts) and what its frame only computes (public/widget-frame/timeline.js):
// the scale and its tears, the calendar's ticks, names that never touch, bars in rows, and the judging.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { runInThisContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { checkWidget, offersOf } from "../../lib/widgets";
import type { TimelineData, TimelineEvent } from "../../lib/widgets/kinds/timeline";

type Piece = { t0: number; t1: number; x0: number; x1: number; torn: boolean; from?: number; to?: number };
type Step = { of: string; n: number; size: number };
interface Pure {
  makeScale(times: number[], covers: number[][], length: number, o?: { tear?: number; lead?: number; least?: number }): { k: number; pieces: Piece[]; at(t: number): number; time(x: number): number };
  goingOn(events: TimelineEvent[], at: (t: number) => number, u: number, near: number): TimelineEvent;
  calendarStep(k: number, room: number, exact: string | null): Step;
  calendarTicks(step: Step, t0: number, t1: number): { i: number; t: number; year?: number }[];
  flags(xs: number[], sizes: number[], length: number, o?: { gap?: number; least?: number; most?: number }): { p: number[]; tier: number[]; tiers: number; shift: number }[];
  rows(bars: { x0: number; x1: number; w: number }[], length: number, gap: number): { row: number; side: string; x: number }[];
  placeOf(line: TimelineEvent[], e: TimelineEvent): number;
  fits(line: TimelineEvent[], e: TimelineEvent, j: number): boolean;
  verdict(line: TimelineEvent[], e: TimelineEvent, j: number): { way: string; other: TimelineEvent; link: string | null; during: boolean } | null;
  timeWords(data: TimelineData): { when(e: TimelineEvent, brief?: boolean): string; length(a: number, b: number, x: string | null, y: string | null): string; lengthOf(e: TimelineEvent): string; whole(): { date: string; long: string }; reached(a: number, b: number, x: string | null): string };
  utc(y: number, m?: number, d?: number): number;
}
// Run as the frame runs them: classic scripts, pure.js first.
const FRAME = path.join(import.meta.dirname, "../../public/widget-frame");
const g = globalThis as unknown as { window?: unknown; widgetPure?: unknown; widgetKinds?: { timeline: { pure: Pure } } };
runInThisContext(readFileSync(path.join(FRAME, "pure.js"), "utf8"));
runInThisContext(`var window = globalThis; ${readFileSync(path.join(FRAME, "timeline.js"), "utf8")}`);
const T = g.widgetKinds!.timeline.pure;

const FIXTURES = path.join(import.meta.dirname, "fixtures");
const fixtures = readdirSync(FIXTURES).filter((f) => f.startsWith("timeline-"));
const read = (data: Record<string, unknown>) => checkWidget({ kind: "timeline", title: "T", data: { point: "What to notice.", ...data } });
const issuesOf = (data: Record<string, unknown>) => { const c = read(data); return c.ok ? [] : c.issues; };
const dataOf = (data: Record<string, unknown>) => {
  const c = read(data);
  if (!c.ok) throw new Error(c.issues.join("; "));
  return c.spec.data as unknown as TimelineData;
};
const ev = (at: unknown, more: Record<string, unknown> = {}) => ({ name: `Event ${at ?? ""}`, text: "It happened.", ...(at !== undefined && { at }), ...more });
const YEAR = 365.2425 * 864e5;

describe("the data", () => {
  it("can be checked again: what comes out goes in, and comes out the same", () => {
    expect(fixtures.length).toBeGreaterThan(4);
    for (const f of fixtures) {
      const once = checkWidget(JSON.parse(readFileSync(path.join(FIXTURES, f), "utf8")));
      expect(once.ok && checkWidget(once.spec), f).toEqual(once);
    }
  });

  it("reads years, months, days and times, before and after Christ, and puts them in order", () => {
    const d = dataOf({ events: [ev("1969-07-20 20:17"), ev(1817), ev("-44-03-15"), ev("44 BC"), ev("AD 79"), ev("1969-07")] });
    expect(d.events.map((e) => [e.at, e.exact])).toEqual([["-44", "year"], ["-44-03-15", "day"], ["79", "year"], ["1817", "year"], ["1969-07", "month"], ["1969-07-20 20:17", "minute"]]);
    // From 1 BC to AD 1 is one year: there is no year 0.
    const [bc, ad] = dataOf({ events: [ev("-1"), ev("1"), ev("2")] }).events;
    expect(Math.round((ad.t - bc.t) / YEAR)).toBe(1);
  });

  it("knows a time of day, and a night that ends the next morning", () => {
    const d = dataOf({ events: [ev("9:05"), ev("14:30"), ev("22:00", { to: "6:00" })] });
    expect(d.scale).toBe("clock");
    expect(d.events[2].end! - d.events[2].t).toBe(8 * 36e5);
  });

  it("counts back from now with ago, and stays in order without times", () => {
    const back = dataOf({ unit: "million years", ago: "{n} million years ago", events: [ev(66), ev(252), ev(201, { to: 145 })] });
    expect(back.events.map((e) => e.at)).toEqual([252, 201, 66]);
    const stages = dataOf({ events: [ev(undefined), ev(undefined), ev(undefined)] });
    expect(stages).toMatchObject({ scale: "stages", events: [{ t: 0 }, { t: 1 }, { t: 2 }] });
  });

  it("takes 0 and now as today where the numbers count back, and never mixes the two ways to count", () => {
    const era = { unit: "million years", ago: "{n} million years ago" };
    for (const to of [0, "0", "now"]) {
      const d = dataOf({ ...era, events: [ev(252, { to: 66 }), ev(66), ev(66, { to })] });
      expect(d.events[2]).toMatchObject({ to: "now", end: 0, ongoing: true });
      expect(dataOf(d as unknown as Record<string, unknown>)).toEqual(d);
    }
    expect(issuesOf({ unit: "hours", events: [ev(1, { to: "now" }), ev(2), ev(3)] }).join(" ")).toContain('"now" is only for dates');
    expect(issuesOf({ ...era, after: "after {n}", events: [ev(3), ev(2), ev(1)] }).join(" ")).toContain("not both");
    expect(issuesOf({ after: "after {n} hours", events: [ev(3), ev(2), ev(1)] }).join(" ")).toContain('only with "unit"');
  });

  it("gives every event an id of its own, also when the name has no Latin letters", () => {
    const d = dataOf({ events: [ev(1, { name: "Next step" }), ev(2, { name: "Next stop" }), ev(3, { name: "秦" })] });
    expect(d.events.map((e) => e.id)).toEqual(["next2", "next3", "e3"]);
    expect(d.lang).toBe("zh");
  });

  it("finds a cause by its name as well as its id", () => {
    const d = dataOf({ events: [ev(1, { id: "a", name: "Steam" }), ev(2, { from: "Steam" }), ev(3, { from: [{ id: "a", how: "it was cheap" }] })] });
    expect(d.events.map((e) => e.from)).toEqual([[], [{ id: "a", how: null }], [{ id: "a", how: "it was cheap" }]]);
  });

  it("runs on past midnight when times of day start again lower, and sorts them when they were only mixed up", () => {
    const names = (at: string[]) => dataOf({ events: at.map((t) => ev(t)) }).events.map((e) => e.at);
    expect(names(["23:40", "00:05", "02:20", "04:10"])).toEqual(["23:40", "00:05", "02:20", "04:10"]);
    expect(names(["10:00", "14:05", "13:00", "15:00"])).toEqual(["10:00", "13:00", "14:05", "15:00"]);
    const night = dataOf({ events: [ev("22:00", { to: "23:30" }), ev("23:40"), ev("00:05", { to: "02:20" })] });
    expect((night.events[2].end! - night.events[0].t) / 36e5).toBeCloseTo(4 + 1 / 3);
    // Checked again when it is opened from the notebook: the same night.
    expect(dataOf(night as unknown as Record<string, unknown>)).toEqual(night);
  });

  it("offers him every event, the walk and the practice, within what a frame can have", () => {
    const events = Array.from({ length: 16 }, (_, i) => ev(1900 + i, { id: `e${i}`, ...(i > 12 && { place: true }) }));
    const c = read({ events });
    const o = offersOf((c as { spec: Parameters<typeof offersOf>[0] }).spec);
    expect(o.settable).toEqual({ at: { type: "number", min: 0, max: 16 } });
    expect(o.actions).toEqual(["next", "back", "place", "again", ...events.map((_, i) => `e${i}`)]);
    expect(o.actions.length).toBeLessThanOrEqual(20);
  });

  it.each([
    ["one time missing", { events: [ev(1), ev(2), ev(undefined)] }, 'data.events.2.at: missing: give every event an "at", or none'],
    ["a date that isn't one", { events: [ev("spring"), ev(2), ev(3)] }, '"spring" can\'t be read as a date'],
    ["a span written as one date", { events: [ev("1914-18"), ev(2), ev(3)] }, 'there is no month 18; a span of time is "at" and "to"'],
    ["30 February", { events: [ev("1900-02-30"), ev(2), ev(3)] }, "that month has no day 30"],
    ["the year 0", { events: [ev(0), ev(2), ev(3)] }, "there is no year 0"],
    ["a date too long ago", { events: [ev(-66000000), ev(2), ev(3)] }, "too far away for a date"],
    ["an end before the start", { events: [ev(1900, { to: 1800 }), ev(2), ev(3)] }, "it ends before it starts"],
    ["a cause that comes later", { events: [ev(1, { id: "a", from: ["b"] }), ev(2, { id: "b" }), ev(3)] }, '"b" comes later than "a", so it can\'t have led to it'],
    ["a cause nobody knows", { events: [ev(1, { id: "a", from: ["x"] }), ev(2, { id: "b" }), ev(3, { id: "c" })] }, '"x" is no event here; there are: a, b, c'],
    ["nothing left on the line", { events: [ev(1), ev(2, { place: true }), ev(3, { place: true })] }, 'at least 2 events without "place"'],
    ["an id that is an action", { events: [ev(1, { id: "next" }), ev(2), ev(3)] }, '"next" is an action of the timeline'],
    ["clock times among dates", { events: [ev("12:00"), ev(2), ev(3)] }, "some times have a date and some don't"],
    ["ago without the number", { unit: "years", ago: "years ago", events: [ev(1), ev(2), ev(3)] }, "with {n} where the number goes"],
  ])("refuses %s, and says what to change", (_, data, words) => {
    expect(issuesOf(data).join(" ")).toContain(words);
  });
});

describe("the scale", () => {
  it("is true where nothing is squeezed", () => {
    const s = T.makeScale([1817, 1863, 1870, 1885, 1888], [], 700);
    expect(s.pieces).toHaveLength(1);
    expect(s.at(1863)).toBeCloseTo((700 * 46) / 71, 6);
  });
  it("tears a long empty stretch that would squeeze the rest, and keeps everything else to one scale", () => {
    const ts = [0, 100000, 100004, 100005, 100009, 200000];
    const s = T.makeScale(ts, [], 700);
    expect(s.pieces.filter((p) => p.torn)).toHaveLength(2);
    expect(s.at(200000)).toBeCloseTo(700, 6);
    expect((s.at(100004) - s.at(100000)) / (s.at(100005) - s.at(100004))).toBeCloseTo(4, 6);
    for (let i = 1; i < ts.length; i++) expect(s.at(ts[i])).toBeGreaterThan(s.at(ts[i - 1]));
  });
  it("knows the time under every point of it, also inside a tear, and between which events a tear lies", () => {
    const s = T.makeScale([0, 100000, 100004, 100005, 100009, 200000], [], 700);
    for (let x = -10; x <= 710; x += 7) expect(s.at(s.time(x))).toBeCloseTo(x, 6);
    // The whole way from one event to the next is written in it, not only the part that was cut out.
    expect(s.pieces.filter((p) => p.torn).map((p) => [p.from, p.to])).toEqual([[0, 100000], [100009, 200000]]);
  });
  it("never tears a stretch a period fills: how long it lasted is the point", () => {
    const s = T.makeScale([0, 50, 10000, 10010, 10020, 10030], [[50, 10000]], 700);
    expect(s.pieces.some((p) => p.torn)).toBe(false);
  });
  it("has room for a single moment", () => expect(T.makeScale([5, 5], [], 700).at(5)).toBe(0));
});

describe("ticks", () => {
  it("are round years as they are written, with no year 0", () => {
    const step = T.calendarStep(700 / (450 * YEAR), 60, "year");
    expect(step).toMatchObject({ of: "year", n: 50 });
    const years = T.calendarTicks({ of: "year", n: 100, size: 100 * YEAR }, T.utc(-220), T.utc(230)).map((t) => t.year);
    expect(years).toEqual([-200, -100, 1, 100, 200]);
  });
  it("are never finer than the dates", () => {
    expect(T.calendarStep(1000 / YEAR, 60, "year")).toMatchObject({ of: "year", n: 1 });
    expect(T.calendarStep(1000 / YEAR, 60, "day")).toMatchObject({ of: "month", n: 1 });
  });
});

describe("the marker in a hand", () => {
  const { events } = dataOf({ unit: "hours", events: [
    ev(0, { id: "g1", to: 11 }), ev(11, { id: "check" }), ev(11, { id: "s", to: 19 }), ev(12, { id: "repair", to: 14 }), ev(23, { id: "last" }),
  ] });
  const at = (u: number) => T.goingOn(events, (t) => t * 30, u, 12).id;
  it("opens what is going on there: a moment close by, the period that began last, else the nearest", () => {
    expect([40, 325, 335, 400, 500, 560, 600, 688].map(at)).toEqual(["g1", "check", "check", "repair", "s", "s", "s", "last"]);
  });
});

describe("names on poles", () => {
  /** Whether any flag touches another flag, or a pole that stands through its height. */
  const clash = (f: { p: number[]; tier: number[] }, sizes: number[], length: number) =>
    f.p.some((p, i) => p < -1e-6 || p + sizes[i] > length + 1e-6 || f.p.some((q, j) => j !== i && f.tier[j] >= f.tier[i] && q > p - 1e-6 && q < p + sizes[i]));
  it("never touch, however close the events are", () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let round = 0; round < 300; round++) {
      const n = 1 + Math.floor(rnd() * 16);
      const xs = Array.from({ length: n }, () => rnd() * (rnd() < 0.5 ? 700 : 60)).sort((a, b) => a - b);
      const sizes = xs.map(() => 40 + rnd() * 120);
      const all = T.flags(xs, sizes, 700);
      for (const f of all) {
        expect(clash(f, sizes, 700)).toBe(false);
        expect([...f.p].sort((a, b) => a - b)).toEqual(f.p);
      }
      if (sizes.reduce((s, w) => s + w + 10, 0) < 700) expect(all.length).toBeGreaterThan(0);
    }
  });
  it("stand right over their events when there is room", () => {
    const [f] = T.flags([0, 200, 400], [90, 90, 90], 700);
    expect(f).toMatchObject({ p: [0, 200, 400], tier: [0, 0, 0], shift: 0 });
  });
});

describe("bars", () => {
  it("put a name inside, beside or on a row of its own, never over another bar", () => {
    const bars = [{ x0: 0, x1: 300, w: 80 }, { x0: 300, x1: 320, w: 90 }, { x0: 320, x1: 600, w: 80 }, { x0: 600, x1: 640, w: 100 }];
    const at = T.rows(bars, 640, 8);
    expect(at.map((a) => a.side)).toEqual(["in", "right", "in", "left"]);
    const spans = bars.map((b, i) => [Math.min(b.x0, at[i].x), Math.max(b.x1, at[i].x + b.w), at[i].row]);
    spans.forEach((a, i) => spans.forEach((b, j) => { if (i < j && a[2] === b[2]) expect(a[1] <= b[0] + 1 || b[1] <= a[0] + 1).toBe(true); }));
  });
});

describe("judging", () => {
  const { events } = dataOf({ events: [
    ev("1817", { id: "a" }), ev("1863", { id: "b", from: ["a"] }), ev("1870", { id: "c", from: ["b"] }), ev("1885", { id: "d", from: ["c"] }), ev("1885-06", { id: "e" }), ev("1900", { id: "f" }),
  ] });
  const [a, b, c, d, e, f] = events;
  it("takes the one gap between the events around it", () => {
    expect([0, 1, 2, 3].map((j) => T.verdict([a, b, d], c, j)?.way ?? null)).toEqual(["after", "after", null, "before"]);
    expect(T.placeOf([a, b, d, f], c)).toBe(2);
  });
  it("says which event speaks against it, and whether that is its cause or its effect", () => {
    expect(T.verdict([a, b, d], c, 1)).toMatchObject({ way: "after", other: { id: "b" }, link: "cause" });
    expect(T.verdict([a, b, d], c, 3)).toMatchObject({ way: "before", other: { id: "d" }, link: "effect" });
    expect(T.verdict([a, b, d], f, 2)).toMatchObject({ way: "after", other: { id: "d" }, link: null });
  });
  it("never says after something that was still going on", () => {
    const war = dataOf({ events: [ev("1882", { id: "pact" }), ev("1914-07-28", { id: "war", to: "1918-11-11" }), ev("1916-07", { id: "somme" }), ev("1919", { id: "peace" })] }).events;
    const [pact, ww1, somme, peace] = war;
    expect(T.verdict([pact, ww1, peace], somme, 1)).toMatchObject({ way: "after", other: { id: "war" }, during: true });
    expect(T.verdict([pact, ww1, somme], peace, 1)).toMatchObject({ way: "after", other: { id: "war" }, during: false });
    expect(T.verdict([pact, somme, peace], ww1, 2)).toMatchObject({ way: "before", other: { id: "somme" }, during: true });
    expect(T.verdict([pact, somme, peace], ww1, 3)).toMatchObject({ way: "before", other: { id: "peace" }, during: false });
    expect(T.verdict([ww1, somme, peace], pact, 1)).toMatchObject({ way: "before", other: { id: "war" }, during: false });
  });
  it("takes either side when the dates could be the same: 1885 and June 1885", () => {
    expect(T.fits([a, b, d, f], e, 2)).toBe(true);
    expect(T.fits([a, b, d, f], e, 3)).toBe(true);
    expect(T.fits([a, b, d, f], e, 1)).toBe(false);
  });
});

describe("dates and lengths in words", () => {
  const say = (data: Record<string, unknown>) => { const d = dataOf(data); return { d, w: T.timeWords(d) }; };
  it("shows a date as exactly as it was given, in the language of the timeline", () => {
    const { d, w } = say({ events: [ev("-44-03-15"), ev("1863"), ev("1969-07-20 20:17")] });
    expect(d.events.map((e) => w.when(e))).toEqual(["15 Mar 44 BC", "1863", "20 Jul 1969, 20:17"]);
    const zh = say({ lang: "zh", events: [ev("-221", { to: "-206" }), ev("105"), ev("618", { to: "907" })] });
    expect(zh.w.when(zh.d.events[0])).toContain("公元前");
    expect(zh.w.lengthOf(zh.d.events[2])).toBe("289年");
    const de = say({ lang: "de", events: [ev("-44-03-15"), ev("1847-10"), ev("1871", { to: "1873" })] });
    expect(de.w.when(de.d.events[0])).toContain("v. Chr.");
    expect(de.w.lengthOf(de.d.events[2])).toBe("2 Jahre");
  });
  it("leaves out what all dates share, where it's brief", () => {
    const { d, w } = say({ events: [ev("1969-07-20 20:17"), ev("1969-07-20 21:00"), ev("1969-07-20 22:30")] });
    expect(d.events.map((e) => w.when(e, true))).toEqual(["20:17", "21:00", "22:30"]);
  });
  it("says how long, no finer than the dates allow", () => {
    const { d, w } = say({ events: [ev("1961"), ev("1969-07-20 20:17"), ev("1969-07-21 02:56"), ev("1914", { to: "1914" })] });
    const [war, promise, land, stepOut] = d.events;
    expect(w.lengthOf(war)).toBe("1 year");
    expect(w.when(war)).toBe("1914");
    expect(w.length(promise.t, land.t, promise.exact, land.exact)).toBe("9 years");
    expect(w.length(land.t, stepOut.t, land.exact, stepOut.exact)).toBe("6 hours 39 minutes");
  });
  it("counts in the unit, back from now too", () => {
    const h = say({ unit: "hours", events: [ev(0, { to: 11 }), ev(23, { to: 24 }), ev(11)] });
    expect(h.d.events.map((e) => [h.w.when(e), h.w.lengthOf(e)])).toEqual([["0–11 hours", "11 hours"], ["after 11 hours", ""], ["23–24 hours", "1 hour"]]);
    const back = say({ unit: "million years", ago: "{n} million years ago", events: [ev(252), ev(201, { to: 145 }), ev(66)] });
    expect(back.d.events.map((e) => back.w.when(e))).toEqual(["252 million years ago", "201–145 million years ago", "66 million years ago"]);
    const vor = say({ lang: "de", unit: "Millionen Jahre", ago: "vor {n} Millionen Jahren", events: [ev(252, { to: 201 }), ev(66, { to: 0 }), ev(0.3)] });
    expect(vor.d.events.map((e) => vor.w.when(e))).toEqual(["vor 252–201 Millionen Jahren", "vor 66 Millionen Jahren –", "vor 0,3 Millionen Jahren"]);
    expect(back.w.whole()).toEqual({ date: "252–66 million years ago", long: "186 million years" });
  });
  it("never lets a moment read as a length: in his words, in English by itself, else the plain number", () => {
    const at11 = (more: Record<string, unknown>) => { const { d, w } = say({ events: [ev(0), ev(11), ev(23)], ...more }); return w.when(d.events[1]); };
    expect(at11({ unit: "hours" })).toBe("after 11 hours");
    expect(at11({ unit: "Stunden", lang: "de", after: "nach {n} Stunden" })).toBe("nach 11 Stunden");
    expect(at11({ unit: "Stunden", lang: "de" })).toBe("11 Stunden");
    expect(at11({ unit: "Stunden" })).toBe("11 Stunden");
    expect(at11({ unit: "billion years" })).toBe("after 11 billion years");
  });
  it("gives the whole line its dates, with the year the names leave out", () => {
    const whole = (events: unknown[]) => say({ events }).w.whole();
    expect(whole([ev("1969-07-16"), ev("1969-07-20"), ev("1969-07-24")])).toEqual({ date: "16–24 Jul 1969", long: "8 days" });
    expect(whole([ev("1817"), ev("1863"), ev("1890", { to: "1900" })])).toEqual({ date: "1817–1900", long: "83 years" });
    expect(whole([ev("1961-05-25"), ev("1968"), ev("1969-07-24 16:50")])).toMatchObject({ long: "8 years" });
    expect(whole([ev("1900"), ev("1900"), ev("1900")])).toEqual({ date: "1900", long: "" });
    expect(whole([ev(undefined), ev(undefined), ev(undefined)])).toEqual({ date: "", long: "" });
  });
  it("measures up to a hand no finer than it can be told apart", () => {
    const { w } = say({ unit: "hours", events: [ev(0), ev(11), ev(24)] });
    expect(w.reached(0, 14.6372, null)).toBe("14.6 hours");
    expect(w.reached(0, 0.01, null)).toBe("");
  });
});
