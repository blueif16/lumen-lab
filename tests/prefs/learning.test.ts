// How a person likes to learn: the schema, the checklist and the block he reads (lib/learning.ts).
import { describe, expect, it } from "vitest";
import { WIDGET_KINDS } from "../../lib/board/types";
import {
  DEFAULT_LEARNING, groupOf, isTicked, KIND_GROUPS, KINDS, LEARNING_HEADING, learningBlock, prefsBodySchema, readLearning, withTick, type Kind, type Learning,
} from "../../lib/learning";
import { FORMATS } from "../../lib/types";

const kind = (id: string) => KINDS.find((k) => k.id === id)!;
/** Only these ticked, the rest unticked. */
const only = (ids: string[], over: Partial<Learning> = {}): Learning =>
  KINDS.reduce((l, k) => withTick(l, k, ids.includes(k.id)), { ...DEFAULT_LEARNING, ...over });

describe("the schema", () => {
  it("reads what was stored, with missing fields at their default and kinds that are gone left out", () => {
    expect(readLearning(null)).toEqual(DEFAULT_LEARNING);
    expect(readLearning({ pace: "slower" })).toEqual({ ...DEFAULT_LEARNING, pace: "slower" });
    expect(readLearning({ pace: "sprint", visual: "yes", unticked: { formats: ["sort", "gone"], widgets: ["lab", "hologram"] } }))
      .toEqual({ pace: "normal", visual: false, unticked: { formats: ["sort"], widgets: ["lab"] } });
  });

  it("keeps the kinds in the code's order, whatever order they were stored in", () => {
    expect(readLearning({ unticked: { formats: ["sort", "points"], widgets: ["image", "lab"] } }).unticked)
      .toEqual({ formats: ["points", "sort"], widgets: ["lab", "image"] });
  });

  it("is checked on the way in, next to the switches, and may be left out", () => {
    const body = { teaching: true, off: [] };
    expect(prefsBodySchema.safeParse(body).success).toBe(true);
    expect(prefsBodySchema.safeParse({ ...body, learning: only(["flashcards", "lab"], { pace: "slower", visual: true }) }).success).toBe(true);
    expect(prefsBodySchema.safeParse({ ...body, learning: { ...DEFAULT_LEARNING, pace: "sprint" } }).success).toBe(false);
    expect(prefsBodySchema.safeParse({ ...body, learning: { ...DEFAULT_LEARNING, unticked: { formats: ["hologram"], widgets: [] } } }).success).toBe(false);
  });
});

describe("the checklist", () => {
  it("is every format and every widget, from the code's own lists", () => {
    expect(KINDS.filter((k) => k.from === "format").map((k) => k.id)).toEqual(FORMATS.filter((f) => f !== "show"));
    expect(KINDS.filter((k) => k.from === "widget").map((k) => k.id)).toEqual([...WIDGET_KINDS]);
    // A widget and a format with one name would be one chip that means two things.
    expect(new Set(KINDS.map((k) => k.id)).size).toBe(KINDS.length);
  });

  it("puts every kind in a group, and the widgets under the board", () => {
    for (const k of KINDS) expect(KIND_GROUPS).toContain(groupOf(k));
    expect(KINDS.filter((k) => groupOf(k) === "board").every((k) => k.from === "widget")).toBe(true);
  });

  it("starts with everything ticked, and ticks and unticks one at a time", () => {
    expect(KINDS.every((k) => isTicked(DEFAULT_LEARNING, k))).toBe(true);
    const less = withTick(DEFAULT_LEARNING, kind("flashcards"), false);
    expect(less.unticked).toEqual({ formats: [], widgets: ["flashcards"] });
    expect(withTick(less, kind("flashcards"), false)).toEqual(less);
    expect(withTick(less, kind("flashcards"), true)).toEqual(DEFAULT_LEARNING);
    expect(withTick(DEFAULT_LEARNING, kind("sort"), false).unticked).toEqual({ formats: ["sort"], widgets: [] });
  });
});

describe("the block he reads", () => {
  const block = (learning: Learning | undefined, off: Kind["id"][] = [], made?: "teaching" | "course") =>
    learningBlock({ learning, off: off as never }, made);

  it("is empty when nothing is set, so the prompt stays as it was", () => {
    expect(block(undefined)).toBe("");
    expect(block(DEFAULT_LEARNING)).toBe("");
    expect(block(DEFAULT_LEARNING, [], "course")).toBe("");
  });

  it("says only what was set, under its own heading", () => {
    const slow = block({ ...DEFAULT_LEARNING, pace: "slower" });
    expect(slow.startsWith(`${LEARNING_HEADING}\n\n`)).toBe(true);
    expect(slow).toContain("Pace: slower. Take smaller steps");
    expect(slow).not.toMatch(/Pictures|like to learn with/);
    expect(block({ ...DEFAULT_LEARNING, pace: "faster" })).toContain("Pace: faster. Take bigger steps");
    expect(block({ ...DEFAULT_LEARNING, visual: true })).toContain("Pictures help them most");
  });

  it("names the kinds they ticked by the names the instructions use, and that a widget needs a board", () => {
    const text = block(only(["flashcards", "lab"], { pace: "slower", visual: true }));
    expect(text).toContain("What they like to learn with: `lab` (");
    expect(text).toContain("and `flashcards` (cards to flip)");
    expect(text).toContain("`lab` and `flashcards` are made on a board");
    expect(text).toContain("format `board`");
    const slides = block(only(["worked_example", "sort"]));
    expect(slides).toContain('`worked_example` ("Worked example") and `sort` ("Sort into groups")');
    expect(slides).not.toContain("made on a board");
  });

  it("leans and never forbids: what they didn't tick is still fine when they ask", () => {
    const text = block(only(["flashcards", "lab"], { pace: "slower", visual: true }));
    expect(text).toContain("it rules nothing out: when they ask for something else, do what they ask");
    expect(text).toContain("Anything else is still fine when they ask for it");
    expect(text).not.toMatch(/\b(never|must not|don't use|forbidden|not allowed|only use)\b/i);
    // Their own words count more, and he finds them in the user message.
    expect(text).toContain('"What this student wishes"');
  });

  it("leaves out what is switched off, which is never made, and the widgets when boards are off", () => {
    expect(block(only(["sort", "points"]), ["sort"])).toContain('`points` ("Key points").');
    expect(block(only(["sort"]), ["sort"])).toBe("");
    const noBoards = block(only(["flashcards", "points"]), ["board"]);
    expect(noBoards).toContain('`points` ("Key points").');
    expect(noBoards).not.toContain("flashcards");
  });

  it("says so when they unticked everything", () => {
    expect(block(only([]))).toContain("They unticked every kind");
  });

  it("for a course: no board, no wishes, and only the formats a slide can be", () => {
    const text = block(only(["flashcards", "lab", "worked_example"], { pace: "slower", visual: true }), [], "course");
    expect(text).toContain("The student this course is for");
    expect(text).toContain("Pace: slower");
    expect(text).toContain("show it in a drawing");
    expect(text).toContain("`worked_example`");
    expect(text).not.toMatch(/board|flashcards|wishes/);
    // Nothing a course can be made of is ticked, so the list says nothing.
    expect(block(only(["flashcards", "lab"]), [], "course")).toBe("");
  });
});
