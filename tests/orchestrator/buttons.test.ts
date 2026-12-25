import { describe, expect, it } from "vitest";
import { playable } from "../../lib/agents/acts";
import type { NewStep, WrittenAct } from "../../lib/agents/lesson";
import { givenTitle, slideBy, wantedBy } from "../../lib/buttons";
import { FORMATS, type Format } from "../../lib/types";

const on = () => true;
const without = (...off: Format[]) => (f: Format) => !off.includes(f);

describe("a chosen format", () => {
  const made = (format: Format, isOn: (f: Format) => boolean = on, question: string | null = "How?") => slideBy({ question, preset: null, format }, "Osmosis", isOn);

  it("starts its slide, also with typed words, and what takes words goes to the model", () => {
    expect(FORMATS.filter((f) => !made(f))).toEqual(["answer", "show", "board"]);
    for (const f of FORMATS) expect(made(f)?.format ?? f).toBe(f);
    const drawing = made("drawing")!;
    expect(drawing.say).not.toContain("undefined");
    expect(givenTitle(drawing.title, "Osmosis")).toBeNull();
    expect(givenTitle("Water moves in", "Osmosis")).toBe("Water moves in");
  });

  it.each<[Format, Format[], Format | undefined]>([
    ["order", ["order"], "sort"], ["gap", ["gap"], "match"], ["gap", ["gap", "match"], "label"], ["question", ["question"], "pop_quiz"],
    ["drawing", ["drawing", "show"], "worked_example"],
    ["drawing", ["drawing"], undefined], ["pop_quiz", ["question", "pop_quiz"], undefined],
  ])("%s becomes the nearest thing that's on, with %j switched off", (format, off, want) => {
    expect(made(format, without(...off))?.format).toBe(want);
  });

  it("tells whoever makes it what they had before", () => {
    expect(wantedBy({ question: null, preset: null, format: "drawing" }, 'Slide 4.a, "Water": It flows.')).toContain("want it another way: Slide 4.a");
    expect(wantedBy({ question: "Why?", preset: null }, null)).toBeNull();
  });
});

describe("what a step does", () => {
  const step = (act: WrittenAct): NewStep => ({ say: "x", move: "none", at: null, to: null, face: "attentive", pace: "press", check: null, anchors: [], act });

  it("offers a format only when it's on and makes a slide, and keeps the question either way", async () => {
    const offer = step({ type: "offer", options: (["sort", "drawing", "show", null] as const).map((format) => ({ label: `${format}`, question: "How?", format })) });
    const { act } = await playable(offer, { isOn: without("sort") });
    expect(act).toMatchObject({ options: [{ format: null }, { format: "drawing" }, { format: null }, { format: null }] });
  });

  it("mixes the answers to a question, the same way every time", async () => {
    const labels = ["One", "Two", "Three", "Four"];
    const order = async (from: string[]) => ((await playable(step({ type: "choose", options: from.map((label) => ({ label, right: label === "One", reply: "r" })) }), { isOn: on })).act as { options: { label: string }[] }).options.map((o) => o.label);
    expect(await order(labels)).toEqual(await order(labels.toReversed()));
    expect((await order(labels)).toSorted()).toEqual(labels.toSorted());
  });

  it("keeps its sentence when it can't be done", async () => {
    const make = step({ type: "make", format: "gap", title: "T", brief: "B" });
    expect((await playable(make, { isOn: without("gap"), make: async ({ format }) => `n_${format}` })).act).toEqual({ type: "make", nodeId: "n_match" });
    for (const doing of [{ isOn: on }, { isOn: on, make: async () => null }, { isOn: without("order", "sort", "match", "gap", "label", "spot", "guess"), make: async () => "n_1" }]) {
      expect(await playable(make, doing)).toMatchObject({ say: "x" });
      expect(await playable(make, doing)).not.toHaveProperty("act");
    }
    expect((await playable(step({ type: "go", slide: "Slide 3.A.2" }), { isOn: on, go: async (label) => `n_${label}` })).act).toEqual({ type: "go", nodeId: "n_3.a.2", stepId: null });
  });
});
