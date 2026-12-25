// The widget kind "steps". A problem worked out line by line: they see each line come out of the one before, say what comes
// next, and do more of it themselves in a second, similar problem (docs/design/steps.md). Everything about it on the server's
// side is in this file; its frame is public/widget-frame/steps.js and steps.css.
//
// The frame's own judge is used here too: a gap nobody could fill in rightly is sent back before anyone sees it.
import { z } from "zod";
import type { WidgetSpec } from "../../board/types";
import "../../../public/widget-frame/steps.js";
import type { Kind } from "./kind";

/** What steps.js computes with (its first half), typed for the server and the tests. */
export interface Gap { answer: string; where: "maths" | "code" | "words"; before?: string; after?: string }
export interface AskedGap extends Gap { exact?: boolean; above?: string | null; wrong?: { answer: string; why: string }[] }
export type Verdict = { right: true } | { right: false; miss: boolean; say?: string; what?: unknown[]; known?: number };
export interface StepsLogic {
  gapsOf(line: string): Gap[];
  gapKind(gap: Gap): { kind: "number" | "expression" | "relation" | "list" | "logic" | "formula" | "code" | "words"; names: string[] } | null;
  judge(gap: AskedGap, typed: string): Verdict | null;
  /** All the gaps of one line: x = [[2]] or x = [[3]] may be answered either way round. */
  judgeAll(gaps: AskedGap[], typed: string[]): (Verdict | null)[];
  readAs(gap: Gap, typed: string): string | null;
  follow(a: string[], b: string[]): { kept: [number, number][]; moved: [number, number][]; gone: { i: number }[]; fresh: { j: number }[]; alike: boolean };
  eachPiece(tex: string, piece: (tex: string, key: string, depth: number) => string, gap?: (answer: string) => string): string;
  stripDollars(s: string): string;
}
export const stepsLogic = (globalThis as unknown as { stepsLogic: StepsLogic }).stepsLogic;

export const STEPS_LIMITS = { lines: [2, 9], problem: 300, line: 200, do: 90, why: 280, hint: 200, wrong: 3, gaps: 3, code: 900, codeLines: 16, end: 280 } as const;
const L = STEPS_LIMITS;

const words = (max: number) => z.string().trim().min(1, "can't be empty").max(max, `at most ${max} characters`);
/** Left out, null and "" all mean: there is none. */
const maybe = (max: number) => z.string().trim().max(max, `at most ${max} characters`).nullish().transform((s) => s || undefined);

/**
 * Around the maths instead of inside it, a gap means the same: [[$x = 4$]] is $[[x = 4]]$. And inside upright letters it is
 * upright: \mathrm{2H_2 + [[O_2]]} is \mathrm{2H_2 + }[[\mathrm{O_2}]], a formula and not O times 2.
 */
const gapsInside = (s: string) => s.replace(/\[\[\s*\$([^$]+)\$\s*\]\]/g, "$[[$1]]$").replace(/\[\[\s*`([^`]+)`\s*\]\]/g, "`[[$1]]`")
  .replace(/\\(mathrm|text)\{((?:[^{}]|\{[^{}]*\})*)\}/g, (whole, name: string, inside: string) => !/\[\[.+?\]\]/.test(inside) ? whole
    : inside.split(/(\[\[.+?\]\])/).filter(Boolean).map((part) => {
      const [, answer] = /^\[\[(.+)\]\]$/.exec(part) ?? [];
      return !answer ? `\\${name}{${part}}` : /^[\d.,\s]+$/.test(answer) ? `[[${answer.trim()}]]` : `[[\\${name}{${answer}}]]`;
    }).join(""));

/** A number, then its unit in \text or \mathrm, or a currency sign. */
const UNIT = /^(.*?[\d})])((?:(?:\s|~|\\[ ,;:])*(?:\/\s*)?\\(?:text|textrm|mathrm)\{(?:[^{}_]|\{[^{}]*\})*\}(?:\s*\^\s*(?:\d|\{[^{}]*\}))?)+|(?:\s|~|\\[ ,;:])*[€£¥])$/;
const REACTION = /\\(?:to|ce|(?:long)?(?:right|left)arrow|rightleftharpoons)(?![a-zA-Z])/;
/** What stands before the unit, and the unit; null when there is none. 2\mathrm{NaCl} is an amount of something and stays whole. */
function splitUnit(answer: string): [string, string] | null {
  const [, rest, unit] = UNIT.exec(answer) ?? [];
  if (!rest || unit.startsWith("\\mathrm")) return null;
  return /^(number|relation)$/.test(stepsLogic.gapKind({ answer: rest, where: "maths" })?.kind ?? "") ? [rest, unit] : null;
}
/** They type the number, so its unit stands beside the box: [[40\,\text{m}]] is [[40]]\,\text{m}. */
const unitsOutside = (s: string) => REACTION.test(s) ? s : stepsLogic.gapsOf(s).reduce((line, gap) => {
  const split = gap.where === "maths" ? splitUnit(gap.answer) : null;
  return split ? line.replace(`[[${gap.answer}]]`, () => `[[${split[0]}]]${split[1]}`) : line;
}, s);
/** A mistake is typed without the unit as well, whether it was written as 50\,\text{m} or as 50 m. */
function unitless(answer: string, gap: Gap): string {
  const plain = (t: string) => t.replace(/\\(?:text|textrm|mathrm)(?![a-zA-Z])|\\[ ,;:]|[\s~${}]/g, "");
  const [bare, after] = [stepsLogic.stripDollars(answer), plain(gap.after ?? "")];
  const [, number, unit] = /^([-−+]?\d[\d.,\s]*)(\D+)$/.exec(plain(bare)) ?? [];
  return splitUnit(bare)?.[0] ?? (number && after.startsWith(unit) ? number : answer);
}

const wrong = z.object({ do: maybe(L.do), line: maybe(L.line), answer: maybe(80), why: words(L.why) });
const line = z.object({
  do: maybe(L.do),
  line: words(L.line).transform((s) => {
    const tidy = unitsOutside(gapsInside(s));
    return tidy.length <= L.line ? tidy : s;
  }),
  why: maybe(L.why),
  hint: maybe(L.hint),
  wrong: z.array(wrong).max(L.wrong, `at most ${L.wrong} wrong answers`).nullish().transform((w) => (w?.length ? w : undefined)),
  exact: z.boolean().nullish().transform((e) => e || undefined),
  at: z.number().int().min(1).nullish().transform((n) => n ?? undefined),
}).transform((l) => {
  const gaps = l.wrong ? stepsLogic.gapsOf(l.line) : [];
  return gaps.length === 1 ? { ...l, wrong: l.wrong!.map((w) => (w.answer ? { ...w, answer: unitless(w.answer, gaps[0]) } : w)) } : l;
});
export type StepsLine = z.infer<typeof line>;

const fields = {
  problem: words(L.problem),
  code: z.string().max(L.code, `at most ${L.code} characters`).nullish().transform((c) => c?.replace(/^\s*\n|\s+$/g, "") || undefined),
  lines: z.array(line).min(L.lines[0], `${L.lines[0]} to ${L.lines[1]} lines`).max(L.lines[1], `${L.lines[0]} to ${L.lines[1]} lines`),
};
export type StepsProblem = { problem: string; code?: string; lines: StepsLine[] };

/** What a line asks: to fill in its gaps, to pick the line, to pick what to do, or nothing. */
export const asks = (l: StepsLine): "fill" | "line" | "do" | null =>
  stepsLogic.gapsOf(l.line).length ? "fill" : l.wrong?.[0]?.do ? "do" : l.wrong ? "line" : null;

const same = (a: string, b: string) => a.replace(/[\s$]/g, "").toLowerCase() === b.replace(/[\s$]/g, "").toLowerCase();

function checkProblem({ code, lines }: StepsProblem, under: (string | number)[], ctx: z.RefinementCtx) {
  const say = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path: [...under, ...path], message });
  const codeLines = code?.split("\n").length ?? 0;
  if (codeLines > L.codeLines) say(["code"], `at most ${L.codeLines} lines of code`);
  lines.forEach((l, i) => {
    const at = (...more: (string | number)[]) => ["lines", i, ...more];
    const gaps = stepsLogic.gapsOf(l.line);
    if (l.at && l.at > codeLines) say(at("at"), code ? `the code has ${codeLines} lines` : '"at" is a line of "code", and there is none');
    if (i === 0) {
      if (gaps.length || l.wrong) say(at(), "the first line is where they start, so it's always given: ask from the second line on");
      return;
    }
    if (!l.do) say(at("do"), 'say in "do" what was done to get from the line above to this one, such as "Divide both sides by 3"');
    if (!gaps.length && !l.wrong) return;
    if (!l.why && !l.hint) say(at("hint"), 'a line they work out needs a "hint" or a "why": it is what they get when an answer is wrong');
    if (gaps.length) {
      if (gaps.length > L.gaps) say(at("line"), `at most ${L.gaps} gaps in one line`);
      for (const gap of gaps) {
        if (!stepsLogic.gapKind(gap)) say(at("line"), `[[${gap.answer}]] can't be typed and judged: leave a number, an expression, an equation or a word or two in the gap, or let them pick the line with "wrong"`);
      }
      l.wrong?.forEach((w, k) => {
        if (!w.answer) say(at("wrong", k), 'this line has a gap, so a wrong answer is {"answer": what they might type, "why"}');
        else if (gaps.length === 1 && stepsLogic.judge({ ...gaps[0], exact: l.exact }, stepsLogic.stripDollars(w.answer))?.right) say(at("wrong", k, "answer"), `"${w.answer}" counts as right here`);
      });
      return;
    }
    const kind = l.wrong![0].do ? "do" : "line";
    l.wrong!.forEach((w, k) => {
      if (w.answer && !w.line && !w.do) say(at("wrong", k), 'this line has no [[gap]] to type in: a wrong answer is {"line", "why"} or {"do", "why"}');
      else if (!w[kind]) say(at("wrong", k), `all the wrong answers of a line are of one kind: "${kind}" like the first`);
      else if (same(w[kind]!, l[kind] ?? "")) say(at("wrong", k, kind), "the same as the right one");
    });
  });
}

const schema = z
  .object({
    ...fields,
    again: z.object(fields).nullish().transform((a) => a ?? undefined),
    end: maybe(L.end),
  })
  .superRefine((data, ctx) => {
    checkProblem(data, [], ctx);
    if (!data.again) return;
    checkProblem(data.again, ["again"], ctx);
    const share = ({ lines }: StepsProblem) => lines.filter((l) => asks(l)).length / (lines.length - 1);
    if (share(data.again) < 0.5 || share(data.again) < share(data)) {
      ctx.addIssue({ code: "custom", path: ["again", "lines"], message: "in the second problem they do more themselves than in the first: ask at least half of the lines after its first, with a [[gap]] or \"wrong\"" });
    }
  });
export type StepsData = z.output<typeof schema>;

const problemsOf = (spec: WidgetSpec): StepsProblem[] => {
  const data = spec.data as Partial<StepsData>;
  return [data as Partial<StepsProblem>, data.again].filter((p): p is StepsProblem => Array.isArray(p?.lines));
};

export const steps: Kind = {
  schema,
  guide: `### steps
A problem worked out line by line: an equation, a calculation with units, a reaction, a sentence turned into another, a proof, a program traced by hand. Each line comes out of the one above, and the page shows by itself what moved, went or is new, so write a line the way the one before is written and do one thing at a time. They do the lines you ask for, then a similar problem with more of them, and see it all as one page at the end. Not for facts in a row: only where each line follows from the last.

- \`problem\`: what's asked, up to 300 characters. \`lines\`: 2 to 9, each \`{"do", "line", "why"}\`: what was done to get here in a few words, the line itself (up to 200), and the reason, which they can open. The first line is where they start and needs no \`do\`.
- To ask a line, do one of these, and give it a \`hint\` that helps without telling:
  - Put what they type in double brackets, in place: \`$x = [[6 - 2]]$\`. It is judged by its meaning, so \`2x+2\` and \`2(x+1)\` both count; \`"exact": true\` when the form is the point (multiply out, simplify). Good for a number, an expression, an equation, logic, a word or two (\`[[was eaten|got eaten]]\` when several are right). Units stay outside. An answer of several parts goes in one gap with commas (\`$x_{1,2} = [[2, 3]]$\`, \`$S = [[(2, 5)]]$\`) or in a gap each. \`wrong\` may hold mistakes you expect: \`[{"answer", "why"}]\`.
  - \`"wrong": [{"line", "why"}]\`, 1 to 3: they pick the line from these and the right one.
  - \`"wrong": [{"do", "why"}]\`: they pick what to do next. The best question where choosing the step is the hard part.
- \`again\`: a second problem of the same kind with other numbers or words, \`{"problem", "lines"}\`. Ask at least half of its lines.
- \`end\`: a sentence or two to keep, once it's done.
- \`code\`, to trace a program: its text; each line's \`at\` is the line of code (from 1) that ran.

\`\`\`json
{"kind": "steps", "title": "What one ticket costs", "data": {
  "problem": "Three friends each buy a ticket and a 2 € drink. Together they pay 27 €. What does a ticket cost?",
  "lines": [
    {"line": "$3(t + 2) = 27$"},
    {"do": "Divide both sides by 3", "line": "$t + 2 = 9$", "why": "Three equal shares make 27, so one share is a third of it."},
    {"do": "Take 2 from both sides", "line": "$t = [[7]]$", "hint": "Undo the + 2.", "wrong": [{"answer": "11", "why": "That adds the 2 again. The drink has to come off."}]}],
  "again": {"problem": "Four friends each buy a ticket and a 3 € snack for 48 € together.", "lines": [
    {"line": "$4(t + 3) = 48$"},
    {"do": "Divide both sides by 4", "line": "$t + 3 = [[12]]$", "hint": "One share is a quarter of 48."},
    {"do": "Take 3 from both sides", "line": "$[[t = 9]]$", "hint": "Get t on its own."}]},
  "end": "Undo what was done to the unknown, the last thing first."}, "marks": []}
\`\`\`

While they use it: \`asking\` is what they're asked now, \`tried\` what they said to it last, \`mistakes\` what went wrong on which line. \`set\` \`problem\` and \`line\` to go to a line. \`call\` \`next\` and \`back\`, \`hint\`, \`show\` (fills the asked line in), \`why\` (opens the reason), \`whole\` (all of it on one page, the answers with it) and \`again\` (from the start). You can point at \`line2\` and \`do2\`, at what went and what's new (\`line1.gone\`, \`line2.new\`), and at \`ask\`, \`code\` and \`problem\`. Its mark \`done\` tells you how it went, \`stuck\` that they missed the same line twice.`,
  // The names steps.js reports. He reads the first twelve in every turn (SNAPSHOT_LIMITS, lib/widgets/live.ts), so what he needs most comes first.
  state: ["problem", "line", "asking", "tried", "mistakes", "done", "asked", "right", "answered", "shown", "hints", "lines", "problems"],
  marks: ["done", "stuck"],
  offers: (spec) => {
    const problems = problemsOf(spec);
    return {
      actions: ["next", "back", "hint", "show", "why", "whole", "again"],
      settable: {
        problem: { type: "number", min: 1, max: Math.max(1, problems.length) },
        line: { type: "number", min: 1, max: Math.max(1, ...problems.map((p) => p.lines.length)) },
      },
    };
  },
};
