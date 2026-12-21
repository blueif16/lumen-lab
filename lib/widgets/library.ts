// A person's library of saved widgets (docs/design/board.md, "The widget protocol, v1"): saving one, listing theirs, and
// opening one alone in the look of the course it came from. Server only: the routes and the page use it.
import { and, desc, eq, sql } from "drizzle-orm";
import { customAlphabet } from "nanoid";
import type { WidgetSpec } from "../board/types";
import { canSee, type OwnerId } from "../account/owner";
import { boards, db, library, sessions } from "../db";
import { getPack } from "../ingest/pack";
import { DEFAULT_TOKENS, type StyleTokens } from "../types";
import { checkWidget } from "./index";

/** One saved widget in a list: enough to show its name and where it came from. */
export interface SavedWidgetItem {
  id: string;
  kind: WidgetSpec["kind"];
  title: string;
  boardId: string | null;
  thingId: string | null;
  createdAt: number;
}

/** One saved widget, ready to open: the widget and the look of the course it was made in. */
export interface SavedWidget extends SavedWidgetItem {
  widget: WidgetSpec;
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

/** Whether `who` can see this board: it is in a session of theirs, or of the install. */
function boardOf(boardId: string, who: OwnerId) {
  const board = db.select({ id: boards.id, sessionId: boards.sessionId }).from(boards).where(eq(boards.id, boardId)).get();
  const session = board && db.select({ ownerId: sessions.ownerId }).from(sessions).where(eq(sessions.id, board.sessionId)).get();
  return board && session && canSee(session.ownerId, who) ? board : null;
}

/**
 * Saves a widget for `who` and gives its id. The widget is checked again here, since it comes from the page. Saving the same
 * widget from the same thing twice gives back the first one, so a second click doesn't make a copy.
 */
export function saveWidget(input: { widget: unknown; boardId?: string | null; thingId?: string | null }, who: OwnerId): { id: string } {
  if (!who) throw new LibraryError(401, "Saving needs to know who you are, and this request came without the cookie.");
  const check = checkWidget(input.widget);
  if (!check.ok) throw new LibraryError(400, `This widget doesn't pass its check: ${check.issues.join("; ")}`);
  const boardId = input.boardId ?? null;
  const thingId = input.thingId ?? null;
  if (boardId && !boardOf(boardId, who)) throw new LibraryError(404, "That board doesn't exist.");

  const same = JSON.stringify(check.spec);
  const earlier = boardId && thingId
    ? db.select({ id: library.id, widget: library.widget }).from(library)
      .where(and(eq(library.ownerId, who), eq(library.boardId, boardId), eq(library.thingId, thingId))).all()
      .find((row) => JSON.stringify(row.widget) === same)
    : undefined;
  if (earlier) return { id: earlier.id };

  const id = newLibraryId();
  db.insert(library).values({
    id, ownerId: who, kind: "widget", title: check.spec.title, widget: check.spec, boardId, thingId, createdAt: Date.now(),
  }).run();
  return { id };
}

const itemOf = (row: typeof library.$inferSelect): SavedWidgetItem => ({
  id: row.id, kind: row.widget.kind, title: row.title, boardId: row.boardId, thingId: row.thingId, createdAt: row.createdAt,
});

/** Everything `who` has saved, newest first. Someone without the cookie has nothing saved. */
export function listWidgets(who: OwnerId): SavedWidgetItem[] {
  if (!who) return [];
  // Two saves can share a millisecond; the later row still comes first.
  return db.select().from(library).where(eq(library.ownerId, who)).orderBy(desc(library.createdAt), desc(sql`rowid`)).all().map(itemOf);
}

/** The course look a board was made in; the app's own when the board, its session or its course is gone. */
function tokensOf(boardId: string | null): StyleTokens {
  const board = boardId ? db.select({ sessionId: boards.sessionId }).from(boards).where(eq(boards.id, boardId)).get() : undefined;
  const session = board && db.select({ courseId: sessions.courseId, packVersion: sessions.packVersion }).from(sessions)
    .where(eq(sessions.id, board.sessionId)).get();
  return (session && getPack(session.courseId, session.packVersion)?.json.style) ?? DEFAULT_TOKENS;
}

/** One saved widget, if it is `who`'s. Someone else's is as good as missing. */
export function getSavedWidget(id: string, who: OwnerId): SavedWidget | null {
  if (!who) return null;
  const row = db.select().from(library).where(and(eq(library.id, id), eq(library.ownerId, who))).get();
  return row ? { ...itemOf(row), widget: row.widget, tokens: tokensOf(row.boardId) } : null;
}
