// Boards in the database (docs/design/board.md): the board, the things on it as they are now, every line he said on it, and its log.
// Everything that changes a board goes through here, and each change writes its line into the log.
import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { customAlphabet } from "nanoid";
import { canSee, type OwnerId } from "../account/owner";
import { boardJobs, boards, boardSaid, boardThings, db, first, nodes, sessions, type Executor } from "../db";
import { oneLine } from "../prompts/build";
import { appendPath, HttpError } from "../sessions";
import { recordTry } from "../widgets/answers";
import { offersOf } from "../widgets/offers";
import { penLines, penOn, penSketch } from "./ink";
import { changedBy, newSketch, splitPart, strokesIn } from "./sketch";
import { appendLog, closedLine, eventLine, heardLine, itemLine, lastClosed, offersLine, wordsOf } from "./log";
import { MOST_PEN_LINES, type AnyThing, type Board, type BoardEvent, type BoardLayout, type BoardThing, type BoardView, type JobProgress, type Rect, type SaidLine, type StreamItem, type Thing, type WidgetSpec } from "./types";

// COPY: what the student is told when a board isn't there, or isn't theirs.
export const NO_BOARD = "This board doesn't exist.";

// lib/ids.ts has no prefix for boards yet, so they get one here, from the same alphabet.
const make = customAlphabet("0123456789abcdefghijkmnpqrstuvwxyz", 12);
export const newBoardId = () => `b_${make()}`;

export type BoardRow = typeof boards.$inferSelect;
const toBoard = ({ log, seq, turnDone, selection, ...board }: BoardRow): Board => {
  void [log, seq, turnDone, selection]; // his and the server's, not the page's
  return board;
};

/* ---------- boards ---------- */

export async function createBoard({ sessionId, nodeId, title, layout = "full" }: { sessionId: string; nodeId: string | null; title: string; layout?: BoardLayout }): Promise<Board> {
  const now = Date.now();
  const [row] = await db.insert(boards).values({ id: newBoardId(), sessionId, nodeId, title: oneLine(title, 80), layout, createdAt: now, updatedAt: now }).returning();
  return toBoard(row);
}

/** The same with an id of the caller's, made once: null when a board with that id is there already. */
export async function createBoardOnce(id: string, { sessionId, nodeId, title }: { sessionId: string; nodeId: string | null; title: string }): Promise<Board | null> {
  const now = Date.now();
  const [row] = await db.insert(boards).values({ id, sessionId, nodeId, title: oneLine(title, 80), createdAt: now, updatedAt: now }).onConflictDoNothing().returning();
  return row ? toBoard(row) : null;
}

export const findBoard = async (id: string): Promise<BoardRow | undefined> => first(db.select().from(boards).where(eq(boards.id, id)).limit(1));

export async function getBoard(id: string): Promise<BoardRow> {
  const board = await findBoard(id);
  if (!board) throw new HttpError(404, NO_BOARD);
  return board;
}

/** A board `who` may open: one in a study session of theirs. Anyone else's is as if it didn't exist. */
export async function ownBoard(id: string, who: OwnerId): Promise<BoardRow> {
  const board = await findBoard(id);
  const session = board && await first(db.select({ ownerId: sessions.ownerId }).from(sessions).where(eq(sessions.id, board.sessionId)).limit(1));
  if (!board || !session || !canSee(session.ownerId, who)) throw new HttpError(404, NO_BOARD);
  return board;
}

/** The boards on this slide that something happened on, oldest first. One that was made and never opened doesn't count. */
export const boardsOn = async (sessionId: string, nodeId: string): Promise<Board[]> =>
  (await db.select().from(boards).where(and(eq(boards.sessionId, sessionId), eq(boards.nodeId, nodeId), gt(boards.turns, 0)))
    .orderBy(asc(boards.createdAt), asc(boards.seq))).map(toBoard);

export const setLayout = async (id: string, layout: BoardLayout) => {
  await db.update(boards).set({ layout, updatedAt: Date.now() }).where(eq(boards.id, id));
};

/** Counts one more turn and gives its number: one statement, so two turns never get the same one. */
export async function nextTurn(id: string): Promise<number> {
  const [row] = await db.update(boards).set({ turns: sql`${boards.turns} + 1`, updatedAt: Date.now() }).where(eq(boards.id, id)).returning({ turns: boards.turns });
  return row.turns;
}

/** The turn is over, so the next one on this board may start (lib/agents/board.ts, startTurn). */
export async function finishTurn(id: string, turn: number) {
  await db.update(boards).set({ turnDone: sql`greatest(${boards.turnDone}, ${turn})` }).where(eq(boards.id, id));
}

/**
 * What the act `board` opens: a new board on this slide for "new", or one of this session's boards by its id. One for each
 * answer; null for any other, and for an id that isn't this session's, so the step keeps only its sentence.
 */
export function opensBoard(sessionId: string, nodeId: string) {
  let opened = false;
  return async ({ board, layout, topic }: { board: string; layout: BoardLayout; topic: string }): Promise<string | null> => {
    if (opened) return null;
    const ref = board.trim();
    let id: string | null = null;
    if (ref.toLowerCase() === "new") id = (await createBoard({ sessionId, nodeId, title: topic, layout })).id;
    else {
      const there = await findBoard(ref);
      if (there?.sessionId === sessionId) {
        await setLayout(there.id, layout);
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
export const thingsOn = async (boardId: string): Promise<BoardThing[]> =>
  (await withJobs().where(and(eq(boardThings.boardId, boardId), eq(boardThings.removed, 0))).orderBy(asc(boardThings.seq)))
    .map((r) => toThing(r.board_things, r.board_jobs));

/** A thing of any kind, drawings too. */
export const anyOn = async (boardId: string, id: string): Promise<BoardThing | undefined> => {
  const row = await first(withJobs().where(and(eq(boardThings.boardId, boardId), eq(boardThings.id, id), eq(boardThings.removed, 0))).limit(1));
  return row && toThing(row.board_things, row.board_jobs);
};
/** A text or a widget, for whoever has nothing to do with drawings (jobs, the live scripts). */
export const thingOn = async (boardId: string, id: string): Promise<(BoardThing & { item: Thing }) | undefined> => {
  const there = await anyOn(boardId, id);
  return there && there.item.type !== "sketch" ? { ...there, item: there.item } : undefined;
};

/** The job that writes the widget `id`, if a job writes it. */
export const jobOn = async (boardId: string, id: string): Promise<JobRow | undefined> =>
  first(db.select().from(boardJobs).where(and(eq(boardJobs.boardId, boardId), eq(boardJobs.id, id))).limit(1));

export const saidOn = async (boardId: string): Promise<SaidLine[]> =>
  (await db.select().from(boardSaid).where(eq(boardSaid.boardId, boardId)).orderBy(asc(boardSaid.turn), asc(boardSaid.seq))).map(toSaid);

/** A turn that has changed nothing on its board for this long (its log, things, said lines and turn_done all move with it) was cut off. */
export const TURN_QUIET_MS = 60_000;

export async function boardView(id: string): Promise<BoardView> {
  // Read first: a turn that ends in between brings a thing too much then, never one too few.
  const row = await getBoard(id);
  const done = Date.now() - row.updatedAt > TURN_QUIET_MS ? row.turns : row.turnDone;
  return { board: toBoard(row), things: await thingsOn(id), said: await saidOn(id), done };
}

/* ---------- his items ---------- */

const without = ({ turn, seq, sayId, ...item }: StreamItem) => {
  void [turn, seq, sayId];
  return item;
};

/** Changes a thing that is there. Its row is held meanwhile: the student may draw on a drawing while he does, and neither line
 *  may be lost. `to` gives what changes, null when nothing is left of it. Gives whether it was there. */
const changeThing = (boardId: string, id: string, to: (item: AnyThing, rect: Rect | null) => { item: AnyThing; rect?: Rect | null } | null): Promise<boolean> =>
  db.transaction(async (tx) => {
    const at = and(eq(boardThings.boardId, boardId), eq(boardThings.id, id), eq(boardThings.removed, 0));
    const [there] = await tx.select({ item: boardThings.item, rect: boardThings.rect }).from(boardThings).where(at).limit(1).for("update");
    if (!there) return false;
    const next = to(there.item, there.rect);
    await tx.update(boardThings).set({ ...(next ?? { removed: 1 }), updatedAt: Date.now() }).where(at);
    return true;
  });

/** Carries out one checked item and writes its line. Writing an id that is there already replaces that thing. */
export async function saveItem(boardId: string, item: StreamItem) {
  const now = Date.now();
  const thing = (id: string) => and(eq(boardThings.boardId, boardId), eq(boardThings.id, id));
  switch (item.type) {
    case "say":
      await db.insert(boardSaid).values({ boardId, sayId: item.sayId!, turn: item.turn, text: item.text, at: item.at, heard: null })
        .onConflictDoUpdate({ target: [boardSaid.boardId, boardSaid.sayId], set: { text: item.text, at: item.at, heard: null } });
      break;
    case "write":
    case "widget":
    case "sketch":
    case "job": {
      // A thing that comes back after it was taken off goes to the end, where it is new.
      await db.delete(boardThings).where(and(thing(item.id), eq(boardThings.removed, 1)));
      const there = await anyOn(boardId, item.id);
      const thingItem: AnyThing = item.type === "job" ? await jobThing(boardId, item, there) : item.type === "sketch" ? newSketch(item) : without(item) as Thing;
      const row = { item: thingItem, rect: null, status: item.type === "write" || item.type === "sketch" ? "ready" as const : "building" as const, error: null, turn: item.turn, removed: 0, updatedAt: now };
      await db.insert(boardThings).values({ boardId, id: item.id, ...row }).onConflictDoUpdate({ target: [boardThings.boardId, boardThings.id], set: row });
      // What he writes himself over a job's widget ends that job.
      if (item.type !== "job") await db.delete(boardJobs).where(and(eq(boardJobs.boardId, boardId), eq(boardJobs.id, item.id)));
      break;
    }
    case "draw":
    case "rub":
    case "mark": {
      await changeThing(boardId, splitPart(item.id).id, (there) => ({ item: changedBy(there, without(item) as typeof item) }));
      break;
    }
    case "move":
      await changeThing(boardId, item.id, (there) => ({ item: { ...there, place: item.place }, rect: null }));
      break;
    case "size":
      await changeThing(boardId, item.id, (there) => ({ item: { ...there, size: item.size } }));
      break;
    case "remove":
      await db.update(boardThings).set({ removed: 1, updatedAt: now }).where(thing(item.id));
      break;
    case "layout":
      await setLayout(boardId, item.layout);
      break;
    default: // return, save and focus are the page's to carry out
      break;
  }
  await appendLog(boardId, itemLine(item));
  if (item.type === "return") await closeBoard(boardId);
}

/* ---------- jobs: widgets written in a thread of their own ---------- */

/**
 * What a job item puts on the board: a widget that is building, in the place he gave. The same id again, with a widget of
 * the same kind that a job wrote, is a change in that job's thread, and the widget stays as it is until the new one is in.
 * Anything else there (text, another kind, nothing) starts a new job.
 */
async function jobThing(boardId: string, item: Extract<StreamItem, { type: "job" }>, there: BoardThing | undefined): Promise<Thing> {
  const now = Date.now();
  const job = await jobOn(boardId, item.id);
  const change = !!job && !!there?.job && there.item.type === "widget" && job.kind === item.kind;
  const fields = { kind: item.kind, title: item.title, brief: item.brief, place: item.place, turn: item.turn, updatedAt: now };
  const at = and(eq(boardJobs.boardId, boardId), eq(boardJobs.id, item.id));
  if (change) {
    // A run that is on it now keeps its state; the page's request for the change waits for it.
    await db.update(boardJobs).set({ ...fields, ...(!isActive(job, now) && { state: "waiting" as const, stage: null, attempts: 0, runner: null }) }).where(at);
    return { ...(there.item as Extract<Thing, { type: "widget" }>), place: item.place };
  }
  await db.delete(boardJobs).where(at);
  await db.insert(boardJobs).values({ boardId, id: item.id, ...fields, state: "waiting", createdAt: now });
  return { type: "widget", id: item.id, place: item.place, widget: { kind: item.kind, title: item.title, data: {} } };
}

/**
 * How long a run may go without touching its job before it counts as gone: while waiting for a place, and while writing. A
 * job's run is a Workflow run (lib/agents/board-job-flow.ts) whose steps touch it while they work; between the page's request
 * and its first step, and between two steps, the World's queue hands it on, which can take a few seconds on Vercel.
 */
export const jobLeases = { waitingMs: 30_000, writingMs: 30_000 };

/** Whether a request is working on this job now. */
export function isActive(job: Pick<JobRow, "runner" | "state" | "updatedAt">, now = Date.now()): boolean {
  if (!job.runner) return false;
  if (job.state === "writing") return job.updatedAt > now - jobLeases.writingMs;
  if (job.state === "waiting") return job.updatedAt > now - jobLeases.waitingMs;
  return false;
}

/**
 * A widget is written and checked, or made: it takes the place of what was there, and the frame says when it's ready.
 * `ex`: a transaction it is part of, which then holds the thing's row until it ends.
 */
export async function putWidget(boardId: string, id: string, widget: WidgetSpec, ex: Executor = db): Promise<boolean> {
  const at = and(eq(boardThings.boardId, boardId), eq(boardThings.id, id), eq(boardThings.removed, 0));
  const [there] = await ex.select({ item: boardThings.item }).from(boardThings).where(at).limit(1).for("update");
  if (there?.item.type !== "widget") return false;
  await ex.update(boardThings).set({ item: { ...there.item, widget }, status: "building", error: null, updatedAt: Date.now() }).where(at);
  return true;
}

/** It couldn't be given a widget that works. */
export async function failWidget(boardId: string, id: string, error: string) {
  await db.update(boardThings).set({ status: "failed", error: error.slice(0, 300), updatedAt: Date.now() })
    .where(and(eq(boardThings.boardId, boardId), eq(boardThings.id, id), eq(boardThings.removed, 0)));
}

/* ---------- what the page tells us ---------- */

/** What the student has selected on the board: it stays until they select something else, also across turns. */
export const selectionOn = async (boardId: string) =>
  (await first(db.select({ selection: boards.selection }).from(boards).where(eq(boards.id, boardId)).limit(1)))?.selection ?? null;

/** Applies what the page reports, in order, and writes a line for each. Things that aren't on the board are passed over. */
export async function applyEvents(boardId: string, events: BoardEvent[]) {
  const now = Date.now();
  for (const e of events) {
    switch (e.type) {
      case "placed":
      case "moved": {
        if (!(await anyOn(boardId, e.id))) continue;
        await db.update(boardThings).set({ rect: e.rect, updatedAt: now }).where(and(eq(boardThings.boardId, boardId), eq(boardThings.id, e.id)));
        await appendLog(boardId, eventLine(e));
        break;
      }
      case "sized": {
        const there = await anyOn(boardId, e.id);
        if (!there) continue;
        await db.update(boardThings).set({ item: { ...there.item, size: e.size }, updatedAt: now }).where(and(eq(boardThings.boardId, boardId), eq(boardThings.id, e.id)));
        await appendLog(boardId, eventLine(e));
        break;
      }
      case "drew":
      case "rubbed": {
        // The page stops them there and says so.
        if (e.type === "drew" && penLines(await thingsOn(boardId)).length >= MOST_PEN_LINES) continue;
        const there = await changeThing(boardId, e.id, (was, rect) => { const item = penOn(was, e, rect); return item && { item, ...(e.type === "drew" && e.rect && { rect: e.rect }) }; });
        if (!there) {
          if (e.type !== "drew" || !e.rect) continue;
          // A drawing of their own, on an empty part of the board.
          await db.delete(boardThings).where(and(eq(boardThings.boardId, boardId), eq(boardThings.id, e.id)));
          const { turns } = await getBoard(boardId);
          await db.insert(boardThings).values({ boardId, id: e.id, item: penSketch(e.id, e.rect, { ...e.stroke, draw: "pen" }), rect: e.rect, status: "ready", error: null, turn: turns, removed: 0, updatedAt: now });
        }
        await appendLog(boardId, eventLine(e));
        break;
      }
      case "selected": {
        const there = e.id ? await anyOn(boardId, e.id) : undefined;
        if (e.id && !there) continue;
        // A stroke of a sketch is selected by its name.
        const part = there?.item.type === "sketch" && e.text && strokesIn(there.item).includes(e.text.trim()) ? `${e.id}.${e.text.trim()}` : null;
        await db.update(boards).set({ selection: e.id ? { id: part ?? e.id, text: part ? null : e.text?.trim() || null } : null }).where(eq(boards.id, boardId));
        await appendLog(boardId, eventLine(part ? { ...e, id: part, text: null } : e));
        break;
      }
      case "widget": {
        const there = await anyOn(boardId, e.id);
        if (there?.item.type !== "widget" || there.status === e.state) continue;
        await db.update(boardThings).set({ status: e.state, error: e.state === "failed" ? e.error?.slice(0, 300) || null : null, updatedAt: now })
          .where(and(eq(boardThings.boardId, boardId), eq(boardThings.id, e.id)));
        // A job's widget that failed goes back to its job, which rewrites it once; he hears of it from the job if that fails too.
        if (!(there.job && e.state === "failed")) await appendLog(boardId, eventLine(e), e.state === "ready" ? offersLine(e.id, offersOf(there.item.widget)) : null);
        break;
      }
      case "mark":
        // A mark that fired while the student's own turn was coming: it goes in with theirs.
        if ((await anyOn(boardId, e.id))?.item.type !== "widget") continue;
        await appendLog(boardId, eventLine(e));
        break;
      case "answered": {
        // Kept for the person, not in the log: he reads how it went in the widget's state, and in the record of this learner.
        const there = await anyOn(boardId, e.id);
        if (there?.item.type === "widget") await recordTry(there.item.widget, e, { boardId, thingId: e.id });
        break;
      }
      case "heard":
        await heard(boardId, e.sayId, e.words);
        break;
      case "pressed":
        if (e.button === "full" || e.button === "half") await setLayout(boardId, e.button);
        await appendLog(boardId, eventLine(e));
        if (e.button === "return") await closeBoard(boardId);
        break;
    }
  }
}

/** Keeps how much of a line they heard. All of it is what's expected, so only something else gets a line in the log. */
async function heard(boardId: string, sayId: string, words: number | "all") {
  const at = and(eq(boardSaid.boardId, boardId), eq(boardSaid.sayId, sayId));
  const row = await first(db.select().from(boardSaid).where(at).limit(1));
  if (!row) return;
  const value = words === "all" || words >= wordsOf(row.text).length ? -1 : words;
  if (row.heard === value) return;
  await db.update(boardSaid).set({ heard: value }).where(at);
  if (value !== -1 || row.heard !== null) await appendLog(boardId, heardLine(row, value === -1 ? "all" : value));
}

/**
 * The student talked over him: every line of the turn before that the page hasn't said anything about was never played,
 * because the page drops what he hadn't said yet. Those count as not heard.
 */
export async function unheardBefore(boardId: string, turn: number) {
  const open = await db.select().from(boardSaid).where(and(eq(boardSaid.boardId, boardId), eq(boardSaid.turn, turn - 1), isNull(boardSaid.heard)))
    .orderBy(asc(boardSaid.seq));
  for (const row of open) await heard(boardId, row.sayId, 0);
}

/* ---------- closing ---------- */

/** What was done on the board since it was last closed, as a line of the session path. null: nothing was. */
export async function pathLine(board: BoardRow, from: number): Promise<string | null> {
  const things = (await thingsOn(board.id)).filter((t) => t.turn > from);
  const said = (await saidOn(board.id)).filter((s) => s.turn > from);
  if (!things.length && !said.length) return null;
  const label = board.nodeId && (await first(db.select({ label: nodes.label }).from(nodes).where(eq(nodes.id, board.nodeId)).limit(1)))?.label;
  const turns = from + 1 === board.turns ? `turn ${board.turns}` : `turns ${from + 1} to ${board.turns}`;
  // Its parts: the headings and the widgets, or what was written when it has neither. Without the markup, which says nothing here.
  const plain = (text: string) => oneLine(text.replace(/\*\*|\$/g, ""), 60);
  const parts = things.filter(({ item }) => item.type === "widget" || item.kind === "heading" || item.kind === "sketch");
  const shown = (parts.length ? parts : things.slice(0, 3)).map(({ item }) => (item.type === "widget" ? `a ${item.widget.kind} "${plain(item.widget.title)}"`
    : item.type === "sketch" ? (item.kind === "pen" ? "a drawing of the student's" : `a drawing (${oneLine(strokesIn(item).join(", "), 60)})`) : `"${plain(item.text)}"`));
  const what = shown.length ? `On it: ${shown.join(", ")}` : `Said: "${oneLine(said[0].text, 160)}"`;
  return `- ${label ? `On slide ${label} the` : "The"} student worked on a board, "${oneLine(board.title, 80)}" (${turns}). ${oneLine(what, 260)}\n`;
}

/** The board goes back to the slide. The session path gets one line for what was done on it since it was last opened. */
export async function closeBoard(boardId: string) {
  const board = await getBoard(boardId);
  const from = lastClosed(board.log);
  if (board.turns <= from) return;
  await appendLog(boardId, closedLine(board.turns));
  const line = await pathLine(board, from);
  if (line) await appendPath(board.sessionId, line);
}
