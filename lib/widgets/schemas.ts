// What each kind of widget's `data` may hold (docs/design/board.md, "The widget protocol, v1"). The model writes as little as
// it can: whatever has an obvious value is filled in here (a slider's step, a toggle that starts off, a handle's area), and
// whatever can be put right without guessing is (a value outside its slider). The rest is an issue that says what to change.
// The frame (public/widget-frame/*) relies on data having passed these, so the two change together, with lib/widgets/guide.ts.
import { z } from "zod";
import { DATA_KINDS } from "./kinds";
import { FLASHCARD_LIMITS, flashcardsDataSchema, type FlashcardsData } from "./kinds/flashcards";
import { QUIZ_LIMITS, quizDataSchema, type QuizData } from "./kinds/quiz";
import { makeLab3dSchema } from "./lab3d";

/* ---------- limits, also in the guide ---------- */

export const LIMITS = {
  quiz: QUIZ_LIMITS,
  flashcards: FLASHCARD_LIMITS,
  lab: { controls: 8, readouts: 6, label: 60, script: 8000, aspect: [0.5, 4], goals: 3, ask: 160, why: 240, seconds: 120 },
} as const;

const words = (max: number) => z.string().trim().min(1, "can't be empty").max(max, `at most ${max} characters`);
/** A name the script uses: v.speed, show("range"). */
const name = z
  .string()
  .trim()
  .regex(/^[A-Za-z_][A-Za-z0-9_]{0,23}$/, 'an id is a short name the script can use, of letters, digits and _, such as "speed"');
const num = z.number({ error: "a number" });
const unit = z.string().trim().max(16, "at most 16 characters").nullish().transform((u) => u || null);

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
  /** It stops only at multiples of this: 1 for whole numbers. */
  snap: z.number().positive("more than 0").nullish(),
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

/** The lab starts still, and their press runs it: `t` counts from 0 until `until` or until the script calls stop(). */
const clock = z.object({
  label: words(24).nullish(),
  until: z.number().positive("more than 0").max(LIMITS.lab.seconds, `at most ${LIMITS.lab.seconds} seconds`).nullish().transform((n) => n ?? 10),
});
/** A second drawing, for curves that grow as things happen (track): against time, unless the script gives it points. */
const graph = z.object({ x: range.nullish(), y: range, names: z.tuple([words(40), words(40)], { error: "the names of its two axes" }).nullish() });
const axis = z.enum(["x", "y"], { error: '"x" (a place across the drawing) or "y" (a height in it)' }).nullish();
/** What they say will happen before they see it: a value (`of` a readout) or a line they draw (`draw`, a track's or a plot's name). */
const predict = z.object({
  ask: words(LIMITS.lab.ask),
  of: name.nullish(),
  draw: words(40).nullish(),
  along: axis,
  range: range.nullish(),
  step: z.number().positive("more than 0").nullish(),
  label: words(24).nullish(),
  why: words(LIMITS.lab.why),
});
/** A number to bring about, which the lab judges. */
const goal = z.object({
  ask: words(LIMITS.lab.ask),
  of: name,
  between: range,
  along: axis,
  hint: words(LIMITS.lab.ask).nullish(),
  low: words(LIMITS.lab.ask).nullish(),
  high: words(LIMITS.lab.ask).nullish(),
  why: words(LIMITS.lab.why),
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
const KIT_NAMES = ["v", "draw", "loop", "on", "show", "set", "line", "arrow", "circle", "rect", "path", "point", "points", "text", "axes", "plot", "deg", "rad", "clamp", "lerp", "report", "mark", "action",
  "vector", "area", "field", "heat", "histogram", "coil", "gear", "track", "trail", "world", "start", "stop", "grip", "random", "normal"];

/**
 * What the kit adds to a lab by itself, listed among its controls and readouts so that he can read, set and press it like any
 * other (./offers.ts), and marked `kit` so that the frame, which makes these itself, doesn't draw them twice. They are left out
 * and worked out again each time a lab is checked. A lab's own control of the same name goes first.
 */
type Kit = { kit?: true };
type KitControl = Kit & (
  | { type: "slider"; id: string; label: string; min: number; max: number; step: number; value: number; unit: string | null }
  | { type: "toggle"; id: string; label: string; value: boolean }
  | { type: "button"; id: string; label: string });
const withoutKit = (data: unknown): unknown => {
  if (typeof data !== "object" || data === null) return data;
  const own = (list: unknown) => (Array.isArray(list) ? list.filter((c) => !(c as Kit | null)?.kit) : list);
  const lab = data as { controls?: unknown; readouts?: unknown };
  return { ...lab, ...(lab.controls !== undefined && { controls: own(lab.controls) }), ...(lab.readouts !== undefined && { readouts: own(lab.readouts) }) };
};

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
    clock: clock.nullish(),
    graph: graph.nullish(),
    predict: predict.nullish(),
    goals: z.array(goal).max(LIMITS.lab.goals, `at most ${LIMITS.lab.goals} goals`).nullish().transform((g) => g ?? []),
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
    if (lab.graph) {
      for (const axis of ["x", "y"] as const) {
        const r = lab.graph[axis];
        if (r && !(r[1] > r[0])) ctx.addIssue({ code: "custom", path: ["graph", axis], message: "[low, high] with high above low" });
      }
    }
    const ids = { controls: lab.controls.map((c) => c.id), readouts: lab.readouts.map((r) => r.id) };
    if (lab.predict) {
      const { of, draw, along, range: r } = lab.predict;
      if (!!of === !!draw) ctx.addIssue({ code: "custom", path: ["predict"], message: 'give either "of" (the readout whose value they guess) or "draw" (the track or labelled plot they draw)' });
      if (of && !ids.readouts.includes(of)) ctx.addIssue({ code: "custom", path: ["predict", "of"], message: `"${of}" is no readout${ids.readouts.length ? `; there are: ${ids.readouts.join(", ")}` : ""}` });
      if (of && !along && !r) ctx.addIssue({ code: "custom", path: ["predict", "range"], message: 'the [lowest, highest] value they can guess, or "along": "x" or "y" when the value is a place in the drawing' });
      if (r && !(r[1] > r[0])) ctx.addIssue({ code: "custom", path: ["predict", "range"], message: "[low, high] with high above low" });
      if (draw && !quoted(lab.script, draw)) ctx.addIssue({ code: "custom", path: ["predict", "draw"], message: `the script has no track('${draw}', …) and no plot with label: '${draw}'` });
    }
    lab.goals.forEach((g, i) => {
      if (!ids.readouts.includes(g.of) && !lab.controls.some((c) => c.id === g.of && c.type === "slider")) {
        ctx.addIssue({ code: "custom", path: ["goals", i, "of"], message: `"${g.of}" is no readout or slider${ids.readouts.length ? `; the readouts are: ${ids.readouts.join(", ")}` : ""}` });
      }
      if (!(g.between[1] > g.between[0])) ctx.addIssue({ code: "custom", path: ["goals", i, "between"], message: "[low, high] with high above low: what counts as there" });
      else if (g.along && (g.between[0] < lab.view[g.along][0] || g.between[1] > lab.view[g.along][1])) {
        ctx.addIssue({ code: "custom", path: ["goals", i, "between"], message: `along ${g.along} it has to be inside the view, ${lab.view[g.along][0]} to ${lab.view[g.along][1]}` });
      }
    });
    // The buttons and values these bring have names of their own.
    const own = new Set([...ids.controls, ...ids.readouts]);
    for (const [there, id, what] of [[lab.clock || lab.predict, "run", "the button that starts it"], [lab.predict?.of, "guess", "their guess"]] as const) {
      if (there && own.has(id)) ctx.addIssue({ code: "custom", path: ["controls"], message: `"${id}" is ${what}, which the lab makes by itself: leave yours out or name it something else` });
    }
    // Names the script uses for readouts and controls, written out in quotes: a typo there would only show when it runs.
    for (const m of lab.script.matchAll(/\b(show|on|set|grip)\(\s*(["'`])([^"'`]*)\2/g)) {
      const [, fn, , id] = m;
      const known = fn === "show" ? lab.readouts.some((r) => r.id === id) : lab.controls.some((c) => c.id === id && (fn !== "grip" || c.type === "slider"));
      if (!known) {
        const list = fn === "show" ? lab.readouts.map((r) => r.id) : lab.controls.map((c) => c.id);
        ctx.addIssue({ code: "custom", path: ["script"], message: `${fn}("${id}") names no ${fn === "show" ? "readout" : "control"}${list.length ? `; there are: ${list.join(", ")}` : ""}` });
      }
    }
    const syntax = syntaxError(lab.script);
    if (syntax) ctx.addIssue({ code: "custom", path: ["script"], message: `doesn't parse: ${syntax}` });
  })
  .transform((lab) => {
    const controls = lab.controls.map((c) => {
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
    });
    const graph = lab.graph ? { x: lab.graph.x ?? ([0, lab.clock?.until ?? 10] as [number, number]), y: lab.graph.y, names: lab.graph.names ?? null } : null;
    const guessed = lab.predict?.range ?? (lab.predict?.along ? lab.view[lab.predict.along] : null);
    const predict = lab.predict ? { ...lab.predict, range: guessed, step: lab.predict.step ?? (guessed ? niceStep(guessed[1] - guessed[0]) : null) } : null;
    const unit = lab.readouts.find((r) => r.id === predict?.of)?.unit ?? null;
    const kit: KitControl[] = [];
    if (lab.clock || predict) kit.push({ type: "button", id: "run", label: (lab.clock ? lab.clock.label : predict?.label) || "Start" });
    // A lab that just loops has the same buttons for the student; he is only told of them where a run is the point.
    if (lab.clock || /\bworld\(/.test(lab.script)) {
      kit.push({ type: "toggle", id: "paused", label: "Paused", value: false }, { type: "toggle", id: "slow", label: "Slow motion", value: false }, { type: "button", id: "step", label: "One small step" });
    }
    if (predict?.of && guessed) kit.push({ type: "slider", id: "guess", label: "Their guess", min: guessed[0], max: guessed[1], step: predict.step!, value: onStep((guessed[0] + guessed[1]) / 2, guessed[0], predict.step!, guessed[1]), unit });
    if (/\b(plot|track)\(/.test(lab.script)) {
      const [min, max] = graph?.x ?? lab.view.x;
      kit.push({ type: "slider", id: "reading", label: "Where they read the curves", min, max, step: niceStep(max - min), value: min, unit: null });
    }
    const told = [...(predict ? ["guess_off"] : []), ...(lab.goals.length ? ["tries", "reached"] : [])];
    const own = new Set([...lab.controls, ...lab.readouts].map((c) => c.id));
    return {
      ...lab,
      view: { x: lab.view.x, y: lab.view.y, aspect: lab.view.aspect ?? null },
      clock: lab.clock ?? null, graph, predict,
      controls: [...controls.map((c) => c as typeof c & Kit), ...kit.filter((c) => !own.has(c.id)).map((c) => ({ ...c, kit: true as const }))],
      readouts: [...lab.readouts.map((r) => r as typeof r & Kit), ...told.filter((id) => !own.has(id)).map((id) => ({ id, label: id, unit: null, digits: null, kit: true as const }))],
    };
  });

/** Whether the script has this name in quotes. */
const quoted = (script: string, name: string) => ["'", '"', "`"].some((q) => script.includes(q + name + q));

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
  const parsed = (asked === "3d" ? lab3dDataSchema : labDataSchema).safeParse(asked === "3d" ? { ...(data as object), stage: "3d" } : withoutKit(data));
  if (parsed.success) return parsed.data;
  for (const issue of parsed.error.issues) ctx.addIssue({ code: "custom", path: issue.path, message: issue.message });
  return z.NEVER;
});

export const DATA_SCHEMAS = { quiz: quizDataSchema, flashcards: flashcardsDataSchema, lab: anyLabSchema,
  steps: DATA_KINDS.steps.schema, graph: DATA_KINDS.graph.schema, timeline: DATA_KINDS.timeline.schema, concepts: DATA_KINDS.concepts.schema,
} as const;

export { quizDataSchema, type QuizData };
export { flashcardsDataSchema, type FlashcardsData };
export type LabData = z.infer<typeof labDataSchema>;
export type LabControl = LabData["controls"][number];
