import { describe, expect, it } from "vitest";
import { copy } from "../../lib/copy";
import { STEPS } from "../../lib/tour/steps";
import { tourWords } from "../../lib/tour/words";

/** Every line of the tour's steps, with where it is. */
const lines = (isTouch: boolean) => STEPS.flatMap((step) => Object.entries(tourWords(isTouch)[step] as Record<string, string>).map(([name, line]) => [`${step}.${name}`, line] as const));

describe("the front page's lines about what they can do", () => {
  it("name no key for somebody with a finger", () => {
    const { lead, moves } = copy.front.rest;
    const shown = [lead.touch.body, ...lead.touch.keys.flat(), ...moves.tabs.map((t) => ("touch" in t ? t.touch : t.how))];
    expect(shown.filter((line) => /[→/]|\bV\b|Press D\b|\bkeys?\b|mouse|click|\bhold\b/i.test(line))).toEqual([]);
    // One for each of the pieces, which have their colour and their recording by their place.
    expect(lead.touch.keys).toHaveLength(lead.keys.length);
  });
});

describe("the tour's lines", () => {
  it("name no key and no mouse for somebody with a finger", () => {
    // A key is written in braces, {Space}, and drawn as a keycap.
    expect(lines(true).filter(([, line]) => /[{}]|\bkeys?\b|keyboard|mouse|click|\bhold\b/i.test(line))).toEqual([]);
  });

  it("send a finger to Ask, which is always in the tools, and not to Talk, which a short phone has no room for beside the card", () => {
    expect(lines(true).filter(([, line]) => /\bTalk\b/.test(line))).toEqual([]);
    for (const step of ["ask", "board", "game"] as const) expect(tourWords(true)[step].task).toMatch(/[Pp]ress Ask\b/);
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
