// What can be counted about a lesson without a model: steps that only say the slide again, questions whose answer was given
// away before they were asked, and terms nobody explained. Counts, not judgements: they compare one way of writing lessons with
// another over many lessons, and they are held against the lessons a person judged (tests/fixtures/judged-lessons.json,
// scripts/lessons.ts). In words with a space between them; a language without spaces is counted by pairs of characters.
import type { LessonStep, StepAct } from "../types";

/** A step as the model writes it, or as the page gets it. */
export type MeasuredStep = Pick<LessonStep, "say"> & {
  act?: Extract<StepAct, { type: "choose" }> | { type: Exclude<StepAct["type"], "choose"> } | null;
  check?: LessonStep["check"]; anchors?: LessonStep["anchors"]; added?: string | null;
};
export interface MeasuredSlide {
  /** All the words on the slide. */
  text: string;
  terms: { term: string; means: string }[];
}

// Words that say nothing about the subject. Only for languages we have a list for; elsewhere every word counts.
const SMALL = new Set(("the a an of to in is it its and that this these those there here for from on at so by not no are was were be been being but with as you your they their them he she his her we our us i my me "
  + "what which who why how when where do does did done have has had will would can could should may might one two both each all any some more most than then just only also very much many about into out up down over off "
  + "if or because while still even yet same other another own again now next after before between through like get gets got go goes going come comes say says said make makes made let lets because isn doesn don didn won aren re ll ve s t").split(" "));

const WIDE = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/u;
/** A word without its ending, enough to see that "pushes" and "pushed" are the same. */
const stem = (w: string) => (w.length > 4 ? w.replace(/(?:ing|ies|ied|ed|es|ly|s|e|y)$/u, "") : w.length === 4 ? w.replace(/s$/u, "") : w);

/** The words that carry the meaning, each once. */
export function keyWords(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of text.normalize("NFKC").toLowerCase().replace(/[’']/g, " ").match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (WIDE.test(w)) for (let i = 0; i < Math.max(1, [...w].length - 1); i++) out.add([...w].slice(i, i + 2).join(""));
    else if (!SMALL.has(w)) out.add(stem(w));
  }
  return out;
}
/** How much of `a` is in `b`, 0 to 1. */
const share = (a: Set<string>, b: Set<string>) => (a.size ? [...a].filter((w) => b.has(w)).length / a.size : 0);

const lines = (text: string) => text.split(/\n+|(?<=[.!?。！？])\s*/u).map((l) => l.replace(/^\[(?:Image|Chart|Button)[^\]:]*:?\s*/, "").trim()).filter(Boolean);
const asks = (s: MeasuredStep) => !!s.check || s.act?.type === "choose" || s.act?.type === "reply";

// Where the lines are drawn: so that over the 34 judged lessons the counts meet the person's (76 of 134 steps, 16 answers he
// had just said and 7 the slide prints; the ruler finds 73, 17 and 6). It is off for single lessons, so compare sums.
/** With this much of its words on the slide, a step says nothing the slide doesn't. */
const SAME = 0.67;
/** This much of the answer's news in one earlier step gives it away. */
const SAID = 0.6;
/** This much of the answer, and half of the question with it, in one line of the slide means that they can read it off. */
const PRINTED = { answer: 0.66, both: 0.5 };

/** The steps between the opening and the ending that ask nothing, and those of them that only say the slide again. */
export function restated(steps: MeasuredStep[], slide: MeasuredSlide): { of: number; which: number[] } {
  const words = keyWords(slide.text);
  const middle = steps.map((s, i) => ({ s, i })).slice(1, -1).filter(({ s }) => !asks(s));
  return { of: middle.length, which: middle.filter(({ s }) => share(keyWords(s.say), words) >= SAME).map(({ i }) => i) };
}

/** The answer to a question a step asks, when it has one right answer that can be read. */
const answerOf = (s: MeasuredStep) =>
  s.act?.type === "choose" ? s.act.options.find((o) => o.right)?.label ?? null : s.check ? s.anchors?.find((a) => a.n === s.check!.n)?.text.slice(0, 80) ?? null : null;

/** The questions with a right answer, and where it had been given away: by him in an earlier step, or by a line on the slide. */
export function givenAway(steps: MeasuredStep[], slide: MeasuredSlide): { of: number; said: number[]; printed: number[] } {
  const said: number[] = [], printed: number[] = [];
  let of = 0;
  steps.forEach((s, i) => {
    const words = keyWords(answerOf(s) ?? "");
    if (!words.size) return;
    of++;
    // The question's own words are no news: "which is thicker, the left or the right?" names both.
    const question = keyWords(s.say);
    const news = new Set([...words].filter((w) => !question.has(w)));
    if (steps.slice(0, i).some((p) => share(news.size ? news : words, keyWords(p.say)) >= SAID)) said.push(i);
    // A thing to tap stands on the slide by its nature, so only what he said can give it away.
    else if (!s.check && lines(slide.text).some((l) => share(words, keyWords(l)) >= PRINTED.answer && share(new Set([...words, ...question]), keyWords(l)) >= PRINTED.both)) printed.push(i);
  });
  return { of, said, printed };
}

/** Whether he says this word. In a script without spaces it can stand anywhere, elsewhere a word begins with it. */
export function names(say: string, term: string): boolean {
  const flat = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
  const wanted = flat(term);
  return !!wanted && (WIDE.test(wanted) ? flat(say).includes(wanted) : ` ${flat(say)} `.includes(` ${wanted}`));
}

/** The slide's hard words he uses, and those of them no step says the meaning of. */
export function unexplained(steps: MeasuredStep[], slide: MeasuredSlide): { of: number; which: string[] } {
  const used = slide.terms.filter(({ term }) => steps.some((s) => names(s.say, term)));
  const which = used.filter(({ term, means }) => {
    const own = keyWords(term);
    const wanted = new Set([...keyWords(means)].filter((w) => !own.has(w)));
    // Said in the step that names it, or in the one right before or after.
    return !steps.some((s, i) => names(s.say, term) && share(wanted, keyWords([steps[i - 1]?.say, s.say, steps[i + 1]?.say].join(" "))) >= 0.3);
  });
  return { of: used.length, which: which.map((t) => t.term) };
}

export interface Measured {
  restated: { n: number; of: number };
  given: { n: number; of: number };
  unexplained: { n: number; of: number };
  /** Lessons in which something is asked before the first explanation: in one of the first two steps. */
  asksFirst: { n: number; of: number };
}
export const measure = (steps: MeasuredStep[], slide: MeasuredSlide): Measured => {
  const r = restated(steps, slide), g = givenAway(steps, slide), u = unexplained(steps, slide);
  return {
    restated: { n: r.which.length, of: r.of }, given: { n: g.said.length + g.printed.length, of: g.of },
    unexplained: { n: u.which.length, of: u.of }, asksFirst: { n: steps.slice(0, 2).some(asks) ? 1 : 0, of: 1 },
  };
};
export const sum = (all: Measured[]): Measured => {
  const add = (k: keyof Measured) => ({ n: all.reduce((t, m) => t + m[k].n, 0), of: all.reduce((t, m) => t + m[k].of, 0) });
  return { restated: add("restated"), given: add("given"), unexplained: add("unexplained"), asksFirst: add("asksFirst") };
};
