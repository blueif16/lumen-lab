import { integer, primaryKey, real, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type {
  AskEvent, CallRole, Digest, Format, Lesson, LessonStep, MascotLook, PackJson, Plan, Preset, Selection, Shape, SlideStatus, SourceKind, TemplateName,
  EventTimings, TrailEvent,
} from "../types";
import type { Article, MapBrief, MapPhase, Progress, Section, UnitPhase } from "../roadmap/records";

export const courses = sqliteTable("courses", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  latestPackVersion: integer("latest_pack_version").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  /** The slug in lib/catalog.ts when the course was added from there. */
  catalog: text("catalog"),
  /** Who it belongs to (lib/account). Set for courses made from a course map; null for the others until accounts. */
  owner: text("owner"),
});

export const slides = sqliteTable("slides", {
  id: text("id").primaryKey(),
  courseId: text("course_id").notNull(),
  order: integer("ord").notNull(),
  sourceKind: text("source_kind").$type<SourceKind>().notNull(),
  srcPath: text("src_path").notNull(),
  status: text("status").$type<SlideStatus>().notNull().default("pending"),
  error: text("error"),
  title: text("title").notNull().default(""),
  html: text("html").notNull().default(""),
  shapes: text("shapes", { mode: "json" }).$type<Shape[]>().notNull().default([]),
  text: text("text").notNull().default(""),
  notes: text("notes").notNull().default(""),
  digest: text("digest", { mode: "json" }).$type<Digest | null>(),
});

export const packs = sqliteTable(
  "packs",
  {
    courseId: text("course_id").notNull(),
    version: integer("version").notNull(),
    json: text("json", { mode: "json" }).$type<PackJson>().notNull(),
    markdown: text("markdown").notNull(),
    tokenEstimate: integer("token_estimate").notNull(),
  },
  (t) => [primaryKey({ columns: [t.courseId, t.version] })],
);

export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  courseId: text("course_id").notNull(),
  packVersion: integer("pack_version").notNull(),
  /** Append-only. Never edit what is already here: it is part of the cached prompt prefix. */
  p2: text("p2").notNull().default(""),
  /** Which of its cache keys this session uses: the one that answered fastest. See warmUp in lib/sessions.ts. */
  cacheKey: integer("cache_key").notNull().default(0),
  createdAt: integer("created_at").notNull(),
});

export const nodes = sqliteTable("nodes", {
  id: text("id").primaryKey(),
  sessionId: text("session_id").notNull(),
  parentId: text("parent_id"),
  kind: text("kind").$type<"trunk" | "branch">().notNull(),
  slideId: text("slide_id"),
  label: text("label").notNull(),
  order: integer("ord").notNull(),
  title: text("title").notNull(),
  status: text("status").$type<"pending" | "ready" | "failed">().notNull(),
  /** Empty for trunk nodes: their html lives on the slide. */
  html: text("html").notNull().default(""),
  summary: text("summary").notNull().default(""),
  eventId: text("event_id"),
  template: text("template").$type<TemplateName | null>(),
  brief: text("brief").notNull().default(""),
  repairs: integer("repairs").notNull().default(0),
  fallback: integer("fallback", { mode: "boolean" }).notNull().default(false),
  /** From pressing Ask until this slide had passed its check in the browser and could be opened. The browser reports it. */
  shownMs: integer("shown_ms"),
  error: text("error"),
});

export const answers = sqliteTable("answers", {
  id: text("id").primaryKey(),
  sessionId: text("session_id").notNull(),
  nodeId: text("node_id").notNull(),
  eventId: text("event_id").notNull(),
  source: text("source").$type<AskEvent["source"]>().notNull(),
  preset: text("preset").$type<Preset | null>(),
  question: text("question"),
  selection: text("selection", { mode: "json" }).$type<Selection>().notNull(),
  text: text("text").notNull().default(""),
  status: text("status").$type<"streaming" | "ready" | "failed">().notNull(),
  createdAt: integer("created_at").notNull(),
  promotedNodeId: text("promoted_node_id"),
});

export const events = sqliteTable("events", {
  id: text("id").primaryKey(),
  sessionId: text("session_id").notNull(),
  nodeId: text("node_id").notNull(),
  ask: text("ask", { mode: "json" }).$type<AskEvent>().notNull(),
  plan: text("plan", { mode: "json" }).$type<Plan | null>(),
  timings: text("timings", { mode: "json" }).$type<EventTimings | null>(),
  createdAt: integer("created_at").notNull(),
});

/** One row per version, so an older script can still be read next to what the student did with it. */
export const lessons = sqliteTable(
  "lessons",
  {
    id: text("id").notNull(),
    version: integer("version").notNull(),
    sessionId: text("session_id").notNull(),
    nodeId: text("node_id").notNull(),
    status: text("status").$type<"writing" | "ready" | "failed">().notNull(),
    steps: text("steps", { mode: "json" }).$type<LessonStep[]>().notNull().default([]),
    /** The question that changed it. */
    eventId: text("event_id"),
    /** Only for an aside. */
    aside: text("aside", { mode: "json" }).$type<Lesson["aside"]>(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.id, t.version] })],
);

export const places = sqliteTable(
  "places",
  {
    sessionId: text("session_id").notNull(),
    nodeId: text("node_id").notNull(),
    lessonId: text("lesson_id").notNull(),
    stepId: text("step_id").notNull(),
    done: integer("done", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.nodeId] })],
);

/** The trajectory. Append-only. */
export const trail = sqliteTable("trail", {
  id: integer("id").primaryKey(),
  sessionId: text("session_id").notNull(),
  nodeId: text("node_id").notNull(),
  event: text("event", { mode: "json" }).$type<TrailEvent>().notNull(),
});

/** One row, with id 1. */
export const prefs = sqliteTable("prefs", {
  id: integer("id").primaryKey(),
  teaching: integer("teaching", { mode: "boolean" }).notNull().default(true),
  off: text("off", { mode: "json" }).$type<Format[]>().notNull().default([]),
  look: text("look", { mode: "json" }).$type<MascotLook>(),
  wishes: text("wishes"),
});

export const calls = sqliteTable("calls", {
  id: text("id").primaryKey(),
  createdAt: integer("created_at").notNull(),
  eventId: text("event_id"),
  role: text("role").$type<CallRole>().notNull(),
  nodeKey: text("node_key"),
  servedModel: text("served_model").notNull(),
  affinityKey: text("affinity_key").notNull(),
  packVersion: integer("pack_version"),
  promptTokens: integer("prompt_tokens"),
  cachedPromptTokens: integer("cached_prompt_tokens"),
  completionTokens: integer("completion_tokens"),
  clientTtftMs: real("client_ttft_ms"),
  serverTtftS: real("server_ttft_s"),
  totalMs: real("total_ms").notNull(),
  serverProcessingS: real("server_processing_s"),
  outputTps: real("output_tps"),
  reasoningEffort: text("reasoning_effort").notNull(),
  retries: integer("retries").notNull(),
  status: text("status").$type<"ok" | "error" | "timeout" | "truncated">().notNull(),
  error: text("error"),
});

/** A course made from a topic (lib/roadmap). One row per course; the course itself is in `courses`. */
export const maps = sqliteTable("maps", {
  courseId: text("course_id").primaryKey(),
  /** What the student typed, as they typed it. */
  topic: text("topic").notNull(),
  /** Who started it, for the daily limit: see whoIsAsking in lib/roadmap/visitor.ts. */
  owner: text("owner").notNull(),
  status: text("status").$type<MapPhase>().notNull(),
  /** Filled in step by step while planning, so a restart goes on from the last step done. */
  brief: text("brief", { mode: "json" }).$type<MapBrief | null>(),
  material: text("material", { mode: "json" }).$type<Article[] | null>(),
  progress: text("progress", { mode: "json" }).$type<Progress | null>(),
  error: text("error"),
  /** How often planning was picked up again after a restart. */
  resumed: integer("resumed").notNull().default(0),
  /** The catalog entry it was made for, if any. */
  catalog: text("catalog"),
  createdAt: integer("created_at").notNull(),
});

export const mapUnits = sqliteTable(
  "map_units",
  {
    courseId: text("course_id").notNull(),
    n: integer("n").notNull(),
    title: text("title").notNull(),
    about: text("about").notNull(),
    sections: text("sections", { mode: "json" }).$type<Section[]>().notNull(),
    phase: text("phase").$type<UnitPhase>().notNull().default("planned"),
    /** When making it was started: the next unit opens a day later. */
    startedAt: integer("started_at"),
    /** The course's slide order its slides start at, set before they are handed to the import. */
    fromOrder: integer("from_order"),
    slideIds: text("slide_ids", { mode: "json" }).$type<string[]>().notNull().default([]),
    progress: text("progress", { mode: "json" }).$type<Progress | null>(),
    error: text("error"),
    resumed: integer("resumed").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.courseId, t.n] })],
);
