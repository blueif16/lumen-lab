// A try at a widget becomes a question that can be asked by itself on another day (lib/widgets/asked.ts): made from the
// widget's own data, in its own language, and null where nobody could answer it without the widget.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Try, WidgetSpec } from "../../lib/board/types";
import { checkWidget } from "../../lib/widgets";
import { questionOf } from "../../lib/widgets/asked";
import { plainText } from "../../lib/widgets/plain";

const DIR = path.join(import.meta.dirname, "fixtures");
function fixture(name: string): WidgetSpec {
  const checked = checkWidget(JSON.parse(fs.readFileSync(path.join(DIR, `${name}.json`), "utf8")));
  if (!checked.ok) throw new Error(checked.issues.join("; "));
  return checked.spec;
}
const quiz = (question: Record<string, unknown>): WidgetSpec => {
  const checked = checkWidget({ kind: "quiz", title: "Test", data: { questions: [question] } });
  if (!checked.ok) throw new Error(checked.issues.join("; "));
  return checked.spec;
};
const missedIt: Omit<Try, "q"> = { picked: null, right: false, nth: 1 };
/** The question, the right answer, and the wrong ones. */
function ask(widget: WidgetSpec, q: string, tried: Partial<Try> = {}, labels?: (part: string) => string | null) {
  const made = questionOf(widget, { ...missedIt, q, ...tried }, labels);
  return made && { text: made.text, right: made.options.filter((o) => o.right).map((o) => o.label), wrong: made.options.filter((o) => !o.right).map((o) => o.label), why: made.options[0].reply };
}

describe("a quiz", () => {
  it("asks a question with options as it stands, with what each option says when it's picked", () => {
    const made = questionOf(fixture("quiz"), { ...missedIt, q: "q2" })!;
    expect(made.text).toBe("When it's summer in Europe, which season is it in Australia?");
    expect(made.options.map((o) => [o.label, o.right])).toEqual([["Winter", true], ["Summer as well", false], ["Spring", false]]);
    expect(made.options.every((o) => o.reply.length > 10)).toBe(true);
  });
  it("asks for the whole set where several are right, and never offers a part of it as wrong", () => {
    expect(ask(fixture("quiz-bread"), "q4")).toMatchObject({ right: ["A warmer kitchen; More yeast"], wrong: ["More yeast; More salt", "A warmer kitchen; Dough straight from the fridge"] });
  });
  it("names one of those that fit where the whole set is too long for a button, so nothing that counts is cut off", () => {
    const long = (n: number) => `Something that fits, number ${n}, said in a good many words`;
    const made = ask(quiz({ question: "Which of these fit?", type: "many", options: [1, 2, 3].map((n) => ({ text: long(n), right: true, why: "It fits." })).concat([{ text: "This one", right: false, why: "It doesn't." }]) }), "q1")!;
    expect(made).toMatchObject({ right: [long(1)], wrong: ["This one"] });
  });
  it("asks for one place of an order, after the things that come before it, each in full", () => {
    expect(ask(fixture("quiz-bread"), "q2.3")).toMatchObject({
      text: "Put the steps in the order a baker does them: Mix flour, water, yeast and salt → Knead the dough → ___", right: ["Let it rise"], wrong: ["Shape the loaf", "Bake it"], why: "The yeast needs time, and a net to blow up.",
    });
    expect(ask(fixture("quiz-bread"), "q2.1")).toMatchObject({ text: "Put the steps in the order a baker does them: ___ → Knead the dough", right: ["Mix flour, water, yeast and salt"], wrong: ["Let it rise", "Shape the loaf", "Bake it"] });
    expect(ask(fixture("quiz-bread"), "q2.5")).toBeNull(); // the last one follows by itself
  });
  it("shows the whole working where one line of it is wrong, numbered and in its order", () => {
    const made = questionOf(fixture("quiz-trip"), { ...missedIt, q: "q3" })!;
    expect(made.options.map((o) => [o.label, o.right])).toEqual([["(1) The ride: d = 18 km, t = 1 h 30 min", false], ["(2) t = 1.3 h", true], ["(3) v = d / t = 18 / 1.3", false], ["(4) v ≈ 13.8 km/h", false]]);
    expect(made.options[1].reply).toBe("t = 1.5 h. 30 minutes are half an hour, so 1 h 30 min is 1.5 h. With that the speed is 12 km/h.");
    const lines = Array.from({ length: 7 }, (_, i) => ({ text: `$a = ${i}$`, wrong: i === 5 }));
    expect(questionOf(quiz({ question: "Which line is wrong?", lines, why: "It is." }), { ...missedIt, q: "q1" })!.options).toHaveLength(7);
    expect(ask(quiz({ question: "Which line is wrong?", lines: [...lines.slice(3), { text: "A line that is far too long for a button, so nobody could read what stands at its end" }], why: "It is." }), "q1")).toBeNull();
  });
  it("puts a full stop between two reasons, and no space where the language has none", () => {
    expect(ask(fixture("quiz-chinese"), "q3")!.why).toBe("红茶是全发酵的，所以汤色偏红。乌龙茶只发酵一部分，味道在绿茶和红茶之间。");
  });
  it("puts what is asked into the question's own sentence, which is the one he shows over the answers", () => {
    expect(ask(fixture("quiz-german"), "q3.4")!.text).toBe("Welche Größe gehört zu welcher Einheit: Bremskraft?");
    expect(ask(fixture("quiz-chinese"), "q2.2")!.text).toBe("把泡茶的步骤排好：把水烧开 → ___");
    const pairs = ["It beats faster.", "Wait…", "Rest"].map((left, i) => ({ left, right: `Thing ${i}` }));
    const text = (question: string, n: number) => ask(quiz({ question, pairs, why: "It is." }), `q1.${n}`)!.text;
    expect(text("What does it lead to?", 1)).toBe("What does it lead to: It beats faster.");
    expect(text("Think first. Match them", 3)).toBe("Think first. Match them: Rest");
    expect(ask(quiz({ question: "Wait and fill the gap…", text: "It is [[red]].", extra: ["blue"], why: "It is." }), "q1")!.text).toBe("Wait and fill the gap… It is ___.");
  });
  it("asks for the one pair or gap they got wrong", () => {
    expect(ask(fixture("quiz-trip"), "q5.1")).toMatchObject({ text: "Match each trip with its usual speed: Walking", right: ["5 km/h"], wrong: ["18 km/h", "50 km/h", "300 km/h"] });
    expect(ask(fixture("quiz-mountain"), "q3.1")!.text).toBe("What is the weather like on the two sides? The side facing the wind is ___ and wet, and the far side is warm and dry.");
  });
  it("reads maths as letters", () => {
    expect(ask(fixture("quiz-trip"), "q1.1")!.text).toContain("v = ___/t");
  });
  it("gives a number its unit, and other places on the scale that are clearly not it", () => {
    const { right, wrong } = ask(fixture("quiz-bread"), "q3")!;
    expect(right).toEqual(["95 °C"]);
    expect(wrong).toHaveLength(3);
    expect(wrong.every((w) => / °C$/.test(w) && Math.abs(parseFloat(w) - 95) > 10)).toBe(true);
  });
  it("offers a typed answer against the mistakes it knows, and against their own where it knows none", () => {
    expect(ask(fixture("quiz-mountain"), "q2")).toMatchObject({ right: ["rain shadow"], wrong: ["desert"] });
    const bare = quiz({ type: "type", question: "What is the capital of Australia?", answer: ["Canberra"], why: "It was built to be the capital." });
    expect(ask(bare, "q1")).toBeNull(); // only the right answer: nothing to pick from
    expect(ask(bare, "q1", { picked: "Sydney" })).toMatchObject({ right: ["Canberra"], wrong: ["Sydney"] });
    expect(ask(bare, "q1", { picked: "Canberra", right: true, nth: 2, missed: ["Sydney"] })).toMatchObject({ right: ["Canberra"], wrong: ["Sydney"] });
  });
  it("asks for no place on a drawing or a number line, because neither is there on another day", () => {
    expect(ask(fixture("quiz-mountain"), "q1", { picked: "The far side" })).toBeNull();
    expect(ask(fixture("quiz-trip"), "q4", { picked: "0.5" })).toBeNull();
  });
});

describe("cards", () => {
  it("asks for the back, or the word of a gap", () => {
    expect(ask(fixture("flashcards-chinese"), "card3")).toMatchObject({ text: "光合作用放出的气体是什么？", right: ["氧气（O₂）"] });
    expect(ask(fixture("flashcards-gaps"), "card1")).toMatchObject({ text: "Blood comes back from the body into the right ___.", right: ["atrium"] });
  });
  it("says what the deck is about where a card has only a word on it", () => {
    expect(ask(fixture("flashcards-words"), "card2")).toMatchObject({ text: "In der Küche: German kitchen words: the knife", right: ["das Messer"] });
    expect(ask(fixture("flashcards-words"), "back2")).toMatchObject({ text: "In der Küche: German kitchen words: das Messer", right: ["the knife"] });
  });
  it("keeps none that shows a picture, which isn't there on another day", () => {
    expect(ask(fixture("flashcards-pictures"), "card1")).toBeNull();
  });
});

describe("steps, a timeline and a map", () => {
  it("asks for the next line, or its gap, after the line before it", () => {
    expect(ask(fixture("steps-physics"), "p1.l4")).toMatchObject({ right: ["40"], wrong: ["4", "1000"] });
    expect(ask(fixture("steps-physics"), "p1.l4")!.text).toMatch(/→ s = ___ m$/);
    expect(ask(fixture("steps-equation"), "p1.l3")).toMatchObject({ right: ["Take 6 from both sides"] });
  });
  it("asks nothing about a program that can't be seen, or about a line that was only shown", () => {
    expect(ask(fixture("steps-code"), "p1.l4")).toBeNull();
    expect(ask(fixture("steps-physics"), "p1.l1")).toBeNull();
  });
  it("tells the first problem with a line of the second, which leans on it", () => {
    const made = ask(fixture("steps-german"), "p2.l2")!;
    expect(made.text).toMatch(/^Setze den Satz ins Passiv: „Die Straßenbahngesellschaft renoviert den Hauptbahnhof.“ Jetzt du: „Der Bäcker verkaufte die Brötchen.“ /);
  });
  it("asks nothing where the problem doesn't fit beside the line, because its numbers would be missing", () => {
    const long = structuredClone(fixture("steps-physics"));
    long.data.problem = `${long.data.problem} ${"It is a long story. ".repeat(12)}`;
    expect(ask(long, "p1.l4")).toBeNull();
  });
  it("asks where an event goes among its neighbours", () => {
    expect(ask(fixture("timeline-moon"), "event.fire")).toMatchObject({
      text: "From a promise to the Moon: ___ → The Apollo 1 fire → ___", right: ["Kennedy's promise → The Apollo 1 fire → Apollo 8 circles the Mo…"],
    });
  });
  it("asks for the link between two ideas, or the idea that was left open", () => {
    expect(ask(fixture("concepts-bread"), "link2")).toMatchObject({ text: "Yeast ___ Gas bubbles", right: ["gives off"], wrong: ["needs", "is made of"] });
    expect(ask(fixture("concepts-bread"), "link6", { picked: "Yeast → Gas bubbles" })).toBeNull(); // "Draw that link."
  });
});

describe("a 3D lab's practice", () => {
  const lab = { kind: "lab", title: "The heart", data: { stage: "3d", explore: { model: "heart", parts: [{ name: "aorta", label: "The aorta", about: "Out to the body." }], practice: [
    { part: "aorta", ask: "Which vessel takes the blood to the body?", why: null }, { part: "left_ventricle", ask: null, why: null }, { part: "right_atrium", ask: "Where does the blood come in?", why: null },
  ] } } } as unknown as WidgetSpec;
  it("asks its questions by the names of the parts, from the lab or the model", () => {
    const labels = (p: string) => ({ left_ventricle: "Left ventricle", right_atrium: "Right atrium" })[p] ?? null;
    expect(ask(lab, "find1", { picked: "Pulmonary artery" }, labels)).toEqual({ text: "Which vessel takes the blood to the body?", right: ["The aorta"], wrong: ["Pulmonary artery", "Left ventricle", "Right atrium"], why: "Out to the body." });
    expect(ask(lab, "find2", {}, labels)).toBeNull(); // "Tap the left ventricle" gives the answer away
  });
});

describe("whatever the widget", () => {
  /** Everything a frame could name in it. */
  const refs = (w: WidgetSpec) => {
    const d = w.data as Record<string, unknown[]>;
    const each = (list: unknown[] | undefined, name: string) => (list ?? []).map((_, i) => `${name}${i + 1}`);
    return [
      ...each(d.questions, "q"), ...each(d.questions, "q").flatMap((q) => [1, 2, 3].map((n) => `${q}.${n}`)), ...each(d.cards, "card"), ...each(d.cards, "back"),
      ...each(d.lines, "p1.l"), ...each(d.lines, "p2.l"), ...((d.events ?? []) as { id: string }[]).map((e) => `event.${e.id}`),
      ...((d.ideas ?? []) as { id: string }[]).map((e) => `idea.${e.id}`), ...each(d.links, "link"),
    ];
  };
  const all = fs.readdirSync(DIR).map((f) => f.replace(/\.json$/, "")).filter((f) => checkWidget(JSON.parse(fs.readFileSync(path.join(DIR, `${f}.json`), "utf8"))).ok);

  it("has one right answer, one to three wrong ones or all the lines of a working, and words a button and a voice can say", () => {
    let made = 0;
    for (const name of all) for (const q of refs(fixture(name))) {
      const got = questionOf(fixture(name), { ...missedIt, q });
      if (!got) continue;
      made++;
      const at = `${name} ${q}`, labels = got.options.map((o) => o.label);
      expect(got.options.filter((o) => o.right), at).toHaveLength(1);
      expect(labels.length, at).toBeGreaterThan(1);
      expect(labels.length, at).toBeLessThan(labels[0].startsWith("(1) ") ? 8 : 5);
      expect(new Set(labels.map((l) => l.toLowerCase())).size, at).toBe(labels.length);
      expect(Math.max(...labels.filter(() => !/^(card|back)/.test(q)).map((l) => l.length), 0), at).toBeLessThanOrEqual(80);
      expect([got.text, ...labels, ...got.options.map((o) => o.reply)].join(" "), at).not.toMatch(/\$|\\|\*\*|\{\{|\[\[/);
    }
    expect(made).toBeGreaterThan(80);
  });
  it("asks nothing for a name the widget doesn't have, or for a kind that has no right answer", () => {
    for (const [name, q] of [["quiz", "q9"], ["quiz", "card1"], ["quiz", "x"], ["flashcards", "card40"], ["timeline-moon", "event.nothing"], ["concepts-bread", "link0"], ["steps-physics", "p7.l2"], ["graph-area", "q1"], ["image-plain", "q1"], ["lab-area", "find1"]])
      expect(questionOf(fixture(name), { ...missedIt, q }), `${name} ${q}`).toBeNull();
  });
});

describe("maths as letters", () => {
  it.each([
    ["$x^2 + \\frac{1}{2}$", "x² + 1/2"], ["$\\frac{a+b}{2}$", "(a+b)/2"], ["$v_0 \\approx 3 \\cdot 10^{8}\\ \\mathrm{m/s}$", "v₀ ≈ 3 · 10⁸ m/s"], ["$\\sqrt{2ab}$", "√(2ab)"], ["$\\frac{v^2}{2a}$", "v²/(2a)"],
    ["It costs **5 €** and $H_2O$", "It costs 5 € and H₂O"], ["a_b stays", "a_b stays"],
  ])("%s", (tex, plain) => expect(plainText(tex)).toBe(plain));
  it("gives up on what has to be drawn, rather than show its code", () => {
    expect(plainText("$\\begin{pmatrix}1\\\\2\\end{pmatrix}$")).toBeNull();
  });
});
