// The flashcards: what a deck may hold (lib/widgets/kinds/flashcards.ts), how a typed answer is judged against a card
// (public/widget-frame/cards.js, the part that only computes), and that he is told of what the frame really has.
import { readFileSync } from "node:fs";
import path from "node:path";
import { runInThisContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { checkWidget, offersOf, WIDGET_KIT_MD, type FlashcardsData } from "../../lib/widgets";
import { flashcards } from "../../lib/widgets/kinds/flashcards";

interface Answer { text: string; maths: boolean; calc: boolean }
interface Verdict { verdict: string; accents?: boolean; other?: number; letters?: { at: number | null; off: boolean }[]; clue?: Record<string, unknown> | null }
interface Logic {
  answersOf(text: string, more?: string[]): Answer[];
  judge(typed: string, answers: Answer[], full: string, others?: { n: number; answers: Answer[] }[]): Verdict | null;
  gapIn(front: string): { before: string; word: string; after: string } | null;
  plain(text: string): string;
  sizeOf(text: string): string;
}
const FRAME = path.join(import.meta.dirname, "../../public/widget-frame");
const source = readFileSync(path.join(FRAME, "cards.js"), "utf8");
(globalThis as { window?: unknown }).window ??= globalThis;
for (const file of ["pure.js", "cards.js"]) runInThisContext(readFileSync(path.join(FRAME, file), "utf8"));
const C = (globalThis as unknown as { widgetKinds: { flashcards: Logic } }).widgetKinds.flashcards;

const judge = (typed: string, back: string, more: string[] = [], others: string[] = []) =>
  C.judge(typed, C.answersOf(back, more), back, others.map((o, n) => ({ n, answers: C.answersOf(o) })));
const verdict = (...args: Parameters<typeof judge>) => judge(...args)?.verdict;

describe("a typed answer", () => {
  it.each([
    ["knead", "Knead"], ["  KNEAD. ", "knead"], ["100°C", "100 °C"], ["1000", "1,000 metres: a kilometre", ["1,000"]], ["3,14", "3.14"],
    ["der Loeffel", "der Löffel"], ["光合作用", "光合作用"], ["240 ml", "About 240 ml"], ["automobile", "car / automobile"], ["well-known", "well known"],
    ["Canberra", "Canberra (not Sydney)"], ["Gravity", "Gravity: it pulls everything down"], ["H2O", "$\\text{H}_2\\text{O}$"], ["10^3", "$10^3$"], ["60 to 100", "70", ["60 to 100"]],
  ] as [string, string, string[]?][])("%s is right for %s", (typed, back, more) => {
    expect(judge(typed, back, more)).toEqual({ verdict: "right" });
  });

  it("is right without its accents, and says so", () => {
    expect(judge("der Loffel", "der Löffel")).toEqual({ verdict: "right", accents: true });
    expect(judge("ete", "été")).toEqual({ verdict: "right", accents: true });
  });

  it("is nearly right with a slip or two, and the letters are marked", () => {
    const v = judge("mitochondrium", "mitochondrion")!;
    expect(v.verdict).toBe("nearly");
    expect(v.letters!.filter((l) => l.off).map((l) => l.at)).toEqual([11, 12]);
    // A missing letter is marked where it belongs, and of a double letter the second one is the slip.
    expect(judge("Ginko", "Ginkgo")!.letters!.findIndex((l) => l.at === null)).toBe(4);
    expect(judge("atriumm", "atrium")!.letters!.at(-1)).toEqual({ at: 6, off: true });
    expect(verdict("Kühlshrank", "der Kühlschrank")).toBe("nearly");
  });

  it("never takes another number, a short word or another card's answer for a slip", () => {
    expect(verdict("1954", "1945")).toBe("different");
    expect(verdict("cat", "car")).toBe("different");
    expect(judge("hypotension", "hypertension", [], ["fever", "hypotension"])).toEqual({ verdict: "other", other: 1 });
  });

  it("can be a part of what the card says", () => {
    expect(verdict("Löffel", "der Löffel")).toBe("part");
    expect(verdict("red", "red, green and blue")).toBe("part");
    expect(verdict("光合", "光合作用")).toBe("part");
    expect(verdict("240", "About 240 ml")).toBe("part");
  });

  it("is left to them when the page can't tell", () => {
    const long = "It pumps blood through the whole body, against a much higher pressure, while the right one only has to send it to the lungs";
    expect(C.answersOf(long)).toEqual([]);
    expect(verdict("because it works harder", long)).toBe("unsure");
    expect(verdict("I think it's Canberra", "Canberra")).toBe("unsure");
  });

  it("gets a clue that doesn't give it away", () => {
    expect(judge("Cairo", "Canberra")!.clue).toEqual({ starts: "Can" });
    expect(judge("Sydney", "Canberra")!.clue).toEqual({ starts: "C" });
    expect(judge("80", "100 °C")!.clue).toEqual({ more: true });
    expect(judge("120 °C", "100 °C")!.clue).toEqual({ more: false });
    expect(judge("水", "氧气")!.clue).toBeNull();
  });

  it("is nothing when nothing was typed", () => {
    expect(judge("  ", "x")).toBeNull();
    expect(judge("?!", "x")).toBeNull();
  });
});

describe("a typed formula", () => {
  const speed = "$v = \\dfrac{d}{t}$: distance over time";
  it.each([
    ["v = d/t", speed], ["d/t", speed], ["d = v*t", speed], ["vt = d", speed], ["pi r^2", "$A = \\pi r^2$"], ["A = π·r²", "$A = \\pi r^2$"], ["r*r*pi", "$A = \\pi r^2$"],
    ["RI", "$V = IR$"], ["c^2 = b^2 + a^2", "$a^2 + b^2 = c^2$, where $c$ is the longest side"], ["c² - a² = b²", "$a^2+b^2=c^2$"],
    ["1/2 m v^2", "$E = \\frac{1}{2}mv^{2}$"], ["0,5mv²", "$E = \\frac{1}{2}mv^{2}$"], ["sqrt(2gh)", "$v = \\sqrt{2gh}$"], ["E = m c^2", "$E = mc^2$"],
    ["2 pi sqrt(L/g)", "$T = 2\\pi\\sqrt{\\frac{L}{g}}$"], ["v_0 + a t", "$v = v_0 + at$"], ["v_0 sin(θ)", "$v_y = v_0\\sin\\theta$"], ["mu_0 I/(2 pi r)", "$B = \\frac{\\mu_0 I}{2\\pi r}$"],
  ])("%s says the same as %s", (typed, back) => {
    expect(verdict(typed, back)).toBe("right");
  });
  it("tells V from v when the card has both", () => {
    expect(verdict("m/V", "$v = \\frac{m}{V}$")).toBe("right");
    expect(verdict("m/v", "$v = \\frac{m}{V}$")).not.toBe("right");
  });
  it.each([
    ["t/d", speed, { built: true }], ["2 pi r", "$A = \\pi r^2$", { built: true }], ["v = d", speed, { has: "t" }], ["m/v", "$F = m a$", { has: "a" }],
    ["d/t*g", speed, { hasNo: "g" }], ["1 = 1", speed, { has: "v" }],
  ])("%s isn't %s, and the clue says what's off", (typed, back, clue) => {
    expect(judge(typed, back)).toEqual({ verdict: "different", clue });
  });
  it("keeps a card's only letter to itself, and leaves what it can't work out to them", () => {
    expect(judge("r", "$A$")).toEqual({ verdict: "different", clue: null });
    expect(verdict("sum of x", "$\\sum_{i} x_i$")).toBe("unsure");
  });
});

describe("a gap", () => {
  it("is found around words or maths, never inside maths", () => {
    expect(C.gapIn("The {{yeast}} makes it rise.")).toEqual({ before: "The ", word: "yeast", after: " makes it rise." });
    expect(C.gapIn("$Q = v$ {{$\\frac{V}{t}$}}, always")).toMatchObject({ word: "$\\frac{V}{t}$" });
    expect(C.gapIn("$\\frac{{a}}{b}$ is a fraction")).toBeNull();
  });
});

describe("the words on a card", () => {
  it("stand smaller the longer they are, with long words and Chinese counted as wide as they are", () => {
    expect(["Speed", "The sides of a right triangle", "Rindfleischetikettierung", "植物用光能把二氧化碳和水变成糖，这个过程叫什么？", "x ".repeat(100)].map(C.sizeOf))
      .toEqual(["huge", "big", "middle", "middle", "small"]);
  });
});

/* ---------- the deck he writes ---------- */

const deck = (cards: unknown[], more: Record<string, unknown> = {}) => checkWidget({ kind: "flashcards", title: "C", data: { cards, ...more } });
const plainCard = { front: "a", back: "b" };
const issues = (card: unknown) => { const c = deck([card, plainCard]); return c.ok ? [] : c.issues; };

describe("a deck", () => {
  it("keeps only what was written, and reads the same when it's checked again", () => {
    const check = deck([{ front: "spoon", back: "Löffel", answers: "Loeffel", example: "", hook: null }, { front: "A {{gap}}." }, plainCard], { both: true });
    if (!check.ok) throw new Error(check.issues.join());
    expect(check.spec.data).toEqual({ cards: [{ front: "spoon", back: "Löffel", answers: ["Loeffel"] }, { front: "A {{gap}}." }, plainCard], both: true });
    expect(checkWidget(check.spec)).toEqual(check);
  });
  it("takes an empty back on a card with a gap, and nowhere else", () => {
    expect(issues({ front: "A {{gap}}.", back: "" })).toEqual([]);
    expect(issues({ front: "a", back: " " })).toEqual(["data.cards.0.back: can't be empty"]);
  });
  it("goes the other way round only when there are two cards that can", () => {
    const check = deck([{ front: "A {{gap}}." }, plainCard], { both: true });
    expect(check.ok && (check.spec.data as FlashcardsData).both).toBeUndefined();
  });
  it.each([
    ["a card with nothing on its back", { front: "a" }, "data.cards.0.back: a card needs a back, or a gap in its front: {{word}}"],
    ["two gaps", { front: "{{a}} and {{b}}" }, "data.cards.0.front: one gap on a card, and this front has 2: make a card for each"],
    ["a gap that isn't closed", { front: "The {{yeast} rises", back: "x" }, "data.cards.0.front: a gap is written {{word}}, around the words that are left out"],
    ["a picture by its address", { ...plainCard, picture: { src: "https://x.org/a.png", alt: "a" } }, "data.cards.0.picture.src: a card can't take a picture by its address: leave picture out"],
  ])("says what to change for %s", (_, card, issue) => {
    expect(issues(card)).toEqual([issue]);
  });
  it("offers what it has: actions for the parts that are there, and a card to bring up", () => {
    const offers = (spec: unknown) => { const c = checkWidget(spec); if (!c.ok) throw new Error(c.issues.join()); return offersOf(c.spec); };
    const small = offers({ kind: "flashcards", title: "C", data: { cards: [plainCard, plainCard] } });
    expect(small.actions).toEqual(["turn", "forgot", "hard", "knew", "stop", "start_again"]);
    expect(small.settable).toEqual({ card: { type: "number", min: 1, max: 2 } });
    const full = offers({ kind: "flashcards", title: "C", data: { cards: [{ ...plainCard, example: "e", hook: "h" }, plainCard], both: true } });
    expect(full.actions).toEqual(expect.arrayContaining(["example", "hook", "other_way"]));
    expect(full.state).toContain("grades_back");
  });
  it("tells him of every state and action the frame has, and of nothing else", () => {
    const told = source.slice(source.indexOf("function tell()"), source.indexOf("function parts()"));
    for (const state of flashcards.state) expect(told).toMatch(new RegExp(`\\b${state}\\b`));
    for (const action of ["turn", "example", "hook", "other_way", "stop", "start_again"]) expect(source).toContain(`host.action("${action}"`);
    for (const mark of flashcards.marks) expect(source).toContain(`id: "${mark}"`);
  });
  it("has a guide with an example that passes, in the kit he reads", () => {
    expect(WIDGET_KIT_MD).toContain(flashcards.guide);
    expect(flashcards.guide.split("\n").length).toBeLessThanOrEqual(25);
    const example = JSON.parse(/```json\n([\s\S]*?)```/.exec(flashcards.guide)![1]);
    expect(checkWidget(example)).toMatchObject({ ok: true });
  });
});
