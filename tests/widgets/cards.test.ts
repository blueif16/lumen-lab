// The flashcards: what a deck may hold (lib/widgets/kinds/flashcards.ts), how a typed answer is judged against a card
// (public/widget-frame/cards.js, the part that only computes), and that he is told of what the frame really has.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { runInThisContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { checkWidget, offersOf, WIDGET_KIT_MD, type FlashcardsData } from "../../lib/widgets";
import { flashcards } from "../../lib/widgets/kinds/flashcards";

interface Answer { text: string; maths: boolean; calc: boolean }
interface Verdict { verdict: string; accents?: boolean; other?: number; letters?: { at: number | null; off: boolean }[]; clue?: Record<string, unknown> | null }
interface Logic {
  answersOf(text: string, more?: string[]): Answer[];
  judge(typed: string, answers: Answer[], full: string, others?: { n: number; answers: Answer[] }[], asked?: string): Verdict | null;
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

  // Typed exactly as the card has it, or as anybody would write it.
  it.each([
    ["3:1", "3:1"], ["7:30", "7:30"], ["60-100", "60 - 100"], ["Ca(OH)2", "Ca(OH)2"], ["St Petersburg", "St. Petersburg"], ["J. S. Bach", "J. S. Bach"], ["E coli", "E. coli"], ["no", "No. It melts at 0 °C."],
    ["1/2", "0.5"], ["0.5", "½"], ["2 1/2", "2.5"], ["1.000", "1000"], ["1.000.000", "1,000,000"], ["3x10^8 m/s", "300,000,000 m/s"], ["10^-3", "0.001"], ["100 C", "100 °C"], ["ca. 70", "70"], ["大约70次", "70次"],
    ["cat", "the cat"], ["run", "to run"], ["red, green, blue", "red, green and blue"], ["80", "70", ["60 to 100"]], ["3.5 m", "about 3 m", ["2–4 m"]],
  ] as [string, string, string[]?][])("%s counts for %s", (typed, back, more) => {
    expect(verdict(typed, back, more)).toBe("right");
  });
  // Right or wrong, only they can tell: the page never says "not that one" to these.
  it.each([
    ["0.5 l", "500 ml"], ["1 km", "1,000 m"], ["70 percent", "70%"], ["four", "4"], ["4", "four"], ["10 mg", "10 kg"], ["80", "60-100"], ["8 May 1945", "May 8, 1945"], ["blue, green and red", "red, green and blue"], ["man bites dog", "dog bites man"],
    ["it gets bigger", "It doubles in size"], ["kneading dough by hand", "To work dough with your hands"], ["in chloroplasts", "The chloroplasts"], ["Mount Everest", "Mt. Everest"], ["USA", "the United States of America"],
    ["因为吸收光", "因为它们吸收光能"], ["guanghe zuoyong", "光合作用"], ["ねこ", "猫"], ["stalactite", "stalagmite"], ["acomodate", "accommodate"],
  ])("%s for %s is left to them", (typed, back) => {
    expect(verdict(typed, back)).toBe("unsure");
  });
  it.each([
    ["-5", "5"], ["x^2", "2"], ["nitrogen-14", "Carbon-14"], ["Apollo 13", "Voyager 13"], ["Vitamin C", "Vitamin D"], ["B6", "B12"], ["right ventricle", "left ventricle"], ["pulmonary vein", "pulmonary artery"], ["呼吸作用", "光合作用"],
    // One or two letters from the answer, and its opposite.
    ["endothermic", "exothermic"], ["hypotonic solution", "hypertonic solution"], ["afferent", "efferent"], ["abduction", "adduction"], ["symmetric", "asymmetric"], ["irreversible", "reversible"], ["unlöslich", "löslich"], ["microscopic", "macroscopic"],
  ])("%s isn't %s", (typed, back) => {
    expect(verdict(typed, back)).toBe("different");
  });
  it("tells the wrong article, and a word the question already had, from a part of the answer", () => {
    expect(verdict("die Messer", "das Messer")).toBe("nearly");
    expect(verdict("Messer", "das Messer")).toBe("part");
    expect(verdict("chloroplast", "In the chloroplasts")).toBe("part");
    const back = "The mitral valve: it has two flaps";
    const asked = (typed: string) => C.judge(typed, C.answersOf(back), back, [], "Which valve lies between the left atrium and the left ventricle?");
    expect(asked("mitral")!.verdict).toBe("part");
    expect(asked("the valve")).toEqual({ verdict: "different", clue: { starts: "The m" } });
  });
  it("says more or less only when both are in the same unit, with the sign counted", () => {
    expect(judge("-10", "5")!.clue).toEqual({ more: true });
    expect(judge("10", "-5")!.clue).toEqual({ more: false });
    expect(judge("110", "70", ["60 to 100"])!.clue).toEqual({ more: false });
    expect(verdict("20 °F", "100 °C")).toBe("unsure");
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
  // An equation is the same however it's solved, a formula may have words for letters, and brackets left out are read as meant.
  it.each([
    ["c = sqrt(a^2+b^2)", "$a^2 + b^2 = c^2$"], ["P = nRT/V", "$PV = nRT$"], ["PV/nRT = 1", "$PV = nRT$"], ["f = bg/(b+g)", "$\\frac{1}{f} = \\frac{1}{g} + \\frac{1}{b}$"], ["m = (y-b)/x", "$y = mx + b$"],
    ["A = pi r^2", "$\\pi r^2$"], ["area = pi r^2", "$A = \\pi r^2$"], ["2pir", "$C = 2\\pi r$"], ["-b/2a", "$x = -\\frac{b}{2a}$"], ["mcdeltaT", "$Q = mc\\Delta T$"], ["f(x) = 2x", "$f(x) = 2x$"], ["2x", "$f'(x) = 2x$"],
    ["2x", "$\\frac{d}{dx}x^2 = 2x$"], ["n(n+1)/2", "$\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}$"], ["a^2+2ab+b^2", "$(a+b)^2 = a^2 + 2ab + b^2$"], ["sin^2(x)+cos^2(x)=1", "$\\sin^2 x + \\cos^2 x = 1$"], ["sqrt(c*c-b*b)", "$a = \\sqrt{c^2-b^2}$"],
    ["distance / time", "speed = distance ÷ time"], ["distance = speed x time", "speed = distance / time"], ["acceleration * mass", "force = mass × acceleration"], ["time * speed = distance", "$\\text{speed} = \\frac{\\text{distance}}{\\text{time}}$"],
  ])("%s is %s in other words", (typed, back) => {
    expect(verdict(typed, back)).toBe("right");
  });
  it.each([
    ["(a-b)^2", "$(a+b)^2$"], ["c = a + b", "$a^2+b^2=c^2$"], ["P = nRTV", "$PV = nRT$"], ["f = b+g", "$\\frac{1}{f} = \\frac{1}{g} + \\frac{1}{b}$"], ["a = a", "$a^2 + b^2 = c^2$"], ["a^2+ab+b^2", "$(a+b)^2 = a^2 + 2ab + b^2$"],
    ["n(n-1)/2", "$\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}$"], ["speed*time", "speed = distance / time"],
  ])("%s isn't %s", (typed, back) => {
    expect(verdict(typed, back)).toBe("different");
  });
  it.each([["s = v t", "$d = vt$"], ["1.41", "$\\sqrt{2}$"], ["3.14", "$\\pi$"], ["mass times gravity", "$W = mg$"]])("%s for %s is theirs to compare", (typed, back) => {
    expect(verdict(typed, back)).toBe("unsure");
  });
  it("is never broken by half a formula", () => {
    for (const typed of ["((((", "a+", "*/", "=", "a^^b", "\\", "$"]) expect(() => judge(typed, "$a + b = c$")).not.toThrow();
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

describe("the decks in the gallery", () => {
  const decks = readdirSync(path.join(import.meta.dirname, "fixtures")).filter((f) => f.startsWith("flashcards"));
  it.each(decks)("%s: every answer it lists is right on its own card, and only there", (file) => {
    const { cards } = JSON.parse(readFileSync(path.join(import.meta.dirname, "fixtures", file), "utf8")).data as FlashcardsData;
    const sides = cards.map((c, n) => { const full = C.gapIn(c.front)?.word ?? c.back!; return { n, full, answers: C.answersOf(full, c.answers) }; });
    for (const { n, full, answers } of sides) for (const a of answers) expect([a.text, C.judge(a.text, answers, full, sides.filter((x) => x.n !== n))?.verdict]).toEqual([a.text, "right"]);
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
