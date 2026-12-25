// The widget kind "quiz": 1 to 5 questions, each of one of nine types, all judged in code in the frame
// (public/widget-frame/quiz.js and quiz.css). Everything about it on the server's side is in this file. The type follows from
// what the question is made of, so the model may leave it out; an old quiz has no type and is all "one".
import { z } from "zod";
import type { Kind } from "./kind";

export const QUIZ_LIMITS = {
  questions: [1, 5], options: [3, 4], question: 240, option: 120, why: 240, hint: 200,
  many: [3, 6], order: [3, 6], pairs: [3, 5], card: 90, answers: 8, answer: 60, mistakes: 6,
  gaps: [1, 5], extra: 4, sentence: 400, shapes: 24, spots: [1, 8], label: 40, lines: [3, 7], line: 160,
} as const;
const L = QUIZ_LIMITS;

const words = (max: number) => z.string().trim().min(1, "can't be empty").max(max, `at most ${max} characters`);
/** What may be left out: null, "" and nothing at all are the same. */
const maybe = (max: number) => z.string().trim().max(max, `at most ${max} characters`).nullish().transform((s) => s || null);
const num = z.number({ error: "a number" });
const range = z.tuple([num, num], { error: "[low, high], two numbers" });
const point = z.tuple([num, num], { error: "[x, y], two numbers" });
const yes = z.boolean().nullish().transform((r) => r === true);
const list = <T extends z.ZodType>(item: T, [least, most]: readonly [number, number], what: string) =>
  z.array(item, { error: `a list of ${least} to ${most} ${what}` }).min(least, `${least} to ${most} ${what}`).max(most, `${least} to ${most} ${what}`);
/** "words" is short for {text: "words"}. */
const orText = <T extends z.ZodType>(item: T) => z.preprocess((v) => (typeof v === "string" || typeof v === "number" ? { text: String(v) } : v), item);
const key = (s: string) => s.toLowerCase().replace(/\s+/g, " ");

const asked = { question: words(L.question), hint: maybe(L.hint) };
/** One sentence that says why the answer is what it is. Every type but the options needs it: there it's said per option. */
const why = z.string({ error: "one sentence on why the answer is what it is" }).trim().min(1, "one sentence on why the answer is what it is").max(L.why, `at most ${L.why} characters`);

type Ctx = z.RefinementCtx;
const issue = (ctx: Ctx, path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
/** Two that read the same can't be told apart on the screen. */
function twice(ctx: Ctx, texts: string[], path: (i: number) => (string | number)[], message: string) {
  const seen = new Set<string>();
  texts.forEach((t, i) => {
    if (seen.has(key(t))) issue(ctx, path(i), message);
    seen.add(key(t));
  });
}

/* ---------- the types ---------- */

const option = z.object({
  text: words(L.option),
  right: yes,
  /** One sentence: why it's right, or where that thinking goes wrong. */
  why: words(L.why),
});
const same = "two options say the same";
const one = z.object({ type: z.literal("one"), ...asked, options: z.array(option).min(3, "3 or 4 options").max(4, "3 or 4 options") })
  .superRefine((q, ctx) => {
    const right = q.options.filter((o) => o.right).length;
    if (right !== 1) issue(ctx, ["options"], `exactly one option has "right": true, and this question has ${right}${right > 1 ? '; if they all fit, its type is "many"' : ""}`);
    twice(ctx, q.options.map((o) => o.text), (i) => ["options", i, "text"], same);
  });
const many = z.object({ type: z.literal("many"), ...asked, options: list(option, L.many, "options") })
  .superRefine((q, ctx) => {
    const right = q.options.filter((o) => o.right).length;
    if (!right || right === q.options.length) issue(ctx, ["options"], `at least one option has "right": true and at least one hasn't, and this question has ${right} of ${q.options.length}`);
    twice(ctx, q.options.map((o) => o.text), (i) => ["options", i, "text"], same);
  });

/** `why`: why this one comes where it does. */
const inOrder = orText(z.object({ text: words(L.card), why: maybe(L.why) }));
const order = z.object({ type: z.literal("order"), ...asked, why, order: list(inOrder, L.order, "things, in the right order") })
  .superRefine((q, ctx) => twice(ctx, q.order.map((o) => o.text), (i) => ["order", i], "two of them say the same"));

const pair = z.preprocess(
  (v) => (Array.isArray(v) ? { left: v[0], right: v[1], why: v[2] } : v),
  z.object({ left: words(L.card), right: words(L.card), why: maybe(L.why) }, { error: '["one", "its partner"]' }),
);
const match = z.object({ type: z.literal("match"), ...asked, why, pairs: list(pair, L.pairs, "pairs") })
  .superRefine((q, ctx) => {
    twice(ctx, q.pairs.map((p) => p.left), (i) => ["pairs", i], "two on the left say the same");
    twice(ctx, q.pairs.map((p) => p.right), (i) => ["pairs", i], "two on the right say the same, so nobody could tell which is meant");
  });

/** As somebody would type it, so nothing they'd have to write in LaTeX. */
const answerText = z.preprocess((v) => (typeof v === "number" ? String(v) : v), words(L.answer).refine((s) => !/\\[a-zA-Z]/.test(s), "as somebody would type it: 1/2 or x^2, no LaTeX"));
const typed = z.object({
  type: z.literal("type"), ...asked, why,
  /** Every way to say it that counts. Case, accents, spaces, units and small slips are the frame's business. */
  answer: z.preprocess((v) => (Array.isArray(v) ? v : [v]), z.array(answerText).min(1, "the answer, or a list of the forms that count").max(L.answers, `at most ${L.answers} forms`)),
  /** Wrong answers people do give, each with where that thinking goes wrong. */
  mistakes: z.array(z.object({ answer: answerText, why: words(L.why) })).max(L.mistakes, `at most ${L.mistakes} mistakes`).nullish().transform((m) => m ?? []),
}).superRefine((q, ctx) => {
  const right = new Set(q.answer.map((a) => a));
  q.mistakes.forEach((m, i) => { if (right.has(m.answer)) issue(ctx, ["mistakes", i, "answer"], "this is also one of the answers that count"); });
});

/** A range that ends high above low, and an answer inside it. */
function onScale(ctx: Ctx, name: "scale" | "line", [lo, hi]: [number, number], answer: number) {
  if (!(hi > lo)) issue(ctx, [name], "[low, high] with high above low");
  else if (answer < lo || answer > hi) issue(ctx, ["answer"], `the answer has to be on the ${name}, from ${lo} to ${hi}`);
}
/** Within a twentieth of the range counts as right, unless the question says how close it has to be. */
const near = (within: number | null | undefined, [lo, hi]: [number, number]) => within ?? Number(((hi - lo) / 20).toPrecision(3));
const reasons = { low: maybe(L.why), high: maybe(L.why) };
const within = z.number().min(0, "0 or more").nullish();

const number = z.object({
  type: z.literal("number"), ...asked, why, ...reasons,
  scale: range, answer: num, within, step: z.number().positive("more than 0").nullish(),
  unit: maybe(16),
}).superRefine((q, ctx) => {
  onScale(ctx, "scale", q.scale, q.answer);
  if (q.step && q.scale[1] > q.scale[0] && q.step > (q.scale[1] - q.scale[0]) / 4) issue(ctx, ["step"], "too big for this scale: leave it out");
}).transform((q) => ({ ...q, within: near(q.within, q.scale), step: q.step ?? null }));

const extra = orText(z.object({ text: words(L.label), why: maybe(L.why) }));
export const GAP = /\[\[([^[\]]+)\]\]/g;
const gaps = z.object({
  type: z.literal("gaps"), ...asked, why,
  text: words(L.sentence),
  /** Words that fit no gap, each with why not if that's worth saying. */
  extra: z.array(extra).max(L.extra, `at most ${L.extra} words that don't fit`).nullish().transform((e) => e ?? []),
  /** Words of a list may stand in any order: "plants need [[light]] and [[water]]". */
  any_order: yes,
}).superRefine((q, ctx) => {
  const inside = [...q.text.matchAll(GAP)].map((m) => m[1].trim());
  const [least, most] = L.gaps;
  if (inside.length < least || inside.length > most) issue(ctx, ["text"], `${least} to ${most} gaps, each written as [[what goes in it]], and this text has ${inside.length}`);
  if (inside.some((w) => w.length > L.label)) issue(ctx, ["text"], `at most ${L.label} characters go into a gap`);
  if (inside.length + q.extra.length < 2) issue(ctx, ["extra"], "with one gap, give 2 or 3 words that don't fit, or there is nothing to choose");
  q.extra.forEach((e, i) => { if (inside.some((w) => key(w) === key(e.text))) issue(ctx, ["extra", i], "this word fits a gap, so it isn't extra"); });
  twice(ctx, q.extra.map((e) => e.text), (i) => ["extra", i], "two of them say the same");
});

/** A shape of a simple drawing, in the drawing's own units with y going up. Each has one of these and may have a `label`. */
const shape = z.object({
  rect: z.tuple([num, num, num, num], { error: "[x, y, width, height] from its lower left corner" }).nullish(),
  circle: z.tuple([num, num, num], { error: "[x, y, radius]" }).nullish(),
  line: z.array(point).min(2, "2 points or more").max(60).nullish(),
  curve: z.array(point).min(3, "3 points or more").max(60).nullish(),
  area: z.array(point).min(3, "3 points or more").max(60).nullish(),
  arrow: z.array(point).length(2, "from [x, y] to [x, y]").nullish(),
  text: z.tuple([num, num, words(L.label)], { error: '[x, y, "words"]' }).nullish(),
  label: maybe(L.label),
}).superRefine((s, ctx) => {
  const kinds = (["rect", "circle", "line", "curve", "area", "arrow", "text"] as const).filter((k) => s[k]);
  if (kinds.length !== 1) issue(ctx, [], `each shape is one of rect, circle, line, curve, area, arrow and text, and this one is ${kinds.join(" and ") || "none"}`);
});
const spot = z.object({
  at: point, r: z.number().positive("more than 0").nullish(),
  right: yes, name: maybe(L.label), why: maybe(L.why),
});
const drawn = z.object({
  type: z.literal("place"), ...asked, why, line: z.undefined().optional(),
  drawing: z.object({
    x: range.nullish(), y: range.nullish(),
    shapes: z.array(shape, { error: "a list of shapes" }).min(1, "at least one shape").max(L.shapes, `at most ${L.shapes} shapes`),
  }),
  spots: list(spot, L.spots, "spots"),
}).transform((q) => {
  const x: [number, number] = q.drawing.x ?? [0, 100];
  const y: [number, number] = q.drawing.y ?? [0, 60];
  const r = Number(((x[1] - x[0]) * 0.06).toPrecision(3));
  return { ...q, drawing: { ...q.drawing, x, y }, spots: q.spots.map((s) => ({ ...s, r: s.r ?? r })) };
}).superRefine((q, ctx) => {
  const { x, y } = q.drawing;
  if (!(x[1] > x[0])) issue(ctx, ["drawing", "x"], "[low, high] with high above low");
  if (!(y[1] > y[0])) issue(ctx, ["drawing", "y"], "[low, high] with high above low");
  const wide = (x[1] - x[0]) / (y[1] - y[0]);
  if (wide > 0 && (wide < 0.5 || wide > 4)) issue(ctx, ["drawing"], `x and y share one scale, so the drawing would be ${Number(wide.toPrecision(2))} times as wide as tall; it can be 0.5 to 4`);
  if (!q.spots.some((s) => s.right)) issue(ctx, ["spots"], 'one spot has "right": true');
  q.spots.forEach((s, i) => {
    if (s.at[0] < x[0] || s.at[0] > x[1] || s.at[1] < y[0] || s.at[1] > y[1]) issue(ctx, ["spots", i, "at"], `outside the drawing, which goes from ${x[0]} to ${x[1]} and from ${y[0]} to ${y[1]}`);
  });
});
/** The same on a number line: they place a value without being told what they are at. */
const onLine = z.object({
  type: z.literal("place"), ...asked, why, ...reasons, line: range, answer: num, within,
  /** Only every so much has its number under it. */
  every: z.number().positive("more than 0").nullish().transform((e) => e ?? null), unit: maybe(16),
}).superRefine((q, ctx) => onScale(ctx, "line", q.line, q.answer))
  .transform((q) => ({ ...q, within: near(q.within, q.line) }));

const line = orText(z.object({ text: words(L.line), wrong: yes, why: maybe(L.why), fix: maybe(L.line) }));
const mistake = z.object({ type: z.literal("mistake"), ...asked, why, lines: list(line, L.lines, "lines") })
  .superRefine((q, ctx) => {
    const wrong = q.lines.filter((l) => l.wrong).length;
    if (wrong !== 1) issue(ctx, ["lines"], `exactly one line has "wrong": true, and this question has ${wrong}`);
  });

const TYPES = { one, many, order, match, type: typed, number, gaps, place: drawn, mistake } as const;
export type QuestionType = keyof typeof TYPES;

/** The type a question has by what it is made of: it is named only where the model names it. */
function typeOf(q: Record<string, unknown>): QuestionType {
  const said = typeof q.type === "string" ? q.type.trim().toLowerCase() : "";
  const has = (k: string) => q[k] !== undefined && q[k] !== null;
  const right = Array.isArray(q.options) ? q.options.filter((o) => (o as { right?: unknown } | null)?.right === true).length : 0;
  if (Object.hasOwn(TYPES, said)) return said as QuestionType;
  if (has("options")) return right > 1 ? "many" : "one";
  if (has("order")) return "order";
  if (has("pairs")) return "match";
  if (has("lines")) return "mistake";
  if (has("drawing") || has("spots") || has("line")) return "place";
  if (has("scale")) return "number";
  if (has("text")) return "gaps";
  if (has("answer")) return "type";
  return "one";
}

type Question = z.output<typeof one> | z.output<typeof many> | z.output<typeof order> | z.output<typeof match> | z.output<typeof typed>
  | z.output<typeof number> | z.output<typeof gaps> | z.output<typeof drawn> | z.output<typeof onLine> | z.output<typeof mistake>;

/** One schema per type, so what's wrong is said about that type alone and never about the eight others. */
const question = z.unknown().transform((value, ctx): Question => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    issue(ctx, [], "a question is an object with \"question\" and what it asks for");
    return z.NEVER;
  }
  const q = value as Record<string, unknown>;
  const type = typeOf(q);
  const schema = type === "place" && q.line !== undefined && q.line !== null ? onLine : TYPES[type];
  const parsed = schema.safeParse({ ...q, type });
  if (parsed.success) return parsed.data as Question;
  for (const i of parsed.error.issues) ctx.addIssue({ code: "custom", path: i.path, message: i.message });
  return z.NEVER;
});

export const quizDataSchema = z.object({
  questions: z.array(question).min(1, "1 to 5 questions").max(5, "1 to 5 questions"),
});
export type QuizData = z.infer<typeof quizDataSchema>;

/* ---------- what he reads and does ---------- */

/** Its part of the guide, which ../guide.ts puts before the kinds made of data alone. Every board prompt carries it. */
const guide = `### quiz
1 to 5 questions, one at a time, and one quiz can mix the types. Pick the type by what they should be able to do: tell apart, order, connect, recall, estimate, use in a sentence, find in a picture, check somebody's work. The page shuffles, judges, and says what was wrong so they can go again. They answer as sure or not sure, and at the end they see every first answer and can redo what they missed.

Every question has a \`question\` (up to 240 characters), a \`why\` (one sentence, up to 240, on why the answer is what it is) and, if it helps, a \`hint\` that leaves the thinking to them (it's also said after a wrong try that has no reason of its own). Then what it's made of, which also decides its type:
- pick one: \`options\`, 3 or 4 of \`{"text", "right", "why"}\`, exactly one right. Each option has its own \`why\`, and the question has none: why it's right, or where that thinking goes wrong. Pick all that fit: the same with 3 to 6 options, several right, and \`"type": "many"\`.
- order: \`order\`, 3 to 6 texts in the only order that is right, or \`{"text", "why"}\` to say why one comes where it does.
- match: \`pairs\`, 3 to 5 of \`["one", "its partner", "why, if it isn't plain"]\`. No partner may fit two of them.
- type it: \`answer\`, the forms that count, as somebody would type them (\`["evaporation", "vaporization"]\`, \`"200 ml"\`, \`"3/4"\`). Case, accents, spaces, slips of the finger, other units and number words are forgiven, so list other words for it, never spellings. \`mistakes\`: \`[{"answer", "why"}]\` for wrong answers you expect, above all a word that looks like the right one.
- set a number: \`scale\` \`[lowest, highest]\`, \`answer\`, \`within\` (how far off still counts), \`unit\`, and \`low\` and \`high\`: what to say when they are too low or too high.
- fill gaps: \`text\` with 1 to 5 gaps, \`"Yeast eats [[sugar]]."\`, also inside a formula: \`"$v = \\\\frac{[[d]]}{[[t]]}$"\`. \`extra\`: up to 4 words that fit nowhere, as texts or \`{"text", "why"}\`. \`"any_order": true\` where the words of a list could change places (\`"Plants need [[light]] and [[water]]."\`).
- point at it: a \`drawing\` of \`shapes\` on a sheet 100 wide and 60 high with y going up (or your own \`x\` and \`y\` ranges): \`{"rect": [x, y, w, h]}\`, \`{"circle": [x, y, r]}\`, \`{"line": [[x, y], …]}\`, \`curve\` and \`area\` the same way, \`{"arrow": [[x, y], [x, y]]}\`, \`{"text": [x, y, "Sea"]}\`, each with a \`label\` if it needs one that doesn't give the answer away. \`spots\`: \`{"at": [x, y], "r": 6, "name", "right": true}\`, and the wrong places they may point at, each with a \`why\`. Or a number line: \`line\` \`[lowest, highest]\` with \`answer\`, \`within\`, \`every\` (a number under every so many), \`low\` and \`high\`.
- find the mistake: \`lines\`, 3 to 7 texts, exactly one as \`{"text", "wrong": true, "fix": "how it should read"}\`. A right line that looks wrong can have a \`why\`.

\`\`\`json
{"kind": "quiz", "title": "Bread, from flour to loaf", "data": {"questions": [
  {"question": "What makes the holes in a loaf of bread?", "options": [
    {"text": "Gas from the yeast", "right": true, "why": "Yeast eats sugar and gives off gas, which blows up bubbles in the dough."},
    {"text": "Air beaten in while kneading", "why": "Kneading traps a little air, but the bubbles grow because the yeast keeps adding gas."},
    {"text": "Water turning to steam", "why": "Steam helps in the oven, but the holes are there before it goes in."}]},
  {"question": "How warm is the middle of a loaf when it's done?", "scale": [20, 250], "answer": 96, "within": 8, "unit": "°C", "why": "There is still water in the crumb, so it stays just below boiling.", "high": "The oven is that hot, but the middle is still wet."}]}, "marks": []}
\`\`\``;

/** Per question, "right, sure" or "wrong, not sure: what they answered first": q1, q2 … */
const each = (n: number) => Array.from({ length: n }, (_, i) => `q${i + 1}`);

export const quiz = {
  schema: quizDataSchema,
  guide,
  state: ["question", "questions", "answered", "right", "done", "answer", "sure", "tries", "hints", "sure_misses", "missed", "outcome"],
  marks: ["done"],
  offers: (spec) => {
    const questions = (Array.isArray(spec.data.questions) ? spec.data.questions : []).filter((q): q is Partial<Question> => !!q && typeof q === "object");
    const settable: NonNullable<ReturnType<NonNullable<Kind["offers"]>>["settable"]> = {};
    if (questions.length > 1) settable.question = { type: "number", min: 1, max: questions.length };
    const lists = questions.map((q) => ("options" in q ? q.options : "lines" in q ? q.lines : null)?.length ?? 0);
    if (Math.max(0, ...lists)) settable.pick = { type: "number", min: 1, max: Math.max(...lists) };
    const scales = questions.flatMap((q) => ("scale" in q && q.scale ? [q.scale] : "line" in q && q.line ? [q.line as [number, number]] : []));
    if (scales.length) settable.value = { type: "number", min: Math.min(...scales.map((s) => s[0])), max: Math.max(...scales.map((s) => s[1])) };
    return { state: each(questions.length), settable, actions: ["check", "hint", "show", "next", "again", "missed"] };
  },
} satisfies Kind;
