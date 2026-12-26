/**
 * Lumen Lab's tables, in Postgres schema `lumen` (production: the Supabase project `vas`; local dev: the lumen-db container;
 * tests: PGlite). Change a table here, then `pnpm db:generate` writes the migration under drizzle/, which dev and tests apply
 * on start and production as a deploy step (lib/db/index.ts).
 * - Timestamps (ms since 1970, past what a 32-bit integer holds) are bigint read as a JS number; other integers stay integer.
 * - JSON is `json`, not `jsonb`: the text is kept as written, so key order (and every prompt built from it) is unchanged.
 *   `json` has no `=`: compare its text (`col::text`).
 * - `seq` orders rows by when they were made (it stood in for SQLite's rowid when the data came over, and counts on from there).
 * - An integer primary key numbered by the database is an identity column.
 */
import {
  bigint, boolean, customType, doublePrecision, index, integer, json, pgSchema, primaryKey, text, unique, uniqueIndex,
} from "drizzle-orm/pg-core";
import type { Avatar } from "../account/types";
import type { Learning } from "../learning";
import type { Asking } from "../recall/types";
import type { PassageKind } from "../passages/types";
import type { PreparedFor, PreparedStep, TeachingNotes } from "../teaching/types";
import type {
  AskEvent, CallRole, Digest, Format, Lesson, LessonStep, MascotLook, PackJson, Plan, Preset, Selection, Shape, SlideStatus, SourceKind, TemplateName,
  EventTimings, TrailEvent,
} from "../types";
import type { Article, MapBrief, MapPhase, Progress, Section, UnitPhase } from "../roadmap/records";
import type { ServiceName, ServiceState } from "../service";
import type { AnyThing, BoardLayout, JobProgress, JobState, Place, Rect, WidgetKind, WidgetSpec } from "../board/types";
import type { SavedThing } from "../widgets/saved";

export const lumen = pgSchema("lumen");

/** Milliseconds since 1970, as a JS number. */
const ms = (name: string) => bigint(name, { mode: "number" });
/** The order rows were made in. */
const seq = () => integer("seq").generatedByDefaultAsIdentity();
/** A text as Postgres searches it (to_tsvector). Written with an expression and only ever matched against, never read back. */
const searchable = customType<{ data: string }>({ dataType: () => "tsvector" });

export const courses = lumen.table("courses", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  latestPackVersion: integer("latest_pack_version").notNull().default(0),
  createdAt: ms("created_at").notNull(),
  /** The slug in lib/catalog.ts when the course was added from there. */
  catalog: text("catalog"),
  /**
   * Whose course it is (users.id). null for a catalog course, which is one course for everyone (the shelf says whose
   * collection it is in), and for the install's own courses from before accounts, which the first account takes.
   */
  ownerId: text("owner_id"),
  /**
   * When a server last said it is working on this course (its import or its map): every minute while it is. Work on a course
   * nobody has said that about for a while was cut off, and the next server that looks picks it up (lib/ingest/busy.ts).
   */
  busyAt: ms("busy_at"),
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

/** Teaching notes: what he has to say about a slide beyond what is on it (lib/teaching/notes.ts). One row per slide, once written. */
export const slideNotes = lumen.table(
  "slide_notes",
  {
    slideId: text("slide_id").primaryKey(),
    courseId: text("course_id").notNull(),
    /** Which instructions wrote them (NOTES_VERSION): older ones are written again. */
    version: integer("version").notNull(),
    /** null: there is nothing on the slide to teach. */
    notes: json("notes").$type<TeachingNotes | null>(),
    createdAt: ms("created_at").notNull(),
  },
  (t) => [index("slide_notes_course").on(t.courseId)],
);

/** One checked lesson per slide that says nothing about any student, for when the model can't write one (lib/teaching/prepared.ts). */
export const preparedLessons = lumen.table(
  "prepared_lessons",
  {
    slideId: text("slide_id").primaryKey(),
    courseId: text("course_id").notNull(),
    /** Which instructions it was written by (PREPARED_VERSION). */
    version: integer("version").notNull(),
    /** What the page found on the slide when a lesson was asked for. */
    targets: json("targets").$type<PreparedFor>().notNull(),
    /** null: not written yet. */
    steps: json("steps").$type<PreparedStep[] | null>(),
    /** When it had passed its checks. Only then is it played. */
    checkedAt: ms("checked_at"),
    /** What the checks found wrong with the last try. */
    problems: json("problems").$type<string[]>().notNull().default([]),
    createdAt: ms("created_at").notNull(),
  },
  (t) => [index("prepared_lessons_course").on(t.courseId)],
);

export const sessions = lumen.table("sessions", {
  id: text("id").primaryKey(),
  seq: seq(),
  courseId: text("course_id").notNull(),
  packVersion: integer("pack_version").notNull(),
  /** Append-only. Never edit what is already here: it is part of the cached prompt prefix. */
  p2: text("p2").notNull().default(""),
  /** Which of its cache keys this session uses: the one that answered fastest. See warmUp in lib/sessions.ts. */
  cacheKey: integer("cache_key").notNull().default(0),
  createdAt: ms("created_at").notNull(),
  /** Whose study session it is (users.id). null: the install's own, from before accounts, which the first account takes. */
  ownerId: text("owner_id"),
  /** Made by the tour (/tour, and the box on the front page), not by "Start studying". It counts for how far they are only once they
   *  finished a slide in it, and never takes the place of a session they studied in (lib/progress.ts). */
  tour: boolean("tour").notNull().default(false),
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
  /** Empty for trunk nodes: their html lives on the slide. */
  html: text("html").notNull().default(""),
  summary: text("summary").notNull().default(""),
  eventId: text("event_id"),
  template: text("template").$type<TemplateName | null>(),
  brief: text("brief").notNull().default(""),
  repairs: integer("repairs").notNull().default(0),
  fallback: boolean("fallback").notNull().default(false),
  /** From pressing Ask until this slide had passed its check in the browser and could be opened. The browser reports it. */
  shownMs: integer("shown_ms"),
  error: text("error"),
  /** When it was last written. One still "pending" long after that was cut off (lib/sessions.ts, failStale). */
  updatedAt: ms("updated_at"),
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

/** One row per version, so an older script can still be read next to what the student did with it. */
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
    /** The question that changed it. */
    eventId: text("event_id"),
    /** Only for an aside. */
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

/** The trajectory. Append-only. */
export const trail = lumen.table("trail", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  sessionId: text("session_id").notNull(),
  nodeId: text("node_id").notNull(),
  event: json("event").$type<TrailEvent>().notNull(),
});

/** One row for each person who changed something (lib/prefs.ts). */
export const prefs = lumen.table(
  "prefs",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    teaching: boolean("teaching").notNull().default(true),
    off: json("off").$type<Format[]>().notNull().default([]),
    look: json("look").$type<MascotLook>(),
    wishes: text("wishes"),
    /** How they like to learn (lib/learning.ts). null until they set it. */
    learning: json("learning").$type<Learning>(),
    /** Whose settings (users.id). null: the install's own, from before accounts (id 1), which the first account takes. */
    ownerId: text("owner_id"),
  },
  (t) => [uniqueIndex("prefs_owner").on(t.ownerId)],
);

/* ---------- people (lib/account, docs/design/accounts.md) ---------- */

/** Everyone who uses Lumen Lab: a guest is made on the first visit, and signing up turns that guest into an account. */
export const users = lumen.table(
  "users",
  {
    id: text("id").primaryKey(),
    name: text("name"),
    /** Trimmed and lower case. null for a guest. */
    email: text("email"),
    /** scrypt with its own salt and settings (lib/account/password.ts). null for a guest. */
    passwordHash: text("password_hash"),
    avatar: json("avatar").$type<Avatar>().notNull(),
    guest: boolean("guest").notNull().default(true),
    createdAt: ms("created_at").notNull(),
    /** Google's id for them (the ID token's `sub`) once they have signed in with Google (lib/account/google.ts). */
    googleSub: text("google_sub"),
    /**
     * The run label of the check that made this guest, when one did (lib/account/check.ts): scripts/check-deployed.ts or a
     * drive under tests/. null for a real person. Only a label, to count them apart (scripts/guests.ts).
     */
    checkRun: text("check_run"),
    /** Made before check_run was kept (Dec 21, 2026 here, the next deploy on Supabase): whether a check made it isn't known. */
    beforeMark: boolean("before_mark").notNull().default(false),
  },
  (t) => [uniqueIndex("users_email").on(t.email), uniqueIndex("users_google_sub").on(t.googleSub)],
);

/** Who is signed in where: one row per browser. Its cookie holds a random token, and only the token's SHA-256 is kept here. */
export const logins = lumen.table(
  "logins",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id").notNull(),
    createdAt: ms("created_at").notNull(),
    /** Moved on at most once a day. An account's sign-in ends when it hasn't been used for a while (lib/account/people.ts). */
    seenAt: ms("seen_at").notNull(),
  },
  (t) => [index("logins_user").on(t.userId)],
);

/**
 * The catalog courses in each person's collection. A catalog course is one course for everyone, and each person's sessions
 * in it are their own. A row without a person is the install's own collection from before accounts, which the first account
 * takes. A course is in a collection once.
 */
export const shelf = lumen.table(
  "shelf",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    userId: text("user_id"),
    courseId: text("course_id").notNull(),
    addedAt: ms("added_at").notNull(),
  },
  (t) => [index("shelf_user").on(t.userId), unique("shelf_once").on(t.userId, t.courseId).nullsNotDistinct()],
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
  savedHourTokens: integer("saved_hour_tokens"),
  savedMinutesTokens: integer("saved_minutes_tokens"),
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

/* ---------- course maps (lib/roadmap) ---------- */

/** A course made from a topic. One row per course; the course itself is in `courses`. */
export const maps = lumen.table("maps", {
  courseId: text("course_id").primaryKey(),
  /** What the student typed, as they typed it. */
  topic: text("topic").notNull(),
  /** Who started it, for the daily limit: see whoIsAsking in lib/roadmap/visitor.ts. */
  owner: text("owner").notNull(),
  status: text("status").$type<MapPhase>().notNull(),
  /** Filled in step by step while planning, so work that was cut off goes on from the last step done. */
  brief: json("brief").$type<MapBrief | null>(),
  material: json("material").$type<Article[] | null>(),
  progress: json("progress").$type<Progress | null>(),
  error: text("error"),
  /** How often planning was picked up again after it was cut off. */
  resumed: integer("resumed").notNull().default(0),
  /** The catalog entry it was made for, if any. */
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
    /** When making it was started: the next unit opens a day later. */
    startedAt: ms("started_at"),
    /** The course's slide order its slides start at, set before they are handed to the import. */
    fromOrder: integer("from_order"),
    slideIds: json("slide_ids").$type<string[]>().notNull().default([]),
    progress: json("progress").$type<Progress | null>(),
    error: text("error"),
    resumed: integer("resumed").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.courseId, t.n] })],
);

/**
 * A learner's own document, whole (lib/passages, docs/design/material.md): its text in passages of about a paragraph or two,
 * each with its own page and section, so nothing that is cut or picked out of it can lose where it stands.
 */
export const passages = lumen.table(
  "passages",
  {
    courseId: text("course_id").notNull(),
    /** Their order in the document, with room between two for what is read off a page's picture later. */
    n: integer("n").notNull(),
    /** The page it starts on and the one it ends on. null for a document without pages. */
    page: integer("page"),
    pageEnd: integer("page_end"),
    /** The headings it stands under, from the top one down. "" before the first. */
    section: text("section").notNull().default(""),
    /** 1 to 3 when it is the first of its section: how deep that section's heading is. */
    level: integer("level"),
    text: text("text").notNull(),
    kind: text("kind").$type<PassageKind>().notNull().default("text"),
    /** The text search configuration its words were read with, such as "english": a question is read with the same one. */
    language: text("language").notNull(),
    words: searchable("words").notNull(),
  },
  (t) => [primaryKey({ columns: [t.courseId, t.n] })],
);

/* ---------- boards: see docs/design/board.md ---------- */

export const boards = lumen.table(
  "boards",
  {
    id: text("id").primaryKey(),
    seq: seq(),
    sessionId: text("session_id").notNull(),
    /** The slide it was opened from. null: it started empty. */
    nodeId: text("node_id"),
    title: text("title").notNull(),
    layout: text("layout").$type<BoardLayout>().notNull().default("full"),
    turns: integer("turns").notNull().default(0),
    /** The last turn that is over: a turn starts once the one before it is (lib/agents/board.ts). */
    turnDone: integer("turn_done").notNull().default(0),
    /** What the student has selected on it: it stays until they select something else, also across turns. */
    selection: json("selection").$type<{ id: string; text: string | null } | null>(),
    /** What happened on it, for his prompt. It only ever grows at the end, so the cache keeps working. */
    log: text("log").notNull().default(""),
    createdAt: ms("created_at").notNull(),
    updatedAt: ms("updated_at").notNull(),
  },
  (t) => [index("boards_session").on(t.sessionId, t.nodeId)],
);

/** The things on a board as they are now, and every line he said on it. */
export const boardThings = lumen.table(
  "board_things",
  {
    boardId: text("board_id").notNull(),
    id: text("id").notNull(),
    seq: seq(),
    item: json("item").$type<AnyThing>().notNull(),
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
    /** "t3.2": the second line of turn 3. */
    sayId: text("say_id").notNull(),
    seq: seq(),
    turn: integer("turn").notNull(),
    text: text("text").notNull(),
    at: text("at"),
    /** Words they heard; -1: all of it; null: not known yet. */
    heard: integer("heard"),
  },
  (t) => [primaryKey({ columns: [t.boardId, t.sayId] })],
);

/** What a person saved for later: for now, widgets. */
export const library = lumen.table(
  "library",
  {
    id: text("id").primaryKey(),
    seq: seq(),
    /** The person, as lib/account names them. */
    ownerId: text("owner_id").notNull(),
    /** What it is; its own kind (a quiz, a formula) is in it. */
    kind: text("kind").$type<SavedThing["type"]>().notNull(),
    title: text("title").notNull(),
    /** The whole thing. Rows from when only widgets could be saved hold a widget's spec alone. */
    widget: json("widget").$type<SavedThing | WidgetSpec>().notNull(),
    /** Where it came from. */
    boardId: text("board_id"),
    thingId: text("thing_id"),
    createdAt: ms("created_at").notNull(),
  },
  (t) => [index("library_owner").on(t.ownerId)],
);

/**
 * Step 2: the job threads that write his widgets (lib/agents/board-job.ts). One row per widget a job writes, by his id for
 * it, which is also the thing's id on the board. A job's system prompt is the board turn's as it was when the job started;
 * the lengths below rebuild it byte for byte, so a repair or a change goes on from the cached prefix.
 */
export const boardJobs = lumen.table(
  "board_jobs",
  {
    boardId: text("board_id").notNull(),
    id: text("id").notNull(),
    kind: text("kind").$type<WidgetKind>().notNull(),
    title: text("title").notNull(),
    /** The brief of his latest job item. */
    brief: text("brief").notNull(),
    place: json("place").$type<Place>().notNull(),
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
    thread: json("thread").$type<{ role: "user" | "assistant"; content: string }[]>().notNull().default([]),
    /** What its system prompt was built from when it started: the pack, how long the session path and the log were, and its hash. */
    packVersion: integer("pack_version"),
    pathLength: integer("path_length"),
    logLength: integer("log_length"),
    systemHash: text("system_hash"),
    error: text("error"),
    /** The run working on it now, and when it started waiting for a place among the board's jobs. */
    runner: text("runner"),
    queuedAt: ms("queued_at"),
    /** That run's Workflow run id (lib/jobs/run.ts), to ask the World whether it is still going. */
    runId: text("run_id"),
    /** What the call has written so far, for the page's card: the title, and a lab's controls (or questions, or cards). */
    parts: json("parts").$type<{ title?: string; controls?: string[] }>(),
    createdAt: ms("created_at").notNull(),
    /** Also the runner's heartbeat: a run that hasn't touched it for a while is gone. */
    updatedAt: ms("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.boardId, t.id] }), index("board_jobs_state").on(t.boardId, t.state)],
);

/**
 * Pictures on boards (lib/images, docs/design/widgets.md "Images"): made by our image service, or found on the web. A web
 * picture (from Dec 20) is kept only as its address and shown from there; a made one's bytes are stored (lib/storage).
 * Whose a picture is follows its study session, as for boards.
 */
export const images = lumen.table(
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
    /** The image service's task, so a request other than the one that started it can wait for it. */
    requestId: text("request_id"),
    /** Where its bytes are stored (lib/storage). */
    file: text("file"),
    bytes: integer("bytes"),
    width: integer("width"),
    height: integer("height"),
    credit: json("credit").$type<unknown>(), // web pictures before Dec 20; none now
    /** Web only: what the search returned and why each was kept or dropped. */
    candidates: json("candidates").$type<unknown[] | null>(),
    /** How long it took to make or find, ms. */
    ms: integer("ms"),
    createdAt: ms("created_at").notNull(),
  },
  (t) => [index("images_session").on(t.sessionId, t.key), index("images_board").on(t.boardId)],
);

/** Who asked on the front page to hear when Lumen Lab is out (lib/mailing-list.ts). Only the address, trimmed and lower case. */
export const mailingList = lumen.table("mailing_list", {
  email: text("email").primaryKey(),
  createdAt: ms("created_at").notNull(),
});

/* ---------- what was checked: see docs/design/checks.md ---------- */

/**
 * One row for each thing that was looked at again: a question, up to three steps of an answer, a finished slide, a course's
 * plan, or something a student said is wrong. What was found, what became of it and what it cost, so the checks themselves can be measured and a wrong slide can
 * be read next to its correction. lib/agents/checks-store.ts writes them.
 */
export const checks = lumen.table(
  "checks",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    createdAt: ms("created_at").notNull(),
    kind: text("kind").$type<"question" | "answer" | "slide" | "plan" | "report">().notNull(),
    courseId: text("course_id"),
    sessionId: text("session_id"),
    /** The slide in the session it is about. null for a course that is still being made. */
    nodeId: text("node_id"),
    /** What it was about, for whoever reads this: "slide 4.a", "u1.3 The sun lifts it". */
    about: text("about").notNull().default(""),
    /** unchecked: the check itself didn't come through. */
    verdict: text("verdict").$type<"holds" | "wrong" | "unchecked">().notNull(),
    /** What is wrong, as it was given to whoever put it right. "" when it holds. */
    found: text("found").notNull().default(""),
    /** kept: nothing was changed. fixed: put right. redrawn: as boxes and arrows. plain: words only. left_out: taken away. noted: ours to look at. */
    outcome: text("outcome").$type<"kept" | "fixed" | "redrawn" | "plain" | "left_out" | "noted">().notNull(),
    /** What it was before it was changed: a slide's HTML, a question as JSON, or what he had said in an answer. */
    before: text("before"),
    /** Only a report: what the student wrote, and what they were told. */
    said: text("said"),
    reply: text("reply"),
    calls: integer("calls").notNull().default(0),
    tokensIn: integer("tokens_in").notNull().default(0),
    tokensOut: integer("tokens_out").notNull().default(0),
    /** From start to end, with the corrections in it. */
    ms: integer("ms").notNull().default(0),
  },
  (t) => [index("checks_session").on(t.sessionId, t.nodeId), index("checks_kind").on(t.kind, t.createdAt)],
);

/* ---------- what the servers share (lib/db/shared.ts) ---------- */

/** Rate limits: when each recent try under a key was, ms. Old ones are dropped as new ones come in. */
export const limits = lumen.table("limits", {
  key: text("key").primaryKey(),
  times: bigint("times", { mode: "number" }).array().notNull(),
});

/**
 * What was spent in one stretch of time (lib/budget.ts): a person's day, an address's hour, the whole app's day. One number a
 * row, because a list of every call, as in `limits`, would grow long for the whole app. Rows whose `until` has passed are
 * dropped now and then.
 */
export const spending = lumen.table(
  "spending",
  {
    /** "person:u_x:day", "address:<hash>:hour", "app:day". An address is kept only as a keyed hash. */
    key: text("key").notNull(),
    /** When the stretch began, ms. */
    starts: ms("starts").notNull(),
    until: ms("until").notNull(),
    /** Thousandths of a cent. */
    amount: ms("amount").notNull(),
  },
  (t) => [primaryKey({ columns: [t.key, t.starts] }), index("spending_until").on(t.until)],
);

/**
 * How each service we need is doing, as our own calls found it (lib/service.ts): the model, his voice, listening, pictures
 * and web search. One row each, written when the state changes and about once a minute while it works, so every server and
 * the owner see the same.
 */
export const services = lumen.table("services", {
  name: text("name").$type<ServiceName>().primaryKey(),
  state: text("state").$type<ServiceState>().notNull(),
  /** When it got into this state, ms. */
  since: ms("since").notNull(),
  /** The last call that came through, ms. null: none that we know of. */
  lastWorked: ms("last_worked"),
  /** The last call that didn't, ms, and the HTTP status it got (null: no answer at all). */
  lastFailed: ms("last_failed"),
  status: integer("status"),
});

/**
 * Work that one server at a time does: making a slide again, writing a slide's lesson. Whoever holds a key renews it while
 * working; one whose `until` has passed is free, so work that was cut off doesn't hold it for good.
 */
export const leases = lumen.table("leases", {
  key: text("key").primaryKey(),
  holder: text("holder").notNull(),
  until: ms("until").notNull(),
});

/* ---------- what each person knows (lib/recall, docs/design/memory.md) ---------- */

/**
 * One row for each person and question they were asked: the question itself, how it went each time, and when it comes back.
 * Written where an answer comes in (lib/recall/store.ts).
 */
export const recall = lumen.table(
  "recall",
  {
    id: text("id").primaryKey(),
    seq: seq(),
    /** Whose it is (users.id). null: the install's own, from before accounts, which the first account takes. */
    ownerId: text("owner_id"),
    courseId: text("course_id").notNull(),
    /** The teacher's slide it belongs to. null: none, such as something from a board that started empty. */
    slideId: text("slide_id"),
    /** The same question about the same slide has the same key, whatever session or board it was asked in. */
    key: text("key").notNull(),
    /** The question as a step, with its options and what he says to each: it can be asked again without a model. */
    step: json("step").$type<LessonStep>().notNull(),
    /** Every time it was put to them, oldest first. */
    askings: json("askings").$type<Asking[]>().notNull().default([]),
    /** Days from the last time to the next one. */
    gap: integer("gap").notNull(),
    /** When they last answered it. */
    lastAt: ms("last_at").notNull(),
    /** When it comes back. null: it doesn't, because they said they know it. */
    dueAt: ms("due_at"),
    /** When it was last put in front of a returning learner, also when they skipped it: once a day is enough. */
    offeredAt: ms("offered_at"),
    createdAt: ms("created_at").notNull(),
  },
  (t) => [unique("recall_once").on(t.ownerId, t.key).nullsNotDistinct(), index("recall_course").on(t.ownerId, t.courseId)],
);
