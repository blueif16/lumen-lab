// The shared contract. Every module imports its shapes from here.
// Change this file only by agreement: ingestion, orchestrator, deck and frame all depend on it.
import { z } from "zod";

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

/* ---------- asking ---------- */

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
    source: z.enum(["popover", "chat"]),
  })
  .refine((e) => e.preset || e.question, "Pick a preset or type a question");
export type AskEvent = z.infer<typeof askEventSchema>;

/* ---------- router plan ---------- */

export const TEMPLATES = [
  "concept_bullets", "concept_diagram", "worked_example", "comparison", "check_question",
] as const;
export type TemplateName = (typeof TEMPLATES)[number];

export const plannedSlideSchema = z.object({
  key: z.string(),
  title: z.string(),
  template: z.enum(TEMPLATES),
  brief: z.string(),
  dependsOn: z.string().nullable(),
});
export type PlannedSlide = z.infer<typeof plannedSlideSchema>;

export const planSchema = z.object({
  statusLine: z.string(),
  actions: z.array(
    z.discriminatedUnion("type", [
      z.object({ type: z.literal("answer"), brief: z.string(), maxWords: z.number() }),
      z.object({ type: z.literal("slides"), slides: z.array(plannedSlideSchema).min(1) }),
    ]),
  ).min(1),
});
export type Plan = z.infer<typeof planSchema>;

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
  dependsOnSummary?: string;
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
  nodes: TreeNode[];
  /** Oldest first. */
  asks: SavedAsk[];
}

/* ---------- SSE: POST /api/sessions/:id/ask ---------- */
// Wire format: `event: <type>\ndata: <json of the whole object>\n\n`
// Order: accepted → status → (answer.* and slide.* interleaved as the plan streams in) → plan → … → done.
// Actions start as soon as each one is parsed, so answer.started or slide.started can arrive BEFORE plan.

export type AskStreamEvent =
  | { type: "accepted"; eventId: string }
  | { type: "status"; statusLine: string }
  | { type: "plan"; plan: Plan }
  | { type: "answer.started"; answer: Answer }
  | { type: "answer.delta"; answerId: string; text: string }
  | { type: "answer.done"; answer: Answer }
  | { type: "slide.started"; node: TreeNode } // pending placeholder; title and label are known
  | { type: "slide.ready"; node: TreeNode }
  | { type: "slide.failed"; node: TreeNode }
  | { type: "error"; message: string }
  | { type: "done"; eventId: string };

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
  /** Drawn over the slide while the question popover is open. */
  highlight?: BBox | null;
  /** null when the student clicks empty space or clears the selection. */
  onSelect?: (sel: FrameSelection | null) => void;
  /** Once per load, within 1.5 s; a frame that stays silent reports ok: false. */
  onReport?: (report: FrameReport) => void;
  /** Keys pressed while focus is inside the iframe, except when typing in a slide's own control. */
  onKey?: (key: string) => void;
  className?: string;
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

export type CallRole = "router" | "answer" | "slide_builder" | "repair" | "digest" | "course_summary" | "warmup";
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
