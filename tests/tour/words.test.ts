import { describe, expect, it } from "vitest";
import { copy } from "../../lib/copy";
import { STEPS } from "../../lib/tour/steps";
import { tourWords } from "../../lib/tour/words";

/** Every line of the tour's steps, with where it is. */
const lines = (isTouch: boolean) => STEPS.flatMap((step) => Object.entries(tourWords(isTouch)[step] as Record<string, string>).map(([name, line]) => [`${step}.${name}`, line] as const));

describe("the tour's lines", () => {
  it("name no key and no mouse for somebody with a finger", () => {
    // A key is written in braces, {Space}, and drawn as a keycap.
    expect(lines(true).filter(([, line]) => /[{}]|\bkeys?\b|keyboard|mouse|click|\bhold\b/i.test(line))).toEqual([]);
  });

  it("name the keys for everybody else", () => {
    const { listen, ask } = tourWords(false);
    expect(listen.task).toContain("{Space}");
    expect(ask.task).toContain("{/}");
  });

  it("are the same steps for both: a line for touch always stands in for one with keys", () => {
    for (const [step, own] of Object.entries(copy.tour.touch)) expect(Object.keys(copy.tour[step as keyof typeof copy.tour.touch])).toEqual(expect.arrayContaining(Object.keys(own)));
    expect(lines(true).map(([name]) => name)).toEqual(lines(false).map(([name]) => name));
  });
});
