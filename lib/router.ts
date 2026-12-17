// Makes the plan for a question. A button or a chosen format says exactly what to make, so its plan is ready at once. Other
// typed words cost one router call, and its plan is parsed while it streams, so each agent can start early.
import { z } from "zod";
import { PlanStream } from "./agents/plan-stream";
import { copy } from "./copy";
import { callModel } from "./fireworks";
import { FORMAT_INFO, formatOf } from "./formats";
import { FORMAT_NAMES, nearestOn, PRESET_OUTPUT } from "./interactions";
import { routerRetryUser, routerUser, type AskedFor, type RouterInput } from "./prompts/build";
import { offerSchema, plannedSlideSchema, planSchema, type Format, type Offer, type Plan, type PlannedSlide, type Preset } from "./types";

export const MAX_SLIDES = 3;
const MIN_WORDS = 30;
const MAX_WORDS = 160;
/** For an answer nobody set a length for. */
const DEFAULT_WORDS = 90;
// `material` is for the model alone. It counts what there is for a game before it has named one, because afterwards it makes
// the material fit.
const PLAN_JSON_SCHEMA = z.toJSONSchema(z.object({ material: z.string().nullable(), ...planSchema.shape })) as Record<string, unknown>;

type Action<T extends Plan["actions"][number]["type"]> = Extract<Plan["actions"][number], { type: T }>;
export type AnswerAction = Action<"answer">;
export type ShowAction = Action<"show">;
const brief = z.string().trim().min(1);
const answerSchema = z.object({ type: z.literal("answer"), brief, maxWords: z.number() });
const showSchema = z.object({ type: z.literal("show"), brief });
const slideSchema = plannedSlideSchema.extend({ key: z.string().trim().min(1), title: z.string().trim().min(1), brief });

export interface RouterHooks {
  /** Exactly once, and before anything starts. */
  onStatus: (statusLine: string) => void;
  onAnswer: (action: AnswerAction) => void;
  onShow: (action: ShowAction) => void;
  /** `dependsOn` is null or names a slide that was already handed over. */
  onSlide: (slide: PlannedSlide) => void;
}

const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Collects the plan over one or two attempts. Whatever it hands over has started, so nothing is handed over twice. */
export class PlanBuilder {
  status: string | null = null;
  answer: AnswerAction | null = null;
  show: ShowAction | null = null;
  slides: PlannedSlide[] = [];
  private offer: Offer | null = null;
  /** Slides waiting for a slide that hasn't been handed over yet. */
  private held: PlannedSlide[] = [];
  /** Keys taken in earlier attempts: the same key in a retry is the same slide. */
  private earlier = new Set<string>();
  problems: string[] = [];

  /** `formats`: what may come of this question. Whatever else is planned becomes the nearest thing that may. */
  constructor(private hooks: RouterHooks, private formats: readonly Format[], readonly slideTitle: string) {}

  private allowed = (format: Format) => nearestOn(format, (f) => f === "answer" || this.formats.includes(f));

  setStatus(line: string) {
    if (this.status !== null || !line.trim()) return;
    this.status = line.trim();
    this.hooks.onStatus(this.status);
  }

  /** Anything in the plan that isn't a list of slides. */
  addAction(raw: unknown) {
    const type = (raw as { type?: unknown }).type;
    const parsed = type === "show" ? showSchema.safeParse(raw) : type === "offer" ? offerSchema.safeParse(raw) : answerSchema.safeParse(raw);
    if (!parsed.success) return void this.problems.push(`an action is not valid: ${z.prettifyError(parsed.error)}`);
    if ("options" in parsed.data) this.addOffer(parsed.data);
    else if (parsed.data.type === "show") this.make("show", parsed.data.brief);
    else this.addAnswer(parsed.data);
  }

  /** Makes one thing of this format, or of the nearest one that is on. */
  make(format: Format, brief: string, title = placeholderTitle(FORMAT_NAMES[format], this.slideTitle)): void {
    const { template } = FORMAT_INFO[format];
    if (template) return this.addSlide({ key: "a", title, template, brief, dependsOn: null });
    const instead = this.allowed(format);
    if (instead === "answer") this.addAnswer({ type: "answer", brief, maxWords: DEFAULT_WORDS });
    else if (instead !== "show") this.make(instead, brief);
    else if (!this.show) {
      this.setStatus(copy.status.working);
      this.show = { type: "show", brief };
      this.hooks.onShow(this.show);
    }
  }

  private addAnswer(action: AnswerAction) {
    if (this.answer) return;
    this.setStatus(copy.status.working);
    this.answer = { ...action, maxWords: Math.round(Math.min(MAX_WORDS, Math.max(MIN_WORDS, action.maxWords))) };
    this.hooks.onAnswer(this.answer);
  }

  /** The answer comes with it anyway, so it isn't a choice of its own. */
  private addOffer({ question, options }: Offer) {
    const open = options.filter((o, i) => o.format !== "answer" && this.formats.includes(o.format) && options.findIndex((x) => x.format === o.format) === i);
    if (open.length > 1) this.offer ??= { question, options: open };
  }

  addSlide(raw: unknown): void {
    const parsed = slideSchema.safeParse(raw);
    if (!parsed.success) return void this.problems.push(`a slide is not valid: ${z.prettifyError(parsed.error)}`);
    const slide = parsed.data;
    const format = this.allowed(formatOf(slide.template));
    const { template } = FORMAT_INFO[format];
    if (!template) return this.make(format, slide.brief);
    slide.template = template;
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

  /** Nothing more is coming: a slide that still waits named a missing one or is part of a circle, and an offer needs its answer. */
  settle() {
    while (this.held.length) this.start({ ...this.held.shift()!, dependsOn: null });
    if (this.offer && !this.answer && !this.show && !this.slides.length) this.make("answer", OFFER_BRIEF);
  }

  nextAttempt() {
    for (const s of [...this.slides, ...this.held]) this.earlier.add(s.key);
    this.problems = [];
  }

  running = () => [
    ...(this.answer ? ["the answer"] : []),
    ...(this.show ? ["the show action"] : []),
    ...[...this.slides, ...this.held].map((s) => `slide "${s.key}" (${s.title})`),
  ];

  get empty() {
    return !this.answer && !this.show && !this.offer && !this.slides.length && !this.held.length;
  }

  plan = (): Plan => ({
    statusLine: this.status ?? copy.status.working,
    actions: [
      ...(this.answer ? [this.answer] : []),
      ...(this.show ? [this.show] : []),
      ...(this.slides.length ? [{ type: "slides" as const, slides: this.slides }] : []),
      // Whoever already gets something to look at isn't asked what they'd like.
      ...(this.offer && this.answer && !this.show && !this.slides.length ? [{ type: "offer" as const, ...this.offer }] : []),
    ],
  });
}

/* ---------- buttons and chosen formats: the plan is known without a model ---------- */

const OFFER_BRIEF = "They haven't said what kind of help they want, and will be asked below your answer. Until then, give them in one or two sentences the idea that makes the rest of this easier to hold on to.";
const ANSWER_BRIEF = "Answer the student's question about what they pointed at.";
/** What the button means, for the agent. p0.md ("No plan") tells it how to settle the rest itself. */
const PRESET_BRIEF: Record<Preset, string> = {
  simpler: "The student wants this again in easier words. Say the same thing in plain words, with one concrete detail, and add no new ideas.",
  why: "The student wants to know why this matters. Say what it is for, and what would go wrong or be missing without it.",
  example: "The student wants to see a case. Pick one concrete case that shows it, with simple starting numbers or names, and work through it.",
  visual: "The student wants to see it. Draw how it is built, how much it is or what happens in it, so that the drawing does the explaining.",
  steps: "The student wants to be taken through it in order. Take it one step at a time, and say in each step why it follows from the one before.",
  quiz: "The student wants to test themselves. Ask one question that catches the mistake students most easily make here.",
};
/** The same for a format the student picked from an offer or with "Show it another way". */
const FORMAT_BRIEF: Record<Format, string> = {
  answer: "The student wants it in words. Answer what they asked.",
  show: "The student wants to be shown on the slide itself. Lead them over the parts it is about, in the order that makes it clear.",
  points: "The student wants the main points. Break it into the few points that together explain it.",
  comparison: "The student wants to see things side by side. Compare the things this is about on the points where they differ.",
  drawing: PRESET_BRIEF.visual,
  worked_example: PRESET_BRIEF.example,
  question: PRESET_BRIEF.quiz,
  pop_quiz: "The student wants to test themselves. Ask a few questions, each about another part of this, and each catching a mistake students easily make.",
  order: "The student wants to practise. Make cards of the steps or events this is about, to be put in the order in which each follows from the one before.",
  sort: "The student wants to practise. Make cards of the things this is about, to be sorted into the groups that matter here.",
  match: "The student wants to practise. Make pairs out of this, such as a term and what it does, to be matched.",
  gap: "The student wants to practise. Write sentences about this, with the words that carry the idea left out.",
  label: "The student wants to practise. Draw what this is about, with the names taken out, to be put back.",
};
// COPY: the line under the question while a chosen format is being made.
const FORMAT_STATUS: Record<Format, string> = {
  answer: "Writing an answer", show: "Finding it on the slide", points: "Picking out the key points", comparison: "Putting it side by side",
  drawing: copy.status.presets.visual, worked_example: copy.status.presets.example, question: copy.status.presets.quiz,
  pop_quiz: "Writing a short quiz for you", order: "Making cards to put in order", sort: "Making cards to sort", match: "Making pairs to match",
  gap: "Writing sentences with gaps", label: "Making a drawing to label",
};

const placeholderTitle = (what: string, slideTitle: string) => `${what}: ${slideTitle}`;

/** The title a slide has to show, or null while it only has a placeholder: then the builder writes one. */
export const givenTitle = (title: string, slideTitle: string) =>
  [...Object.values(copy.presets), ...Object.values(FORMAT_NAMES)].some((what) => title === placeholderTitle(what, slideTitle)) ? null : title;

function addPreset(builder: PlanBuilder, preset: Preset | null) {
  const output = preset && PRESET_OUTPUT[preset];
  if (output?.kind === "slide") builder.make(formatOf(output.template), PRESET_BRIEF[preset!], placeholderTitle(copy.presets[preset!], builder.slideTitle));
  else builder.make("answer", preset ? PRESET_BRIEF[preset] : ANSWER_BRIEF);
}

export interface Planned {
  plan: Plan;
  /** direct: a button or a chosen format, no router. retry: the router's second try. preset: the router failed twice. */
  source: "model" | "retry" | "preset" | "direct";
}

/** `seen`: what they were given before and want in another way. */
export function planDirect({ preset, format }: AskedFor, seen: string | null, slideTitle: string, formats: readonly Format[], hooks: RouterHooks): Planned {
  const builder = new PlanBuilder(hooks, formats, slideTitle);
  if (format) {
    builder.setStatus(FORMAT_STATUS[format]);
    builder.make(format, `${FORMAT_BRIEF[format]}${seen ? ` They have already been given this, and want it another way: ${seen} Use another case or another angle.` : ""}`);
  } else {
    if (preset) builder.setStatus(copy.status.presets[preset]);
    addPreset(builder, preset);
  }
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
  const builder = new PlanBuilder(hooks, call.input.formats, call.input.title);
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
    addPreset(builder, call.input.preset);
  }
  return { plan: builder.plan(), source };
}
