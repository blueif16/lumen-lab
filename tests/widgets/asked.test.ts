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
  it("asks for an order by whole orders, and keeps every step readable", () => {
    const { right, wrong } = ask(fixture("quiz-chinese"), "q2")!;
    expect(right[0].split(" → ")).toHaveLength(5);
    expect(new Set([...right, ...wrong].map((l) => l.split(" → ").toSorted().join())).size).toBe(1); // the same steps every time
  });
  it("asks for the one pair or gap they got wrong", () => {
    expect(ask(fixture("quiz-trip"), "q5.1")).toMatchObject({ text: "Match each trip with its usual speed. Walking", right: ["5 km/h"], wrong: ["18 km/h", "50 km/h", "300 km/h"] });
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
  it("asks for a place on a drawing by the names the drawing gives", () => {
    expect(ask(fixture("quiz-mountain"), "q1")).toMatchObject({ right: ["The side facing the wind"], wrong: ["The far side", "The sea", "The valley"] });
  });
});

describe("cards", () => {
  it("asks for the back, or the word of a gap", () => {
    expect(ask(fixture("flashcards-words"), "card2")).toMatchObject({ text: "the knife", right: ["das Messer"] });
    expect(ask(fixture("flashcards-words"), "back2")).toMatchObject({ text: "das Messer", right: ["the knife"] });
    expect(ask(fixture("flashcards-gaps"), "card1")).toMatchObject({ text: "Blood comes back from the body into the right ___.", right: ["atrium"] });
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
  it("asks where an event goes among its neighbours", () => {
    expect(ask(fixture("timeline-moon"), "event.fire")).toMatchObject({
      text: "From a promise to the Moon: The Apollo 1 fire?", right: ["Kennedy's promise → The Apollo 1 fire → Apollo 8 circles the Mo…"],
    });
  });
  it("asks for the link between two ideas, or the idea that was left open", () => {
    expect(ask(fixture("concepts-bread"), "link2")).toMatchObject({ text: "Yeast ___ Gas bubbles", right: ["gives off"], wrong: ["needs", "is made of"] });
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

  it("has one right answer, one to three wrong ones, and words a button and a voice can say", () => {
    let made = 0;
    for (const name of all) for (const q of refs(fixture(name))) {
      const got = questionOf(fixture(name), { ...missedIt, q });
      if (!got) continue;
      made++;
      const at = `${name} ${q}`, labels = got.options.map((o) => o.label);
      expect(got.options.filter((o) => o.right), at).toHaveLength(1);
      expect(labels.length, at).toBeGreaterThan(1);
      expect(labels.length, at).toBeLessThan(5);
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
