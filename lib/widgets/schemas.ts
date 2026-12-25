// What each kind of widget's `data` may hold (docs/design/board.md, "The widget protocol, v1"). The model writes as little as
// it can: whatever has an obvious value is filled in here (a slider's step, a toggle that starts off, a handle's area), and
// whatever can be put right without guessing is (a value outside its slider). The rest is an issue that says what to change.
// The frame (public/widget-frame/*) relies on data having passed these, so the two change together, with lib/widgets/guide.ts.
import { z } from "zod";
import { DATA_KINDS } from "./kinds";
import { makeLab3dSchema } from "./lab3d";

/* ---------- limits, also in the guide ---------- */

export const LIMITS = {
  quiz: { questions: [1, 5], options: [3, 4], question: 240, option: 120, why: 240 },
  flashcards: { cards: [2, 12], front: 200, back: 400 },
  lab: { controls: 8, readouts: 6, label: 60, script: 8000, aspect: [0.5, 4] },
} as const;

const words = (max: number) => z.string().trim().min(1, "can't be empty").max(max, `at most ${max} characters`);
/** A name the script uses: v.speed, show("range"). */
const name = z
  .string()
  .trim()
  .regex(/^[A-Za-z_][A-Za-z0-9_]{0,23}$/, 'an id is a short name the script can use, of letters, digits and _, such as "speed"');
const num = z.number({ error: "a number" });
const unit = z.string().trim().max(16, "at most 16 characters").nullish().transform((u) => u || null);

/* ---------- quiz ---------- */

const option = z.object({
  text: words(LIMITS.quiz.option),
  right: z.boolean().nullish().transform((r) => r === true),
  /** One sentence: why it's right, or where that thinking goes wrong. */
  why: words(LIMITS.quiz.why),
});
const question = z
  .object({
    question: words(LIMITS.quiz.question),
    options: z.array(option).min(3, "3 or 4 options").max(4, "3 or 4 options"),
  })
  .superRefine((q, ctx) => {
    const right = q.options.filter((o) => o.right).length;
    if (right !== 1) ctx.addIssue({ code: "custom", path: ["options"], message: `exactly one option has "right": true, and this question has ${right}` });
    const seen = new Set<string>();
    q.options.forEach((o, i) => {
      const key = o.text.toLowerCase();
      if (seen.has(key)) ctx.addIssue({ code: "custom", path: ["options", i, "text"], message: "two options say the same" });
      seen.add(key);
    });
  });
export const quizDataSchema = z.object({
  questions: z.array(question).min(1, "1 to 5 questions").max(5, "1 to 5 questions"),
});

/* ---------- flashcards ---------- */

export const flashcardsDataSchema = z.object({
  cards: z
    .array(z.object({ front: words(LIMITS.flashcards.front), back: words(LIMITS.flashcards.back) }))
    .min(2, "2 to 12 cards")
    .max(12, "2 to 12 cards"),
});

/* ---------- lab ---------- */

const range = z.tuple([num, num], { error: "[low, high], two numbers" });
const label = words(LIMITS.lab.label);

const slider = z.object({
  type: z.literal("slider"),
  id: name,
  label,
  min: num,
  max: num,
  step: z.number().positive("more than 0").nullish(),
  value: num.nullish(),
  unit,
});
const toggle = z.object({ type: z.literal("toggle"), id: name, label, value: z.boolean().nullish() });
const button = z.object({ type: z.literal("button"), id: name, label });
/** A point to drag. `area` is where it may go, in the lab's own units; [a, a] keeps it on a line. The whole view by default. */
const handle = z.object({
  type: z.literal("handle"),
  id: name,
  label: words(40),
  x: num,
  y: num,
  area: z.object({ x: range, y: range }).nullish(),
});
const control = z.discriminatedUnion("type", [slider, toggle, button, handle], {
  error: 'type is "slider", "toggle", "button" or "handle"',
});

const readout = z.object({
  id: name,
  label,
  unit,
  /** Decimals to show. Without it, numbers show three figures. */
  digits: z.number().int().min(0).max(6).nullish().transform((d) => d ?? null),
});

/** A step that gives about a hundred stops, and lands on round numbers: 0.01, 0.02, 0.05, 0.1 … */
function niceStep(span: number): number {
  const rough = span / 100;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough * 0.999) ?? 10 * power;
  return Number(step.toPrecision(6));
}
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const onStep = (value: number, min: number, step: number, max: number) =>
  clamp(Number((min + Math.round((value - min) / step) * step).toPrecision(12)), min, max);

/** What the script calls the kit by (public/widget-frame/lab.js). Controls and readouts don't clash with these: they are
 * reached through v.id and show("id"), never by their bare names. */
const KIT_NAMES = ["v", "draw", "loop", "on", "show", "set", "line", "arrow", "circle", "rect", "path", "point", "points", "text", "axes", "plot", "deg", "rad", "clamp", "lerp", "report", "mark", "action"];

export const labDataSchema = z
  .object({
    view: z.object({
      x: range,
      y: range,
      /** Width over height of the drawing. Without it, x and y share one scale and the drawing takes the shape of the view. */
      aspect: z.number().nullish(),
    }),
    controls: z.array(control).max(LIMITS.lab.controls, `at most ${LIMITS.lab.controls} controls`).nullish().transform((c) => c ?? []),
    readouts: z.array(readout).max(LIMITS.lab.readouts, `at most ${LIMITS.lab.readouts} readouts`).nullish().transform((r) => r ?? []),
    script: z.string().trim().min(1, "a lab needs a script that draws it").max(LIMITS.lab.script, `at most ${LIMITS.lab.script} characters`),
  })
  .superRefine((lab, ctx) => {
    const { x, y, aspect } = lab.view;
    if (!(x[1] > x[0])) ctx.addIssue({ code: "custom", path: ["view", "x"], message: "[low, high] with high above low" });
    if (!(y[1] > y[0])) ctx.addIssue({ code: "custom", path: ["view", "y"], message: "[low, high] with high above low" });
    const [lo, hi] = LIMITS.lab.aspect;
    if (aspect !== null && aspect !== undefined) {
      if (!(aspect >= lo && aspect <= hi)) ctx.addIssue({ code: "custom", path: ["view", "aspect"], message: `between ${lo} and ${hi}` });
    } else if (x[1] > x[0] && y[1] > y[0]) {
      const shape = (x[1] - x[0]) / (y[1] - y[0]);
      if (shape < lo || shape > hi) {
        ctx.addIssue({
          code: "custom",
          path: ["view"],
          message: `without "aspect", x and y share one scale, so the drawing would be ${Number(shape.toPrecision(3))} times as wide as tall; ` +
            `give "aspect" (${lo} to ${hi}) to scale them apart, or change the ranges`,
        });
      }
    }
    // Controls and readouts are apart (v.speed, show("speed")), so a readout may share its control's id.
    for (const list of ["controls", "readouts"] as const) {
      const ids = new Set<string>();
      lab[list].forEach(({ id }, i) => {
        if (ids.has(id)) ctx.addIssue({ code: "custom", path: [list, i, "id"], message: `"${id}" is used twice among the ${list}` });
        ids.add(id);
      });
    }
    lab.controls.forEach((c, i) => {
      if (c.type === "slider") {
        if (!(c.max > c.min)) ctx.addIssue({ code: "custom", path: ["controls", i, "max"], message: "max must be above min" });
        else if (c.step && c.step > c.max - c.min) ctx.addIssue({ code: "custom", path: ["controls", i, "step"], message: "step must be smaller than max - min" });
      }
      if (c.type === "handle" && c.area) {
        for (const axis of ["x", "y"] as const) {
          if (c.area[axis][1] < c.area[axis][0]) ctx.addIssue({ code: "custom", path: ["controls", i, "area", axis], message: "[low, high] with high not below low" });
        }
      }
    });
    // Names the script uses for readouts and controls, written out in quotes: a typo there would only show when it runs.
    for (const m of lab.script.matchAll(/\b(show|on|set)\(\s*(["'`])([^"'`]*)\2/g)) {
      const [, fn, , id] = m;
      const known = fn === "show" ? lab.readouts.some((r) => r.id === id) : lab.controls.some((c) => c.id === id);
      if (!known) {
        const list = fn === "show" ? lab.readouts.map((r) => r.id) : lab.controls.map((c) => c.id);
        ctx.addIssue({ code: "custom", path: ["script"], message: `${fn}("${id}") names no ${fn === "show" ? "readout" : "control"}${list.length ? `; there are: ${list.join(", ")}` : ""}` });
      }
    }
    const syntax = syntaxError(lab.script);
    if (syntax) ctx.addIssue({ code: "custom", path: ["script"], message: `doesn't parse: ${syntax}` });
  })
  .transform((lab) => ({
    ...lab,
    view: { x: lab.view.x, y: lab.view.y, aspect: lab.view.aspect ?? null },
    controls: lab.controls.map((c) => {
      switch (c.type) {
        case "slider": {
          const step = c.step ?? niceStep(c.max - c.min);
          return { ...c, step, value: onStep(c.value ?? (c.min + c.max) / 2, c.min, step, c.max) };
        }
        case "toggle":
          return { ...c, value: c.value === true };
        case "handle": {
          const area = c.area ?? { x: lab.view.x, y: lab.view.y };
          return { ...c, area, x: clamp(c.x, area.x[0], area.x[1]), y: clamp(c.y, area.y[0], area.y[1]) };
        }
        default:
          return c;
      }
    }),
  }));

/**
 * Whether the script parses, without running it: a Function is compiled here and never called. It is wrapped the way the
 * frame wraps it (public/widget-frame/lab.js), so what parses here parses there. Where a page forbids compiling code, this
 * says nothing and the frame reports the error instead.
 */
function syntaxError(script: string): string | null {
  try {
    new Function(...KIT_NAMES, `{ ${script}\n}`);
    return null;
  } catch (e) {
    return e instanceof SyntaxError ? e.message : null;
  }
}

/** A 3D lab (lib/widgets/lab3d.ts) has a 2D one's controls but handles, its readouts and the same filling in. */
const lab3dDataSchema = makeLab3dSchema({ slider, toggle, button, readout, niceStep, onStep });

/** A lab runs on the 2D kit unless `stage` is "3d" (docs/design/widgets.md, "The insides"). */
const anyLabSchema = z.unknown().transform((data, ctx) => {
  const stage = typeof data === "object" && data !== null ? (data as { stage?: unknown }).stage : undefined;
  const asked = typeof stage === "string" ? stage.trim().toLowerCase() : stage;
  if (asked !== undefined && asked !== null && asked !== "2d" && asked !== "3d") {
    ctx.addIssue({ code: "custom", path: ["stage"], message: 'stage is "2d" (the drawing kit, the default) or "3d" (the 3D kit)' });
    return z.NEVER;
  }
  const parsed = (asked === "3d" ? lab3dDataSchema : labDataSchema).safeParse(asked === "3d" ? { ...(data as object), stage: "3d" } : data);
  if (parsed.success) return parsed.data;
  for (const issue of parsed.error.issues) ctx.addIssue({ code: "custom", path: issue.path, message: issue.message });
  return z.NEVER;
});

export const DATA_SCHEMAS = { quiz: quizDataSchema, flashcards: flashcardsDataSchema, lab: anyLabSchema,
  steps: DATA_KINDS.steps.schema, graph: DATA_KINDS.graph.schema, timeline: DATA_KINDS.timeline.schema, concepts: DATA_KINDS.concepts.schema,
} as const;

export type QuizData = z.infer<typeof quizDataSchema>;
export type FlashcardsData = z.infer<typeof flashcardsDataSchema>;
export type LabData = z.infer<typeof labDataSchema>;
export type LabControl = LabData["controls"][number];
