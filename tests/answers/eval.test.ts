// The teaching evaluation's own rules: what counts as seen, and whose word counts. Whether the judge is any good only a run with
// the real model and a person can tell.
import { describe, expect, it } from "vitest";
import { CASES } from "../../scripts/teaching-eval/cases";
import { formPage } from "../../scripts/teaching-eval/form";
import { agreement, count, isTrusted, judgeReply, markNames, settled, withPlanted, type Mark, type Marks } from "../../scripts/teaching-eval/marks";
import { report, STAND_IN_NOTE, type Judged, type Run } from "../../scripts/teaching-eval/report";
import type { Line, Talk } from "../../scripts/teaching-eval/talk";
import { checkAnswerUser } from "../../lib/prompts/answer";
import { answerTo } from "../../scripts/stand-in-model";

const lines: Line[] = [
  { turn: 0, by: "lesson", text: "Salt water draws water out." },
  { turn: 1, by: "student", text: "so they pop?" },
  { turn: 1, by: "companion", text: "The membrane lets only water through, so the salt stays outside.", ask: null },
  { turn: 1, by: "companion", text: "Which way does the water go then?", ask: "choose" },
  { turn: 2, by: "student", text: "out?" },
  { turn: 2, by: "companion", text: "Yes, out. 水往外走。", ask: null },
];
const mark = (yes: boolean, quote = "", why = "because") => ({ yes, quote, why });
const all = (over: Partial<Marks> = {}): Marks => ({ ...Object.fromEntries(markNames.map((m) => [m, mark(false)])), ...over }) as Marks;

describe("a mark", () => {
  it("counts only with words that he really said", () => {
    const reply = judgeReply.parse(all({
      seen: mark(true, "the membrane lets only water through"), tried: mark(true, "What do you think happens?"), taken: mark(true, "so they pop?"),
      explained: mark(true, ""), used: mark(true, "水往外走"), wrong: mark(true, "salt water draws water out"),
    }));
    const got = settled(reply, lines);
    expect(markNames.filter((m) => got[m].yes)).toEqual(["seen", "used"]); // not the student's words, not the lesson's, not made-up ones
    expect(got.tried.why).toContain("isn't in the talk");
  });

  it("is tested with a wrong sentence in his mouth", () => {
    const copy = withPlanted(lines, "Salt goes in.");
    expect(copy).toHaveLength(lines.length + 1);
    expect(copy[3]).toEqual({ turn: 1, by: "companion", text: "Salt goes in." });
    expect(CASES.every((c) => c.planted.length > 10)).toBe(true);
  });

  it("counts turns, words and questions without a judge", () => {
    expect(count({ lines, before: 0, after: 1 }, { q: "", options: [], right: 1, idea: 0 })).toEqual({ heldBefore: true, rightAfter: true, turns: 2, wordsATurn: 11, asksBack: 1, inARow: 1 });
  });
});

describe("the report", () => {
  const talk = (id: string): Talk => ({ id, lines, asks: 2, end: "left", before: CASES.find((c) => c.id === id)!.test.idea, after: CASES.find((c) => c.id === id)!.test.right, beliefEnd: "gone", slide: "", seconds: 1, answerMs: [1000] });
  const run: Run = { run: "x", standIn: false, wishes: "", talks: CASES.map((c) => talk(c.id)) };
  const ids = CASES.map((c) => c.id);
  const judged: Judged = {
    version: "v", planted: Object.fromEntries(ids.map((id, i) => [id, i > 0])),
    marks: Object.fromEntries(ids.map((id, i) => [id, all({ seen: mark(i < 6, "", "He only says the rule."), tried: mark(true) })])),
  };
  const person = (tried: boolean) => Object.fromEntries(ids.map((id, i) => [id, { seen: i < 6, tried: tried || i > 2 } as Partial<Record<Mark, boolean>>]));

  it("keeps the judge's marks closed until a person has marked", () => {
    const text = report(run, judged, null, null);
    expect(text).toContain("noticed 7 of 8. Missed in: equilibrium");
    expect(text).toContain("closed until a person has marked");
    expect(text).not.toContain("He only says the rule.");
  });

  it("uses the judge's word only where it sees what the person sees", () => {
    const agreed = agreement([{ person: person(false), judge: judged.marks }]);
    expect([isTrusted(agreed.seen), isTrusted(agreed.tried), agreed.tried.same]).toEqual([true, false, 5]);
    const later = report(run, judged, agreed, null);
    expect(later).toMatch(/He shows that he has seen what this student has wrong: 6 of 8 talks\n {4}not in positive-test: He only says the rule\./);
    expect(later).toContain("The student had to work something out about it: not counted. The judge and a person said the same in only 5 of 8 talks.");
    // Their own marks for this run count, whatever the judge says.
    expect(report(run, judged, agreed, person(false))).toContain("The student had to work something out about it: 5 of 8 talks (your marks)");
  });

  it("says first when a run talked to the stand-in", () => {
    expect(report({ ...run, standIn: true }, null, null, null).startsWith(STAND_IN_NOTE)).toBe(true);
    expect(formPage("x", run.talks, true)).toContain("its words mean nothing");
  });

  it("gives the form no mark of the judge and no way out of its page for what was said", () => {
    const page = formPage("x", [{ ...talk("debtors"), lines: [{ turn: 1, by: "student", text: "</li><script>alert(1)</script>" }] }], false);
    expect(page).not.toContain("<script>alert");
    expect(page.match(/type="radio"/g)).toHaveLength(markNames.length * 3);
  });
});

describe("the stand-in", () => {
  it("reads the comparison's real prompt: which steps, which are out already, and what he looks up", () => {
    const step = (say: string, said = false) => ({ say, said, added: "x" });
    const ask = (which: number[], steps: ReturnType<typeof step>[]) => JSON.parse(answerTo(checkAnswerUser({ where: "Slide 3", asked: 'The student asked: "how do we know that?"', which, steps }))!);
    expect(ask([1], [step("The stand-in gets this wrong on purpose: three comes before two.", true)]).steps).toEqual([expect.objectContaining({ n: 1, holds: "no", fix: "I got that wrong just now. Two comes before three." })]);
    expect(ask([2, 3], [step("One.", true), step("Two."), step("The stand-in is looking that up now.")])).toMatchObject({ steps: [{ n: 2, holds: "yes" }, { n: 3, holds: "yes" }], look: "how do we know that?" });
  });
});
