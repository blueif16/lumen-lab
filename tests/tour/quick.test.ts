// The short tour (docs/design/tour.md, "The short one"): the buttons, in their own lesson, on whichever slide they're on.
import { describe, expect, it } from "vitest";
import { copy } from "../../lib/copy";
import { thingToTry } from "../../lib/tour/quick";
import { EMPTY, eventsBetween } from "../../lib/tour/snapshot";
import { advance, parseTour, QUICK_STEPS, shownIn, startTour, type TourInput, type TourState } from "../../lib/tour/steps";
import { tourWords } from "../../lib/tour/words";

const start = () => startTour("mine", "c1", 0, "quick");
const run = (t: TourState, ...inputs: TourInput[]) => inputs.reduce((s, input, i) => advance(s, input, i + 1), t);
const at = (t: TourState) => `${t.step} ${t.phase}`;
const go: TourInput = { type: "continue" };

describe("its steps", () => {
  it("each ends when they have pressed the thing, and the last one when he talks again", () => {
    let t = start();
    expect(at(t)).toBe("pause doing");
    expect(at(run(t, { type: "said" }, { type: "goesOn" }, { type: "boxOpen" }))).toBe("pause doing");
    t = run(t, { type: "paused" }, go);
    expect(at(t)).toBe("box doing");
    t = run(t, { type: "boxOpen" }, go);
    expect(at(t)).toBe("map doing");
    t = run(t, { type: "mapOpen" }, go);
    expect(at(t)).toBe("on doing");
    t = run(t, { type: "goesOn" });
    expect([t.status, t.done]).toEqual(["finished", [...QUICK_STEPS]]);
  });

  it("dropping him on something is asking too, and every step can be skipped", () => {
    expect(at(run(start(), { type: "paused" }, go, { type: "asked", source: "drop" }))).toBe("box done");
    const skip: TourInput = { type: "skip" };
    expect(run(start(), skip, skip, skip, skip)).toMatchObject({ status: "finished", skipped: [...QUICK_STEPS] });
  });

  it("shows in their own session only, goes on over a reload, and a long tour's step isn't one of its own", () => {
    const t = start();
    expect([shownIn(t, "deck", "mine"), shownIn(t, "deck", "other")]).toEqual([true, false]);
    expect(parseTour(JSON.stringify(t))).toMatchObject({ kind: "quick", step: "pause" });
    expect(parseTour(JSON.stringify({ ...t, step: "game" }))).toBeNull();
    expect(parseTour(JSON.stringify({ ...startTour("s", "c", 0), step: "pause" }))).toBeNull();
  });

  it("stopping him and letting him go on are seen in Play only", () => {
    const on = { ...EMPTY, play: true }, off = { ...on, paused: true };
    expect(eventsBetween(on, off)).toEqual([{ type: "paused" }]);
    expect(eventsBetween(off, on)).toEqual([{ type: "goesOn" }]);
    expect(eventsBetween({ ...EMPTY }, { ...EMPTY, paused: true })).toEqual([]);
  });
});

describe("what it takes from their slide", () => {
  const t = (kind: string, text: string) => ({ kind, text }) as Parameters<typeof thingToTry>[0] extends (infer T)[] | undefined ? T : never;
  it("a part of a drawing before a box, the word written on it before the part itself, a short name before a long one, and nothing on a still picture", () => {
    expect(thingToTry([t("title", "The heart"), t("box", "Lub"), t("label", "Aortic valve"), t("label", "Mitral valve")])?.text).toBe("Aortic valve");
    expect(thingToTry([t("title", "The heart"), t("label", "A label that goes on for much longer than a card has room for")])?.text).toBe("The heart");
    const [aorta, vein] = [t("label", "Aorta"), t("label", "Vein")], inSight = (...of: unknown[]) => (x: unknown) => of.includes(x);
    expect(thingToTry([aorta, vein], inSight(vein))).toBe(vein); // on a phone the aorta is outside the part of the slide that shows
    expect(thingToTry([aorta, vein], inSight(aorta, vein), vein)).toBe(vein); // and what the card has named stays
    expect(thingToTry([aorta, vein], inSight(aorta), vein)).toBe(aorta);
    const [part, word] = [t("figure", "Right atrium"), t("text", "Right atrium")], all = [t("text", "Plate II"), part, word];
    expect([thingToTry(all), thingToTry(all, (x) => x !== word)]).toEqual([word, part]);
    expect(thingToTry([t("figure", "Aorta"), t("figure", "Mitral valve"), t("box", "Mitral valve")])).toMatchObject({ kind: "box", text: "Mitral valve" }); // the aorta's name isn't on the slide
    expect([thingToTry([t("text", "A paragraph.")]), thingToTry([]), thingToTry(undefined)]).toEqual([null, null, null]);
  });
});

it("its lines name no key for somebody with a finger, and stand in for the same ones", () => {
  const lines = (isTouch: boolean) => QUICK_STEPS.flatMap((s) => Object.entries(tourWords(isTouch).quick[s]).map(([name, l]) => [`${s}.${name}`, typeof l === "function" ? l("this") : l] as const));
  expect(lines(true).filter(([, l]) => /[{}]|\bkeys?\b|keyboard|mouse|\bclick|\bhold\b/i.test(l) || /\bTalk\b/.test(l))).toEqual([]);
  expect(lines(true).map(([n]) => n)).toEqual(lines(false).map(([n]) => n));
  for (const s of QUICK_STEPS) expect(Object.keys(copy.tour.quick[s])).toEqual(expect.arrayContaining(Object.keys(copy.tour.touch.quick[s])));
});
