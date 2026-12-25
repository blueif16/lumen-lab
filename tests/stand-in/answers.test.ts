// The stand-in model (scripts/stand-in-model.ts) has to answer in the roles' real formats, or what we build on it is built on
// something else: each of its replies goes through the app's own readers here.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { answerTo, boardTurn } from "../../scripts/stand-in-model";
import { readStep } from "../../lib/agents/lesson";
import { boardItemSchema } from "../../lib/board/types";
import { digestSchema, type Target } from "../../lib/types";
import { checkWidget } from "../../lib/widgets";

const targets = ["Roof", "Gutter", "Tank", "Filter"].map((text, i) => ({ n: i + 1, text, kind: "box", bbox: [0.1, 0.1, 0.3, 0.2] })) as unknown as Target[];
const list = "On the slide:\n1 Roof [box, top, left]\n2 Gutter [box, top, left]\n3 Tank [box, top, left]\n4 Filter [box, top, left]\n\nWrite every step in the language of this slide.";
const user = (said: string, turn = 2) => `ROLE: board\nBoard "Rain", opened from slide 1. Turn ${turn}. Layout: full.\n\nThe student typed it: "${said}"\n\nSelected on the board: nothing`;
const fixtures = ["tests/widgets/fixtures", "tests/lab3d/fixtures"].flatMap((dir) => readdirSync(path.resolve(dir))).filter((f) => f.endsWith(".json") && !/broken|^probe-/.test(f)).map((f) => f.slice(0, -5));

type Step = Record<string, unknown>;
const stepsOf = (text: string) => (JSON.parse(text) as { steps: Step[] }).steps;

describe("the stand-in model", () => {
  it("writes lessons and answers whose every step the app accepts", () => {
    for (const text of [answerTo(`ROLE: lesson\n{}\n\n${list}`)!, answerTo(`ROLE: live\n{"question": "Why?"}\n\n${list}`)!, answerTo(`ROLE: live\n{"question": "Teach me on a board"}\n\n${list}`)!]) {
      for (const step of stepsOf(text)) expect(typeof readStep(step, { targets, playing: false } as Parameters<typeof readStep>[1]), JSON.stringify(step)).not.toBe("string");
    }
  });
  it.each(fixtures)("puts %s on the board as a turn the app accepts", (name) => {
    const { items } = boardTurn(user(`show me ${name}`)) as { items: Record<string, unknown>[] };
    for (const item of items) expect(boardItemSchema.safeParse(item).error?.issues ?? []).toEqual([]);
    const widget = items.find((i) => i.type === "widget")?.widget;
    expect(checkWidget(widget)).toMatchObject({ ok: true });
    // The one that was asked for: "quiz-chinese" has "quiz" in it.
    const file = ["tests/widgets/fixtures", "tests/lab3d/fixtures"].map((dir) => path.resolve(dir, `${name}.json`)).find((f) => readdirSync(path.dirname(f)).includes(path.basename(f)))!;
    expect((widget as { title: string }).title).toBe(JSON.parse(readFileSync(file, "utf8")).title);
  });
  it("says what can be asked for when nothing is named, and refuses the roles it has no answer for", () => {
    expect(JSON.stringify(boardTurn(user("hello")))).toContain("Ask for:");
    expect(answerTo("ROLE: map_slide\n{}")).toBeNull();
  });
  it("reads a slide in", () => {
    expect(digestSchema.safeParse(JSON.parse(answerTo("ROLE: digest\nCourse: Rain\nSlide 1: Roofs\n\nText on the slide:\nRain falls.\nIt runs down.")!)).success).toBe(true);
  });
});
