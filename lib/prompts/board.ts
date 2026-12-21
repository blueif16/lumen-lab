// The prompt of a turn on a board (docs/design/board.md, "What he knows"). The system prompt is the session's, exactly as a
// live call has it, so the two share their cached prefix, then the board's own part, whose log only grows at the end. The
// user message is the only part that changes from turn to turn, and it is short.
import fs from "node:fs";
import path from "node:path";
import { rectText, placeText } from "../board/log";
import type { BoardLayout, BoardThing, BoardTurn } from "../board/types";
import { offersOf, valueText, WIDGET_KIT_MD } from "../widgets";
import { SNAPSHOT_LIMITS } from "../widgets/live";
import { oneLine, wishesNote } from "./build";

let md: string | undefined;
export const getBoardMd = () =>
  (md ??= fs.readFileSync(path.join(process.cwd(), "lib/prompts/board.md"), "utf8").trim());

/** `session` is systemFor(session), untouched. Pure, so tests can build it twice and compare. */
export const boardSystem = (session: string, log: string) =>
  `${session}\n\n# Board\n\n${getBoardMd()}\n\n${WIDGET_KIT_MD.trim()}\n\n## On the board so far\n\n${log}`;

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
  /** Step 2: what's happening inside the widgets right now, as the page sent it with this turn (BoardTurn.state). */
  state?: BoardTurn["state"] | null;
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

/**
 * One line for each thing on the board now: what it is, where it is, and how it's doing. A widget that works also says what's
 * happening inside it right now (`now`, from the page) and what his set and call can do with it.
 */
function thingLine({ id, item, rect, status, error }: BoardThing, now?: Record<string, unknown>): string {
  const where = rect ? rectText(rect) : `${placeText(item.place)} (not placed yet)`;
  if (item.type === "write") return `- ${id}, ${item.kind}, ${where}: "${oneLine(item.text, 120)}"`;
  const state = status === "failed" ? `failed: ${oneLine(error ?? "", 160)}` : status === "building" ? "still building" : "ready";
  const line = `- ${id}, ${item.widget.kind} "${oneLine(item.widget.title, 60)}", ${where}, ${state}`;
  if (status === "failed") return line;
  const offers = offersOf(item.widget);
  const values = Object.entries(now ?? {})
    .filter(([name, v]) => name.length <= 40 && (typeof v === "number" || typeof v === "boolean" || typeof v === "string"))
    .slice(0, SNAPSHOT_LIMITS.values)
    .map(([name, v]) => `${name} = ${valueText(typeof v === "string" ? oneLine(v, SNAPSHOT_LIMITS.text) : (v as number | boolean), offers.units[name])}`);
  const can = [
    Object.keys(offers.settable).length ? `set ${Object.keys(offers.settable).join(", ")}` : "",
    offers.actions.length ? `call ${offers.actions.join(", ")}` : "",
  ].filter(Boolean);
  return `${line}${values.length ? `. Now: ${values.join(", ")}` : ""}${can.length ? `. You can ${can.join("; ")}` : ""}`;
}

export function boardUser(a: BoardAsk): string {
  const { input } = a;
  const from = a.slide ? `, opened from slide ${a.slide}` : "";
  const layout = a.layout === "half" ? "half (the slide is in view on the left)" : "full (the slide is out of view)";
  const said = input.text ? `${HOW[input.source]}: "${oneLine(input.text, 2000)}"` : NOTHING[input.source];
  const cut = input.cut ? "\nThey spoke while you were still talking, so they didn't hear the rest of what you were saying." : "";
  const selected = a.selection
    ? `${a.selection.id}${a.selection.text ? `, the words "${oneLine(a.selection.text, 400)}"` : ""}`
    : "nothing";
  // Only for widgets on the board, and only as many as the page may send: the page's word is checked, not trusted.
  const now = a.state ?? {};
  const shown = new Set(a.things.filter((t) => t.item.type === "widget" && Object.hasOwn(now, t.id)).map((t) => t.id).slice(0, SNAPSHOT_LIMITS.widgets));
  const things = a.things.length ? a.things.map((t) => thingLine(t, shown.has(t.id) ? now[t.id] : undefined)).join("\n") : "(nothing yet)";
  const slideLang = a.slide ? `slide ${a.slide}${a.lang ? ` ("${a.lang}")` : ""}` : "this board so far";
  const lang = input.text
    ? `the language of ${input.source === "open" ? "what the board is for" : "the student's words"}, also when the course is in another one`
    : `the language you have used on this board, or else that of ${slideLang}`;
  return `ROLE: board\nBoard "${oneLine(a.title, 80)}"${from}. Turn ${a.turn}. Layout: ${layout}.\n\n${said}${cut}\n\nSelected on the board: ${selected}\n\nOn the board now:\n${things}${wishesNote(a.wishes)}\n\nSpeak and write in ${lang}.`;
}
