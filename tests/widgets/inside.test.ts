// What he reads about a widget later: in the log it stands as a whole, in words, and it never takes more than its room.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { itemLine, jobDoneLine, widgetText } from "../../lib/board/log";
import type { StreamItem, WidgetSpec } from "../../lib/board/types";
import { checkWidget, offersOf } from "../../lib/widgets";
import { insideOf } from "../../lib/widgets/inside";

const dir = path.join(__dirname, "fixtures");
const read = (name: string): WidgetSpec => {
  const raw = JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), "utf8"));
  const checked = checkWidget(raw);
  if (!checked.ok) throw new Error(`${name}: ${checked.issues.join("; ")}`);
  return checked.spec;
};
const place = { where: "next", of: null, col: null, row: null, w: 8, h: 8 } as const;
const putUp = (widget: WidgetSpec) => itemLine({ type: "widget", id: "w1", place, widget, turn: 1, seq: 1 } as StreamItem);

describe("a widget in the log", () => {
  it("is a whole map: every idea by its name and id, every link as a sentence, and what they are to work out", () => {
    const map = read("concepts-large"), line = putUp(map);
    const { ideas, links } = map.data as { ideas: { id: string; name: string }[]; links: { from: string; to: string; says: string }[] };
    for (const x of ideas) expect(line).toContain(`${x.id} "${x.name}"`);
    for (const l of links) expect(line).toContain(`${l.from} ${l.says} ${l.to}`);
    expect(putUp(read("concepts-bread"))).toContain("yeast gives off gas (they choose the word)");
    expect(putUp(read("concepts-bread"))).toContain("heat kills yeast (they draw it)");
  });

  it("is every card, one with a gap as its sentence and the word that is missing", () => {
    const line = putUp(read("flashcards-gaps"));
    expect(line).toContain('1. "Blood comes back from the body into the right ___." → "atrium"');
    expect(line).toContain('$Q = v \\cdot$ ___');
    expect(line).not.toMatch(/\{\{|\}\}/);
  });

  it("is every event with its time, what it follows from, and whether they put it in its place", () => {
    const line = putUp(read("timeline-bicycle"));
    expect(line).toContain('6 events: drais "The running machine" (1817), ');
    expect(line).toContain('craze "The bicycle craze" (1890 to 1900, follows from safety and tyre, they put it in its place)');
    expect(putUp(read("timeline-dinos"))).toContain('"Erdneuzeit" (66 Millionen Jahre until now, ');
  });

  it("is every line of a problem and every question with its right answer", () => {
    expect(putUp(read("steps-equation"))).toContain('4. Work out the right side: "$3t = 21$" (they write "21")');
    expect(putUp(read("steps-german"))).toContain('"Die Brötchen wurden von dem Bäcker verkauft." (they write "von dem")');
    const quiz = putUp(read("quiz-bread"));
    expect(quiz).toContain('right: "Gas from the yeast", wrong: "Air beaten in while kneading"');
    expect(quiz).toMatch(/they set 9\d °C on a scale from 20 to 250/);
  });

  it("reads every sample there is, one line each, and never more than one widget's room", () => {
    const all = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).flatMap((f) => { const c = checkWidget(JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"))); return c.ok ? [[f, c.spec] as const] : []; });
    expect(all.length).toBeGreaterThan(45);
    for (const [f, spec] of all) {
      const inside = insideOf(spec);
      expect(inside, f).toBeTruthy();
      expect(inside, f).not.toMatch(/undefined|null|NaN|\[object|\n|\[\[/);
      expect(inside!.length, f).toBeLessThan(1200);
    }
    const long = { from: "", to: "", says: "x".repeat(40), why: null, not: [], find: null };
    const ideas = Array.from({ length: 16 }, (_, i) => ({ id: `an_idea_number${i}`, name: `${i} ${"n".repeat(56)}`, about: null, example: null, not: [{ text: "a", why: "b" }] }));
    const links = Array.from({ length: 24 }, (_, i) => ({ ...long, from: ideas[i % 16].id, to: ideas[(i + 1 + (i >> 4)) % 16].id, not: [{ text: "a", why: "b" }] }));
    const biggest = insideOf({ kind: "concepts", title: "", data: { ideas, links, start: 16, end: "e".repeat(240) } })!;
    expect(biggest.length).toBeLessThan(2600);
    expect(biggest).toMatch(/ and \d+ more/);
  });

  it("is a picture with what it shows", () => {
    expect(putUp(read("image-years"))).toContain(": an image \"The Aral Sea in 2000 and in 2018\"; \"The Aral Sea from space");
  });

  it("quotes data that was never checked, cut short, instead of failing", () => {
    expect(widgetText({ kind: "concepts", title: "A map", data: { ideas: "none" } })).toBe('a concepts "A map": {"ideas":"none"}');
    expect(widgetText({ kind: "steps", title: "x", data: { problem: "p".repeat(900) } }).length).toBeLessThan(330);
  });

  it("says the same when a job wrote it", () => {
    expect(jobDoneLine("m1", read("concepts-large"))).toContain('plants "Trees that dry out"');
    expect(jobDoneLine("lab1", read("lab-projectile"))).toMatch(/^- lab1 is done: a lab ".+"; controls: handle "Aim" \(aim\), .+ it shows ".+\n$/);
  });
});

describe("a picture", () => {
  it("offers what he can do in it: its spots, what is still to find, and its divider", () => {
    expect(offersOf(read("image-years"))).toMatchObject({ settable: { divider: { type: "number", min: 0, max: 100 } }, units: { divider: "%" }, marks: ["done"] });
    expect(offersOf(read("image-spots"))).toMatchObject({ settable: { spot: { min: 0, max: 5 } }, actions: ["next"] });
    expect(offersOf(read("image-find"))).toMatchObject({ actions: ["show"], marks: ["done", "stuck"] });
    expect(offersOf({ kind: "image", title: "", data: { source: "web" } })).toMatchObject({ settable: {}, actions: [] });
  });
  it("adds the marks he wrote to its own", () => {
    expect(offersOf({ ...read("image-years"), marks: [{ id: "half", when: { state: "divider", op: "cross", value: 50 }, note: "x" }] }).marks).toEqual(["done", "half"]);
  });
});
