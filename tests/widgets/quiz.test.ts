// The quiz: what each type of question takes and fills in (lib/widgets/kinds/quiz.ts), what the frame judges as right, nearly
// and wrong (public/widget-frame/quiz.js), and what he is told at the end.
import { readFileSync } from "node:fs";
import path from "node:path";
import { runInThisContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { checkWidget, offersOf, type QuizData } from "../../lib/widgets";

type Q = QuizData["questions"][number];
interface Logic {
  judgeTyped(typed: string, q: { question: string; answer: string[]; mistakes: { answer: string; why: string }[] }): { verdict: string; why?: string; near?: string; slip?: string };
  unitOf(text: string): { factor: number; dims: string } | null;
  standing(now: number[]): { right: number[]; off: number[] };
  scaleStep(range: [number, number], answer: number, within: number, given: number | null): number;
  judgePlace(at: [number, number], spots: { at: [number, number]; r: number; right: boolean; why?: string }[]): { right: boolean; near?: boolean; ways?: string[]; spot?: { why?: string } };
  truth(q: Q): string;
  valueText(q: object, value: number): string;
  recordText(r: object): string;
  missedText(records: object[], most?: number): string;
  allowed(q: object): number;
  holes(text: string): { holed: string; wants: string[]; extra: (t: string) => string; rows: number[][] };
  inOne(sentences: (string | null | undefined)[]): string;
  swapped(wants: string[], said: (string | null)[], rows: number[][], same: (a: string, b: string) => boolean): string[];
}
// Run as the frame runs them: classic scripts that hang what they have on the window.
const g = globalThis as unknown as { window?: unknown; widgetKinds?: { quiz: { logic: Logic } } };
g.window ??= globalThis;
for (const file of ["pure.js", "quiz.js"]) runInThisContext(readFileSync(path.join(import.meta.dirname, "../../public/widget-frame", file), "utf8"));
const L = g.widgetKinds!.quiz.logic;

const option = (text: string, right = false) => ({ text, why: `Because of ${text}.`, ...(right && { right: true }) });
const good = { question: "Which?", options: [option("a", true), option("b"), option("c")] };
const quiz = (...questions: unknown[]) => ({ kind: "quiz", title: "Q", data: { questions } });
const issues = (...questions: unknown[]) => { const c = checkWidget(quiz(...questions)); return c.ok ? "" : c.issues.join(" | "); };
const read = (question: unknown): Q => { const c = checkWidget(quiz(question)); if (!c.ok) throw new Error(c.issues.join(" | ")); return (c.spec.data as QuizData).questions[0]; };

describe("what a question may hold", () => {
  it("keeps an old quiz as it was: no type means pick one, and a missing right is false", () => {
    const q = read(good);
    expect(q).toMatchObject({ type: "one", hint: null });
    expect("options" in q && q.options.map((o) => o.right)).toEqual([true, false, false]);
  });
  it("tells the type from what the question is made of", () => {
    const why = "Because.";
    expect(read({ question: "q", options: [option("a", true), option("b", true), option("c")] }).type).toBe("many");
    expect(read({ question: "q", why, order: ["a", "b", "c"] })).toMatchObject({ type: "order", order: [{ text: "a", why: null }, { text: "b" }, { text: "c" }] });
    expect(read({ question: "q", why, pairs: [["a", "1"], ["b", "2", "look"], ["c", "3"]] })).toMatchObject({ type: "match", pairs: [{ left: "a", right: "1", why: null }, { left: "b", why: "look" }, {}] });
    expect(read({ question: "q", why, answer: "yeast" })).toMatchObject({ type: "type", answer: ["yeast"], mistakes: [] });
    expect(read({ question: "q", why, answer: 12 })).toMatchObject({ type: "type", answer: ["12"] });
    expect(read({ question: "q", why, scale: [0, 200], answer: 37 })).toMatchObject({ type: "number", within: 10, step: null, unit: null });
    expect(read({ question: "q", why, text: "a [[b]] c", extra: ["d"] })).toMatchObject({ type: "gaps", extra: [{ text: "d", why: null }], any_order: false });
    expect(read({ question: "q", why, line: [0, 1], answer: 0.75 })).toMatchObject({ type: "place", within: 0.05 });
    expect(read({ question: "q", why, drawing: { shapes: [{ circle: [50, 30, 10] }] }, spots: [{ at: [50, 30], right: true }] })).toMatchObject({ type: "place", drawing: { x: [0, 100], y: [0, 60] }, spots: [{ r: 6 }] });
    expect(read({ question: "q", why, lines: ["1 + 1 = 2", { text: "2 + 2 = 5", wrong: true }, "3 + 3 = 6"] })).toMatchObject({ type: "mistake", lines: [{ wrong: false }, { wrong: true, fix: null }, {}] });
  });
  it("takes 1 to 5 questions", () => {
    expect(issues()).toBe("data.questions: 1 to 5 questions");
    expect(issues(...Array(5).fill(good))).toBe("");
    expect(issues(...Array(6).fill(good))).toBe("data.questions: 1 to 5 questions");
  });

  const why = "Because.";
  it.each([
    ["no right option", { ...good, options: [option("a"), option("b"), option("c")] }, 'exactly one option has "right": true, and this question has 0'],
    ["two right where one is asked for", { ...good, type: "one", options: [option("a", true), option("b", true), option("c")] }, 'this question has 2; if they all fit, its type is "many"'],
    ["two options", { ...good, options: [option("a", true), option("b")] }, "3 or 4 options"],
    ["five options to pick one from", { ...good, options: [option("a", true), option("b"), option("c"), option("d"), option("e")] }, "3 or 4 options"],
    ["the same option twice", { ...good, options: [option("a", true), option("B"), option("b")] }, "two options say the same"],
    ["an option without a why", { ...good, options: [{ text: "a", right: true }, option("b"), option("c")] }, "data.questions.0.options.0.why"],
    ["many where all of them fit", { question: "q", type: "many", options: [option("a", true), option("b", true), option("c", true)] }, "this question has 3 of 3"],
    ["an order without its reason", { question: "q", order: ["a", "b", "c"] }, "data.questions.0.why: one sentence on why the answer is what it is"],
    ["two partners that read the same", { question: "q", why, pairs: [["a", "1"], ["b", "1"], ["c", "3"]] }, "two on the right say the same"],
    ["an answer off its scale", { question: "q", why, scale: [0, 10], answer: 11 }, "the answer has to be on the scale, from 0 to 10"],
    ["a scale the wrong way round", { question: "q", why, scale: [10, 0], answer: 5 }, "[low, high] with high above low"],
    ["a text without a gap", { question: "q", why, text: "no gap", extra: ["a"] }, "1 to 5 gaps, each written as [[what goes in it]], and this text has 0"],
    ["one gap and nothing to choose from", { question: "q", why, text: "a [[b]]" }, "2 or 3 words that don't fit"],
    ["an extra word that fits after all", { question: "q", why, text: "a [[b]]", extra: ["B"] }, "this word fits a gap"],
    ["a drawing with no right place", { question: "q", why, drawing: { shapes: [{ circle: [1, 1, 1] }] }, spots: [{ at: [1, 1] }] }, 'one spot has "right": true'],
    ["a shape that is two", { question: "q", why, drawing: { shapes: [{ circle: [1, 1, 1], rect: [0, 0, 1, 1] }] }, spots: [{ at: [1, 1], right: true }] }, "this one is rect and circle"],
    ["a spot outside the drawing", { question: "q", why, drawing: { shapes: [{ circle: [1, 1, 1] }] }, spots: [{ at: [120, 1], right: true }] }, "outside the drawing"],
    ["two wrong lines", { question: "q", why, lines: [{ text: "a", wrong: true }, { text: "b", wrong: true }, "c"] }, 'exactly one line has "wrong": true, and this question has 2'],
    ["a mistake that is also an answer", { question: "q", why, answer: "a", mistakes: [{ answer: "a", why }] }, "also one of the answers"],
    ["an answer nobody could type", { question: "q", why, answer: "\\frac{1}{2}" }, "as somebody would type it: 1/2 or x^2, no LaTeX"],
    ["a question that is no object", "What?", "a question is an object"],
  ])("refuses %s, and says what to change", (_, question, words) => {
    expect(issues(question)).toContain(words);
  });

  it("offers him what each quiz can take", () => {
    const spec = (...qs: unknown[]) => { const c = checkWidget(quiz(...qs)); if (!c.ok) throw new Error(c.issues.join()); return offersOf(c.spec); };
    const old = spec(good);
    expect(old.settable).toEqual({ pick: { type: "number", min: 1, max: 3 } });
    expect(old.state).toEqual(expect.arrayContaining(["question", "questions", "answered", "right", "done", "missed", "q1"]));
    expect(old.marks).toEqual(["done"]);
    const two = spec(good, { question: "q", why, scale: [-10, 40], answer: 5 });
    expect(two.settable).toMatchObject({ question: { min: 1, max: 2 }, value: { min: -10, max: 40 } });
    expect(two.actions).toEqual(["check", "hint", "show", "next", "again", "missed"]);
    expect(() => offersOf({ kind: "quiz", title: "x", data: { questions: [null, 3, { options: null }] } } as never)).not.toThrow();
  });
});

describe("a typed answer", () => {
  const judge = (typed: string, answer: string | string[], mistakes: [string, string][] = [], question = "What is it?") =>
    L.judgeTyped(typed, { question, answer: [answer].flat(), mistakes: mistakes.map(([a, why]) => ({ answer: a, why })) });

  it.each([
    ["photosynthesis", "Photosynthesis"], ["  the yeast. ", "yeast"], ["café", "cafe"], ["Oesterreich", "Österreich"], ["Osterreich", "Österreich"],
    ["rainshadow", "rain shadow"], ["well known", "well-known"], ["eggs", "egg"], ["H₂O", "H2O"], ["x²", "x^2"], ["Die Hefe", "Hefe"], ["咖啡因。", "咖啡因"],
  ])("%s is right for %s", (typed, answer) => expect(judge(typed, answer)).toEqual({ verdict: "right" }));

  it.each([
    ["200ml", "200 ml"], ["0.2 L", "200 ml"], ["0,2 litres", "200 ml"], ["200 Milliliter", "200 ml"], ["200 毫升", "200 ml"], ["16 kmh", "16 km/h"], ["16 kilometres per hour", "16 km/h"],
    ["16 Kilometer pro Stunde", "16 km/h"], ["9.81 m s^-2", "9.81 m/s²"], ["9,81 m/s2", "9.81 m/s²"], ["20 degrees Celsius", "20 °C"], ["20 C", "20 °C"], ["20°", "20 °C"], ["1.000 kg", "1000 kg"], ["1 t", "1000 kg"],
    ["1,000", "1000"], ["3 x 10^8 m/s", "300000000 m/s"], ["3e8 m/s", "300000 km/s"], ["1/2", "0.5"], ["½", "0.5"], ["50%", "0.5"], ["v = 16 km/h", "16 km/h"], ["−5 °C", "-5 °C"], ["3.14", "3.14159"], ["4 square metres", "4 m²"],
    ["12 Joule", "12 N m"], ["$5", "5 $"], ["7 apples", "7 apple"],
    // Said with more around the number than was asked for, or with less where it says nothing.
    ["8 legs", "8"], ["46 chromosomes", "46"], ["12 km", "12"], ["78%", "78"], ["in 1789", "1789"], ["5th", "5"], ["12", "12 apples"], ["2·x", "2x"],
    // In words, and in the other ways people write numbers.
    ["four", "4"], ["vier", "4"], ["四", "4"], ["84 million", "84,000,000"], ["8400万", "84,000,000"], ["minus 3", "-3"], ["10³", "1000"],
    ["1 1/2", "1.5"], ["1½", "3/2"], ["1 h 30 min", "90 min"], ["1h30", "90 min"], ["1 m 20 cm", "1.2 m"], ["12 kms", "12 km"], ["5 euros", "5 €"], ["£5", "5 pounds"],
    // Rounded well, or more exact than the answer we have.
    ["6.02 x 10^23", "6.022e23"], ["13.846 km/h", "13.8 km/h"], ["1/3", "0.33"], ["1/6", "0.17"], ["299792 km/s", "300000 km/s"], ["33.3%", "1/3"], ["13.5", "13.45"], ["2.68", "2.675"],
  ])("%s is right for %s", (typed, answer) => expect(judge(typed, answer).verdict).toBe("right"));

  it.each([
    ["Die Hefe", "Hefe"], ["Romeo & Juliet", "Romeo and Juliet"], ["xray", "X-ray"], ["vitamin c", "Vitamin-C"], ["July 14, 1789", "14 July 1789"], ["Sept 11, 2001", "11 September 2001"],
  ])("%s is right for %s, however it's written", (typed, answer) => expect(judge(typed, answer).verdict).toBe("right"));

  it("takes a slip of the finger for right, and says how it's spelled", () => {
    expect(judge("photosynthsis", "photosynthesis")).toEqual({ verdict: "right", slip: "photosynthesis" });
    expect(judge("phtoosynthesis", "photosynthesis").verdict).toBe("right");
    expect(judge("photosynthesas", "photosynthesis").verdict).toBe("nearly");
  });
  it.each([
    ["fotosynthesis", "photosynthesis", "spelling"], ["16", "16 km/h", "unit"], ["9.8 m/s²", "9.81 m/s²", "round"], ["carbon", "carbon dioxide", "part"], ["I think it is yeast", "yeast", "more"], ["光和作用", "光合作用", "character"],
    ["2/4", "1/2", "reduce"], ["6:8", "3:4", "reduce"], ["78", "78%", "unit"], ["14 July", "14 July 1789", "part"], ["12 pears", "12 apples", "after"], ["2^3", "8", "form"], ["300000 km/s", "299792 km/s", "round"], ["13.4", "13.45", "round"],
  ])("%s is nearly right for %s: %s", (typed, answer, near) => expect(judge(typed, answer)).toEqual({ verdict: "nearly", near }));

  it.each([["200 g", "200 ml", "unitwrong"], ["2500 m", "250 m", "scale"], ["-5", "5", "sign"]])("%s for %s is wrong, and it can say why: %s", (typed, answer, near) => expect(judge(typed, answer)).toEqual({ verdict: "wrong", near }));

  it.each([
    ["increase", "decrease"], ["hyperthermia", "hypothermia"], ["asymmetric", "symmetric"], ["mitosis", "meiosis"], ["iron", "ion"], ["1798", "1789"], ["10", "100"], ["not yeast", "yeast"], ["CO2", "CO"], ["salt", "yeast"], ["不是咖啡因", "咖啡因"],
    ["ascending", "descending"], ["afferent", "efferent"], ["emigration", "immigration"], ["adsorption", "absorption"], ["it doesn't increase", "increase"],
    ["11/2", "1 1/2"], ["2 3", "23"], ["2x-3", "2x+3"], ["3x+1", "3x+2"], ["1788", "1789"], ["1789", "1800"], ["366 days", "365 days"], ["3.4", "3"], ["5 or 6", "5"], ["1 h 20 min", "90 min"], ["15 July 1789", "14 July 1789"], ["500 kg", "500 g"],
  ])("%s is never taken for %s", (typed, answer) => expect(judge(typed, answer).verdict).toBe("wrong"));

  it("doesn't take what the question gives for an answer to it", () => {
    expect(judge("2 m", "200 cm", [], "Write 2 m in cm.")).toEqual({ verdict: "nearly", near: "form" });
    expect(judge("10 m/s", "36 km/h", [], "How fast is 10 m/s in km/h?")).toEqual({ verdict: "nearly", near: "form" });
    expect(judge("6/8", "3/4", [["6/8", "Divide both by 2."]], "Simplify 6/8.")).toEqual({ verdict: "wrong", why: "Divide both by 2." });
    expect(judge("200 cm", "2 m", [], "How tall is the door?")).toEqual({ verdict: "right" });
    expect(judge("12 m", "1200 cm", [], "A wall of 112 m gets 12 mm of paint.")).toEqual({ verdict: "right" });
  });
  it("reads an answer the writer put in maths marks", () => expect(judge("3", "$3$").verdict).toBe("right"));

  it("lets a mistake the writer named win over its own forgiveness", () => {
    const named: [string, string][] = [["adsorption", "That's on the surface."]];
    expect(judge("adsorption", "absorption", named)).toEqual({ verdict: "wrong", why: "That's on the surface." });
    expect(judge("Adsorbtion", "absorption", named)).toEqual({ verdict: "wrong", why: "That's on the surface." });
    expect(judge("absorption", "absorption", named)).toEqual({ verdict: "right" });
    expect(judge("9 km per h", "16 km/h", [["9 km/h", "Times, not divided."]]).why).toBe("Times, not divided.");
  });
  it("knows a unit in its many spellings, and says when it doesn't", () => {
    expect(L.unitOf("km/h")).toEqual({ factor: 1000 / 3600, dims: "m:1 s:-1" });
    expect(L.unitOf("Quadratmeter")).toEqual(L.unitOf("m²"));
    expect(L.unitOf("kWh")!.factor).toBe(3.6e6);
    expect(L.unitOf("apples")).toBeNull();
  });
});

describe("the other types", () => {
  it("order: only a card at its own number is right, and what is merely shifted isn't one that has to move", () => {
    expect(L.standing([0, 1, 2, 3])).toEqual({ right: [0, 1, 2, 3], off: [] });
    // The first one lies last: the others are in order, but none at its number.
    expect(L.standing([1, 2, 3, 4, 0])).toEqual({ right: [], off: [0] });
    expect(L.standing([0, 3, 1, 2])).toEqual({ right: [0], off: [3] });
    // Mix, Shape, Let it rise, Bake, Knead: rising really is third, shaping isn't second.
    expect(L.standing([0, 3, 2, 4, 1])).toEqual({ right: [0, 2], off: [1, 3] });
    expect(L.standing([2, 1, 0])).toEqual({ right: [1], off: [0, 2] });
  });
  it("order: names one that has to move whenever anything is wrong, and never one at its number", () => {
    const orders = (list: number[]): number[][] => (list.length < 2 ? [list] : list.flatMap((x, i) => orders(list.toSpliced(i, 1)).map((rest) => [x, ...rest])));
    for (const now of orders([0, 1, 2, 3, 4, 5])) {
      const { right, off } = L.standing(now);
      expect(right, now.join()).toEqual(now.filter((v, i) => v === i));
      expect(off.length > 0, now.join()).toBe(right.length < now.length);
      expect(off.some((v) => right.includes(v)), now.join()).toBe(false);
      // Where only one is named, moving that one is really all it takes.
      if (off.length === 1) expect(now.filter((v) => v !== off[0]).toSpliced(off[0], 0, off[0]), now.join()).toEqual(now.toSorted());
    }
  });
  it("scale: about a hundred round stops, one of which counts as right", () => {
    expect(L.scaleStep([0, 100], 37, 5, null)).toBe(1);
    expect(L.scaleStep([0, 1], 0.75, 0.05, null)).toBe(0.01);
    expect(L.scaleStep([0, 10], 3.1, 0, null)).toBe(0.1);
    expect(L.scaleStep([1900, 2000], 1969, 0, 0.5)).toBe(0.5);
  });
  it("scale: never finer than a finger can set, and then the stop nearest to the answer counts", () => {
    const q = (answer: number, within: number, step: number | null = null) => ({ type: "number", scale: [0, 1000], answer, within, step });
    expect(L.scaleStep([0, 1000], 312, 0, null)).toBe(10);
    expect(L.allowed(q(312, 0))).toBe(5);
    expect(L.allowed(q(312, 25))).toBe(25);
    expect(L.allowed(q(33, 1, 50))).toBe(25);
  });
  it("puts sentences one after the other the way their language does", () => {
    expect(L.inOne(["It isn't there.", undefined, "Look higher."])).toBe("It isn't there. Look higher.");
    expect(L.inOne(["不在那里。", null, "往上看。"])).toBe("不在那里。往上看。");
  });
  it("writes a value with its unit the way people do", () => {
    const q = { type: "number", scale: [0, 100], answer: 37.5, within: 2, step: null };
    expect(L.valueText({ ...q, unit: "°C" }, 37.5)).toBe("37.5 °C");
    expect(L.valueText({ ...q, unit: "°" }, 40)).toBe("40°");
    expect(L.valueText({ ...q, unit: null }, 40)).toBe("40");
  });
  it("place: a right spot wins, a wrong one gives its reason, and elsewhere it says which way", () => {
    const spots = [{ at: [50, 30] as [number, number], r: 6, right: true }, { at: [60, 30] as [number, number], r: 6, right: false, why: "No." }];
    expect(L.judgePlace([55, 30], spots).right).toBe(true);
    // Also inside a wrong spot it knows the way, for a spot without a reason of its own.
    expect(L.judgePlace([63, 30], spots)).toMatchObject({ right: false, spot: { why: "No." }, ways: ["left"] });
    expect(L.judgePlace([41, 30], spots)).toEqual({ right: false, near: true, ways: ["right"] });
    expect(L.judgePlace([10, 60], spots)).toEqual({ right: false, near: false, ways: ["right", "down"] });
  });
  it("gaps: what goes into a formula is maths, and so is what doesn't when every gap is in one", () => {
    const mixed = L.holes("$v = \\frac{[[d]]}{[[t]]}$, with $t$ the [[time]]");
    expect(mixed.wants).toEqual(["$d$", "$t$", "time"]);
    expect(mixed.extra("speed")).toBe("speed");
    expect(L.holes("$F = [[m]] a$").extra("v")).toBe("$v$");
  });
  it("gaps: a word in a formula stays a word", () => {
    const h = L.holes("$\\text{speed} = \\frac{[[distance]]}{[[travel time]]}$");
    expect(h.wants).toEqual(["distance", "travel time"]);
    expect([h.extra("mass"), h.extra("m"), h.extra("v_0"), h.extra("\\text{mass}"), h.extra("质量")]).toEqual(["mass", "$m$", "$v_0$", "$\\text{mass}$", "质量"]);
  });
  it("gaps: knows which words stand in a list, and what each gap wants once two of them are swapped", () => {
    expect(L.holes("Plants take in [[water]], [[light]] and [[carbon dioxide]] and give off [[oxygen]].").rows).toEqual([[0, 1, 2]]);
    expect(L.holes("$F = [[m]] \\cdot [[a]]$").rows).toEqual([[0, 1]]);
    expect(L.holes("$v = \\frac{[[d]]}{[[t]]}$").rows).toEqual([]);
    expect(L.holes("植物需要[[水]]、[[光]]和[[二氧化碳]]。").rows).toEqual([[0, 1, 2]]);
    expect(L.holes("The [[heart]] pumps [[blood]].").rows).toEqual([]);
    const same = (a: string, b: string) => a === b;
    expect(L.swapped(["a", "b", "c", "d"], ["b", "a", "c", "d"], [[0, 1, 2]], same)).toEqual(["b", "a", "c", "d"]);
    expect(L.swapped(["a", "b", "c", "d"], ["d", "a", null, "c"], [[0, 1, 2]], same)).toEqual(["b", "a", "c", "d"]);
  });
  it("says the right answer in words for each of them", () => {
    const why = "w";
    expect(L.truth(read(good))).toBe("a");
    expect(L.truth(read({ question: "q", why, order: ["a", "b", "c"] }))).toBe("a → b → c");
    expect(L.truth(read({ question: "q", why, pairs: [["a", "1"], ["b", "2"], ["c", "3"]] }))).toBe("a – 1; b – 2; c – 3");
    expect(L.truth(read({ question: "q", why, scale: [0, 100], answer: 37, unit: "°C" }))).toBe("37 °C");
    expect(L.truth(read({ question: "q", why, text: "a [[b]] and [[c]]" }))).toBe("b, c");
    expect(L.truth(read({ question: "q", why, lines: ["a", { text: "b", wrong: true, fix: "B" }, "c"] }))).toBe("B");
  });
});

describe("what he hears at the end", () => {
  const record = (n: number, first: object | null, more = {}) => ({ n, q: { question: `Why is question ${n} the way it is?` }, first, fixed: false, ...more });
  const miss = (text: string, sure: boolean | null) => ({ text, right: false, sure, hinted: false, shown: false });

  it("names each question's first answer and how sure they were", () => {
    expect(L.recordText(record(1, null))).toBe("open");
    expect(L.recordText(record(1, { text: "a", right: true, sure: false, hinted: true, shown: false }))).toBe("right, not sure, after a hint");
    expect(L.recordText(record(1, miss("the Sun is closer", true)))).toBe("wrong, sure: “the Sun is closer”");
    expect(L.recordText(record(1, miss("x", null), { fixed: true }))).toBe("wrong: “x”; right when done again");
    expect(L.recordText(record(1, { text: "", right: false, sure: null, hinted: false, shown: true }))).toBe("asked to see the answer");
  });
  it("puts what they were sure of first, and has the questions' words when there is room", () => {
    const text = L.missedText([record(1, miss("cold", false)), record(2, { text: "ok", right: true, sure: true }), record(3, miss("closer", true))]);
    expect(text).toBe("3 “Why is question 3 the way it is?”: said “closer”, sure; 1 “Why is question 1 the way it is?”: said “cold”, not sure");
    expect(L.missedText([record(1, { text: "ok", right: true, sure: true })])).toBe("nothing");
  });
  it("stays short enough for the note, however much they missed and wrote", () => {
    const all = [1, 2, 3, 4, 5].map((n) => record(n, miss("a very long answer ".repeat(12), true)));
    const text = L.missedText(all);
    expect(text.length).toBeLessThanOrEqual(190);
    for (const n of [1, 2, 3, 4, 5]) expect(text).toContain(`${n}: said`);
    expect(L.recordText(all[0]).length).toBeLessThanOrEqual(200);
  });
});
