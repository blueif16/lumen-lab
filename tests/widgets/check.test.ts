// checkWidget and the kinds' schemas: what passes, what is filled in, and what each refusal says.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkWidget, type LabData, type QuizData } from "../../lib/widgets";

const FIXTURES = path.join(import.meta.dirname, "fixtures");
const fixture = (name: string) => JSON.parse(readFileSync(path.join(FIXTURES, `${name}.json`), "utf8"));
const issuesOf = (value: unknown) => {
  const check = checkWidget(value);
  return check.ok ? [] : check.issues;
};
const lab = (data: Record<string, unknown>) => ({
  kind: "lab",
  title: "A lab",
  data: { view: { x: [0, 10], y: [0, 5] }, script: "draw(() => { line(0, 0, 1, 1); });", ...data },
});
const labData = (data: Record<string, unknown>) => {
  const check = checkWidget(lab(data));
  if (!check.ok) throw new Error(check.issues.join("; "));
  return check.spec.data as unknown as LabData;
};
const option = (text: string, right = false) => ({ text, why: `Because of ${text}.`, ...(right && { right: true }) });

describe("the fixtures", () => {
  it.each(readdirSync(FIXTURES).filter((f) => f.endsWith(".json")))("%s passes", (file) => {
    expect(issuesOf(JSON.parse(readFileSync(path.join(FIXTURES, file), "utf8")))).toEqual([]);
  });
});

describe("checkWidget", () => {
  it.each([null, undefined, 3, "lab", [], { kind: "lab" }, { kind: "poster", title: "x", data: {} }])("refuses %j without throwing", (value) => {
    expect(checkWidget(value).ok).toBe(false);
  });

  it("never throws, even on data that throws when read", () => {
    const data = Object.defineProperty({}, "questions", { enumerable: true, get() { throw new Error("boom"); } });
    expect(checkWidget({ kind: "quiz", title: "x", data }).ok).toBe(false);
  });

  it("names where the problem is", () => {
    const issues = issuesOf(lab({ controls: [{ type: "slider", id: "a", label: "A", min: 5, max: 1 }] }));
    expect(issues).toEqual(["data.controls.0.max: max must be above min"]);
  });

  it("gives at most 8 issues", () => {
    const controls = Array.from({ length: 8 }, (_, i) => ({ type: "slider", id: `s${i}`, label: "", min: 1, max: 0 }));
    expect(issuesOf(lab({ controls })).length).toBeLessThanOrEqual(8);
  });
});

describe("quiz", () => {
  const quiz = (questions: unknown[]) => ({ kind: "quiz", title: "Q", data: { questions } });
  const good = { question: "Which?", options: [option("a", true), option("b"), option("c")] };

  it("reads a missing right as false", () => {
    const check = checkWidget(quiz([good]));
    expect(check.ok && (check.spec.data as QuizData).questions[0].options.map((o) => o.right)).toEqual([true, false, false]);
  });
  it.each([
    ["no right option", { ...good, options: [option("a"), option("b"), option("c")] }, 'exactly one option has "right": true, and this question has 0'],
    ["two right options", { ...good, options: [option("a", true), option("b", true), option("c")] }, "this question has 2"],
    ["two options", { ...good, options: [option("a", true), option("b")] }, "3 or 4 options"],
    ["five options", { ...good, options: [option("a", true), option("b"), option("c"), option("d"), option("e")] }, "3 or 4 options"],
    ["the same option twice", { ...good, options: [option("a", true), option("B"), option("b")] }, "two options say the same"],
    ["an option without a why", { ...good, options: [{ text: "a", right: true }, option("b"), option("c")] }, "why"],
  ])("refuses %s", (_, question, words) => {
    expect(issuesOf(quiz([question])).join(" ")).toContain(words);
  });
  it("takes 1 to 5 questions", () => {
    expect(issuesOf(quiz([]))).toEqual(["data.questions: 1 to 5 questions"]);
    expect(issuesOf(quiz(Array(5).fill(good)))).toEqual([]);
    expect(issuesOf(quiz(Array(6).fill(good)))).toEqual(["data.questions: 1 to 5 questions"]);
  });
});

describe("flashcards", () => {
  const cards = (n: number) => ({ kind: "flashcards", title: "C", data: { cards: Array.from({ length: n }, (_, i) => ({ front: `F${i}`, back: `B${i}` })) } });
  it("takes 2 to 12 cards", () => {
    expect(issuesOf(cards(1))).toEqual(["data.cards: 2 to 12 cards"]);
    expect(issuesOf(cards(2))).toEqual([]);
    expect(issuesOf(cards(12))).toEqual([]);
    expect(issuesOf(cards(13))).toEqual(["data.cards: 2 to 12 cards"]);
  });
  it("needs both sides", () => {
    expect(issuesOf({ kind: "flashcards", title: "C", data: { cards: [{ front: "a", back: "" }, { front: "b", back: "c" }] } })).toEqual(["data.cards.0.back: can't be empty"]);
  });
});

describe("lab", () => {
  it("fills in a slider's step and value, and puts the value on a step inside the range", () => {
    const [a, b, c] = labData({
      controls: [
        { type: "slider", id: "a", label: "A", min: 0, max: 10 },
        { type: "slider", id: "b", label: "B", min: 0, max: 1, step: 0.25, value: 0.4 },
        { type: "slider", id: "c", label: "C", min: 0, max: 3, value: 99 },
      ],
    }).controls;
    expect(a).toMatchObject({ step: 0.1, value: 5, unit: null });
    expect(b).toMatchObject({ step: 0.25, value: 0.5 });
    expect(c).toMatchObject({ step: 0.05, value: 3 });
  });
  it("starts a toggle off, and gives a handle the view as its area and keeps it inside", () => {
    const [t, h, g] = labData({
      controls: [
        { type: "toggle", id: "t", label: "T" },
        { type: "handle", id: "h", label: "H", x: 50, y: 2 },
        { type: "handle", id: "g", label: "G", x: 3, y: 9, area: { x: [2, 4], y: [1, 1] } },
      ],
    }).controls;
    expect(t).toMatchObject({ value: false });
    expect(h).toMatchObject({ x: 10, y: 2, area: { x: [0, 10], y: [0, 5] } });
    expect(g).toMatchObject({ x: 3, y: 1 });
  });
  it("fills in missing controls and readouts, and a missing aspect", () => {
    const data = labData({});
    expect(data.controls).toEqual([]);
    expect(data.readouts).toEqual([]);
    expect(data.view.aspect).toBeNull();
  });

  it.each([
    ["a view the wrong way round", { view: { x: [5, 0], y: [0, 5] } }, "data.view.x: [low, high] with high above low"],
    ["a shape too wide for one scale", { view: { x: [0, 100], y: [0, 1] } }, 'without "aspect", x and y share one scale, so the drawing would be 100 times as wide as tall'],
    ["an aspect out of range", { view: { x: [0, 100], y: [0, 1], aspect: 9 } }, "data.view.aspect: between 0.5 and 4"],
    ["a step bigger than the range", { controls: [{ type: "slider", id: "a", label: "A", min: 0, max: 1, step: 2 }] }, "step must be smaller than max - min"],
    ["an id twice among the controls", { controls: [{ type: "toggle", id: "a", label: "A" }, { type: "button", id: "a", label: "B" }] }, '"a" is used twice among the controls'],
    ["an id that isn't a name", { controls: [{ type: "button", id: "go now", label: "Go" }] }, "an id is a short name"],
    ["a kind of control we don't have", { controls: [{ type: "dial", id: "a", label: "A" }] }, 'type is "slider", "toggle", "button" or "handle"'],
    ["a readout the script names but doesn't have", { script: "draw(() => { show('speed', 1); });" }, 'show("speed") names no readout'],
    ["a control the script names but doesn't have", { controls: [{ type: "button", id: "go", label: "Go" }], script: "on('fire', () => {}); draw(() => {});" }, 'on("fire") names no control; there are: go'],
    ["a script that doesn't parse", { script: "draw(() => { line(0, 0, 1, 1); );" }, "data.script: doesn't parse"],
    ["no script", { script: "  " }, "a lab needs a script"],
    ["too many controls", { controls: Array.from({ length: 9 }, (_, i) => ({ type: "button", id: `b${i}`, label: "B" })) }, "at most 8 controls"],
  ])("refuses %s", (_, data, words) => {
    expect(issuesOf(lab(data)).join(" ")).toContain(words);
  });

  it("lets a readout share its control's id, and a control be called like a kit function", () => {
    expect(issuesOf(lab({
      controls: [{ type: "slider", id: "speed", label: "Speed", min: 0, max: 1 }, { type: "toggle", id: "show", label: "Show" }],
      readouts: [{ id: "speed", label: "Speed" }],
      script: "draw((v) => { show('speed', v.speed); if (v.show) line(0, 0, 1, 1); });",
    }))).toEqual([]);
  });

  it("checks the script parses without running it", () => {
    (globalThis as { ran?: boolean }).ran = false;
    expect(issuesOf(lab({ script: "globalThis.ran = true; draw(() => {});" }))).toEqual([]);
    expect((globalThis as { ran?: boolean }).ran).toBe(false);
  });

  it("lets the script name its own things like the kit's", () => {
    expect(issuesOf(lab({ script: "const v = 3; const line = 2; draw(() => {});" }))).toEqual([]);
  });

  it("keeps the fixture labs' shapes and normalised controls", () => {
    const check = checkWidget(fixture("lab-projectile"));
    expect(check.ok && (check.spec.data as LabData).controls[0]).toMatchObject({ type: "handle", area: { x: [1, 8], y: [0, 8] } });
  });
});
