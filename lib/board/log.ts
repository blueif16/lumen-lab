// The board's log: one line for each thing that happened on it, oldest first, for his prompt (docs/design/board.md, "What he
// knows"). It is only ever added to at the end, like the session path, so every turn reuses the cached prompt up to the
// last line the turn before it had. Ids of ours never go in here: the things have his own names, and lines have "t3.2".
import { eq, sql } from "drizzle-orm";
import { boards, db, first } from "../db";
import { oneLine } from "../prompts/build";
import type { BoardEvent, BoardLayout, BoardTurn, Marking, Place, Rect, SaidLine, SketchPoint, StreamItem, Stroke, TextSize, WidgetSpec } from "./types";

/** The database does the joining, so lines written at the same moment both get in, in the order they were written. */
export async function appendLog(boardId: string, ...lines: (string | null)[]) {
  const text = lines.filter(Boolean).join("");
  if (text) await db.update(boards).set({ log: sql`${boards.log} || ${text}`, updatedAt: Date.now() }).where(eq(boards.id, boardId));
}

export const readLog = async (boardId: string): Promise<string> =>
  (await first(db.select({ log: boards.log }).from(boards).where(eq(boards.id, boardId)).limit(1)))?.log ?? "";

/* ---------- how places read ---------- */

const quote = (text: string, max: number) => `"${oneLine(text, max)}"`;
const span = (what: string, from: number, size: number) => (size > 1 ? `${what}s ${from}–${from + size - 1}` : `${what} ${from}`);

/** Where a thing is, in columns and rows: "columns 1–6, rows 4–5". */
export const rectText = (r: Rect) => `${span("column", r.col, r.w)}, ${span("row", r.row, r.h)}`;

/** A place as he wrote it: "below f1, 6 wide", "at column 7, row 3, 6 wide and 8 tall". */
export function placeText(p: Place): string {
  const where = p.where === "cell" ? `at column ${p.col}, row ${p.row}` : p.where === "next" ? "next" : `${p.where === "below" ? "below" : "right of"} ${p.of}`;
  return `${where}, ${p.w} wide${p.h ? ` and ${p.h} tall` : ""}`;
}

const layoutText = (layout: BoardLayout) => (layout === "half" ? "half, with the slide in view beside it" : "full screen");

/** What a widget holds, cut short: enough to talk about its questions or controls, not to copy it. */
export const widgetText = (w: WidgetSpec, max = 300) => `a ${w.kind} "${oneLine(w.title, 80)}": ${oneLine(JSON.stringify(w.data), max)}`;

const pointText = (p: SketchPoint) => (typeof p === "string" ? p : Array.isArray(p) ? `[${p.join(", ")}]` : `${p.dx} right and ${p.dy} down of ${p.of}`);
const range = (a: { label: string; from: number; to: number }) => `${a.label ? `"${oneLine(a.label, 40)}" ` : ""}${a.from} to ${a.to}`;

/** A stroke as he wrote it, short: "ramp polygon [1, 8] [9, 8] [9, 3]", 'ball circle rests ramp.1-3 r 0.8 "m"'. */
export function strokeText(s: Stroke): string {
  return [
    s.id, s.draw, s.points?.map(pointText).join(s.draw === "arrow" || s.draw === "line" ? " to " : " "), s.at !== undefined && `at ${pointText(s.at)}`, s.rests && `rests ${s.rests}`,
    s.w && s.h && `${s.w} by ${s.h}`, s.r && `r ${s.r}`, s.ry && `ry ${s.ry}`, s.across && `across ${range(s.across)}`, s.up && `up ${range(s.up)}`, s.fn && `y = ${s.fn}`,
    s.of && `of ${s.of}`, s.between && `from ${s.between[0]} to ${s.between[1]}`, s.on && `on ${s.on}`, s.color && s.color !== "ink" && s.color, s.label && `"${oneLine(s.label, 60)}"`,
  ].filter(Boolean).join(" ");
}
const strokesText = (strokes: readonly Stroke[]) => oneLine(strokes.map(strokeText).join("; "), 1500);

export const MARKED: Record<Marking, string> = { underline: "underlined", ring: "put a ring around", strike: "struck out", highlight: "highlighted", arrow: "drew an arrow from" };

/* ---------- the lines ---------- */

const HOW: Record<Exclude<BoardTurn["input"]["source"], "open" | "job" | "mark">, string> = {
  typed: "typed",
  voice: "said out loud (written down by a machine, so a word can be wrong)",
  option: "pressed",
};

/** What started a turn. */
export function inputLine(turn: number, { source, text, cut }: BoardTurn["input"]): string {
  if (source === "open") return `- Turn ${turn}. The board was opened${text ? ` for ${quote(text, 300)}` : ""}.\n`;
  // Step 2: these start a turn without the student saying anything.
  // Their text is a line of ours that ends a sentence already.
  const own = (t: string) => oneLine(t, 300).replace(/[.!?]$/, "");
  if (source === "job") return `- Turn ${turn}. A widget you asked for is done${text ? `: ${own(text)}` : ""}.\n`;
  if (source === "mark") return `- Turn ${turn}. Something you asked to hear about happened${text ? `: ${own(text)}` : ""}.\n`;
  const did = text ? `${HOW[source]}: ${quote(text, 300)}` : source === "voice" ? "said something that couldn't be written down" : source === "option" ? "pressed a button" : "sent nothing";
  return `- Turn ${turn}. The student ${did}${cut ? ", cutting you off while you were still talking" : ""}.\n`;
}

const SIZE_TEXT: Record<TextSize, string> = { s: "small", m: "its own size", l: "large", xl: "extra large" };

/** What he did. */
export function itemLine(item: StreamItem): string {
  switch (item.type) {
    case "say":
      return `- You said (${item.sayId})${item.at ? ` at ${item.at}` : ""}: ${quote(item.text, 320)}\n`;
    case "write":
      return `- You wrote ${item.id}, a ${item.kind}, ${placeText(item.place)}: ${quote(item.text, 300)}\n`;
    case "widget":
      return `- You put up ${item.id}, ${placeText(item.place)}: ${widgetText(item.widget)}\n`;
    case "sketch":
      return `- You drew ${item.id}, a sketch of ${item.units.join(" by ")} units, ${placeText(item.place)}: ${strokesText(item.strokes)}\n`;
    case "draw":
      return `- You drew more on ${item.id}: ${strokesText(item.strokes)}\n`;
    case "rub":
      return item.strokes ? `- You rubbed out ${item.strokes.map((s) => `${item.id}.${s}`).join(", ")}.\n` : `- You rubbed out your marks on ${item.id}.\n`;
    case "mark":
      return `- You ${MARKED[item.how]} ${item.words ? `${quote(item.words, 80)} in ` : ""}${item.id}${item.to ? ` to ${item.to}` : ""}.\n`;
    case "move":
      return `- You moved ${item.id}: ${placeText(item.place)}.\n`;
    case "size":
      return `- You made the type in ${item.id} ${SIZE_TEXT[item.size]}.\n`;
    case "remove":
      return `- You took ${item.id} off the board.\n`;
    case "layout":
      return `- You switched the board to ${layoutText(item.layout)}.\n`;
    case "return":
      return "- You went back to the slide.\n";
    case "save":
      return `- You saved ${item.id} to their library.\n`;
    case "focus":
      return item.id ? `- You opened ${item.id} large.\n` : "- You closed the large view.\n";
    case "job":
      return `- You asked for ${item.id}, a ${item.kind} "${oneLine(item.title, 80)}", ${placeText(item.place)}: ${quote(item.brief, 300)}\n`;
    case "set":
      return `- You set ${item.id}: ${Object.entries(item.values).map(([k, v]) => `${k} = ${String(v)}`).join(", ")}.\n`;
    case "call":
      return `- You pressed "${oneLine(item.action, 40)}" in ${item.id}.\n`;
  }
}

/** What a widget that's ready offers him: what he can read in it, set, press with call, and hear about. Nothing: no line. */
export function offersLine(id: string, o: { state: string[]; settable: Record<string, unknown>; actions: string[]; marks: string[] }): string | null {
  const parts = [
    o.state.length ? `you can read ${o.state.join(", ")}` : "",
    Object.keys(o.settable).length ? `set ${Object.keys(o.settable).join(", ")}` : "",
    o.actions.length ? `call ${o.actions.join(", ")}` : "",
    o.marks.length ? `and you hear when ${o.marks.join(", ")} fires` : "",
  ].filter(Boolean);
  return parts.length ? `- In ${id} ${parts.join("; ")}.\n` : null;
}

/* ---------- jobs ---------- */

const joinAnd = (parts: string[]) => (parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0] ?? "");
const listOf = (data: Record<string, unknown>, key: string) =>
  (Array.isArray(data[key]) ? (data[key] as unknown[]) : []).filter((x): x is Record<string, unknown> => !!x && typeof x === "object");
const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? oneLine(v, max) : null);

/**
 * What a widget offers, for him to talk about and point at: a lab's controls (each by its id, which is also the name of its
 * value) and readouts, a quiz's questions, the fronts of the cards, and its marks. A kind whose data reads otherwise is
 * quoted, cut short.
 */
export function offersText(w: WidgetSpec): string {
  const named = `a ${w.kind} "${oneLine(w.title, 80)}"`;
  const d = w.data;
  const parts: string[] = [];
  if (w.kind === "lab") {
    const controls = listOf(d, "controls").map((c) => `${str(c.type, 20) ?? "a control"} "${str(c.label, 40) ?? ""}" (${str(c.id, 24) ?? "?"})`);
    const readouts = listOf(d, "readouts").map((r) => `"${str(r.label, 40) ?? str(r.id, 24) ?? ""}"`);
    if (controls.length) parts.push(`controls: ${joinAnd(controls)}`);
    if (readouts.length) parts.push(`it shows ${joinAnd(readouts)}`);
  } else if (w.kind === "quiz") {
    const questions = listOf(d, "questions").map((q) => `"${str(q.question, 80) ?? ""}"`);
    if (questions.length) parts.push(`${questions.length} question${questions.length > 1 ? "s" : ""}: ${questions.join(", ")}`);
  } else if (w.kind === "flashcards") {
    const cards = listOf(d, "cards").map((c) => `"${str(c.front, 40) ?? ""}"`);
    if (cards.length) parts.push(`${cards.length} cards: ${cards.join(", ")}`);
  }
  if (w.marks?.length) parts.push(`marks: ${joinAnd(w.marks.map((m) => m.id))}`);
  return parts.length ? `${named}; ${parts.join("; ")}` : widgetText(w);
}

/** A job is done: its widget is written and checked, and goes up on the board. */
export const jobDoneLine = (id: string, w: WidgetSpec) => `- ${id} is done: ${oneLine(offersText(w), 600)}.\n`;

/** A job couldn't write a widget that passes the check, in two tries. */
export const jobFailedLine = (id: string, why: string) => `- The job for ${id} failed: ${oneLine(why, 300)}\n`;

/** A widget he wrote himself couldn't be made (finishWidget, such as a picture that couldn't be found). */
export const notMadeLine = (id: string, why: string) => `- ${id} couldn't be made: ${oneLine(why, 300)}\n`;

/** The frame reported the job's widget failed, and its one rewrite didn't help. */
export const repairFailedLine = (id: string, error: string, rewrite: string | null) =>
  `- ${id} failed on the page (${oneLine(error, 200)}), and ${rewrite ? `its rewrite didn't work either: ${oneLine(rewrite, 200)}` : "so did its rewrite"}.\n`;

/** Something he wrote that couldn't be used. Nothing else changed because of it. */
export const rejectedLine = (reason: string) => `- Not carried out: ${oneLine(reason, 300)}\n`;

/** Something of his that was carried out in another way than he wrote it. */
export const changedLine = (what: string) => `- ${oneLine(what, 300)}\n`;

export const brokeOffLine = (turn: number, anything: boolean) =>
  anything ? `- (Your reply to turn ${turn} broke off here.)\n` : `- (Turn ${turn} got no reply from you: it broke off before anything came.)\n`;

/** A line's words, as the page counts what was heard: characters in a script written without spaces. */
export function wordsOf(text: string): string[] {
  const t = text.trim();
  return !/\s/.test(t) && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u.test(t) ? [...t] : t.split(/\s+/);
}
const joined = (text: string, words: string[]) => words.join(/\s/.test(text.trim()) ? " " : "");

/** How much of one of his lines they heard, when it isn't simply all of it. */
export function heardLine(line: Pick<SaidLine, "sayId" | "text">, words: number | "all"): string {
  if (words === "all") return `- They heard all of ${line.sayId} after all.\n`;
  if (words === 0) return `- They didn't hear ${line.sayId} at all: ${quote(line.text, 320)}\n`;
  return `- They heard ${line.sayId} only up to ${quote(joined(line.text, wordsOf(line.text).slice(0, words)), 320)}.\n`;
}

/** What the student or the page did on the board. `heard` has its own line (heardLine), because it needs the words; `answered` none. */
export function eventLine(e: Exclude<BoardEvent, { type: "heard" | "answered" }>): string {
  switch (e.type) {
    case "placed":
      return `- ${e.id} landed at ${rectText(e.rect)}.\n`;
    case "moved":
      return `- The student moved ${e.id} to ${rectText(e.rect)}.\n`;
    case "drew":
      return `- The student drew ${e.rect ? `${e.id}, at ${rectText(e.rect)}: ` : `${e.stroke.id} on ${e.id}: `}${oneLine(e.stroke.seen, 200)}.\n`;
    case "rubbed":
      return `- The student rubbed out their line ${e.stroke} on ${e.id}.\n`;
    case "sized":
      return `- The student made the type in ${e.id} ${SIZE_TEXT[e.size]}.\n`;
    case "selected":
      return e.id ? `- The student selected ${e.id}${e.text?.trim() ? `: ${quote(e.text, 200)}` : ""}.\n` : "- The student selected nothing any more.\n";
    case "widget":
      return e.state === "ready" ? `- ${e.id} is ready to use.\n` : `- ${e.id} failed: ${oneLine(e.error || "it gave no reason", 300)}\n`;
    case "pressed":
      switch (e.button) {
        case "return": return '- The student pressed "back to the slide".\n';
        case "full": case "half": return `- The student switched the board to ${layoutText(e.button)}.\n`;
        case "save": return `- The student saved ${e.id ?? "a widget"} to their library.\n`;
        case "focus": return e.id ? `- The student opened ${e.id} large.\n` : "- The student closed the large view.\n";
      }
    // falls through: every button is handled above
    case "mark":
      return `- In ${e.id}: ${oneLine(e.note, 300)}\n`;
  }
}

/* ---------- closing ---------- */

export const closedLine = (turn: number) => `- Closed after turn ${turn}: back to the slide.\n`;

/** The last turn before the board was closed the last time. 0: it hasn't been closed yet. */
export function lastClosed(log: string): number {
  const all = [...log.matchAll(/^- Closed after turn (\d+):/gm)];
  return all.length ? Number(all.at(-1)![1]) : 0;
}
