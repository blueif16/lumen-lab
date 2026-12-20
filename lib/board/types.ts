// The board: a space where the companion teaches live, writing and placing things while he talks. See docs/design/board.md.
// Shared by every lane. Only the lead changes this file: a lane that needs a change asks for it in its report.
import { z } from "zod";
import { FACES } from "../types";

/* ---------- the grid ---------- */

/**
 * The board is a page 12 columns wide that grows downwards. Places are given in columns and rows, never in pixels, and the
 * code turns them into pixels: at full width a column is 160 px and a row 40 px of a 1920 px wide board, scaled to the screen.
 * A line of text is about one row.
 */
export const BOARD_COLUMNS = 12;
export const BOARD_WIDTH_PX = 1920;
export const COLUMN_PX = BOARD_WIDTH_PX / BOARD_COLUMNS;
export const ROW_PX = 40;
export const MAX_ROWS = 400;

/** full: the board takes the whole screen. half: the slide it was opened from stays in view on the left. */
export const LAYOUTS = ["full", "half"] as const;
export type BoardLayout = (typeof LAYOUTS)[number];

const itemId = z.string().trim().min(1).max(40).regex(/^[\w-]+$/);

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

/** A widget as the companion writes it. `data` is checked against the kind's schema by checkWidget (lib/widgets). */
export const widgetSpecSchema = z.object({
  kind: z.enum(WIDGET_KINDS),
  title: z.string().trim().min(1).max(80),
  data: z.record(z.string(), z.unknown()),
});
export type WidgetSpec = z.infer<typeof widgetSpecSchema>;

/** What a widget's frame tells the page. v1 widgets only need to show up and be playable; their state comes in step 2. */
export type WidgetEvent =
  | { type: "ready" }
  /** Its script threw, or it didn't get ready in time. `error` is one line, for the companion to fix it. */
  | { type: "failed"; error: string }
  /** The student took hold of it: this stops his voice, like a tap on a slide. */
  | { type: "touch" };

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
});
const widget = z.object({ type: z.literal("widget"), id: itemId, place: placeSchema, widget: widgetSpecSchema });
const move = z.object({ type: z.literal("move"), id: itemId, place: placeSchema });
const remove = z.object({ type: z.literal("remove"), id: itemId });
/** The same as the student's buttons. */
const layout = z.object({ type: z.literal("layout"), layout: z.enum(LAYOUTS) });
const returnItem = z.object({ type: z.literal("return") });
const save = z.object({ type: z.literal("save"), id: itemId });
const focus = z.object({ type: z.literal("focus"), id: itemId.nullable() });

export const boardItemSchema = z.discriminatedUnion("type", [say, write, widget, move, remove, layout, returnItem, save, focus]);
export type WrittenItem = z.infer<typeof boardItemSchema>;
export type ItemType = WrittenItem["type"];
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
}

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
  z.object({ type: z.literal("widget"), id: itemId, state: z.enum(["ready", "failed"]), error: z.string().max(300).nullable() }),
  /** How much of a spoken line they heard before it ended or was cut. */
  z.object({ type: z.literal("heard"), sayId: z.string().max(20), words: z.union([z.number().int().min(0), z.literal("all")]) }),
  /** They pressed one of the board's own buttons. */
  z.object({ type: z.literal("pressed"), button: z.enum(["return", "full", "half", "save", "focus"]), id: itemId.nullable() }),
]);
export type BoardEvent = z.infer<typeof boardEventSchema>;

/** Body of POST /api/boards/:id/turn: what makes him write again. */
export const boardTurnSchema = z.object({
  input: z.object({
    /** open: the board was just opened, and `text` is what it's for. */
    source: z.enum(["open", "typed", "voice", "option"]),
    text: z.string().trim().max(2000).nullable(),
    /** They spoke or typed while he was still talking. */
    cut: z.boolean().optional(),
  }),
  events: z.array(boardEventSchema).max(200),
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
