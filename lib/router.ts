// Makes the plan for a question. A button alone says exactly what to make, so its plan is ready at once. Typed words cost
// one router call, and its plan is parsed while it streams, so each agent can start early.
import { z } from "zod";
import { PlanStream } from "./agents/plan-stream";
import { copy } from "./copy";
import { callModel } from "./fireworks";
import { PRESET_OUTPUT } from "./interactions";
import { routerRetryUser, routerUser, type RouterInput } from "./prompts/build";
import { plannedSlideSchema, TEMPLATES, type Plan, type PlannedSlide, type Preset } from "./types";

export const MAX_SLIDES = 3;
const MIN_WORDS = 30;
const MAX_WORDS = 160;
// The model may only use what its prompt explains. Use planSchema here once p0.md knows the new formats (docs/TEACHING.md, lane C).
const PLAN_JSON_SCHEMA = z.toJSONSchema(z.object({
  statusLine: z.string(),
  actions: z.array(z.discriminatedUnion("type", [
    z.object({ type: z.literal("answer"), brief: z.string(), maxWords: z.number() }),
    z.object({ type: z.literal("slides"), slides: z.array(plannedSlideSchema.extend({ template: z.enum(TEMPLATES) })).min(1) }),
  ])).min(1),
})) as Record<string, unknown>;

export type AnswerAction = Extract<Plan["actions"][number], { type: "answer" }>;
const answerSchema = z.object({ type: z.literal("answer"), brief: z.string().trim().min(1), maxWords: z.number() });
const slideSchema = plannedSlideSchema.extend({
  key: z.string().trim().min(1), title: z.string().trim().min(1), brief: z.string().trim().min(1),
});

export interface RouterHooks {
  /** Exactly once, and before anything starts. */
  onStatus: (statusLine: string) => void;
  onAnswer: (action: AnswerAction) => void;
  /** `dependsOn` is null or names a slide that was already handed over. */
  onSlide: (slide: PlannedSlide) => void;
}

const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Collects the plan over one or two attempts. Whatever it hands over has started, so nothing is handed over twice. */
export class PlanBuilder {
  status: string | null = null;
  answer: AnswerAction | null = null;
  slides: PlannedSlide[] = [];
  /** Slides waiting for a slide that hasn't been handed over yet. */
  private held: PlannedSlide[] = [];
  /** Keys taken in earlier attempts: the same key in a retry is the same slide. */
  private earlier = new Set<string>();
  problems: string[] = [];

  constructor(private hooks: RouterHooks) {}

  setStatus(line: string) {
    if (this.status !== null || !line.trim()) return;
    this.status = line.trim();
    this.hooks.onStatus(this.status);
  }

  addAction(raw: unknown) {
    const parsed = answerSchema.safeParse(raw);
    if (!parsed.success) return void this.problems.push(`an action is not valid: ${z.prettifyError(parsed.error)}`);
    if (this.answer) return;
    this.setStatus(copy.status.working);
    const maxWords = Math.round(Math.min(MAX_WORDS, Math.max(MIN_WORDS, parsed.data.maxWords)));
    this.answer = { ...parsed.data, maxWords };
    this.hooks.onAnswer(this.answer);
  }

  addSlide(raw: unknown) {
    const parsed = slideSchema.safeParse(raw);
    if (!parsed.success) return void this.problems.push(`a slide is not valid: ${z.prettifyError(parsed.error)}`);
    const slide = parsed.data;
    const known = [...this.slides, ...this.held];
    if (this.earlier.has(slide.key) || known.some((s) => norm(s.title) === norm(slide.title))) return;
    if (known.length >= MAX_SLIDES) return;
    if (known.some((s) => s.key === slide.key)) slide.key = `${slide.key}${known.length + 1}`;
    if (slide.dependsOn === slide.key || slide.dependsOn === "") slide.dependsOn = null;
    this.setStatus(copy.status.working);
    if (slide.dependsOn && !this.started(slide.dependsOn)) this.held.push(slide);
    else this.start(slide);
  }

  private started = (key: string) => this.slides.some((s) => s.key === key);

  private start(slide: PlannedSlide) {
    this.slides.push(slide);
    this.hooks.onSlide(slide);
    const next = this.held.filter((s) => s.dependsOn === slide.key);
    this.held = this.held.filter((s) => s.dependsOn !== slide.key);
    next.forEach((s) => this.start(s));
  }

  /** No more slides are coming: whoever still waits named a missing slide or is part of a circle. */
  settle() {
    while (this.held.length) this.start({ ...this.held.shift()!, dependsOn: null });
  }

  nextAttempt() {
    for (const s of [...this.slides, ...this.held]) this.earlier.add(s.key);
    this.problems = [];
  }

  running = () => [
    ...(this.answer ? ["the answer"] : []),
    ...[...this.slides, ...this.held].map((s) => `slide "${s.key}" (${s.title})`),
  ];

  get empty() {
    return !this.answer && !this.slides.length && !this.held.length;
  }

  plan = (): Plan => ({
    statusLine: this.status ?? copy.status.working,
    actions: [
      ...(this.answer ? [this.answer] : []),
      ...(this.slides.length ? [{ type: "slides" as const, slides: this.slides }] : []),
    ],
  });
}

/* ---------- buttons: the plan is known without a model ---------- */

/** What the button means, for the agent. p0.md ("Button only") tells it how to settle the rest itself. */
const PRESET_BRIEF: Record<Preset, string> = {
  simpler: "The student wants this again in easier words. Say the same thing in plain words, with one concrete detail, and add no new ideas.",
  why: "The student wants to know why this matters. Say what it is for, and what would go wrong or be missing without it.",
  example: "The student wants to see a case. Pick one concrete case that shows it, with simple starting numbers or names, and work through it.",
  visual: "The student wants to see it. Draw how it is built, how much it is or what happens in it, so that the drawing does the explaining.",
  steps: "The student wants to be taken through it in order. Take it one step at a time, and say in each step why it follows from the one before.",
  quiz: "The student wants to test themselves. Ask one question that catches the mistake students most easily make here.",
};
const PRESET_WORDS = 90;

const placeholderTitle = (preset: Preset, slideTitle: string) => `${copy.presets[preset]}: ${slideTitle}`;

/** The title a slide has to show, or null while it only has the placeholder of a button: then the builder writes one. */
export const givenTitle = (title: string, preset: Preset | null, parentTitle: string) =>
  preset && title === placeholderTitle(preset, parentTitle) ? null : title;

function addPreset(builder: PlanBuilder, preset: Preset | null, slideTitle: string) {
  const output = preset && PRESET_OUTPUT[preset];
  if (output?.kind === "slide") {
    builder.addSlide({ key: "a", title: placeholderTitle(preset!, slideTitle), template: output.template, brief: PRESET_BRIEF[preset!], dependsOn: null });
  } else {
    builder.addAction({ type: "answer", brief: preset ? PRESET_BRIEF[preset] : "Answer the student's question about what they pointed at.", maxWords: PRESET_WORDS });
  }
}

export interface Planned {
  plan: Plan;
  /** direct: a button, no router. retry: the router's second try. preset: the router failed twice. */
  source: "model" | "retry" | "preset" | "direct";
}

export function planPreset(preset: Preset, slideTitle: string, hooks: RouterHooks): Planned {
  const builder = new PlanBuilder(hooks);
  builder.setStatus(copy.status.presets[preset]);
  addPreset(builder, preset, slideTitle);
  return { plan: builder.plan(), source: "direct" };
}

/* ---------- typed words: the router decides ---------- */

export interface RouterCall {
  system: string;
  picture?: string | null;
  input: RouterInput;
  affinityKey: string;
  eventId: string;
  packVersion: number;
  /** Holds a place among the event's parallel calls. */
  gate: <T>(run: () => Promise<T>) => Promise<T>;
}

export async function runRouter(call: RouterCall, hooks: RouterHooks): Promise<Planned> {
  const builder = new PlanBuilder(hooks);
  const firstUser = routerUser(call.input);
  let user = firstUser;
  let source: Planned["source"] = "model";

  for (let attempt = 0; attempt < 2; attempt++) {
    const stream = new PlanStream({
      onStatusLine: (l) => builder.setStatus(l),
      onAction: (a) => builder.addAction(a),
      onSlide: (s) => builder.addSlide(s),
      onBroken: (m) => builder.problems.push(m),
    });
    let received = false;
    try {
      const { record } = await call.gate(() => callModel({
        role: "router", system: call.system, user, picture: call.picture, schema: PLAN_JSON_SCHEMA,
        affinityKey: call.affinityKey, eventId: call.eventId, packVersion: call.packVersion,
        onDelta: (t) => { received = true; stream.push(t); },
      }));
      if (record.status === "truncated") builder.problems.push("it was cut off at the length limit");
      else if (!stream.complete) builder.problems.push("the JSON never closed");
    } catch (e) {
      // With nothing received, callModel has already tried again. A third try would only make the student wait.
      if (!received) break;
      builder.problems.push(`it broke off (${(e as Error).message})`);
    }
    if (builder.empty && !builder.problems.length) builder.problems.push("it had no usable action");
    if (!builder.problems.length) break;
    if (attempt === 0) {
      user = routerRetryUser(firstUser, builder.problems[0].replace(/\s+/g, " "), builder.running());
      builder.nextAttempt();
      source = "retry";
    }
  }

  builder.settle();
  if (builder.empty) {
    source = "preset";
    addPreset(builder, call.input.preset, call.input.title);
  }
  return { plan: builder.plan(), source };
}
