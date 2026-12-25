// The ruler for lessons (lib/teaching/measure.ts), held against the 34 lessons a person judged, and then against the lesson the
// prompt itself shows as an example.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readStep, type NewStep } from "../../lib/agents/lesson";
import { givenAway, keyWords, measure, restated, sum, unexplained, type MeasuredSlide, type MeasuredStep } from "../../lib/teaching/measure";
import type { Target } from "../../lib/types";

const file = (p: string) => fs.readFileSync(path.resolve(import.meta.dirname, "../..", p), "utf8");
const judged = JSON.parse(file("tests/fixtures/judged-lessons.json")) as { slides: Record<string, MeasuredSlide>; lessons: { slide: string; steps: MeasuredStep[] }[] };
const choose = (say: string, right: string, ...wrong: string[]): MeasuredStep =>
  ({ say, act: { type: "choose", options: [right, ...wrong].map((label, i) => ({ label, right: !i, reply: "" })) } });

describe("the ruler", () => {
  it("comes out where the person did, over all of the judged lessons", () => {
    const all = sum(judged.lessons.map((l) => measure(l.steps, judged.slides[l.slide])));
    expect(all.restated.of).toBe(134);
    expect(Math.abs(all.restated.n - 76)).toBeLessThanOrEqual(5); // by hand: 76 of 134
    expect(all.given.of).toBe(34);
    expect(Math.abs(all.given.n - 23)).toBeLessThanOrEqual(2); // by hand: 16 he had just said and 7 the slide prints
    expect(all.asksFirst).toEqual({ n: 0, of: 34 });
  });

  it("tells a step that says the slide again from one that adds to it", () => {
    const slide = { text: "Water moves through the membrane to the side with more salt", terms: [] };
    const steps = [{ say: "Look." }, { say: "The water moves through the membrane, to the side that has more salt." }, { say: "Salt holds on to water, so what arrives there can't easily leave again." }, { say: "And now?" }];
    expect(restated(steps, slide)).toEqual({ of: 2, which: [1] });
  });

  it("sees an answer he gave before he asked, and leaves one alone that has to be worked out", () => {
    const slide = { text: "Osmosis\nA raisin in water", terms: [] };
    const told = { say: "The raisin swells, because water goes in." };
    expect(givenAway([told, choose("What does the raisin do?", "It swells", "It shrinks")], slide).said).toEqual([1]);
    expect(givenAway([told, choose("And in thick syrup?", "It shrinks", "It swells")], slide).said).toEqual([]);
  });

  it("wants a hard word explained where it is said", () => {
    const slide = { text: "", terms: [{ term: "membrane", means: "a thin skin with tiny holes" }] };
    expect(unexplained([{ say: "It gets through the membrane." }], slide).which).toEqual(["membrane"]);
    expect(unexplained([{ say: "It gets through the membrane, a thin skin full of tiny holes." }], slide).which).toEqual([]);
    expect(unexplained([{ say: "It gets in." }], slide)).toEqual({ of: 0, which: [] });
  });

  it("reads languages without spaces too", () => {
    const slide = { text: "水通过细胞膜流向盐多的一侧", terms: [] };
    expect(restated([{ say: "看" }, { say: "水通过细胞膜，流向盐多的一侧。" }, { say: "葡萄干泡一夜会变得又圆又大。" }, { say: "然后呢？" }], slide).which).toEqual([1]);
    expect(keyWords("细胞膜").size).toBe(2);
  });
});

describe("the example in the prompt", () => {
  it("does what the prompt asks for", () => {
    const section = file("lib/prompts/p0.md").split("## ROLE: lesson\n")[1].split("\n## ")[0];
    const whole = JSON.parse(section.match(/```\n([\s\S]*?)\n```/)![1]) as { ask: string; stops: string[]; alone: string; steps: unknown[] };
    const targets: Target[] = [["title", "How rain gets to a garden tap"], ["box", "Roof"], ["box", "Tank"], ["box", "Filter"], ["box", "Garden tap"], ["arrow", "Filter → Tank"]]
      .map(([kind, text], i) => ({ n: i + 1, kind: kind as Target["kind"], text }));
    const steps = whole.steps.map((s) => readStep(s, { targets, playing: false })) as NewStep[];
    steps.forEach((s, i) => { expect(s).toBeTypeOf("object"); expect(s.at === null).toBe((whole.steps[i] as { at: unknown }).at === null); });
    const m = measure(steps, { text: targets.map((t) => t.text).join("\n"), terms: [] });
    expect(m).toMatchObject({ asksFirst: { n: 1 }, given: { n: 0, of: 2 }, restated: { n: 0 } });
  });
});
