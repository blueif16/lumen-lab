// One turn on a board (docs/design/board.md, "One turn"): one model call writes {"items": [...]}, and each item is checked,
// saved and sent on the moment it closes. Plain server code, like the orchestrator: nothing here depends on the client still
// listening, so a turn whose page has gone is still finished and saved.
import { preparedTurn } from "../tour/board";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { appendLog, brokeOffLine, changedLine, inputLine, readLog, rejectedLine } from "../board/log";
import {
  applyEvents, findBoard, finishTurn, getBoard, nextTurn, saveItem, selectionOn, thingsOn, TURN_QUIET_MS, unheardBefore,
} from "../board/store";
import { changedBy, layoutSketch, newSketch, splitPart, strokesIn } from "../board/sketch";
import { bareTex, findTerm, inText } from "../board/terms";
import { strokeSchema, boardItemSchema, BOARD_COLUMNS, BOARD_ITEMS, type BoardStreamEvent, type BoardThing, type BoardTurn, type Place, type StateValue, type StreamItem, type Stroke, type WrittenItem } from "../board/types";
import { db, first, nodes } from "../db";
import { sleep, takeTry } from "../db/shared";
import { helpFor } from "../danger";
import { callModel } from "../model";
import { fromDocument, putIn } from "../passages/part";
import { getPrefs, ownerOfSession } from "../prefs";
import { boardSystem, boardUser } from "../prompts/board";
import { learnerNote } from "../recall/learner";
import { awayFrom, failed, type Away } from "../service";
import { affinityKey, getSession, systemFor } from "../sessions";
import { checkWidget, offersOf } from "../widgets";
import { inOrder } from "./context";
import { helpAfter } from "./help";
import { JsonStream } from "./json-stream";

// COPY: what the student is told when a turn on the board brought nothing, and when they've asked too much at once.
export const TURN_FAILED = "Something went wrong on the board. Try it again.";
export const TOO_MANY_TURNS = "At most 12 questions a minute on a board. Wait a few seconds and ask again.";

/* ---------- what the model is held to ---------- */

/** Only the shape: the limits are checked when each item closes, so a long text is never cut off in the middle of a word. */
export function shapeOnly(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(shapeOnly);
  if (!schema || typeof schema !== "object") return schema;
  const LIMITS = new Set(["minLength", "maxLength", "pattern", "minimum", "maximum", "minItems", "maxItems", "propertyNames", "format"]);
  return Object.fromEntries(Object.entries(schema).filter(([k]) => !LIMITS.has(k)).map(([k, v]) => [k === "oneOf" ? "anyOf" : k, shapeOnly(v)]));
}
/**
 * Every widget he writes says its marks, as it says its title: `[]` when there are none. Optional, the model skipped them
 * while promising out loud to tell the student when something happened (seen live, 3 of 7 runs, Dec 20). The page and the
 * checks still take a widget without marks.
 */
export function marksAsked(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(marksAsked);
  if (!schema || typeof schema !== "object") return schema;
  const o = Object.fromEntries(Object.entries(schema).map(([k, v]) => [k, marksAsked(v)])) as Record<string, unknown>;
  const props = o.properties as Record<string, unknown> | undefined;
  if (props && "kind" in props && "data" in props && "marks" in props && Array.isArray(o.required) && !o.required.includes("marks")) {
    o.required = [...o.required, "marks"];
  }
  return o;
}

/** Only the items he may write now (BOARD_ITEMS): the others are in the contract for step 2 and not offered yet. */
const offered = boardItemSchema.options.filter((o) => BOARD_ITEMS.includes(o.shape.type.value));
export const BOARD_SCHEMA = marksAsked(shapeOnly(
  z.toJSONSchema(z.object({ items: z.array(z.union(offered as unknown as [z.ZodType, ...z.ZodType[]])) })),
)) as Record<string, unknown>;

/* ---------- checking an item ---------- */

const WIDGET_ROWS = 8;

/** What the item does to what's on the board now: the item to carry out, what was changed to make it work, or why it can't be. */
export async function readItem(raw: unknown, boardId: string): Promise<{ item: WrittenItem; changed: string[] } | string> {
  const name = (r: unknown) => {
    const { type, id } = (r && typeof r === "object" ? r : {}) as { type?: unknown; id?: unknown };
    return `${typeof type === "string" ? type : "an item"}${typeof id === "string" ? ` ${id}` : ""}`;
  };
  const changed: string[] = [];
  const mended = mendDrawing(raw, changed);
  if ("wrong" in mended) return mended.wrong;
  const parsed = boardItemSchema.safeParse(mended.item);
  if (!parsed.success) return `${name(raw)}: ${parsed.error.issues.map((i) => `${i.path.join(".") || "it"} ${i.message}`).join("; ")}`;
  if (!BOARD_ITEMS.includes(parsed.data.type)) return `${name(raw)}: "${parsed.data.type}" isn't an item you can write`;
  let item = parsed.data;
  const on = new Map((await thingsOn(boardId)).map((t) => [t.id, t]));
  const there = (id: string) => on.get(id);

  switch (item.type) {
    case "say": {
      // A thing that isn't there can't be pointed at, and it still helps to hear the sentence.
      // Pointing at a stroke that isn't in the sketch points at the sketch.
      if (item.at) {
        const { id, part } = splitPart(item.at), thing = there(id);
        const isThere = !!thing && (!part || (thing.item.type === "sketch" ? strokesIn(thing.item).includes(part) : false));
        if (!isThere) item = { ...item, at: thing?.item.type === "sketch" ? id : null };
      }
      break;
    }
    case "sketch": {
      const fixed = fixPlace({ ...item.place, h: null }, item.id, false, there);
      const read = readStrokes(newSketch({ ...item, place: fixed.place }), item.strokes, changed);
      if (typeof read === "string") return `sketch ${item.id}: nothing could be drawn: ${read}`;
      item = { ...item, place: { ...item.place, h: null }, strokes: read };
      break;
    }
    case "draw": {
      const thing = there(item.id);
      if (!thing) return `draw ${item.id}: there is no ${item.id} on the board; a new drawing is a sketch, with a place`;
      if (thing.item.type !== "sketch" || thing.item.kind === "pen") return `draw ${item.id}: ${item.id} isn't a sketch of yours; mark it instead, or start a sketch`;
      const pens = new Set(thing.item.strokes.flatMap((s) => (s.draw === "pen" ? [s.id] : [])));
      const mine = item.strokes.filter((s) => !pens.has(s.id));
      if (mine.length < item.strokes.length) changed.push(`${item.id}: ${[...pens].filter((id) => item.type === "draw" && item.strokes.some((s) => s.id === id)).join(", ")} is the student's own line, so it stays as it is`);
      const read = mine.length ? readStrokes(changedBy(thing.item, { ...item, strokes: mine }), mine, changed) : "every name in it is a line of the student's";
      if (typeof read === "string") return `draw ${item.id}: nothing could be drawn: ${read}`;
      item = { ...item, strokes: read };
      break;
    }
    case "rub": {
      const thing = there(item.id);
      if (!thing) return `rub ${item.id}: there is no ${item.id} on the board`;
      if (item.strokes) {
        const names = [...(thing.item.type === "sketch" ? strokesIn(thing.item) : []), ...(thing.item.marks ?? []).flatMap((m) => (m.by === "student" ? [m.id] : []))];
        const own = item.strokes.map((s) => (s.startsWith(`${thing.id}.`) ? s.slice(thing.id.length + 1) : s)), found = own.filter((s) => names.includes(s));
        if (!found.length) return `rub ${item.id}: there is no ${own.join(", ") || "stroke"} in ${item.id}${names.length ? `; it has ${names.join(", ")}` : ""}`;
        if (found.length < own.length) changed.push(`${item.id}: there is no ${own.filter((s) => !names.includes(s)).join(", ")} in it, so only ${found.join(", ")} was rubbed out`);
        item = { ...item, strokes: found };
      } else if (!thing.item.marks?.some((m) => m.by === "him")) return `rub ${item.id}: there are no marks of yours on ${item.id}`;
      break;
    }
    case "mark": {
      const read = readMark(item, there);
      if (typeof read === "string") return read;
      item = read.item;
      changed.push(...read.changed);
      break;
    }
    case "widget": {
      const check = checkWidget(item.widget);
      if (check.ok) {
        item = { ...item, widget: check.spec };
        break;
      }
      // A picture is only words to make it from; there is nothing a job could write better.
      if (item.widget.kind === "image") return `widget ${item.id}: ${check.issues.join("; ")}`;
      // Otherwise the turn has already said it's coming, so it mustn't simply vanish: a job writes it again, from what he
      // wrote and what was wrong with it (in the real runs, 1 quiz of his in 4 was refused and nothing came up).
      changed.push(`${item.id}: it couldn't be used as you wrote it (${check.issues.join("; ")}), so a job is writing it again from what you wrote`);
      item = { type: "job", id: item.id, place: item.place, kind: item.widget.kind, title: item.widget.title, brief: rewriteBrief(item.widget.data, check.issues) };
      break;
    }
    case "move":
    case "size":
    case "remove":
    case "save": {
      // Every thing on the board can be saved, text and formulas as well as widgets (docs/design/widgets.md, "Decided").
      const thing = there(item.id);
      if (!thing) return `${item.type} ${item.id}: there is no ${item.id} on the board`;
      if (item.type === "save" && thing.item.type === "widget" && thing.job && !Object.keys(thing.item.widget.data).length) {
        return `save ${item.id}: its job hasn't written it yet`;
      }
      break;
    }
    case "focus":
      if (item.id && !there(item.id)) return `focus ${item.id}: there is no ${item.id} on the board`;
      break;
    case "set":
    case "call": {
      const read = readTool(item, there(item.id));
      if (typeof read === "string") return read;
      item = read.item;
      changed.push(...read.changed);
      break;
    }
  }
  if (item.type === "write" || item.type === "widget" || item.type === "sketch" || item.type === "job" || item.type === "move") {
    const fixed = fixPlace(item.place, item.id, item.type === "widget" || item.type === "job", there);
    if (fixed.why) changed.push(`${item.id}: ${fixed.why}`);
    item = { ...item, place: fixed.place };
  }
  return { item, changed };
}

/**
 * A drawing's strokes are looked at one by one before the item is: one that is written wrong is left out, and he is told, while
 * the rest is drawn. Taking away a stroke ("remove s1.ball") is rubbing it out.
 */
function mendDrawing(raw: unknown, changed: string[]): { item: unknown } | { wrong: string } {
  if (!raw || typeof raw !== "object") return { item: raw };
  const item = raw as Record<string, unknown>;
  if (item.type === "remove" && typeof item.id === "string" && /^[\w-]+\.[\w-]+$/.test(item.id)) {
    const { id, part } = splitPart(item.id);
    return { item: { type: "rub", id, strokes: [part] } };
  }
  if ((item.type !== "sketch" && item.type !== "draw") || !Array.isArray(item.strokes)) return { item: raw };
  const names = new Set<string>(), why: string[] = [];
  const strokes = item.strokes.flatMap((s): Stroke[] => {
    const read = strokeSchema.safeParse(s);
    const id = s && typeof s === "object" && typeof (s as { id?: unknown }).id === "string" ? (s as { id: string }).id : "a stroke";
    if (!read.success) { why.push(`${id} wasn't drawn: ${read.error.issues.map((i) => `${i.path.join(".") || "it"} ${i.message}`).join("; ")}`); return []; }
    let name = read.data.id;
    for (let n = 2; names.has(name); n++) name = `${read.data.id}-${n}`;
    if (name !== read.data.id) why.push(`${id} was there twice, so the second one is called ${name}`);
    names.add(name);
    return [{ ...read.data, id: name }];
  });
  if (!strokes.length) return { wrong: `${item.type} ${String(item.id)}: ${why.join("; ") || "it has no strokes"}` };
  if (why.length) changed.push(`${String(item.id)}: ${why.join("; ")}`);
  return { item: { ...item, strokes } };
}

/** The strokes that can be drawn in the sketch they belong to. What can't be, and what may not be what he meant, he is told. */
function readStrokes(sketch: BoardThing["item"], strokes: Stroke[], changed: string[]): Stroke[] | string {
  if (sketch.type !== "sketch") return "it isn't a sketch";
  const { dropped, notes } = layoutSketch(sketch), mine = new Set(strokes.map((s) => s.id));
  const lost = dropped.filter((d) => mine.has(d.id));
  const read = strokes.filter((s) => !lost.some((d) => d.id === s.id));
  if (!read.length) return lost.map((d) => `${d.id}: ${d.why}`).join("; ");
  changed.push(...lost.map((d) => `${sketch.id}: ${d.id} wasn't drawn: ${d.why}`), ...notes.filter((n) => mine.has(n.slice(0, n.search(/[: ]/)))).map((n) => `In ${sketch.id}, ${n}`));
  return read;
}

/** His mark: what it goes on is there, and so are the words, exactly as they stand. */
function readMark(item: Extract<WrittenItem, { type: "mark" }>, there: (id: string) => BoardThing | undefined): { item: Extract<WrittenItem, { type: "mark" }>; changed: string[] } | string {
  const changed: string[] = [];
  const missing = (ref: string): string | null => {
    const { id, part } = splitPart(ref), thing = there(id);
    if (!thing) return `there is no ${id} on the board`;
    if (!part) return null;
    if (thing.item.type !== "sketch") return `${id} has no part "${part}"; only a sketch has named strokes`;
    return strokesIn(thing.item).includes(part) ? null : `there is no ${part} in ${id}; it has ${strokesIn(thing.item).join(", ")}`;
  };
  const wrong = missing(item.id);
  if (wrong) return `mark ${item.id}: ${wrong}`;
  if (item.how === "arrow") {
    if (!item.to) return `mark ${item.id}: an arrow needs "to", the thing it goes to`;
    const nowhere = item.to === item.id ? "it goes from and to the same thing" : missing(item.to);
    if (nowhere) return `mark ${item.id}: ${nowhere}`;
  } else item = { ...item, to: null };
  const thing = there(splitPart(item.id).id)!.item;
  if (item.words) {
    const { words } = item;
    if (thing.type === "write") {
      const found = thing.kind === "formula" ? findTerm(bareTex(thing.text), words) : inText(thing.text, words);
      if (!found) return `mark ${item.id}: "${words}" isn't in ${item.id}, which says "${thing.text.slice(0, 200)}"; copy the words from there, or make words null to mark all of it`;
    } else {
      const named = thing.type === "sketch" ? thing.strokes.find((s) => s.draw !== "pen" && !s.rubbed && s.label && inText(s.label, words)) : undefined;
      changed.push(`${item.id}: words can be marked only in what you wrote, so ${named ? `${item.id}.${named.id}` : "all of it"} was marked`);
      item = { ...item, words: null, ...(named && { id: `${splitPart(item.id).id}.${named.id}` }) };
    }
  }
  return { item, changed };
}

/** His set and call: the widget is there and works, and has that control or action. A number outside its range is put inside it. */
function readTool(item: Extract<WrittenItem, { type: "set" | "call" }>, thing: BoardThing | undefined): { item: WrittenItem; changed: string[] } | string {
  const { id } = item;
  if (!thing) return `${item.type} ${id}: there is no ${id} on the board`;
  if (thing.item.type !== "widget") return `${item.type} ${id}: ${id} is ${thing.item.type === "sketch" ? "a drawing" : "text"}, not a widget`;
  if (thing.status === "failed") return `${item.type} ${id}: ${id} failed, so there is nothing to ${item.type === "set" ? "set" : "press"} in it`;
  const offers = offersOf(thing.item.widget);
  const aKind = `${thing.item.widget.kind === "image" ? "an" : "a"} ${thing.item.widget.kind}`;
  if (item.type === "call") {
    if (!offers.actions.includes(item.action)) {
      return `call ${id}: ${id} has no action "${item.action}"; ${offers.actions.length ? `it has ${offers.actions.join(", ")}` : `${aKind} has none`}`;
    }
    return { item, changed: [] };
  }
  const names = Object.keys(offers.settable);
  if (!names.length) return `set ${id}: ${aKind} has nothing to set`;
  const entries = Object.entries(item.values);
  if (!entries.length) return `set ${id}: values is empty`;
  const values: Record<string, StateValue> = {};
  const changed: string[] = [];
  for (const [name, value] of entries) {
    const takes = offers.settable[name];
    if (!takes) return `set ${id}: ${id} has no control "${name}"; it has ${names.join(", ")}`;
    if (takes.type === "boolean") {
      if (typeof value !== "boolean") return `set ${id}: ${name} is a toggle and takes true or false`;
      values[name] = value;
      continue;
    }
    if (typeof value !== "number") return `set ${id}: ${name} takes a number`;
    const inside = Math.min(takes.max, Math.max(takes.min, value));
    if (inside !== value) changed.push(`${id}: ${name} goes from ${takes.min} to ${takes.max}, so it was set to ${inside}, not ${value}.`);
    values[name] = inside;
  }
  return { item: { ...item, values }, changed };
}

/** The brief for a job that writes again a widget of his the check refused: what was wrong, then as much of it as fits. */
export function rewriteBrief(data: unknown, issues: string[]): string {
  const MAX = 800;
  const head = `He wrote this himself and the check refused it: ${issues.join("; ")}. Keep what he wrote and fix only that. What he wrote: `.slice(0, MAX - 40);
  const body = JSON.stringify(data) ?? "";
  return head + (head.length + body.length <= MAX ? body : `${body.slice(0, MAX - head.length - 1)}…`);
}

/** A place the page can carry out as it is. Whatever had to change is said, so he can do it right the next time. */
function fixPlace(p: Place, self: string, isWidget: boolean, there: (id: string) => unknown): { place: Place; why: string | null } {
  const whys: string[] = [];
  let place: Place = p;
  if ((p.where === "below" || p.where === "right") && (!p.of || p.of === self || !there(p.of))) {
    whys.push(`its place was ${p.where} ${p.of ?? "nothing"}, which isn't on the board, so it went next`);
    place = { ...place, where: "next" };
  }
  if (p.where === "cell" && (p.col === null || p.row === null)) {
    whys.push("its cell had no column or row, so it went next");
    place = { ...place, where: "next" };
  }
  if (place.where !== "below" && place.where !== "right") place = { ...place, of: null };
  if (place.where !== "cell") place = { ...place, col: null, row: null };
  if (place.where === "cell" && place.col! + place.w - 1 > BOARD_COLUMNS) {
    whys.push(`${place.w} wide from column ${place.col} runs off the board, so it is ${BOARD_COLUMNS - place.col! + 1} wide`);
    place = { ...place, w: BOARD_COLUMNS - place.col! + 1 };
  }
  if (isWidget && place.h === null) {
    whys.push(`a widget needs a height, so it got ${WIDGET_ROWS} rows`);
    place = { ...place, h: WIDGET_ROWS };
  }
  return { place, why: whys.length ? `${whys.join("; ")}.` : null };
}

/* ---------- one turn ---------- */

export interface TurnRun {
  turn: number;
  /** Settles when the turn is over and saved. Never rejects. */
  finished: Promise<{ away: boolean }>;
}

// Per-process state, across route bundles and hot reloads: the last turn each board has on this server.
interface State { queue: Map<string, Promise<unknown>> }
const state: State = ((globalThis as unknown as { __learneaseBoardTurns?: State }).__learneaseBoardTurns ??= { queue: new Map() });

const TURNS_PER_MINUTE = 12;
/** Counts this turn, or says no when the board has had its turns for this minute. Counted in Postgres, so across servers. */
export const takeTurnSlot = (boardId: string, now = Date.now()): Promise<boolean> => takeTry(`turn:${boardId}`, TURNS_PER_MINUTE, 60_000, now);

/** How often a turn looks whether the one before it is over, and how long that one may show no sign of life before it counts as cut off. */
export const turnWait = { pollMs: 250, quietMs: TURN_QUIET_MS };

/**
 * Waits until the turn before is over, wherever it runs: boards.turn_done. A turn on this server waits for the one before it
 * here first (startTurn), so this is one read then. A turn before that has changed nothing on the board for a while (its
 * log, things, said lines and turn_done all move with it) was cut off, and this one goes on.
 */
async function turnBefore(boardId: string, turn: number) {
  let seen = "", since = Date.now();
  for (;;) {
    const board = await findBoard(boardId);
    if (!board || board.turnDone >= turn - 1) return;
    const mark = `${board.turnDone} ${board.updatedAt}`;
    if (mark !== seen) [seen, since] = [mark, Date.now()];
    else if (Date.now() - since > turnWait.quietMs) return;
    await sleep(turnWait.pollMs);
  }
}

/**
 * What the page reported is applied at once, because it is about things that are saved already. The turn itself waits for
 * the one before it on this board, which the student may have just talked over: its items still land, and this turn's prompt
 * has to see them. Throws an HttpError before anything starts.
 */
export async function startTurn(boardId: string, { input, events, state: widgets }: BoardTurn, emit: (e: BoardStreamEvent) => void): Promise<TurnRun> {
  await getBoard(boardId);
  await applyEvents(boardId, events);
  const turn = await nextTurn(boardId);
  const safeEmit = (e: BoardStreamEvent) => {
    try { emit(e); } catch { /* the page is gone; the work goes on */ }
  };
  safeEmit({ type: "accepted", turn });
  const before: Promise<unknown> = state.queue.get(boardId) ?? Promise.resolve();
  const finished = before
    .then(() => turnBefore(boardId, turn))
    .then(() => runTurn(boardId, turn, input, safeEmit, widgets))
    .catch((e) => {
      console.error(`board ${boardId} turn ${turn} failed:`, e);
      safeEmit({ type: "error", message: TURN_FAILED });
      return false;
    })
    .then(async (away) => {
      await finishTurn(boardId, turn).catch((e) => console.error(`board ${boardId} turn ${turn}: not marked over:`, e));
      if (state.queue.get(boardId) === finished) state.queue.delete(boardId);
      safeEmit({ type: "done", turn });
      return { away };
    });
  state.queue.set(boardId, finished);
  return { turn, finished };
}

/**
 * A turn's first word comes after about 1 s, and after 4 s when the router picks a slower model (measured Dec 20). One call in
 * about twenty wrote nothing at all until its 45 s limit. Tests shorten this.
 */
export const timing = { firstWordMs: 8_000 };

/** A board goes on for longer than an answer and has more room for what the student's own document says. */
const DOCUMENT_CHARS = 5_000;

const langOf = (html: string) => html.match(/<section\b[^>]*\slang=["']?([\w-]+)/i)?.[1] ?? null;

/** Whether nothing came of it because the model couldn't be reached. The page hears that with the failure, so he can say so at once. */
async function runTurn(boardId: string, turn: number, input: BoardTurn["input"], emit: (e: BoardStreamEvent) => void, widgets?: BoardTurn["state"]): Promise<boolean> {
  if (input.cut) await unheardBefore(boardId, turn);
  const board = await getBoard(boardId);
  const session = await getSession(board.sessionId);
  const node = board.nodeId ? await first(db.select({ label: nodes.label, title: nodes.title, html: nodes.html, slideId: nodes.slideId }).from(nodes).where(eq(nodes.id, board.nodeId)).limit(1)) : undefined;
  // What they ask, or else what the board is for. Begun here, so that it's there when the other reads are.
  const own = fromDocument(session.courseId, { question: input.text || board.title, slide: node, chars: DOCUMENT_CHARS });
  // How they're doing in this course, begun here too. Without it he teaches all the same.
  const learner = learnerNote(session.id).catch((e) => { console.error(`board ${boardId}: no record of the learner:`, e); return ""; });
  // Read before this turn's own line goes in: the next turn's prompt is this one with everything after it added.
  const system = boardSystem(await systemFor(session), await readLog(boardId));
  const user = putIn(boardUser({
    turn, title: board.title, slide: node?.label ?? null, lang: node ? langOf(node.html) : null, layout: board.layout, input,
    selection: await selectionOn(boardId), things: await thingsOn(boardId), wishes: (await getPrefs(await ownerOfSession(session.id))).wishes ?? null,
    learner: await learner, state: widgets ?? null,
  }), await own);
  await appendLog(boardId, inputLine(turn, input));

  // The tour's board answers its two prepared asks at once (lib/tour/board.ts).
  const ready = preparedTurn(board.title, input.text);
  if (ready) {
    for (const [i, raw] of ready.entries()) {
      const item: StreamItem = { ...raw, turn, seq: i + 1, ...(raw.type === "say" && { sayId: `t${turn}.${i + 1}` }) };
      await saveItem(boardId, item);
      emit({ type: "item", item });
    }
    return false;
  }

  let seq = 0, says = 0, whole = false, written = 0, away: Away | null = null;
  // A mark is his to take up or not: a whole reply with nothing in it is his choice then, and not a reply that failed.
  const quiet = () => input.source === "mark" && whole && !written;
  // A reply without a single usable item is asked for once more, because nobody has seen anything of it yet. Somebody who
  // writes that they're in danger doesn't wait for that, nor for a model that thinks first: the help words stand ready (./help.ts).
  const [tries, waitMs] = helpFor(input.text ?? "") ? [1, helpAfter.ms] : [2, timing.firstWordMs];
  for (let attempt = 0; attempt < tries && !seq && !quiet(); attempt++) {
    const problems: string[] = [];
    written = 0;
    // Each item is checked against the board as the ones before it left it, so they are read and saved one at a time, in order.
    const items = inOrder();
    const take = (raw: unknown) => {
      written++;
      items.add(async () => {
        const read = await readItem(raw, boardId);
        if (typeof read === "string") {
          await appendLog(boardId, rejectedLine(read));
          emit({ type: "item.rejected", turn, reason: read });
          return;
        }
        const item: StreamItem = { ...read.item, turn, seq: ++seq, ...(read.item.type === "say" && { sayId: `t${turn}.${++says}` }) };
        await saveItem(boardId, item);
        await appendLog(boardId, ...read.changed.map(changedLine));
        emit({ type: "item", item });
      });
    };
    const stream = new JsonStream({ items: take }, (problem) => problems.push(problem));
    // A call that hasn't written a word by now has hung, and asking again is faster than waiting for its own time limit.
    const hung = new AbortController();
    const watch = setTimeout(() => hung.abort(), waitMs);
    try {
      const { record } = await callModel({
        role: "board", system, user, schema: BOARD_SCHEMA, affinityKey: affinityKey(session), packVersion: session.packVersion,
        nodeKey: `${boardId}#${turn}`, signal: hung.signal, onBegin: () => { if (tries > 1) clearTimeout(watch); }, onDelta: (t) => { clearTimeout(watch); stream.push(t); },
      });
      whole = record.status === "ok" && stream.complete;
      away = null;
    } catch (e) {
      // It was given up on here, so only this knows that the model didn't answer.
      const silent = hung.signal.aborted ? `no first word after ${waitMs} ms` : null;
      away = (silent ? await failed("model", { text: silent }, { cause: e }) : awayFrom(e))?.state ?? null;
      problems.push(silent ?? (e as Error).message);
      whole = false;
      if (!hung.signal.aborted) attempt++; // callModel has already tried again
    } finally {
      clearTimeout(watch);
    }
    await items.done();
    if (problems.length) console.error(`board ${boardId} turn ${turn}:`, problems.join(" | "));
  }
  if (!whole) await appendLog(boardId, brokeOffLine(turn, seq > 0));
  if (!seq && !quiet()) emit({ type: "error", message: TURN_FAILED, ...(away && { away }) });
  return !seq && !!away;
}
