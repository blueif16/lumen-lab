// The board: a space where the companion teaches live, writing and placing things while he talks. See docs/design/board.md.
// Shared by every lane. Only the lead changes this file: a lane that needs a change asks for it in its report.
import { z } from "zod";
import { FACES } from "../types";

/* ---------- the grid ---------- */

/**
 * The board is a page 12 columns wide that grows downwards. Places are given in columns and rows, never in pixels, and the
 * code turns them into pixels: a column is 100 px and a row 40 px of a 1200 px wide board, scaled to fit the screen and never
 * enlarged. 1200 and not 1920 so that text stays readable in the half layout: body text is 28 board pixels, which came out at
 * 12.5 px on screen in half on a 1920 screen and 9 px on a 1440 one with a 1920 board (measured, lane board, Dec 20).
 * A line of text is about one row.
 */
export const BOARD_COLUMNS = 12;
export const BOARD_WIDTH_PX = 1200;
export const COLUMN_PX = BOARD_WIDTH_PX / BOARD_COLUMNS;
export const ROW_PX = 40;
export const MAX_ROWS = 400;

/** full: the board takes the whole screen. half: the slide it was opened from stays in view on the left. */
export const LAYOUTS = ["full", "half"] as const;
export type BoardLayout = (typeof LAYOUTS)[number];

const itemId = z.string().trim().min(1).max(40).regex(/^[\w-]+$/);

/** Text sizes on the board, for every kind of text: s, m (the kind's own), l, xl. */
export const TEXT_SIZES = ["s", "m", "l", "xl"] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

/**
 * Where a thing goes, as the companion writes it.
 * next:  after the last thing on the board, the way a reader goes (to the right if it fits on that row, else below).
 * below / right: next to the thing `of`.
 * cell:  with its top left corner at `col`, `row` (both from 1).
 * `w` is the width in columns. `h` is the height in rows; null for text, which is as tall as it needs. Widgets always give one.
 * lib/board/place.ts turns it into a Rect. If that would overlap something, the thing moves down until it doesn't.
 */
export const placeSchema = z.object({
  where: z.enum(["next", "below", "right", "cell"]),
  of: itemId.nullable(),
  col: z.number().int().min(1).max(BOARD_COLUMNS).nullable(),
  row: z.number().int().min(1).max(MAX_ROWS).nullable(),
  w: z.number().int().min(1).max(BOARD_COLUMNS),
  h: z.number().int().min(1).max(40).nullable(),
});
export type Place = z.infer<typeof placeSchema>;

/** Where a thing ended up, in columns and rows from 1. The page measures text and reports this back (`placed`). */
export interface Rect { col: number; row: number; w: number; h: number }

/* ---------- widgets (the protocol, v1) ---------- */

/**
 * The kinds of widget we have scaffolds for. Each has a schema for its `data` in lib/widgets (lane `widgets`).
 * lab: controls (sliders, buttons, toggles, things to drag) and a drawing that a small script of the companion's moves,
 *      built from our lab kit. quiz: 1 to 5 questions with options and a reason for each. flashcards: cards to flip.
 */
export const WIDGET_KINDS = ["lab", "quiz", "flashcards"] as const;
export type WidgetKind = (typeof WIDGET_KINDS)[number];

/** A value of a widget's state: a control's value, or one its script keeps with kit.state(name, value). */
export const stateValueSchema = z.union([z.number(), z.boolean(), z.string().max(200)]);
export type StateValue = z.infer<typeof stateValueSchema>;

/**
 * Step 2. A state worth a word to him. Only marked states ever reach him; every other change stays on the page.
 * when: a threshold on a state (cross: passes the value either way; reach: becomes equal to it; above, below: goes past it
 *       that way), or null: a moment the script fires itself with kit.mark(id), such as "finished the lab".
 * note: the line he gets when it fires. {name} quotes the value of the state `name` at that moment.
 * A mark fires once per crossing, and the same mark again within 10 s is folded into the first.
 */
export const markSchema = z.object({
  id: z.string().trim().min(1).max(30).regex(/^[\w-]+$/),
  when: z.object({ state: z.string().trim().min(1).max(40), op: z.enum(["cross", "reach", "above", "below"]), value: stateValueSchema }).nullable(),
  note: z.string().trim().min(1).max(160),
});
export type Mark = z.infer<typeof markSchema>;

/** A widget as the companion writes it. `data` is checked against the kind's schema by checkWidget (lib/widgets). */
export const widgetSpecSchema = z.object({
  kind: z.enum(WIDGET_KINDS),
  title: z.string().trim().min(1).max(80),
  data: z.record(z.string(), z.unknown()),
  /** Step 2: the states worth a word (lane `interface`). Quiz and flashcards also carry a mark of their own for being done. */
  marks: z.array(markSchema).max(8).optional(),
});
export type WidgetSpec = z.infer<typeof widgetSpecSchema>;

/** Where a part of a widget is inside its frame, in CSS pixels of the frame, for him to point at ("w3.angle"). */
export interface PartRect { x: number; y: number; w: number; h: number }

/** What a widget's frame tells the page. */
export type WidgetEvent =
  /** Step 2: `offers` lists what it has: its state names, its actions (every button is one) and its marks. */
  | { type: "ready"; offers?: { state: string[]; actions: string[]; marks: string[] } }
  /** Its script threw, or it didn't get ready in time. `error` is one line, for the companion to fix it. */
  | { type: "failed"; error: string }
  /** The student took hold of it: this stops his voice, like a tap on a slide. */
  | { type: "touch" }
  /** Step 2: the state now. The page keeps it in memory only; it never goes to the server on its own. */
  | { type: "state"; values: Record<string, StateValue> }
  /** Step 2: a mark fired, with its note filled in. */
  | { type: "mark"; mark: string; note: string }
  /** Step 2: where its named parts are (controls, and shapes the script names with kit.part). */
  | { type: "parts"; parts: Record<string, PartRect> };

/* ---------- the stream of items: what the companion writes on a board ---------- */

/**
 * Every turn on a board is one model call that writes `{"items": [...]}`. Each item is carried out the moment it's complete,
 * in order. Only `say` is ever spoken and shown as a caption: nothing else reaches the voice.
 * Every button the student has is also an item he can write: return, layout, save, focus.
 */
const say = z.object({
  type: z.literal("say"),
  /** One or two spoken sentences, plain speech. */
  text: z.string().trim().min(1).max(320),
  /** The id of a thing on the board he points at while he says it, or null. In the half layout, "slide 3" points at target 3 of the slide. */
  at: z.string().trim().max(40).nullable(),
  face: z.enum(FACES),
});
const write = z.object({
  type: z.literal("write"),
  /** His own name for it, unique on this board, such as "f1". Writing an id again replaces that thing. */
  id: itemId,
  place: placeSchema,
  kind: z.enum(["heading", "text", "formula", "note"]),
  /** Plain text with **bold**, and maths in KaTeX: $…$ in a line, or the whole of a "formula". */
  text: z.string().trim().min(1).max(600),
  /** How big the text is, from small to extra large; left out: the kind's own size. The student can change it too. */
  size: z.enum(TEXT_SIZES).optional(),
});
const widget = z.object({
  type: z.literal("widget"), id: itemId, place: placeSchema, widget: widgetSpecSchema,
  /** The size of the type inside it, as for text; left out: the widget's own. */
  size: z.enum(TEXT_SIZES).optional(),
});
const move = z.object({ type: z.literal("move"), id: itemId, place: placeSchema });
/** Every thing has one outside: a place (move), and a size of its type (this), for text and widgets alike. */
const size = z.object({ type: z.literal("size"), id: itemId, size: z.enum(TEXT_SIZES) });
const remove = z.object({ type: z.literal("remove"), id: itemId });
/** The same as the student's buttons. */
const layout = z.object({ type: z.literal("layout"), layout: z.enum(LAYOUTS) });
const returnItem = z.object({ type: z.literal("return") });
const save = z.object({ type: z.literal("save"), id: itemId });
const focus = z.object({ type: z.literal("focus"), id: itemId.nullable() });
/**
 * Step 2: instead of writing a widget himself he reserves its space and asks a job thread for it. The same id again
 * with a new brief changes that widget, in the thread that made it. On the board it is a widget that is "building" until the
 * job is done (BoardThing.job says how far it is).
 */
const job = z.object({
  type: z.literal("job"),
  id: itemId,
  place: placeSchema,
  kind: z.enum(WIDGET_KINDS),
  title: z.string().trim().min(1).max(80),
  /** What it must do and show, in a sentence or a few: the job writes the widget from this and the board so far. */
  brief: z.string().trim().min(1).max(800),
});
/** Step 2: his tools on a widget. set moves controls as if the student did; call runs a button or an action of its script. */
const set = z.object({ type: z.literal("set"), id: itemId, values: z.record(z.string(), stateValueSchema) });
const call = z.object({ type: z.literal("call"), id: itemId, action: z.string().trim().min(1).max(40) });

export const boardItemSchema = z.discriminatedUnion("type", [say, write, widget, move, size, remove, layout, returnItem, save, focus, job, set, call]);
export type WrittenItem = z.infer<typeof boardItemSchema>;
export type ItemType = WrittenItem["type"];

/**
 * The items he may write: the model's schema is built from these only. There is no mode or switch (user, Dec 20): `widget`
 * and `job` are both offered once jobs work, and his instructions say which to use (code-heavy widgets go to a job; the rest
 * he makes himself). `set` and `call` join once widgets have state (lane `interface`).
 */
export const BOARD_ITEMS: readonly ItemType[] = ["say", "write", "widget", "move", "size", "remove", "layout", "return", "save", "focus", "set", "call"];
/** The things that stay on the board. */
export type Thing = Extract<WrittenItem, { type: "write" | "widget" }>;

/** An item as the page gets it: checked, with its place in the turn. A say gets an id of its own, "t3.2", for its voice. */
export type StreamItem = WrittenItem & { turn: number; seq: number; sayId?: string };

/* ---------- saved ---------- */

export interface Board {
  id: string;
  sessionId: string;
  /** The slide it was opened from. null: a board that started empty. */
  nodeId: string | null;
  title: string;
  layout: BoardLayout;
  /** How many turns it has had. */
  turns: number;
  createdAt: number;
  updatedAt: number;
}

/** A thing on the board as it is now. */
export interface BoardThing {
  id: string;
  item: Thing;
  /** null until the page has placed it. */
  rect: Rect | null;
  /** Widgets: until their frame says ready or failed, "building". Text is ready at once. */
  status: "building" | "ready" | "failed";
  error: string | null;
  turn: number;
  /** Step 2: a widget a job thread is writing, and how far it is. Absent for things he wrote himself. */
  job?: JobProgress;
}

/** Step 2. waiting: three jobs are already running on this board. writing: the model is writing it (stage: what's in so far). */
export type JobState = "waiting" | "writing" | "ready" | "failed";
export interface JobProgress { state: JobState; stage: "title" | "controls" | "drawing" | null; attempts: number }

/** One spoken line, kept for its voice and for the transcript. heard: words they heard, or null while it's unknown. */
export interface SaidLine { sayId: string; turn: number; text: string; at: string | null; heard: number | "all" | null }

/** GET /api/boards/:id */
export interface BoardView { board: Board; things: BoardThing[]; said: SaidLine[] }

/* ---------- the student, on a board ---------- */

/** What the page tells the server about the board. Sent with the next turn, or on their own (POST /api/boards/:id/events). */
export const boardEventSchema = z.discriminatedUnion("type", [
  /** The page placed a thing, and measured how tall text came out. */
  z.object({ type: z.literal("placed"), id: itemId, rect: z.object({ col: z.number().int(), row: z.number().int(), w: z.number().int(), h: z.number().int() }) }),
  /** The student dragged it there. */
  z.object({ type: z.literal("moved"), id: itemId, rect: z.object({ col: z.number().int(), row: z.number().int(), w: z.number().int(), h: z.number().int() }) }),
  /** What they selected: a thing, and the words if they selected text. null: nothing any more. */
  z.object({ type: z.literal("selected"), id: itemId.nullable(), text: z.string().max(2000).nullable() }),
  /** They made a thing's type bigger or smaller. */
  z.object({ type: z.literal("sized"), id: itemId, size: z.enum(TEXT_SIZES) }),
  z.object({ type: z.literal("widget"), id: itemId, state: z.enum(["ready", "failed"]), error: z.string().max(300).nullable() }),
  /** How much of a spoken line they heard before it ended or was cut. */
  z.object({ type: z.literal("heard"), sayId: z.string().max(20), words: z.union([z.number().int().min(0), z.literal("all")]) }),
  /** They pressed one of the board's own buttons. */
  z.object({ type: z.literal("pressed"), button: z.enum(["return", "full", "half", "save", "focus"]), id: itemId.nullable() }),
  /** Step 2: a widget's mark fired, with its note filled in. */
  z.object({ type: z.literal("mark"), id: itemId, mark: z.string().max(30), note: z.string().max(300) }),
]);
export type BoardEvent = z.infer<typeof boardEventSchema>;

/** Body of POST /api/boards/:id/turn: what makes him write again. */
export const boardTurnSchema = z.object({
  input: z.object({
    /**
     * open: the board was just opened, and `text` is what it's for. Step 2: job: a job he asked for is done (`text` is its
     * line); mark: a widget's mark fired while he wasn't talking (`text` is its note). Neither is the student speaking.
     */
    source: z.enum(["open", "typed", "voice", "option", "job", "mark"]),
    text: z.string().trim().max(2000).nullable(),
    /** They spoke or typed while he was still talking. */
    cut: z.boolean().optional(),
  }),
  events: z.array(boardEventSchema).max(200),
  /**
   * Step 2 (proposed, see the design): the state of the widgets on screen right now, by thing id. It goes in this turn's
   * message only, never in the log, so he can answer "what's happening right now?" without piling anything up.
   */
  state: z.record(itemId, z.record(z.string(), stateValueSchema)).optional(),
});
export type BoardTurn = z.infer<typeof boardTurnSchema>;

/** SSE of POST /api/boards/:id/turn. Wire format as for asking: `event: <type>\ndata: <json>\n\n`. */
export type BoardStreamEvent =
  | { type: "accepted"; turn: number }
  | { type: "item"; item: StreamItem }
  /** An item that couldn't be used. Nothing else changes; the next turn is told. */
  | { type: "item.rejected"; turn: number; reason: string }
  | { type: "error"; message: string }
  | { type: "done"; turn: number };

/**
 * Step 2. SSE of POST /api/boards/:id/jobs/:jobId (body `{brief}` to write or change it, `{error}` to repair it). Each job is
 * its own request, started by the page the moment the job item arrives.
 */
export type JobStreamEvent =
  | { type: "progress"; id: string; job: JobProgress; title?: string; controls?: string[] }
  /** The widget, checked: the page replaces the placeholder with it. */
  | { type: "widget"; id: string; widget: WidgetSpec }
  /** It couldn't be written, or a repair failed too. He hears of it in the log. */
  | { type: "failed"; id: string; error: string }
  | { type: "error"; message: string }
  | { type: "done"; id: string };
