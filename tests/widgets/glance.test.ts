// What a saved widget shows of itself in the library's list: something for every kind, drawn from its data, and never an answer.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { WidgetSpec } from "../../lib/board/types";
import { checkWidget } from "../../lib/widgets";
import { glanceOf, PLOT } from "../../lib/widgets/glance";

const DIR = path.join(import.meta.dirname, "fixtures");
const read = (name: string) => JSON.parse(readFileSync(path.join(DIR, name), "utf8")) as WidgetSpec;
const spec = (name: string) => { const c = checkWidget(read(`${name}.json`)); if (!c.ok) throw new Error(`${name}: ${c.issues.join("; ")}`); return c.spec; };
const seen = (name: string) => glanceOf(spec(name));
/** Every widget we have to try, as it's kept: checked. */
const all = readdirSync(DIR).filter((f) => f.endsWith(".json")).flatMap((f) => { const c = checkWidget(read(f)); return c.ok ? [[f, c.spec] as const] : []; });

describe("a widget in the list", () => {
  it("shows something of itself, whatever its kind", () => {
    expect(all.length).toBeGreaterThan(50);
    const looks = Object.groupBy(all, ([, s]) => s.kind);
    for (const kind of ["flashcards", "quiz", "steps", "timeline", "concepts"]) for (const [f, s] of looks[kind as "quiz"]!) expect([f, glanceOf(s).look]).not.toEqual([f, "words"]);
    expect(looks.graph!.filter(([, s]) => glanceOf(s).look === "plot").length).toBeGreaterThan(looks.graph!.length / 2);
    for (const [, s] of all) expect(JSON.stringify(glanceOf(s))).not.toMatch(/undefined|NaN|"text":""/);
  });

  it("falls back to its title when its data has another shape than today's", () => {
    expect(glanceOf({ v: 1, kind: "quiz", title: "Old quiz", data: { asks: [] } } as unknown as WidgetSpec)).toEqual({ look: "words", text: "Old quiz" });
  });
});

describe("no answer is given away", () => {
  it("a card's gap stays a gap, and so does one inside a formula", () => {
    expect(seen("flashcards-gaps")).toEqual({ look: "card", text: "Blood comes back from the body into the right \\_\\_\\_\\_." });
    const trip = seen("quiz-trip");
    expect(trip).toMatchObject({ look: "asked", text: "$v = \\frac{\\_\\_\\_\\_}{\\_\\_\\_\\_}$, with $d$ the distance and $t$ the \\_\\_\\_\\_" });
  });

  it("a question comes with its options and not with which one is right", () => {
    const glance = seen("quiz");
    expect(glance.look).toBe("asked");
    expect(JSON.stringify(glance)).not.toMatch(/right|why|correct/);
  });

  it("a curve they draw themselves isn't there, and what they place on a timeline isn't either", () => {
    const sketch = spec("graph-sketch"), data = sketch.data as unknown as { task: { do: string; what: string; ask: string }; curves: { id: string }[] };
    expect(data.task.do).toBe("sketch");
    const glance = glanceOf(sketch);
    if (glance.look === "plot") expect(glance.lines).toHaveLength(data.curves.filter((c) => c.id !== data.task.what).length);
    else expect(glance).toEqual({ look: "words", text: data.task.ask });
    expect(JSON.stringify(seen("timeline-dinos"))).not.toContain("Der Urvogel");
  });

  it("a guess at bars shows the question instead of the bars", () => expect(seen("graph-bars-guess").look).toBe("words"));
});

describe("a graph's picture", () => {
  const plot = (name: string) => { const g = seen(name); if (g.look !== "plot") throw new Error(g.look); return g; };
  const points = (d: string) => [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);

  it("has the curve where its formula says: a parabola opens upwards and its lowest point is on it", () => {
    const { lines, dots } = plot("graph-parabola"), run = points(lines[0].d), low = Math.max(...run.map((p) => p[1]));
    expect(run[0][1]).toBeLessThan(low);
    expect(run.at(-1)![1]).toBeLessThan(low);
    expect(run[0][0]).toBe(PLOT.pad);
    expect(run.at(-1)![0]).toBe(PLOT.w - PLOT.pad);
    expect(Math.abs(dots[0].y - low)).toBeLessThan(1);
  });

  it("draws a circle round", () => {
    const run = points(plot("graph-circle").lines[0].d), span = (i: number) => Math.max(...run.map((p) => p[i])) - Math.min(...run.map((p) => p[i]));
    expect(Math.abs(span(0) - span(1))).toBeLessThan(2);
  });

  it("has a bar for each value, regions and bins", () => {
    const bars = spec("graph-bars").data as unknown as { bars: unknown[] };
    expect(plot("graph-bars").bars.match(/M/g)).toHaveLength(bars.bars.length);
    expect(plot("graph-regions").fills.every(Boolean)).toBe(true);
    expect(plot("graph-histogram").bars).toMatch(/^M/);
  });
});

it("a time stands with the event only when it reads by itself: a year, not the bare number of a unit", () => {
  expect(seen("timeline-moon")).toMatchObject({ events: [{ when: "1961", name: "Kennedy's promise" }, { when: "1967" }, { when: "1968" }, { when: "1969" }] });
  expect(seen("timeline-dinos")).toMatchObject({ events: [{ when: null, name: "Trias" }, { when: null }, {}, {}] });
});
