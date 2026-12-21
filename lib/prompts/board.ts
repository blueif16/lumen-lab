// The prompt of a turn on a board (docs/design/board.md, "What he knows"). The system prompt is the session's, exactly as a
// live call has it, so the two share their cached prefix, then the board's own part, whose log only grows at the end. The
// user message is the only part that changes from turn to turn, and it is short.
import fs from "node:fs";
import path from "node:path";
import { rectText, placeText } from "../board/log";
import { COLUMN_PX, ROW_PX, type BoardLayout, type BoardThing, type BoardTurn, type Place, type WidgetKind } from "../board/types";
import { IMAGE_GUIDE_MD } from "../images/guide";
import { WIDGET_KIT_MD } from "../widgets";
import { oneLine, wishesNote } from "./build";

let md: string | undefined;
export const getBoardMd = () =>
  (md ??= fs.readFileSync(path.join(process.cwd(), "lib/prompts/board.md"), "utf8").trim());

/** `session` is systemFor(session), untouched. Pure, so tests can build it twice and compare. */
export const boardSystem = (session: string, log: string) =>
  `${session}\n\n# Board\n\n${getBoardMd()}\n\n${WIDGET_KIT_MD.trim()}\n\n${IMAGE_GUIDE_MD.trim()}\n\n## On the board so far\n\n${log}`;

export interface BoardAsk {
  turn: number;
  title: string;
  /** The label of the slide it was opened from. null: a board of its own. */
  slide: string | null;
  /** The language of that slide, when it says. */
  lang: string | null;
  layout: BoardLayout;
  input: BoardTurn["input"];
  selection: { id: string; text: string | null } | null;
  things: BoardThing[];
  /** How this student wants it, from Prefs. */
  wishes: string | null;
}

const HOW: Record<BoardTurn["input"]["source"], string> = {
  open: "The board has just been opened for this",
  typed: "The student typed",
  voice: "The student said out loud, and a machine wrote it down, so a word can be wrong",
  option: "The student pressed a button that says",
  job: "A widget you asked for is done",
  mark: "Something you asked to hear about happened in a widget",
};

const NOTHING: Record<BoardTurn["input"]["source"], string> = {
  open: "The board has just been opened again.",
  typed: "The student sent nothing.",
  voice: "The student said something that couldn't be written down.",
  option: "The student pressed a button.",
  job: "A widget you asked for is done.",
  mark: "Something you asked to hear about happened in a widget.",
};

/** A board opened for the first time without a word on what for: not "again", which would make it a board they came back to. */
const FIRST_OPEN = "The board has just been opened, without saying what for.";

/** One line for each thing on the board now: what it is, where it is, and how it's doing. */
function thingLine({ id, item, rect, status, error, job }: BoardThing): string {
  const where = rect ? rectText(rect) : `${placeText(item.place)} (not placed yet)`;
  if (item.type === "write") return `- ${id}, ${item.kind}, ${where}: "${oneLine(item.text, 120)}"`;
  const state = status === "failed" ? `failed: ${oneLine(error ?? "", 160)}`
    : status === "ready" ? "ready"
    : job && (job.state === "waiting" || job.state === "writing") ? "its job is writing it" : "still building";
  return `- ${id}, ${item.widget.kind} "${oneLine(item.widget.title, 60)}", ${where}, ${state}`;
}

export function boardUser(a: BoardAsk): string {
  const { input } = a;
  const from = a.slide ? `, opened from slide ${a.slide}` : "";
  const layout = a.layout === "half" ? "half (the slide is in view on the left)" : "full (the slide is out of view)";
  const said = input.text ? `${HOW[input.source]}: "${oneLine(input.text, 2000)}"`
    : input.source === "open" && a.turn === 1 ? FIRST_OPEN : NOTHING[input.source];
  const cut = input.cut ? "\nThey spoke while you were still talking, so they didn't hear the rest of what you were saying." : "";
  const selected = a.selection
    ? `${a.selection.id}${a.selection.text ? `, the words "${oneLine(a.selection.text, 400)}"` : ""}`
    : "nothing";
  const things = a.things.length ? a.things.map(thingLine).join("\n") : "(nothing yet)";
  const slideLang = a.slide ? `slide ${a.slide}${a.lang ? ` ("${a.lang}")` : ""}` : "this board so far";
  const lang = input.text
    ? `the language of ${input.source === "open" ? "what the board is for" : "the student's words"}, also when the course is in another one`
    : `the language you have used on this board, or else that of ${slideLang}`;
  return `ROLE: board\nBoard "${oneLine(a.title, 80)}"${from}. Turn ${a.turn}. Layout: ${layout}.\n\n${said}${cut}\n\nSelected on the board: ${selected}\n\nOn the board now:\n${things}${wishesNote(a.wishes)}\n\nSpeak and write in ${lang}.`;
}

/* ---------- a job: one widget he asked for, written in a thread of its own ---------- */

// The job's system prompt is the board turn's (boardSystem), byte for byte, so it comes from the cache. What it is to write
// goes in its own messages, from lib/prompts/board-job.md.
let jobMd: Record<string, string> | undefined;
const jobParts = () => (jobMd ??= Object.fromEntries(
  fs.readFileSync(path.join(process.cwd(), "lib/prompts/board-job.md"), "utf8").split(/^<!-- (\w+) -->$/m).slice(1)
    .flatMap((part, i, all) => (i % 2 ? [] : [[part, all[i + 1].trim()]])),
));
const fill = (part: string, values: Record<string, string | number>) =>
  jobParts()[part].replace(/\{(\w+)\}/g, (whole, key: string) => (key in values ? String(values[key]) : whole));

export interface JobOrder { id: string; kind: WidgetKind; title: string; brief: string; place: Place }

/** The job's first message: what to write, from which brief, for how much room. */
export function jobFirst({ id, kind, title, brief, place }: JobOrder): string {
  const h = place.h ?? 8;
  return fill("first", { id, kind, title: oneLine(title, 80), brief: oneLine(brief, 800), w: place.w, h, width: place.w * COLUMN_PX, height: h * ROW_PX });
}
/** The same id again with a new brief. */
export const jobChange = (id: string, brief: string) => fill("change", { id, brief: oneLine(brief, 800) });
/** The frame reported that the widget failed. */
export const jobRepair = (id: string, error: string) => fill("repair", { id, error: oneLine(error, 300) });
/** What checkWidget found. */
export const jobCheck = (issues: string[]) => fill("check", { issues: issues.map((i) => oneLine(i, 200)).join("; ") });
/** A reply that wasn't whole JSON. */
export const jobBroken = (why: string) => fill("broken", { why });

export interface JobMessage { role: "user" | "assistant"; content: string }

/**
 * callModel sends one user message, so the thread goes in as one: its messages in order, each reply quoted. The first
 * message comes first and never changes, so a later call reuses the cache up to its end.
 */
export const jobUser = (thread: JobMessage[]): string =>
  thread.map((m) => (m.role === "user" ? m.content : fill("reply", { reply: m.content }))).join("\n\n");
