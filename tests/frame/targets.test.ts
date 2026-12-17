// Slides are written by teachers and models, so nothing they send is taken at its word.
import { describe, expect, it } from "vitest";
import { parseFrameMessage, PRINT } from "../../lib/slide-kit/messages";
import { MAX_TARGETS } from "../../lib/types";

const parse = (message: object) => parseFrameMessage({ token: "t", ...message }, "t");
const bbox = [0.1, 0.2, 0.3, 0.4];
const good = { n: 1, kind: "box", text: "Pump", bbox };

describe("messages from a frame", () => {
  it("targets: what's right comes through, and nothing else with it", () => {
    expect(parse({ type: "targets", id: "q1", targets: [{ ...good, onclick: "x" }, { ...good, n: 2, text: "a".repeat(400) }] }))
      .toEqual({ type: "targets", id: "q1", targets: [good, { ...good, n: 2, text: "a".repeat(160) }] });
    expect(parse({ type: "targets", id: null, targets: [] })).toEqual({ type: "targets", id: null, targets: [] });
    expect(parse({ type: "targets", id: "q1", targets: "all" })).toBe(null);
  });

  it("the print: one mark for each cell, and nothing else", () => {
    const print = "01".repeat((PRINT.columns * PRINT.rows) / 2);
    expect(parse({ type: "print", print })).toEqual({ type: "print", print });
    for (const bad of [print.slice(1), `${print}0`, print.replace("0", "x"), 12, null]) expect(parse({ type: "print", print: bad })).toBe(null);
  });

  it.each([
    ["a kind we don't have", { ...good, kind: "script" }], ["no place", { ...good, bbox: null }], ["a place off the slide", { ...good, bbox: [1.1, 0.2, 9, 0.4] }],
    ["a place turned round", { ...good, bbox: [0.5, 0.2, 0.3, 0.4] }], ["no number", { ...good, n: 0.5 }], ["nothing at all", null],
  ])("a target with %s is left out, and the others keep their numbers", (_, bad) => {
    expect(parse({ type: "targets", id: "q1", targets: [bad, { ...good, n: 7 }] })).toMatchObject({ targets: [{ n: 7 }] });
  });

  it("never two with the same number, and never too many", () => {
    expect(parse({ type: "targets", id: "q", targets: [good, { ...good, text: "Other" }] })).toMatchObject({ targets: [good] });
    const many = parse({ type: "targets", id: "q", targets: Array.from({ length: 5000 }, (_, i) => ({ ...good, n: i + 1 })) });
    expect(many?.type === "targets" && many.targets).toHaveLength(MAX_TARGETS);
  });

  it("a tap", () => {
    const selection = { kind: "region", bbox, text: "Pump", visual: true };
    expect(parse({ type: "tap", selection, n: 3 })).toEqual({ type: "tap", tap: { selection, n: 3 } });
    expect(parse({ type: "tap", selection: null, n: null })).toEqual({ type: "tap", tap: { selection: null, n: null } });
    expect(parse({ type: "tap", selection: null, n: 4000 })).toEqual({ type: "tap", tap: { selection: null, n: null } });
    expect(parse({ type: "tap", selection: { kind: "region" }, n: 1 })).toBe(null);
  });

  it("a move in a game", () => {
    const play = { item: "Yeast", right: true, tries: 1, got: 1, total: 4, done: false };
    expect(parse({ type: "play", ...play, extra: 1 })).toEqual({ type: "play", play });
    expect(parse({ type: "play", ...play, got: -1 })).toBe(null);
    expect(parse({ type: "play" })).toBe(null);
  });

  it("a key, held down or not", () => {
    expect(parse({ type: "key", key: "ArrowRight" })).toEqual({ type: "key", key: "ArrowRight" });
    expect(parse({ type: "key", key: "ArrowRight", repeat: true })).toEqual({ type: "key", key: "ArrowRight", repeat: true });
    expect(parse({ type: "key", key: "v", up: true })).toEqual({ type: "key", key: "v", up: true });
  });

  it("nothing without the frame's own token", () => {
    expect(parseFrameMessage({ token: "other", type: "touch" }, "t")).toBe(null);
  });
});
