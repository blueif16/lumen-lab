// A person's library of things saved from boards (docs/design/widgets.md, "Decided": every thing on the board can be saved,
// text and formulas as well as widgets): saving one, listing theirs, and opening one alone in the look of the course it came
// from. Server only: the routes and the pages use it. The shape is in ./saved.ts.
import { and, desc, eq, sql } from "drizzle-orm";
import { customAlphabet } from "nanoid";
import type { WidgetSpec } from "../board/types";
import { canSee, type OwnerId } from "../account/owner";
import { boards, db, first, library, sessions } from "../db";
import { getPack } from "../ingest/pack";
import { DEFAULT_TOKENS, type StyleTokens } from "../types";
import { checkWidget } from "./index";
import { canonical, kindOf, savedThingSchema, titleOf, type SavedThing, type ThingKind } from "./saved";

/** One saved thing in a list: enough to show its name, its kind and where it came from. */
export interface SavedItem {
  id: string;
  kind: ThingKind;
  title: string;
  boardId: string | null;
  thingId: string | null;
  createdAt: number;
}

/** One saved thing, ready to open: the thing and the look of the course it was made in. */
export interface SavedOne extends SavedItem {
  thing: SavedThing;
  tokens: StyleTokens;
}

/** Why saving didn't happen, for the route to answer with. */
export class LibraryError extends Error {
  constructor(public status: 400 | 401 | 404, message: string) {
    super(message);
  }
}

// lib/ids.ts has a fixed list of prefixes, so the library makes its own ids in the same alphabet.
const make = customAlphabet("0123456789abcdefghijkmnpqrstuvwxyz", 12);
const newLibraryId = () => `w_${make()}`;

/* ---------- the table ---------- */

// The table (lib/db, the lead's) was made for widgets alone: its `kind` is typed "widget" and its JSON column `widget` a
// widget's spec. It keeps every thing now: `kind` is the thing's type ("widget" or "write") and the JSON column holds the
// SavedThing. Rows saved before that hold a bare spec. Only these two functions touch those columns, so the casts stay here.
type Row = typeof library.$inferSelect;

function columnsOf(thing: SavedThing): Pick<Row, "kind" | "widget"> {
  return { kind: thing.type, widget: thing } as unknown as Pick<Row, "kind" | "widget">;
}

function thingOf(row: Row): SavedThing {
  const json = row.widget as unknown as SavedThing | WidgetSpec;
  return "type" in json && (json.type === "write" || json.type === "widget") ? json : { type: "widget", widget: json as WidgetSpec };
}

/* ---------- saving ---------- */

/** Whether `who` can see this board: it is in a session of theirs, or of the install. */
async function boardOf(boardId: string, who: OwnerId) {
  const board = await first(db.select({ id: boards.id, sessionId: boards.sessionId }).from(boards).where(eq(boards.id, boardId)).limit(1));
  const session = board && await first(db.select({ ownerId: sessions.ownerId }).from(sessions).where(eq(sessions.id, board.sessionId)).limit(1));
  return board && session && canSee(session.ownerId, who) ? board : null;
}

/** The thing as it will be kept, checked again here since it comes from the page: the shape, and a widget against its kind. */
function check(input: { thing?: unknown; widget?: unknown }): SavedThing {
  const raw = input.thing !== undefined ? input.thing : { type: "widget", widget: input.widget };
  const parsed = savedThingSchema.safeParse(raw);
  if (!parsed.success) {
    throw new LibraryError(400, `This can't be saved: ${parsed.error.issues.map((i) => `${i.path.join(".") || "it"}: ${i.message}`).join("; ")}`);
  }
  const thing = parsed.data;
  if (thing.type === "write") return canonical(thing);
  const widget = checkWidget(thing.widget);
  if (!widget.ok) throw new LibraryError(400, `This widget doesn't pass its check: ${widget.issues.join("; ")}`);
  return canonical({ type: "widget", widget: widget.spec, size: thing.size });
}

/**
 * Saves a thing for `who` and gives its id: `thing` is a SavedThing (text or a widget), or `widget` a widget's spec alone.
 * Saving the same thing from the same place on the same board twice gives back the first one, so a second click doesn't
 * make a copy; a thing that changed since (its words, its widget or its type size) is saved anew.
 */
export async function saveThing(input: { thing?: unknown; widget?: unknown; boardId?: string | null; thingId?: string | null }, who: OwnerId): Promise<{ id: string }> {
  if (!who) throw new LibraryError(401, "Saving needs to know who you are, and this request came without the cookie.");
  const thing = check(input);
  const boardId = input.boardId ?? null;
  const thingId = input.thingId ?? null;
  if (boardId && !(await boardOf(boardId, who))) throw new LibraryError(404, "That board doesn't exist.");

  const same = JSON.stringify(thing);
  const earlier = boardId && thingId
    ? (await db.select().from(library).where(and(eq(library.ownerId, who), eq(library.boardId, boardId), eq(library.thingId, thingId))))
      .find((row) => JSON.stringify(canonical(thingOf(row))) === same)
    : undefined;
  if (earlier) return { id: earlier.id };

  const id = newLibraryId();
  await db.insert(library).values({ id, ownerId: who, title: titleOf(thing), boardId, thingId, createdAt: Date.now(), ...columnsOf(thing) });
  return { id };
}

/* ---------- reading ---------- */

const rowsOf = (who: string) =>
  // Two saves can share a millisecond; the later row still comes first.
  db.select().from(library).where(eq(library.ownerId, who)).orderBy(desc(library.createdAt), desc(sql`rowid`));

const itemOf = (row: Row, thing = thingOf(row)): SavedItem => ({
  id: row.id, kind: kindOf(thing), title: row.title, boardId: row.boardId, thingId: row.thingId, createdAt: row.createdAt,
});

/** Everything `who` has saved, newest first. Someone without the cookie has nothing saved. */
export const listSaved = async (who: OwnerId): Promise<SavedItem[]> => (who ? (await rowsOf(who)).map((row) => itemOf(row)) : []);

/** The same with the things themselves, for the list page, which shows each one. */
export const listSavedThings = async (who: OwnerId): Promise<(SavedItem & { thing: SavedThing })[]> =>
  who ? (await rowsOf(who)).map((row) => { const thing = thingOf(row); return { ...itemOf(row, thing), thing }; }) : [];

/** The course look a board was made in; the app's own when the board, its session or its course is gone. */
export async function tokensOf(boardId: string | null): Promise<StyleTokens> {
  const board = boardId ? await first(db.select({ sessionId: boards.sessionId }).from(boards).where(eq(boards.id, boardId)).limit(1)) : undefined;
  const session = board && await first(db.select({ courseId: sessions.courseId, packVersion: sessions.packVersion }).from(sessions)
    .where(eq(sessions.id, board.sessionId)).limit(1));
  return (session && (await getPack(session.courseId, session.packVersion))?.json.style) ?? DEFAULT_TOKENS;
}

/** One saved thing, if it is `who`'s. Someone else's is as good as missing. */
export async function getSaved(id: string, who: OwnerId): Promise<SavedOne | null> {
  if (!who) return null;
  const row = await first(db.select().from(library).where(and(eq(library.id, id), eq(library.ownerId, who))).limit(1));
  if (!row) return null;
  const thing = thingOf(row);
  return { ...itemOf(row, thing), thing, tokens: await tokensOf(row.boardId) };
}
