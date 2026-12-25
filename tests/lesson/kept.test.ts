// The lessons that come with the app, held against the real slides they are for: the numbered things of samples/heart-deck.html
// and vla-deck.html as the page sends them (tests/fixtures/deck-targets.json, made by tests/lesson/deck-targets.ts).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { questionOf } from "../../lib/agents/check";
import { readStep, writtenForm, type NewStep } from "../../lib/agents/lesson";
import { KEPT, keptLesson, keptNotes } from "../../lib/teaching/kept";
import { givenAway, measure, sum, unexplained } from "../../lib/teaching/measure";
import { fault } from "../../lib/teaching/notes";
import type { Target } from "../../lib/types";

interface OnPage { order: number; title: string; targets: Target[] }
const decks = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../fixtures/deck-targets.json"), "utf8")) as Record<string, OnPage[]>;
const all = Object.entries(decks).flatMap(([course, slides]) => slides.map((s) => ({ course, ...s, name: `${course} ${s.order}`, text: s.targets.map((t) => t.text).join("\n") })));
const read = (course: string, s: OnPage) => keptLesson(course, s.title)!.map((raw) => readStep(raw, { targets: s.targets, playing: false }));
const words = (s: string) => s.split(/\s+/).length;

describe.each(all)("the lesson for $name", (s) => {
  const raw = keptLesson(s.course, s.title);
  const steps = raw ? (read(s.course, s) as NewStep[]) : [];

  it("is there, and every step finds its thing on the slide", () => {
    expect(raw).not.toBeNull();
    raw!.forEach((r, i) => {
      expect(steps[i], r.say).toBeTypeOf("object");
      expect(steps[i].at === null, r.say).toBe(r.at === null);
      expect(steps[i].act?.type ?? null, r.say).toBe((r.act as { type: string } | null)?.type ?? null);
      expect(steps[i].pace, r.say).toBe(r.pace);
      if (steps[i].act?.type === "draw") expect((steps[i].act as { marks: unknown[] }).marks).toHaveLength((r.act as { marks: unknown[] }).marks.length);
    });
  });

  it("fits the bubble, and needs nothing from the model", () => {
    for (const step of steps) {
      expect(words(step.say), step.say).toBeLessThanOrEqual(42);
      expect(step.say).not.toMatch(/[*_$\\—–]/);
      expect([undefined, "choose", "draw"]).toContain(step.act?.type);
      if (step.act?.type === "choose") for (const o of step.act.options) expect(words(o.label), o.label).toBeLessThanOrEqual(8);
    }
    expect(steps.at(-1)!.pace).toBe("press");
  });

  it("has questions that hold: one right answer that nothing before it, and no line of the slide, gives away", () => {
    const notes = keptNotes(s.course, s.title)!;
    for (const q of notes.questions) expect(fault(q, s.text), q.ask).toBe("");
    for (const step of steps) { const q = questionOf(step, s.targets); if (q) expect(q.right.length).toBeGreaterThan(0); }
    const given = givenAway(steps, { text: s.text, terms: notes.terms });
    expect([...given.said, ...given.printed].map((i) => steps[i].say)).toEqual([]);
    expect(unexplained(steps, { text: s.text, terms: notes.terms }).which).toEqual([]);
  });

  it("comes back the same from the form it is kept in", () => {
    for (const step of steps) expect(readStep(writtenForm(step), { targets: s.targets, playing: false })).toEqual(step);
  });
});

describe("the lessons that come with the app", () => {
  it("are for slides that exist, one each", () => {
    for (const [course, kept] of Object.entries(KEPT)) expect(kept.map((k) => k.title)).toEqual(decks[course].map((s) => s.title));
  });

  it("let the student try before they explain, and add to the slide", () => {
    const taught = all.filter((s) => keptNotes(s.course, s.title)!.questions.length);
    const total = sum(taught.map((s) => measure(read(s.course, s) as NewStep[], { text: s.text, terms: keptNotes(s.course, s.title)!.terms })));
    expect(total.asksFirst.n).toBe(total.asksFirst.of);
    expect(total.restated.n / total.restated.of).toBeLessThan(0.2);
  });
});
