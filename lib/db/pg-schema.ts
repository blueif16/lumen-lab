/**
 * The same tables as schema.ts, for Postgres (Supabase project `vas`, schema `lumen`; docs: the Vercel + Supabase plan, step 1).
 * Not used by the app yet. Rules that keep what the app reads and writes the same as with SQLite:
 * - Timestamps (ms since 1970, past what a 32-bit integer holds) are bigint read as a JS number; other integers stay integer.
 * - SQLite's boolean integers are boolean; REAL is double precision.
 * - JSON is `json`, not `jsonb`: the text is kept as written, so key order (and every prompt built from it) is unchanged.
 * - `seq` stands in for SQLite's rowid on the tables whose queries order by it. It is filled in rowid order when the data is
 *   copied over and counts on from there.
 * - An integer primary key that SQLite numbered by itself is an identity column here.
 * Keep it in step with schema.ts, then `pnpm db:generate` writes the migration under drizzle/.
 */
import {
  bigint, boolean, doublePrecision, index, integer, json, pgSchema, primaryKey, text, uniqueIndex,
} from "drizzle-orm/pg-core";
import type { Avatar } from "../account/types";
import type { Learning } from "../learning";
import type {
  AskEvent, CallRole, Digest, Format, Lesson, LessonStep, MascotLook, PackJson, Plan, Preset, Selection, Shape, SlideStatus, SourceKind, TemplateName,
  EventTimings, TrailEvent,
} from "../types";
import type { Article, MapBrief, MapPhase, Progress, Section, UnitPhase } from "../roadmap/records";
import type { BoardLayout, JobProgress, JobState, Place, Rect, Thing, WidgetKind, WidgetSpec } from "../board/types";

export const lumen = pgSchema("lumen");

/** Milliseconds since 1970, as a JS number. */
const ms = (name: string) => bigint(name, { mode: "number" });
/** In place of SQLite's rowid, for ordering. */
const seq = () => integer("seq").generatedByDefaultAsIdentity();

export const courses = lumen.table("courses", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  latestPackVersion: integer("latest_pack_version").notNull().default(0),
  createdAt: ms("created_at").notNull(),
  catalog: text("catalog"),
  ownerId: text("owner_id"),
});

export const slides = lumen.table("slides", {
  id: text("id").primaryKey(),
  courseId: text("course_id").notNull(),
  order: integer("ord").notNull(),
  sourceKind: text("source_kind").$type<SourceKind>().notNull(),
  srcPath: text("src_path").notNull(),
  status: text("status").$type<SlideStatus>().notNull().default("pending"),
  error: text("error"),
  title: text("title").notNull().default(""),
  html: text("html").notNull().default(""),
  shapes: json("shapes").$type<Shape[]>().notNull().default([]),
  text: text("text").notNull().default(""),
  notes: text("notes").notNull().default(""),
  digest: json("digest").$type<Digest | null>(),
});

export const packs = lumen.table(
  "packs",
  {
    courseId: text("course_id").notNull(),
    version: integer("version").notNull(),
    json: json("json").$type<PackJson>().notNull(),
    markdown: text("markdown").notNull(),
    tokenEstimate: integer("token_estimate").notNull(),
  },
  (t) => [primaryKey({ columns: [t.courseId, t.version] })],
);

export const sessions = lumen.table("sessions", {
  id: text("id").primaryKey(),
  seq: seq(),
  courseId: text("course_id").notNull(),
  packVersion: integer("pack_version").notNull(),
  p2: text("p2").notNull().default(""),
  cacheKey: integer("cache_key").notNull().default(0),
  createdAt: ms("created_at").notNull(),
  ownerId: text("owner_id"),
});

export const nodes = lumen.table("nodes", {
  id: text("id").primaryKey(),
  sessionId: text("session_id").notNull(),
  parentId: text("parent_id"),
  kind: text("kind").$type<"trunk" | "branch">().notNull(),
  slideId: text("slide_id"),
  label: text("label").notNull(),
  order: integer("ord").notNull(),
  title: text("title").notNull(),
  status: text("status").$type<"pending" | "ready" | "failed">().notNull(),
  html: text("html").notNull().default(""),
  summary: text("summary").notNull().default(""),
  eventId: text("event_id"),
  template: text("template").$type<TemplateName | null>(),
  brief: text("brief").notNull().default(""),
  repairs: integer("repairs").notNull().default(0),
  fallback: boolean("fallback").notNull().default(false),
  shownMs: integer("shown_ms"),
  error: text("error"),
});

export const answers = lumen.table("answers", {
  id: text("id").primaryKey(),
  sessionId: text("session_id").notNull(),
  nodeId: text("node_id").notNull(),
  eventId: text("event_id").notNull(),
  source: text("source").$type<AskEvent["source"]>().notNull(),
  preset: text("preset").$type<Preset | null>(),
  question: text("question"),
  selection: json("selection").$type<Selection>().notNull(),
  text: text("text").notNull().default(""),
  status: text("status").$type<"streaming" | "ready" | "failed">().notNull(),
  createdAt: ms("created_at").notNull(),
  promotedNodeId: text("promoted_node_id"),
});

export const events = lumen.table("events", {
  id: text("id").primaryKey(),
  seq: seq(),
  sessionId: text("session_id").notNull(),
  nodeId: text("node_id").notNull(),
  ask: json("ask").$type<AskEvent>().notNull(),
  plan: json("plan").$type<Plan | null>(),
  timings: json("timings").$type<EventTimings | null>(),
  createdAt: ms("created_at").notNull(),
});

export const lessons = lumen.table(
  "lessons",
  {
    id: text("id").notNull(),
    version: integer("version").notNull(),
    seq: seq(),
    sessionId: text("session_id").notNull(),
    nodeId: text("node_id").notNull(),
    status: text("status").$type<"writing" | "ready" | "failed">().notNull(),
    steps: json("steps").$type<LessonStep[]>().notNull().default([]),
    eventId: text("event_id"),
    aside: json("aside").$type<Lesson["aside"]>(),
    createdAt: ms("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.id, t.version] })],
);

export const places = lumen.table(
  "places",
  {
    sessionId: text("session_id").notNull(),
    nodeId: text("node_id").notNull(),
    lessonId: text("lesson_id").notNull(),
    stepId: text("step_id").notNull(),
    done: boolean("done").notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.nodeId] })],
);

export const trail = lumen.table("trail", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  sessionId: text("session_id").notNull(),
  nodeId: text("node_id").notNull(),
  event: json("event").$type<TrailEvent>().notNull(),
});

export const prefs = lumen.table(
  "prefs",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    teaching: boolean("teaching").notNull().default(true),
    off: json("off").$type<Format[]>().notNull().default([]),
    look: json("look").$type<MascotLook>(),
    wishes: text("wishes"),
    learning: json("learning").$type<Learning>(),
    ownerId: text("owner_id"),
  },
  (t) => [uniqueIndex("prefs_owner").on(t.ownerId)],
);

/* ---------- people ---------- */

export const users = lumen.table(
  "users",
  {
    id: text("id").primaryKey(),
    name: text("name"),
    email: text("email"),
    passwordHash: text("password_hash"),
    avatar: json("avatar").$type<Avatar>().notNull(),
    guest: boolean("guest").notNull().default(true),
    createdAt: ms("created_at").notNull(),
    googleSub: text("google_sub"),
  },
  (t) => [uniqueIndex("users_email").on(t.email), uniqueIndex("users_google_sub").on(t.googleSub)],
);

export const logins = lumen.table(
  "logins",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id").notNull(),
    createdAt: ms("created_at").notNull(),
    seenAt: ms("seen_at").notNull(),
  },
  (t) => [index("logins_user").on(t.userId)],
);

export const shelf = lumen.table(
  "shelf",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    userId: text("user_id"),
    courseId: text("course_id").notNull(),
    addedAt: ms("added_at").notNull(),
  },
  (t) => [index("shelf_user").on(t.userId)],
);

export const calls = lumen.table("calls", {
  id: text("id").primaryKey(),
  createdAt: ms("created_at").notNull(),
  eventId: text("event_id"),
  role: text("role").$type<CallRole>().notNull(),
  nodeKey: text("node_key"),
  servedModel: text("served_model").notNull(),
  affinityKey: text("affinity_key").notNull(),
  packVersion: integer("pack_version"),
  promptTokens: integer("prompt_tokens"),
  cachedPromptTokens: integer("cached_prompt_tokens"),
  completionTokens: integer("completion_tokens"),
  clientTtftMs: doublePrecision("client_ttft_ms"),
  serverTtftS: doublePrecision("server_ttft_s"),
  totalMs: doublePrecision("total_ms").notNull(),
  serverProcessingS: doublePrecision("server_processing_s"),
  outputTps: doublePrecision("output_tps"),
  reasoningEffort: text("reasoning_effort").notNull(),
  retries: integer("retries").notNull(),
  status: text("status").$type<"ok" | "error" | "timeout" | "truncated">().notNull(),
  error: text("error"),
});

/* ---------- course maps ---------- */

export const maps = lumen.table("maps", {
  courseId: text("course_id").primaryKey(),
  topic: text("topic").notNull(),
  owner: text("owner").notNull(),
  status: text("status").$type<MapPhase>().notNull(),
  brief: json("brief").$type<MapBrief | null>(),
  material: json("material").$type<Article[] | null>(),
  progress: json("progress").$type<Progress | null>(),
  error: text("error"),
  resumed: integer("resumed").notNull().default(0),
  catalog: text("catalog"),
  createdAt: ms("created_at").notNull(),
});

export const mapUnits = lumen.table(
  "map_units",
  {
    courseId: text("course_id").notNull(),
    n: integer("n").notNull(),
    title: text("title").notNull(),
    about: text("about").notNull(),
    sections: json("sections").$type<Section[]>().notNull(),
    phase: text("phase").$type<UnitPhase>().notNull().default("planned"),
    startedAt: ms("started_at"),
    fromOrder: integer("from_order"),
    slideIds: json("slide_ids").$type<string[]>().notNull().default([]),
    progress: json("progress").$type<Progress | null>(),
    error: text("error"),
    resumed: integer("resumed").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.courseId, t.n] })],
);

/* ---------- boards ---------- */

export const boards = lumen.table(
  "boards",
  {
    id: text("id").primaryKey(),
    seq: seq(),
    sessionId: text("session_id").notNull(),
    nodeId: text("node_id"),
    title: text("title").notNull(),
    layout: text("layout").$type<BoardLayout>().notNull().default("full"),
    turns: integer("turns").notNull().default(0),
    log: text("log").notNull().default(""),
    createdAt: ms("created_at").notNull(),
    updatedAt: ms("updated_at").notNull(),
  },
  (t) => [index("boards_session").on(t.sessionId, t.nodeId)],
);

export const boardThings = lumen.table(
  "board_things",
  {
    boardId: text("board_id").notNull(),
    id: text("id").notNull(),
    seq: seq(),
    item: json("item").$type<Thing>().notNull(),
    rect: json("rect").$type<Rect | null>(),
    status: text("status").$type<"building" | "ready" | "failed">().notNull(),
    error: text("error"),
    turn: integer("turn").notNull(),
    removed: integer("removed").notNull().default(0),
    updatedAt: ms("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.boardId, t.id] })],
);

export const boardSaid = lumen.table(
  "board_said",
  {
    boardId: text("board_id").notNull(),
    sayId: text("say_id").notNull(),
    seq: seq(),
    turn: integer("turn").notNull(),
    text: text("text").notNull(),
    at: text("at"),
    heard: integer("heard"),
  },
  (t) => [primaryKey({ columns: [t.boardId, t.sayId] })],
);

export const library = lumen.table(
  "library",
  {
    id: text("id").primaryKey(),
    seq: seq(),
    ownerId: text("owner_id").notNull(),
    kind: text("kind").$type<"widget">().notNull(),
    title: text("title").notNull(),
    widget: json("widget").$type<WidgetSpec>().notNull(),
    boardId: text("board_id"),
    thingId: text("thing_id"),
    createdAt: ms("created_at").notNull(),
  },
  (t) => [index("library_owner").on(t.ownerId)],
);

export const boardJobs = lumen.table(
  "board_jobs",
  {
    boardId: text("board_id").notNull(),
    id: text("id").notNull(),
    kind: text("kind").$type<WidgetKind>().notNull(),
    title: text("title").notNull(),
    brief: text("brief").notNull(),
    place: json("place").$type<Place>().notNull(),
    turn: integer("turn").notNull(),
    state: text("state").$type<JobState>().notNull(),
    stage: text("stage").$type<JobProgress["stage"]>(),
    attempts: integer("attempts").notNull().default(0),
    calls: integer("calls").notNull().default(0),
    repairs: integer("repairs").notNull().default(0),
    written: text("written"),
    thread: json("thread").$type<{ role: "user" | "assistant"; content: string }[]>().notNull().default([]),
    packVersion: integer("pack_version"),
    pathLength: integer("path_length"),
    logLength: integer("log_length"),
    systemHash: text("system_hash"),
    error: text("error"),
    runner: text("runner"),
    queuedAt: ms("queued_at"),
    createdAt: ms("created_at").notNull(),
    updatedAt: ms("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.boardId, t.id] }), index("board_jobs_state").on(t.boardId, t.state)],
);

export const images = lumen.table(
  "images",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").notNull(),
    boardId: text("board_id"),
    source: text("source").$type<"generated" | "web">().notNull(),
    request: text("request").notNull(),
    aspect: text("aspect"),
    key: text("key").notNull(),
    status: text("status").$type<"making" | "ready" | "failed">().notNull(),
    error: text("error"),
    model: text("model").notNull(),
    requestId: text("request_id"),
    file: text("file"),
    bytes: integer("bytes"),
    width: integer("width"),
    height: integer("height"),
    credit: json("credit").$type<unknown>(),
    candidates: json("candidates").$type<unknown[] | null>(),
    ms: integer("ms"),
    createdAt: ms("created_at").notNull(),
  },
  (t) => [index("images_session").on(t.sessionId, t.key), index("images_board").on(t.boardId)],
);
