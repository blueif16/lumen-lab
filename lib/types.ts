// The shared contract. Every module imports its shapes from here.
// Change this file only by agreement: ingestion, orchestrator, deck and frame all depend on it.
import { z } from "zod";
import type { Learning } from "./learning";
import { DEFAULT_VOICE, VOICE_IDS } from "./voices";

/* ---------- geometry ---------- */

/** [x0, y0, x1, y1], each 0–1, relative to the 1920×1080 slide canvas. */
export type BBox = [number, number, number, number];
export const CANVAS = { width: 1920, height: 1080 } as const;

/* ---------- course and ingestion ---------- */

export type SlideStatus = "pending" | "extracting" | "digesting" | "ready" | "failed";
export type SourceKind = "html" | "pptx";

export interface Shape {
  id: string;
  kind: "title" | "text" | "image" | "table" | "chart" | "other";
  text: string;
  bbox: BBox;
}

export const digestSchema = z.object({
  title: z.string(),
  keyPoints: z.array(z.string()),
  concepts: z.array(z.string()),
  prerequisites: z.array(z.string()),
  likelyConfusions: z.array(z.string()),
  summary: z.string(),
});
export type Digest = z.infer<typeof digestSchema>;

export interface Slide {
  id: string;
  courseId: string;
  /** 1-based position in the course; also the trunk label ("4"). */
  order: number;
  sourceKind: SourceKind;
  srcPath: string;
  status: SlideStatus;
  error: string | null;
  title: string;
  /** Self-contained HTML for the slide, for BOTH formats. Assets are root-relative /api/assets/... URLs or data URIs. */
  html: string;
  shapes: Shape[];
  /** All visible text in reading order. */
  text: string;
  notes: string;
  digest: Digest | null;
}

export interface Course {
  id: string;
  title: string;
  /** 0 until the first pack exists. */
  latestPackVersion: number;
}

/** A font that travels inside the teacher's file. Without it, new slides fall back to a system font. */
export interface FontFace {
  family: string;
  weight: string;
  style: string;
  /** Always a data: URL, because generated slides can't load anything from outside. */
  src: string;
}

/** Design tokens taken from the teacher's own slides. */
export interface StyleTokens {
  colors: {
    bg: string; surface: string; text: string; muted: string;
    primary: string; accent: string; border: string;
  };
  fonts: { heading: string; body: string; mono: string };
  /** For the frame only, never part of a prompt. */
  fontFaces?: FontFace[];
  /** px on the 1920×1080 canvas */
  type: { title: number; heading: number; body: number; small: number };
  spacing: { margin: number; gap: number; radius: number };
  tone: string;
}

export const DEFAULT_TOKENS: StyleTokens = {
  colors: {
    bg: "#fbfaf5", surface: "#ffffff", text: "#1d2521", muted: "#5c6b63",
    primary: "#1f6f54", accent: "#c8592b", border: "#dcdccf",
  },
  fonts: { heading: "system-ui, sans-serif", body: "system-ui, sans-serif", mono: "ui-monospace, monospace" },
  type: { title: 64, heading: 40, body: 30, small: 22 },
  spacing: { margin: 88, gap: 32, radius: 16 },
  tone: "Plain and friendly, like a good tutor.",
};

export interface CourseSummary {
  goal: string;
  /** Indented list, two spaces per level. */
  conceptMap: string;
  misconceptions: string[];
}

export interface PackJson {
  courseTitle: string;
  style: StyleTokens;
  /** Frozen once 3 slides have been seen. */
  styleFrozen: boolean;
  templates: string;
  rules: string;
  records: { order: number; digest: Digest; text: string }[];
  summary: CourseSummary;
}
export interface Pack {
  courseId: string;
  version: number;
  json: PackJson;
  /** Rendered deterministically from json. This exact string goes into prompts. */
  markdown: string;
  tokenEstimate: number;
}

/* ---------- templates and formats ---------- */

export const TEMPLATES = [
  "concept_bullets", "concept_diagram", "worked_example", "comparison", "check_question",
] as const;
/** Quizzes and card games. They are slides like any other, but the page runs them: see docs/TEACHING.md. */
export const GAME_TEMPLATES = ["pop_quiz", "game_order", "game_sort", "game_match", "game_gap", "game_label", "game_spot", "game_guess"] as const;
export type GameTemplate = (typeof GAME_TEMPLATES)[number];
export type TemplateName = (typeof TEMPLATES)[number] | GameTemplate;

/** Everything a question can turn into, as the student switches it on and off. lib/formats.ts says what each one is. */
export const FORMATS = [
  "answer", "show", "points", "comparison", "drawing", "worked_example",
  "question", "pop_quiz", "order", "sort", "match", "gap", "label", "spot", "guess",
  /** Not a slide: he opens a board and teaches it there, live (docs/design/board.md). */
  "board",
] as const;
export type Format = (typeof FORMATS)[number];

/* ---------- asking ---------- */

/** What the writer of steps gets. `bbox` (0 to 1 across and down the slide) says roughly where it is, because he talks about the slide's layout too. */
export const targetSchema = z.object({
  n: z.number().int().min(1).max(200),
  kind: z.enum(["title", "text", "box", "arrow", "label", "figure", "option", "card", "control"]),
  text: z.string().max(160),
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
});
export type Target = z.infer<typeof targetSchema>;
export const MAX_TARGETS = 80;

export const PRESETS = ["simpler", "example", "visual", "steps", "why", "quiz"] as const;
export type Preset = (typeof PRESETS)[number];

/** One stroke of the student's pen: points from 0 to 1 across and down the slide. */
const strokeSchema = z.array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])).min(1).max(400);
export type Stroke = z.infer<typeof strokeSchema>;
export const MAX_STROKES = 60;

export const selectionSchema = z.object({
  kind: z.enum(["region", "text", "slide", "drawing"]),
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]).nullable(),
  text: z.string().max(8000),
  /** Only for a drawing. */
  strokes: z.array(strokeSchema).min(1).max(MAX_STROKES).optional(),
  /** Id of the picture of the slide with this spot marked on it, for spots that words can't describe. See lib/picture.ts. */
  picture: z.string().max(60).optional(),
});
export type Selection = z.infer<typeof selectionSchema>;

/** Body of POST /api/sessions/:id/ask (the session id is in the path). */
export const askEventSchema = z
  .object({
    nodeId: z.string(),
    selection: selectionSchema,
    preset: z.enum(PRESETS).nullable(),
    question: z.string().trim().max(2000).nullable(),
    /** option: a follow-up question the companion offered. drop: they put the companion on something, and said nothing. */
    source: z.enum(["popover", "chat", "voice", "option", "drop"]),
    /** The student chose the format: from an offer, or with "Show it another way". No router then. */
    format: z.enum(FORMATS).optional(),
    /** "Show it another way": id of the node or the answer that didn't suit. */
    insteadOf: z.string().max(60).optional(),
    /** Where the teaching stood when they asked. Missing when it was off or hadn't started on this slide. */
    lesson: z.object({ lessonId: z.string().max(60), version: z.number().int(), stepId: z.string().max(20) }).optional(),
    /** They talked over the companion: it hadn't finished the step it was on. */
    cut: z.boolean().optional(),
    /** The sentence went on after this question had been sent. Forget that one, and whatever was being made for it. */
    replaces: z.string().max(60).optional(),
    /** What's on the slide, for an answer that points at it. Not saved with the question. */
    targets: z.array(targetSchema).max(MAX_TARGETS).optional(),
  })
  .refine((e) => e.preset || e.question || e.format || e.source === "drop", "Pick a preset or type a question");
export type AskEvent = z.infer<typeof askEventSchema>;

/* ---------- router plan ---------- */

export const plannedSlideSchema = z.object({
  key: z.string(),
  title: z.string(),
  template: z.enum([...TEMPLATES, ...GAME_TEMPLATES]),
  brief: z.string(),
  dependsOn: z.string().nullable(),
});
export type PlannedSlide = z.infer<typeof plannedSlideSchema>;

/** What's on record for a question whose slides were started: "Try again" builds them from this. Older sessions also have answers and offers in here. */
export interface Plan { statusLine: string; actions: ({ type: "slides"; slides: PlannedSlide[] } | { type: "answer" | "show" | "offer" })[] }

/** Body of POST /api/sessions/:id/pictures: the slide as it looks right now, and what the student marked on it. */
export const pictureRequestSchema = z.object({
  nodeId: z.string(),
  /** The slide's document as it stands, from SlideFrame's snapshot(). */
  html: z.string().min(1).max(12_000_000),
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  strokes: z.array(strokeSchema).max(MAX_STROKES).default([]),
});
export type PictureRequest = z.input<typeof pictureRequestSchema>;

export interface Handoff {
  role: "answer" | "slide_builder";
  parent: string; // readable label, e.g. "Slide 4" or "Slide 4.b", never a random id
  selectionText: string;
  studentQuestion: string;
  brief: string;
  title?: string;
  template?: TemplateName;
  siblingTitles?: string[];
  maxWords: number;
  /** Set when the call carries a picture of the slide, and says what is marked on it. */
  pictured?: "drawing" | "region" | null;
}

/* ---------- tree ---------- */

export interface Answer {
  id: string;
  nodeId: string;
  eventId: string;
  source: AskEvent["source"];
  preset: Preset | null;
  question: string | null;
  selection: Selection;
  text: string;
  status: "streaming" | "ready" | "failed";
  createdAt: number;
  /** Set once "Make this a slide" has been used on it. */
  promotedNodeId: string | null;
}

export interface TreeNode {
  id: string;
  sessionId: string;
  parentId: string | null;
  kind: "trunk" | "branch";
  /** Trunk nodes only. */
  slideId: string | null;
  /** "4", "4.a", "4.b.1" (see lib/labels.ts) */
  label: string;
  /** 1-based among siblings */
  order: number;
  title: string;
  status: "pending" | "ready" | "failed";
  html: string;
  /** One line about what the slide shows. Goes into the session path (P2). */
  summary: string;
  eventId: string | null;
  template: TemplateName | null;
  repairs: number;
  /** True when this is the plain text slide used after a failed repair. */
  fallback: boolean;
  error: string | null;
  answers: Answer[];
}

/** A question the student asked, kept so the chat still makes sense after a reload. */
export interface SavedAsk {
  eventId: string;
  nodeId: string;
  source: AskEvent["source"];
  preset: Preset | null;
  question: string | null;
  selection: Selection;
  createdAt: number;
}

export interface SessionView {
  id: string;
  courseId: string;
  courseTitle: string;
  packVersion: number;
  /** A newer pack exists, so "Refresh course" should be offered. */
  updateAvailable: boolean;
  tokens: StyleTokens;
  /** In a course that is planned in units: all of them, in order. */
  units?: import("./roadmap/types").UnitInLesson[];
  nodes: TreeNode[];
  /** Oldest first. */
  asks: SavedAsk[];
  /** The newest version of each slide's lesson, and every aside, oldest first. */
  lessons?: Lesson[];
  /** Where the student stands in each slide's lesson. */
  places?: LessonPlace[];
  /** The slide where something happened last, as the course's page says it ("You stopped here"). For a browser that doesn't know. */
  last?: string;
  prefs?: Prefs;
}

/* ---------- SSE: POST /api/sessions/:id/ask ---------- */
// Wire format: `event: <type>\ndata: <json of the whole object>\n\n`
// Order: accepted → the steps of the answer (lesson.*), with the same words for the transcript (answer.*) and the slides he makes
// on the side (slide.*) in between → lesson.changed if the slide's own lesson goes on in another way → done.

export type AskStreamEvent =
  | { type: "accepted"; eventId: string }
  | { type: "answer.started"; answer: Answer }
  | { type: "answer.delta"; answerId: string; text: string }
  | { type: "answer.done"; answer: Answer }
  | { type: "slide.started"; node: TreeNode } // pending placeholder; title and label are known
  | { type: "slide.ready"; node: TreeNode }
  | { type: "slide.failed"; node: TreeNode }
  /** The answer: a stream of its own, with `aside`. It comes the way a lesson does, step by step. */
  | LessonStreamEvent
  /** A new version of the lesson on the slide where they asked. Every step up to and including `after` is the same as before. */
  | { type: "lesson.changed"; lesson: Lesson; after: string }
  | { type: "error"; message: string }
  | { type: "done"; eventId: string };

/* ---------- teaching: see docs/TEACHING.md ---------- */

/** One thing on a slide that can be pointed at. The frame numbers them in reading order, the same way for the same html. */
export interface FrameTarget {
  n: number;
  kind: "title" | "text" | "box" | "arrow" | "label" | "figure" | "option" | "card" | "control";
  /** What it says, or the description of a figure. Cut at 160 characters. */
  text: string;
  bbox: BBox;
}
export const MOVES = ["point", "ring", "underline", "trace", "spotlight", "none"] as const;
export type Move = (typeof MOVES)[number];
/** The faces a script can choose. "thinking" isn't one of them: it's only ever shown while something is really being worked on. */
export const FACES = ["attentive", "curious", "pleased", "puzzled"] as const;
export type Face = (typeof FACES)[number] | "thinking";
/** press: waits for the student. auto: goes on by itself after its reading time. click: waits until the student taps a thing. */
export const PACES = ["press", "auto", "click"] as const;
export type Pace = (typeof PACES)[number];

const label = z.string().trim().min(1).max(80);
/**
 * What a step does besides saying something. Every one of them can be skipped with "next".
 * choose: a question with answers to pick from.
 * offer:  questions the student may want to ask now. Picking one is the same as asking it. One without a question and without
 *         a format means to go on, like "next".
 * make:   a slide that is being made for them. The step doesn't wait for it: it says so, and opens it once it's there.
 * go:     takes the student to another slide, or to one step there.
 * reply:  asks for the student's own words, typed or spoken. What they say is a question like any other, about this step.
 * draw:   several marks at once, each with a word or a number if it needs one: the parts of a figure, or 1, 2, 3 along the way.
 * remember: something about this student for all later lessons and answers. It's added to `Prefs.wishes`. asked: they want their
 *         lessons another way from now on, so they get lessons written for them (hasOwnWay in lib/prefs.ts).
 * board:  opens a board, new or one that's there already, where he goes on teaching live (docs/design/board.md). `topic` is what
 *         it's for, and is the board's first turn. The page opens it when the step plays.
 * Tapping the right thing on the slide isn't in here: that's the pace "click" with a `check`.
 */
export const stepActSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("choose"), options: z.array(z.object({ label, right: z.boolean(), reply: z.string().trim().min(1).max(240) })).min(2).max(4) }),
  z.object({ type: z.literal("offer"), options: z.array(z.object({ label, question: z.string().trim().max(300).nullable(), format: z.enum(FORMATS).nullable() })).min(1).max(4) }),
  z.object({ type: z.literal("make"), nodeId: z.string().max(60) }),
  z.object({ type: z.literal("go"), nodeId: z.string().max(60), stepId: z.string().max(20).nullable() }),
  z.object({ type: z.literal("reply") }),
  /** at and to are numbers of things on the slide, and are in the step's `anchors` like any other. to: only for "trace". */
  z.object({ type: z.literal("draw"), marks: z.array(z.object({ move: z.enum(["ring", "underline", "trace", "point"]), at: z.number().int(), to: z.number().int().nullable(), text: z.string().trim().max(40).nullable() })).min(1).max(8) }),
  z.object({ type: z.literal("remember"), text: z.string().trim().min(1).max(300), asked: z.boolean().optional() }),
  z.object({ type: z.literal("board"), boardId: z.string().max(60), layout: z.enum(["full", "half"]), topic: z.string().trim().min(1).max(300) }),
]);
type WrittenStepAct = z.infer<typeof stepActSchema>;
/**
 * leads: only in the first words he says to somebody new (lib/teaching/intro.ts), and never written by the model: this one shows them the
 * buttons first (lib/tour/quick.ts), that one goes on with the lesson.
 */
export type OfferOption = Extract<WrittenStepAct, { type: "offer" }>["options"][number] & { leads?: "buttons" | "lesson" };
export type StepAct = Exclude<WrittenStepAct, { type: "offer" }> | { type: "offer"; options: OfferOption[] };

/** One step as the model writes it. */
export const writtenStepSchema = z.object({
  /** One or two short sentences. */
  say: z.string().trim().min(1).max(320),
  move: z.enum(MOVES),
  /** Number of the thing it's about. null only with the move "none". */
  at: z.number().int().nullable(),
  /** Only for "trace": where the line ends. */
  to: z.number().int().nullable(),
  face: z.enum(FACES),
  pace: z.enum(PACES),
  /** Only for the pace "click": the thing to tap, and what to say to a right and a wrong tap. */
  check: z.object({ n: z.number().int(), right: z.string().trim().min(1).max(200), wrong: z.string().trim().min(1).max(200) }).nullable(),
});
export type WrittenStep = z.infer<typeof writtenStepSchema>;

export interface LessonStep extends WrittenStep {
  /** "s1", "s2", … in the slide's own lesson, "<lesson id>.1", … in an aside. Never used twice on a slide, also not in a later version. */
  id: string;
  /** Only in lessons from before there were asides: added because of a question. */
  detour: boolean;
  act?: StepAct;
  /** What at, to and check.n stood for when this was written, so a step never points at something else. */
  anchors: Target[];
  /** What it says that the course doesn't, in a few words. The bubble marks it. The model notices most of these, not all. */
  added?: string;
}
/**
 * A stream of steps. Everything the companion does is one, whether it was written long ago or is being written right now.
 * Each slide has its own lesson. Whatever the student asks opens an aside: another stream in the same format, on the same slide.
 */
export interface Lesson {
  id: string;
  nodeId: string;
  /**
   * Missing in the slide's own lesson. after: the step of that lesson where they asked, or null if it hadn't begun. help: the
   * help words, in place of an answer that he couldn't give (lib/agents/help.ts): they stay until the student goes on, and nothing is asked again.
   */
  aside?: { eventId: string; after: string | null; help?: true };
  /** Goes up by one with every change. */
  version: number;
  status: "writing" | "ready" | "failed";
  steps: LessonStep[];
}
/** The student's place on one slide. */
export interface LessonPlace {
  nodeId: string;
  lessonId: string;
  stepId: string;
  /** They went past the last step. */
  done: boolean;
}

/** Body of POST /api/sessions/:id/lessons. */
export const lessonRequestSchema = z.object({
  nodeId: z.string().max(60),
  targets: z.array(targetSchema).max(MAX_TARGETS),
  /** open: the slide's lesson, written now if there is none. played: the quiz or game is over, so go through what went wrong. */
  reason: z.enum(["open", "played"]),
});
export type LessonRequest = z.infer<typeof lessonRequestSchema>;
/** What comes back, as SSE. A lesson that exists comes whole, in one lesson.ready. */
export type LessonStreamEvent =
  | { type: "lesson.started"; lesson: Lesson }
  | { type: "lesson.step"; lessonId: string; step: LessonStep }
  | { type: "lesson.ready"; lesson: Lesson }
  /** lessonId: only for an aside. */
  | { type: "lesson.failed"; nodeId: string; lessonId?: string };

/** Body of POST /api/sessions/:id/speech: one line he says out loud. part: the step's sentence, what he says to a right or a
 * wrong tap, or what he says to the answer they picked (its number). The server reads the words itself.
 * own: a line that is only on the page, about an outage or a used-up day. The server says it when it's word for word one of ours (lib/own-lines.ts). */
const spokenIn = {
  /** The voice the student chose (lib/voices.ts). Left out: the default. Anything that isn't one of ours is the default too. */
  voice: z.enum(VOICE_IDS).catch(DEFAULT_VOICE).optional(),
};
export const speechRequestSchema = z.union([z.object({
  lessonId: z.string().max(60),
  stepId: z.string().max(20),
  part: z.union([z.enum(["say", "right", "wrong"]), z.number().int().min(0).max(3)]),
  ...spokenIn,
}), z.object({ own: z.string().max(400), ...spokenIn })]);
export type SpeechRequest = z.infer<typeof speechRequestSchema>;
/** One sentence of it. from: its first word, counted in the whole line. words: when each of its words is said, in seconds. */
export interface SpokenClip { from: number; words: { start: number; end: number }[]; duration: number }
/**
 * What comes back, as Server-Sent Events: his voice while it is still being recorded (lib/speech.ts).
 * voice:  first, and at once: the line's sentences, with about when each word is said. voice null: there is no voice for this
 *         language, so the page shows the words at reading pace.
 * sound:  the next piece of a sentence's mp3, in base64. clip: which sentence, from 0. The sentences come side by side.
 * whole:  that was all of its sound.
 * times:  when its words are really said, once the recording has been heard back. They take the place of the first ones.
 * failed: no (more) sound will come for it.
 */
export type SpeechStreamEvent =
  | { type: "voice"; lang: string; voice: string | null; clips: SpokenClip[] }
  | { type: "sound"; clip: number; audio: string }
  | { type: "whole"; clip: number }
  | ({ type: "times"; clip: number } & Pick<SpokenClip, "words" | "duration">)
  | { type: "failed"; clip: number }
  | { type: "done" };

/** One move in a quiz or a game. */
export const playSchema = z.object({
  /** What was placed or chosen, in its own words. */
  item: z.string().max(200),
  right: z.boolean(),
  /** 1 for the first try at this item. */
  tries: z.number().int().min(1),
  /** The squares of the counter. */
  got: z.number().int().min(0),
  total: z.number().int().min(1),
  done: z.boolean(),
});
export type Play = z.infer<typeof playSchema>;

const bboxSchema = z.tuple([z.number(), z.number(), z.number(), z.number()]);
const spot = { nodeId: z.string().max(60), lessonId: z.string().max(60), stepId: z.string().max(20), at: z.number() };
/** What happened, in order: the trajectory. The next script, and later the choice of formats, are made from this. */
export const trailEventSchema = z.discriminatedUnion("type", [
  /** A step was shown, how the student got to it, and where the cursor went. */
  z.object({ type: z.literal("step"), ...spot, by: z.enum(["next", "back", "auto", "check", "arrive", "resume", "asked"]), target: bboxSchema.nullable() }),
  z.object({ type: z.literal("tapped"), ...spot, n: z.number().int().nullable(), right: z.boolean() }),
  z.object({ type: z.literal("chose"), ...spot, option: z.number().int(), right: z.boolean() }),
  /** They moved to another slide before the lesson was over. */
  z.object({ type: z.literal("left"), ...spot }),
  z.object({ type: z.literal("played"), nodeId: z.string().max(60), at: z.number(), play: playSchema }),
]);
export type TrailEvent = z.infer<typeof trailEventSchema>;
/** Body of POST /api/sessions/:id/trail. Sent after every move, so a reload loses nothing. */
export const trailRequestSchema = z.object({
  events: z.array(trailEventSchema).max(100),
  place: z.object({ nodeId: z.string().max(60), lessonId: z.string().max(60), stepId: z.string().max(20), done: z.boolean() }).nullable(),
});
export type TrailRequest = z.infer<typeof trailRequestSchema>;

/** How the companion looks: the student's choice. components/guide/Mascot.tsx draws them. */
export const MASCOT_SHAPES = ["drop", "arrow", "glance"] as const;
export const MASCOT_COLORS = ["purple", "pink", "slate", "sand"] as const;
export const mascotLookSchema = z.object({ shape: z.enum(MASCOT_SHAPES), color: z.enum(MASCOT_COLORS) });
export type MascotLook = z.infer<typeof mascotLookSchema>;
export const DEFAULT_LOOK: MascotLook = { shape: "drop", color: "purple" };

/** The student's own switches. One set for this computer, because there are no accounts. Body of PUT /api/prefs. */
export const prefsSchema = z.object({
  /** The companion teaches by itself. */
  teaching: z.boolean(),
  /** Formats that are never picked and never offered. "answer" can't be in here. */
  off: z.array(z.enum(FORMATS)).max(FORMATS.length).refine((off) => !off.includes("answer"), "Written answers stay on"),
  /** Missing until they choose one: then it's DEFAULT_LOOK. */
  look: mascotLookSchema.optional(),
  /**
   * How this student wants to be taught, in plain words: "more games", "go slowly", "just talk to me". It goes to the model
   * with every lesson and every answer, and it counts more than our own defaults. A persona is nothing but a text for this.
   */
  wishes: z.string().max(4000).optional(),
});
export type Prefs = z.infer<typeof prefsSchema> & {
  /**
   * How they like to learn: the pace, pictures or not, and the kinds of thing they like (lib/learning.ts, which also has the
   * schema PUT /api/prefs checks it with). Missing until they set it: then it's DEFAULT_LEARNING.
   */
  learning?: Learning;
};
export const DEFAULT_PREFS: Prefs = { teaching: true, off: [] };

/* ---------- slide frame (iframe) ---------- */

export interface FrameSelection extends Selection {
  kind: "region" | "text";
  bbox: BBox;
  /** More is in this spot than its words say: a picture, a drawing, or how things are arranged. */
  visual?: boolean;
}
/** A slide's document as it stands, with whatever its scripts and the student have done to it. */
export interface FrameSnapshot {
  html: string;
  /** The words inside the box that was asked about. */
  text: string;
}
/** A single tap on the slide, outside its own controls. What it means is up to the page: see docs/TEACHING.md. */
export interface FrameTap {
  /** What a question about this spot would be about. null on empty space. */
  selection: FrameSelection | null;
  /** The number of the thing under the tap. */
  n: number | null;
}
export interface FrameIssue {
  /** error: script/runtime failure. layout: text runs off the canvas or over other text. */
  kind: "error" | "layout";
  message: string;
}
export interface FrameReport {
  ok: boolean;
  issues: FrameIssue[];
  ms: number;
}
export interface SlideFrameProps {
  /** Changing the key or html reloads the frame. */
  html: string;
  /** upload: the teacher's slide, may load its own images and fonts. generated: no network at all. */
  source: "upload" | "generated";
  tokens: StyleTokens;
  title: string;
  /** false: no selection handling (thumbnails, hidden checks). Default true. */
  interactive?: boolean;
  /** Games move even when the computer asks for less movement. Read once, when the slide loads. */
  moving?: boolean;
  /** Drawn over the slide while the question popover is open. */
  highlight?: BBox | null;
  /** null when the student clicks empty space or clears the selection. */
  onSelect?: (sel: FrameSelection | null) => void;
  /** With this, single taps come here. onSelect then only gets selected text and dragged boxes. */
  onTap?: (tap: FrameTap) => void;
  /** A move in a quiz or a game on this slide. */
  onPlay?: (play: Play) => void;
  /** Once per load, within 1.5 s; a frame that stays silent reports ok: false. */
  onReport?: (report: FrameReport) => void;
  /** Keys pressed while focus is inside the iframe, except when typing in a slide's own control. */
  onKey?: (key: string) => void;
  className?: string;
}

/* ---------- voice ---------- */

/** What the browser hears back while the student talks: the whole sentence so far. maybe: it's probably over. done: it's over, and the next one starts from nothing. */
export type VoiceEvent = { type: "words"; text: string; stage: "hearing" | "maybe" | "done" };

/** What POST /api/voice/token gives the browser: where to listen at Deepgram, and the pass that lets it connect there once. */
export interface VoicePass {
  url: string;
  token: string;
  /** Seconds in which it can connect with it. The connection then stays open. */
  expiresIn: number;
}

/* ---------- JSON API ---------- */

export interface CourseDetail {
  course: Course;
  slides: Omit<Slide, "html" | "shapes" | "text" | "notes">[];
  /** true when at least one slide is ready, a pack exists and nothing is still ingesting */
  ready: boolean;
}
export interface RepairRequest {
  /** check: the client's hidden render found issues. retry: the student pressed Retry. */
  reason: "check" | "retry";
  issues: FrameIssue[];
}
export interface ApiError {
  error: string;
}

/* ---------- how long things take ---------- */

/** One question, in ms from the moment the server got it. */
export interface EventTimings {
  /** Making the picture of the slide, when there was one to wait for. */
  pictureMs: number | null;
  pictured: boolean;
  /** The whole plan is in. Close to 0 when a button decided it. */
  routerMs: number;
  statusMs: number | null;
  firstActionMs: number | null;
  firstAnswerMs: number | null;
  /** The first word of an answer, or the first finished slide. */
  firstVisibleMs: number | null;
  slideReadyMs: number[];
  endToEndMs: number;
  parallelism: number;
  repairs: number;
  fallbacks: number;
  planSource: "model" | "retry" | "preset" | "direct";
}

/* ---------- model calls ---------- */

export type CallRole = "router" | "answer" | "slide_builder" | "repair" | "digest" | "course_summary" | "warmup"
  /** Writes a slide's lesson, or changes the steps still to come. */
  | "lesson" | "lesson_change"
  /** Answers whatever the student asks, in steps. */
  | "live"
  /** Course maps: reads what the student asked for and plans the units (lib/roadmap). */
  | "map_plan"
  /** Reads a page of a document from its picture (lib/passages/look.ts). */
  | "read_page"
  /** Course maps: one slide of a unit's deck. */
  | "map_slide"
  /** One turn on a board: what he says and writes there (docs/design/board.md). */
  | "board";
export interface CallRecord {
  id: string;
  createdAt: number;
  eventId: string | null;
  role: CallRole;
  nodeKey: string | null;
  servedModel: string;
  affinityKey: string;
  packVersion: number | null;
  promptTokens: number | null;
  cachedPromptTokens: number | null;
  /** Of the tokens that didn't come out of the cache, those that were put in it, for an hour and for five minutes: they cost more than plain ones.
   *  null: not known (another company's model, or before Dec 25, 2026). */
  savedHourTokens: number | null;
  savedMinutesTokens: number | null;
  completionTokens: number | null;
  clientTtftMs: number | null;
  serverTtftS: number | null;
  totalMs: number;
  serverProcessingS: number | null;
  outputTps: number | null;
  reasoningEffort: string;
  retries: number;
  status: "ok" | "error" | "timeout" | "truncated";
  error: string | null;
}
