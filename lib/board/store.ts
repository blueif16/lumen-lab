// Boards in SQLite (docs/design/board.md): the board, the things on it as they are now, every line he said on it, and its log.
// Everything that changes a board goes through here, and each change writes its line into the log.
import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { customAlphabet } from "nanoid";
import { canSee, type OwnerId } from "../account/owner";
import { boardJobs, boards, boardSaid, boardThings, db, nodes, sessions } from "../db";
import { oneLine } from "../prompts/build";
import { appendPath, HttpError } from "../sessions";
import { offersOf } from "../widgets/offers";
import { appendLog, closedLine, eventLine, heardLine, itemLine, lastClosed, offersLine, wordsOf } from "./log";
import type { Board, BoardEvent, BoardLayout, BoardThing, BoardView, JobProgress, SaidLine, StreamItem, Thing, WidgetSpec } from "./types";

// COPY: what the student is told when a board isn't there, or isn't theirs.
export const NO_BOARD = "This board doesn't exist.";

// lib/ids.ts has no prefix for boards yet, so they get one here, from the same alphabet.
const make = customAlphabet("0123456789abcdefghijkmnpqrstuvwxyz", 12);
export const newBoardId = () => `b_${make()}`;

export type BoardRow = typeof boards.$inferSelect;
const toBoard = ({ log, ...board }: BoardRow): Board => {
  void log; // his, not the page's
  return board;
};

/* ---------- boards ---------- */

export function createBoard({ sessionId, nodeId, title, layout = "full" }: { sessionId: string; nodeId: string | null; title: string; layout?: BoardLayout }): Board {
  const now = Date.now();
  return toBoard(db.insert(boards).values({ id: newBoardId(), sessionId, nodeId, title: oneLine(title, 80), layout, createdAt: now, updatedAt: now }).returning().get());
}

export const findBoard = (id: string): BoardRow | undefined => db.select().from(boards).where(eq(boards.id, id)).get();

export function getBoard(id: string): BoardRow {
  const board = findBoard(id);
  if (!board) throw new HttpError(404, NO_BOARD);
  return board;
}

/** A board `who` may open: one in a study session of theirs. Anyone else's is as if it didn't exist. */
export function ownBoard(id: string, who: OwnerId): BoardRow {
  const board = findBoard(id);
  const session = board && db.select({ ownerId: sessions.ownerId }).from(sessions).where(eq(sessions.id, board.sessionId)).get();
  if (!board || !session || !canSee(session.ownerId, who)) throw new HttpError(404, NO_BOARD);
  return board;
}

/** The boards on this slide that something happened on, oldest first. One that was made and never opened doesn't count. */
export const boardsOn = (sessionId: string, nodeId: string): Board[] =>
  db.select().from(boards).where(and(eq(boards.sessionId, sessionId), eq(boards.nodeId, nodeId), gt(boards.turns, 0)))
    .orderBy(asc(boards.createdAt), asc(sql`rowid`)).all().map(toBoard);

export const setLayout = (id: string, layout: BoardLayout) =>
  db.update(boards).set({ layout, updatedAt: Date.now() }).where(eq(boards.id, id)).run();

/** Counts one more turn and gives its number. better-sqlite3 is synchronous, so two turns never get the same one. */
export function nextTurn(id: string): number {
  return db.update(boards).set({ turns: sql`${boards.turns} + 1`, updatedAt: Date.now() }).where(eq(boards.id, id)).returning({ turns: boards.turns }).get()!.turns;
}

/**
 * What the act `board` opens: a new board on this slide for "new", or one of this session's boards by its id. One for each
 * answer; null for any other, and for an id that isn't this session's, so the step keeps only its sentence.
 */
export function opensBoard(sessionId: string, nodeId: string) {
  let opened = false;
  return ({ board, layout, topic }: { board: string; layout: BoardLayout; topic: string }): string | null => {
    if (opened) return null;
    const ref = board.trim();
    let id: string | null = null;
    if (ref.toLowerCase() === "new") id = createBoard({ sessionId, nodeId, title: topic, layout }).id;
    else {
      const there = findBoard(ref);
      if (there?.sessionId === sessionId) {
        setLayout(there.id, layout);
        id = there.id;
      }
    }
    opened = !!id;
    return id;
  };
}

/* ---------- what's on it ---------- */

type ThingRow = typeof boardThings.$inferSelect;
export type JobRow = typeof boardJobs.$inferSelect;
/** A widget a job writes carries how far its job is. Things he wrote himself have no job. */
const toThing = ({ id, item, rect, status, error, turn }: ThingRow, job: JobRow | null): BoardThing => ({
  id, item, rect, status, error, turn, ...(job && item.type === "widget" && { job: progressOf(job) }),
});
export const progressOf = ({ state, stage, attempts }: JobRow): JobProgress => ({ state, stage: stage ?? null, attempts });
type SaidRow = typeof boardSaid.$inferSelect;
const toSaid = ({ sayId, turn, text, at, heard }: SaidRow): SaidLine => ({ sayId, turn, text, at, heard: heard === -1 ? "all" : heard });

const withJobs = () => db.select().from(boardThings)
  .leftJoin(boardJobs, and(eq(boardJobs.boardId, boardThings.boardId), eq(boardJobs.id, boardThings.id)));

/** What is on the board now, in the order it was first written. */
export const thingsOn = (boardId: string): BoardThing[] =>
  withJobs().where(and(eq(boardThings.boardId, boardId), eq(boardThings.removed, 0))).orderBy(asc(sql`${boardThings}.rowid`)).all()
    .map((r) => toThing(r.board_things, r.board_jobs));

export const thingOn = (boardId: string, id: string): BoardThing | undefined => {
  const row = withJobs().where(and(eq(boardThings.boardId, boardId), eq(boardThings.id, id), eq(boardThings.removed, 0))).get();
  return row && toThing(row.board_things, row.board_jobs);
};

/** The job that writes the widget `id`, if a job writes it. */
export const jobOn = (boardId: string, id: string): JobRow | undefined =>
  db.select().from(boardJobs).where(and(eq(boardJobs.boardId, boardId), eq(boardJobs.id, id))).get();

export const saidOn = (boardId: string): SaidLine[] =>
  db.select().from(boardSaid).where(eq(boardSaid.boardId, boardId)).orderBy(asc(boardSaid.turn), asc(sql`rowid`)).all().map(toSaid);

export function boardView(id: string): BoardView {
  return { board: toBoard(getBoard(id)), things: thingsOn(id), said: saidOn(id) };
}

/* ---------- his items ---------- */

const without = ({ turn, seq, sayId, ...item }: StreamItem) => {
  void [turn, seq, sayId];
  return item;
};

/** Carries out one checked item and writes its line. Writing an id that is there already replaces that thing. */
export function saveItem(boardId: string, item: StreamItem) {
  const now = Date.now();
  const thing = (id: string) => and(eq(boardThings.boardId, boardId), eq(boardThings.id, id));
  switch (item.type) {
    case "say":
      db.insert(boardSaid).values({ boardId, sayId: item.sayId!, turn: item.turn, text: item.text, at: item.at, heard: null })
        .onConflictDoUpdate({ target: [boardSaid.boardId, boardSaid.sayId], set: { text: item.text, at: item.at, heard: null } }).run();
      break;
    case "write":
    case "widget":
    case "job": {
      // A thing that comes back after it was taken off goes to the end, where it is new.
      db.delete(boardThings).where(and(thing(item.id), eq(boardThings.removed, 1))).run();
      const there = thingOn(boardId, item.id);
      const thingItem: Thing = item.type === "job" ? jobThing(boardId, item, there) : without(item) as Thing;
      const row = { item: thingItem, rect: null, status: item.type === "write" ? "ready" as const : "building" as const, error: null, turn: item.turn, removed: 0, updatedAt: now };
      db.insert(boardThings).values({ boardId, id: item.id, ...row }).onConflictDoUpdate({ target: [boardThings.boardId, boardThings.id], set: row }).run();
      // What he writes himself over a job's widget ends that job.
      if (item.type !== "job") db.delete(boardJobs).where(and(eq(boardJobs.boardId, boardId), eq(boardJobs.id, item.id))).run();
      break;
    }
    case "move": {
      const there = thingOn(boardId, item.id);
      if (there) db.update(boardThings).set({ item: { ...there.item, place: item.place }, rect: null, updatedAt: now }).where(thing(item.id)).run();
      break;
    }
    case "size": {
      const there = thingOn(boardId, item.id);
      if (there) db.update(boardThings).set({ item: { ...there.item, size: item.size }, updatedAt: now }).where(thing(item.id)).run();
      break;
    }
    case "remove":
      db.update(boardThings).set({ removed: 1, updatedAt: now }).where(thing(item.id)).run();
      break;
    case "layout":
      setLayout(boardId, item.layout);
      break;
    default: // return, save and focus are the page's to carry out
      break;
  }
  appendLog(boardId, itemLine(item));
  if (item.type === "return") closeBoard(boardId);
}

/* ---------- jobs: widgets written in a thread of their own ---------- */

/**
 * What a job item puts on the board: a widget that is building, in the place he gave. The same id again, with a widget of
 * the same kind that a job wrote, is a change in that job's thread, and the widget stays as it is until the new one is in.
 * Anything else there (text, another kind, nothing) starts a new job.
 */
function jobThing(boardId: string, item: Extract<StreamItem, { type: "job" }>, there: BoardThing | undefined): Thing {
  const now = Date.now();
  const job = jobOn(boardId, item.id);
  const change = !!job && !!there?.job && there.item.type === "widget" && job.kind === item.kind;
  const fields = { kind: item.kind, title: item.title, brief: item.brief, place: item.place, turn: item.turn, updatedAt: now };
  const at = and(eq(boardJobs.boardId, boardId), eq(boardJobs.id, item.id));
  if (change) {
    // A run that is on it now keeps its state; the page's request for the change waits for it.
    db.update(boardJobs).set({ ...fields, ...(!isActive(job, now) && { state: "waiting" as const, stage: null, attempts: 0, runner: null }) }).where(at).run();
    return { ...(there.item as Extract<Thing, { type: "widget" }>), place: item.place };
  }
  db.delete(boardJobs).where(at).run();
  db.insert(boardJobs).values({ boardId, id: item.id, ...fields, state: "waiting", createdAt: now }).run();
  return { type: "widget", id: item.id, place: item.place, widget: { kind: item.kind, title: item.title, data: {} } };
}

/** How long a run may go without touching its job before it counts as gone: while waiting for a place, and while writing. */
export const jobLeases = { waitingMs: 6_000, writingMs: 20_000 };

/** Whether a request is working on this job now. */
export function isActive(job: Pick<JobRow, "runner" | "state" | "updatedAt">, now = Date.now()): boolean {
  if (!job.runner) return false;
  if (job.state === "writing") return job.updatedAt > now - jobLeases.writingMs;
  if (job.state === "waiting") return job.updatedAt > now - jobLeases.waitingMs;
  return false;
}

/** A widget is written and checked, or made: it takes the place of what was there, and the frame says when it's ready. */
export function putWidget(boardId: string, id: string, widget: WidgetSpec): boolean {
  const there = thingOn(boardId, id);
  if (there?.item.type !== "widget") return false;
  db.update(boardThings).set({ item: { ...there.item, widget }, status: "building", error: null, updatedAt: Date.now() })
    .where(and(eq(boardThings.boardId, boardId), eq(boardThings.id, id))).run();
  return true;
}

/** It couldn't be given a widget that works. */
export function failWidget(boardId: string, id: string, error: string) {
  db.update(boardThings).set({ status: "failed", error: error.slice(0, 300), updatedAt: Date.now() })
    .where(and(eq(boardThings.boardId, boardId), eq(boardThings.id, id), eq(boardThings.removed, 0))).run();
}

/* ---------- what the page tells us ---------- */

// The student's selection stays until they select something else, also across turns. Kept per process: after a restart it's
// simply unknown until they select again.
const selections = ((globalThis as unknown as { __learneaseSelections?: Map<string, { id: string; text: string | null } | null> })
  .__learneaseSelections ??= new Map());
export const selectionOn = (boardId: string) => selections.get(boardId) ?? null;

/** Applies what the page reports, in order, and writes a line for each. Things that aren't on the board are passed over. */
export function applyEvents(boardId: string, events: BoardEvent[]) {
  const now = Date.now();
  for (const e of events) {
    switch (e.type) {
      case "placed":
      case "moved": {
        if (!thingOn(boardId, e.id)) continue;
        db.update(boardThings).set({ rect: e.rect, updatedAt: now }).where(and(eq(boardThings.boardId, boardId), eq(boardThings.id, e.id))).run();
        appendLog(boardId, eventLine(e));
        break;
      }
      case "sized": {
        const there = thingOn(boardId, e.id);
        if (!there) continue;
        db.update(boardThings).set({ item: { ...there.item, size: e.size }, updatedAt: now }).where(and(eq(boardThings.boardId, boardId), eq(boardThings.id, e.id))).run();
        appendLog(boardId, eventLine(e));
        break;
      }
      case "selected":
        if (e.id && !thingOn(boardId, e.id)) continue;
        selections.set(boardId, e.id ? { id: e.id, text: e.text?.trim() || null } : null);
        appendLog(boardId, eventLine(e));
        break;
      case "widget": {
        const there = thingOn(boardId, e.id);
        if (there?.item.type !== "widget" || there.status === e.state) continue;
        db.update(boardThings).set({ status: e.state, error: e.state === "failed" ? e.error?.slice(0, 300) || null : null, updatedAt: now })
          .where(and(eq(boardThings.boardId, boardId), eq(boardThings.id, e.id))).run();
        // A job's widget that failed goes back to its job, which rewrites it once; he hears of it from the job if that fails too.
        if (!(there.job && e.state === "failed")) appendLog(boardId, eventLine(e), e.state === "ready" ? offersLine(e.id, offersOf(there.item.widget)) : null);
        break;
      }
      case "mark":
        // A mark that fired while the student's own turn was coming: it goes in with theirs.
        if (thingOn(boardId, e.id)?.item.type !== "widget") continue;
        appendLog(boardId, eventLine(e));
        break;
      case "heard":
        heard(boardId, e.sayId, e.words);
        break;
      case "pressed":
        if (e.button === "full" || e.button === "half") setLayout(boardId, e.button);
        appendLog(boardId, eventLine(e));
        if (e.button === "return") closeBoard(boardId);
        break;
    }
  }
}

/** Keeps how much of a line they heard. All of it is what's expected, so only something else gets a line in the log. */
function heard(boardId: string, sayId: string, words: number | "all") {
  const at = and(eq(boardSaid.boardId, boardId), eq(boardSaid.sayId, sayId));
  const row = db.select().from(boardSaid).where(at).get();
  if (!row) return;
  const value = words === "all" || words >= wordsOf(row.text).length ? -1 : words;
  if (row.heard === value) return;
  db.update(boardSaid).set({ heard: value }).where(at).run();
  if (value !== -1 || row.heard !== null) appendLog(boardId, heardLine(row, value === -1 ? "all" : value));
}

/**
 * The student talked over him: every line of the turn before that the page hasn't said anything about was never played,
 * because the page drops what he hadn't said yet. Those count as not heard.
 */
export function unheardBefore(boardId: string, turn: number) {
  const open = db.select().from(boardSaid).where(and(eq(boardSaid.boardId, boardId), eq(boardSaid.turn, turn - 1), isNull(boardSaid.heard)))
    .orderBy(asc(sql`rowid`)).all();
  for (const row of open) heard(boardId, row.sayId, 0);
}

/* ---------- closing ---------- */

/** What was done on the board since it was last closed, as a line of the session path. null: nothing was. */
export function pathLine(board: BoardRow, from: number): string | null {
  const things = thingsOn(board.id).filter((t) => t.turn > from);
  const said = saidOn(board.id).filter((s) => s.turn > from);
  if (!things.length && !said.length) return null;
  const label = board.nodeId && db.select({ label: nodes.label }).from(nodes).where(eq(nodes.id, board.nodeId)).get()?.label;
  const turns = from + 1 === board.turns ? `turn ${board.turns}` : `turns ${from + 1} to ${board.turns}`;
  // Its parts: the headings and the widgets, or what was written when it has neither. Without the markup, which says nothing here.
  const plain = (text: string) => oneLine(text.replace(/\*\*|\$/g, ""), 60);
  const parts = things.filter(({ item }) => item.type === "widget" || item.kind === "heading");
  const shown = (parts.length ? parts : things.slice(0, 3)).map(({ item }) => (item.type === "widget" ? `a ${item.widget.kind} "${plain(item.widget.title)}"` : `"${plain(item.text)}"`));
  const what = shown.length ? `On it: ${shown.join(", ")}` : `Said: "${oneLine(said[0].text, 160)}"`;
  return `- ${label ? `On slide ${label} the` : "The"} student worked on a board, "${oneLine(board.title, 80)}" (${turns}). ${oneLine(what, 260)}\n`;
}

/** The board goes back to the slide. The session path gets one line for what was done on it since it was last opened. */
export function closeBoard(boardId: string) {
  const board = getBoard(boardId);
  const from = lastClosed(board.log);
  if (board.turns <= from) return;
  appendLog(boardId, closedLine(board.turns));
  const line = pathLine(board, from);
  if (line) appendPath(board.sessionId, line);
}
