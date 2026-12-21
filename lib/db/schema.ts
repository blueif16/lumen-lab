import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { Avatar } from "../account/types";
import type { Learning } from "../learning";
import type {
  AskEvent, CallRole, Digest, Format, Lesson, LessonStep, MascotLook, PackJson, Plan, Preset, Selection, Shape, SlideStatus, SourceKind, TemplateName,
  EventTimings, TrailEvent,
} from "../types";
import type { Article, MapBrief, MapPhase, Progress, Section, UnitPhase } from "../roadmap/records";
import type { BoardLayout, JobProgress, JobState, Place, Rect, Thing, WidgetKind, WidgetSpec } from "../board/types";

export const courses = sqliteTable("courses", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  latestPackVersion: integer("latest_pack_version").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  /** The slug in lib/catalog.ts when the course was added from there. */
  catalog: text("catalog"),
  /**
   * Whose course it is (users.id). null for a catalog course, which is one course for everyone (the shelf says whose
   * collection it is in), and for the install's own courses from before accounts, which the first account takes.
   */
  ownerId: text("owner_id"),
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
  /** Whose study session it is (users.id). null: the install's own, from before accounts, which the first account takes. */
  ownerId: text("owner_id"),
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

/** One row for each person who changed something (lib/prefs.ts). */
export const prefs = sqliteTable(
  "prefs",
  {
    id: integer("id").primaryKey(),
    teaching: integer("teaching", { mode: "boolean" }).notNull().default(true),
    off: text("off", { mode: "json" }).$type<Format[]>().notNull().default([]),
    look: text("look", { mode: "json" }).$type<MascotLook>(),
    wishes: text("wishes"),
    /** How they like to learn (lib/learning.ts). null until they set it. */
    learning: text("learning", { mode: "json" }).$type<Learning>(),
    /** Whose settings (users.id). null: the install's own, from before accounts (id 1), which the first account takes. */
    ownerId: text("owner_id"),
  },
  (t) => [uniqueIndex("prefs_owner").on(t.ownerId)],
);

/* ---------- people (lib/account, docs/design/accounts.md) ---------- */

/** Everyone who uses LearnEase: a guest is made on the first visit, and signing up turns that guest into an account. */
export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    name: text("name"),
    /** Trimmed and lower case. null for a guest. */
    email: text("email"),
    /** scrypt with its own salt and settings (lib/account/password.ts). null for a guest. */
    passwordHash: text("password_hash"),
    avatar: text("avatar", { mode: "json" }).$type<Avatar>().notNull(),
    guest: integer("guest", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at").notNull(),
    /** Google's id for them (the ID token's `sub`) once they have signed in with Google (lib/account/google.ts). */
    googleSub: text("google_sub"),
  },
  (t) => [uniqueIndex("users_email").on(t.email), uniqueIndex("users_google_sub").on(t.googleSub)],
);

/** Who is signed in where: one row per browser. Its cookie holds a random token, and only the token's SHA-256 is kept here. */
export const logins = sqliteTable(
  "logins",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id").notNull(),
    createdAt: integer("created_at").notNull(),
    /** Moved on at most once a day. An account's sign-in ends when it hasn't been used for a while (lib/account/people.ts). */
    seenAt: integer("seen_at").notNull(),
  },
  (t) => [index("logins_user").on(t.userId)],
);

/**
 * The catalog courses in each person's collection. A catalog course is one course for everyone, and each person's sessions
 * in it are their own. A row without a person is the install's own collection from before accounts (lib/db/index.ts fills
 * it in once), which the first account takes.
 */
export const shelf = sqliteTable(
  "shelf",
  {
    id: integer("id").primaryKey(),
    userId: text("user_id"),
    courseId: text("course_id").notNull(),
    addedAt: integer("added_at").notNull(),
  },
  (t) => [index("shelf_user").on(t.userId)],
);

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

/* ---------- boards: see docs/design/board.md ---------- */

export const boards = sqliteTable(
  "boards",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").notNull(),
    /** The slide it was opened from. null: it started empty. */
    nodeId: text("node_id"),
    title: text("title").notNull(),
    layout: text("layout").$type<BoardLayout>().notNull().default("full"),
    turns: integer("turns").notNull().default(0),
    /** What happened on it, for his prompt. It only ever grows at the end, so the cache keeps working. */
    log: text("log").notNull().default(""),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [index("boards_session").on(t.sessionId, t.nodeId)],
);

/** The things on a board as they are now, and every line he said on it. */
export const boardThings = sqliteTable(
  "board_things",
  {
    boardId: text("board_id").notNull(),
    id: text("id").notNull(),
    item: text("item", { mode: "json" }).$type<Thing>().notNull(),
    rect: text("rect", { mode: "json" }).$type<Rect | null>(),
    status: text("status").$type<"building" | "ready" | "failed">().notNull(),
    error: text("error"),
    turn: integer("turn").notNull(),
    removed: integer("removed").notNull().default(0),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.boardId, t.id] })],
);

export const boardSaid = sqliteTable(
  "board_said",
  {
    boardId: text("board_id").notNull(),
    /** "t3.2": the second line of turn 3. */
    sayId: text("say_id").notNull(),
    turn: integer("turn").notNull(),
    text: text("text").notNull(),
    at: text("at"),
    /** Words they heard; -1: all of it; null: not known yet. */
    heard: integer("heard"),
  },
  (t) => [primaryKey({ columns: [t.boardId, t.sayId] })],
);

/** What a person saved for later: for now, widgets. */
export const library = sqliteTable(
  "library",
  {
    id: text("id").primaryKey(),
    /** The person, as lib/account names them. */
    ownerId: text("owner_id").notNull(),
    kind: text("kind").$type<"widget">().notNull(),
    title: text("title").notNull(),
    widget: text("widget", { mode: "json" }).$type<WidgetSpec>().notNull(),
    /** Where it came from. */
    boardId: text("board_id"),
    thingId: text("thing_id"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("library_owner").on(t.ownerId)],
);

/**
<<<<<<< HEAD
 * Step 2: the job threads that write his widgets (lib/agents/board-job.ts). One row per widget a job writes, by his id for
 * it, which is also the thing's id on the board. A job's system prompt is the board turn's as it was when the job started;
 * the lengths below rebuild it byte for byte, so a repair or a change goes on from the cached prefix.
 */
export const boardJobs = sqliteTable(
  "board_jobs",
  {
    boardId: text("board_id").notNull(),
    id: text("id").notNull(),
    kind: text("kind").$type<WidgetKind>().notNull(),
    title: text("title").notNull(),
    /** The brief of his latest job item. */
    brief: text("brief").notNull(),
    place: text("place", { mode: "json" }).$type<Place>().notNull(),
    /** The turn of his latest job item. */
    turn: integer("turn").notNull(),
    state: text("state").$type<JobState>().notNull(),
    stage: text("stage").$type<JobProgress["stage"]>(),
    /** Calls in the run going on now or last: 2 is its one retry. */
    attempts: integer("attempts").notNull().default(0),
    /** Calls in all. */
    calls: integer("calls").notNull().default(0),
    /** Rewrites of the widget it has now after the frame reported it failed: at most one. */
    repairs: integer("repairs").notNull().default(0),
    /** The brief the widget it has now was written from. null: none yet. */
    written: text("written"),
    /** The messages after the system prompt, oldest first. */
    thread: text("thread", { mode: "json" }).$type<{ role: "user" | "assistant"; content: string }[]>().notNull().default([]),
    /** What its system prompt was built from when it started: the pack, how long the session path and the log were, and its hash. */
    packVersion: integer("pack_version"),
    pathLength: integer("path_length"),
    logLength: integer("log_length"),
    systemHash: text("system_hash"),
    error: text("error"),
    /** The request working on it now, and when it started waiting for a place among the board's jobs. */
    runner: text("runner"),
    queuedAt: integer("queued_at"),
    createdAt: integer("created_at").notNull(),
    /** Also the runner's heartbeat: a run that hasn't touched it for a while is gone. */
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.boardId, t.id] }), index("board_jobs_state").on(t.boardId, t.state)],
);

/**
 * Pictures on boards (lib/images, docs/design/widgets.md "Images"): made by our image service or found on Wikimedia Commons.
=======
 * Pictures on boards (lib/images, docs/design/widgets.md "Images"): made by our image service (web pictures, from Dec 20, are only their address and have no row).
>>>>>>> board-webimg
 * The bytes are under DATA_DIR/images/<id>.webp. Whose a picture is follows its study session, as for boards.
 */
export const images = sqliteTable(
  "images",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").notNull(),
    boardId: text("board_id"),
    source: text("source").$type<"generated" | "web">().notNull(),
    /** The prompt, or the search. */
    request: text("request").notNull(),
    /** Generated only: the shape asked for, "16:9". */
    aspect: text("aspect"),
    /** A hash of source, request and aspect: the same picture asked for again in the session is this one. */
    key: text("key").notNull(),
    status: text("status").$type<"making" | "ready" | "failed">().notNull(),
    error: text("error"),
    /** gpt-image-2.6 ("commons" for web pictures before Dec 20). */
    model: text("model").notNull(),
    /** The image service's task, to pick it up again after a restart. */
    requestId: text("request_id"),
    /** Relative to DATA_DIR. */
    file: text("file"),
    bytes: integer("bytes"),
    width: integer("width"),
    height: integer("height"),
    credit: text("credit", { mode: "json" }).$type<unknown>(), // web pictures before Dec 20; none now
    /** Web only: what the search returned and why each was kept or dropped. */
    candidates: text("candidates", { mode: "json" }).$type<unknown[] | null>(),
    /** How long it took to make or find, ms. */
    ms: integer("ms"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("images_session").on(t.sessionId, t.key), index("images_board").on(t.boardId)],
);
