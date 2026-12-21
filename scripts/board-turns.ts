// A real run of the board with the live model, by hand: a session on the sample deck, a board opened from slide 1 the way the
// student opens one ("Teach me on a board"), and three turns. Prints each item as it arrives, with its time, and per turn
// the times, the items, what was rejected and the prompt's tokens from the calls table.
//   LEARNEASE_DATA_DIR=<a folder of its own> pnpm tsx --env-file=.env.local scripts/board-turns.ts
// The page isn't here, so the script stands in for it between turns: it places each thing with a rough version of the
// board's rules (this script's own, not lib/board/place.ts), says every line was heard, and reports widgets as ready.
import { asc, eq } from "drizzle-orm";
import type { BoardEvent, BoardStreamEvent, BoardTurn, Place, Rect, StreamItem, Thing } from "../lib/board/types";
import { askLive, liveCourse, show, targetsOnSlide } from "./live-courses";

const { db, calls } = await import("../lib/db");
const lib = await import("../lib/sessions");
const store = await import("../lib/board/store");
const { startTurn } = await import("../lib/agents/board");
const { readLog } = await import("../lib/board/log");
const { DATA_DIR } = await import("../lib/db");

const s = (ms: number | null) => (ms === null ? "–" : `${(ms / 1000).toFixed(2)} s`);
let wrong = 0;
const ok = (what: string, yes: boolean) => { console.log(`${yes ? "ok   " : "WRONG"} ${what}`); if (!yes) wrong++; };

console.log(`data: ${DATA_DIR}`);
const courseId = await liveCourse("vla");
const session = await lib.createSession(courseId);
await lib.warmedUp(session.id);
const slide = session.nodes.find((n) => n.label === "1")!;

/* ---------- opening it: the format "Teach me on a board", on slide 1 ---------- */

console.log('\nSlide 1: the student presses "Teach me on a board"');
const asked = await askLive(session.id, { nodeId: slide.id, question: null, format: "board", targets: await targetsOnSlide(courseId, 1) });
for (const step of asked.steps) console.log(`  ${show(step)}`);
const act = asked.steps.flatMap((st) => (st.act?.type === "board" ? [st.act] : []))[0];
ok("the live call opens a board with the act board", !!act);
const boardId = act?.boardId ?? (await store.createBoard({ sessionId: session.id, nodeId: slide.id, title: "What a VLA is" })).id;
const topic = act?.topic ?? "What a VLA is, step by step";
console.log(`  board ${boardId}, layout ${act?.layout ?? "full"}, topic: "${topic}"`);

/* ---------- the page, roughly ---------- */

const rects = new Map<string, Rect>();
const overlaps = (a: Rect, b: Rect) => a.col < b.col + b.w && b.col < a.col + a.w && a.row < b.row + b.h && b.row < a.row + a.h;
let last: Rect | null = null;
/** About 9 characters of text fit a column on one row; a formula takes two rows and a heading one. */
async function place(item: Extract<StreamItem, { type: "write" | "widget" | "move" }>): Promise<Rect> {
  const thing: Thing = (await store.thingOn(boardId, item.id))?.item ?? (item as Thing);
  const p: Place = item.type === "move" ? item.place : thing.place;
  const h = thing.type === "widget" ? (p.h ?? 8)
    : thing.kind === "heading" ? 1 : thing.kind === "formula" ? 2 : Math.max(1, Math.ceil(thing.text.length / (p.w * 9)));
  const of = p.of ? rects.get(p.of) : undefined;
  const bottom = Math.max(1, ...[...rects.values()].map((r) => r.row + r.h));
  let r: Rect =
    p.where === "cell" ? { col: p.col!, row: p.row!, w: p.w, h }
    : p.where === "below" && of ? { col: of.col, row: of.row + of.h, w: p.w, h }
    : p.where === "right" && of && of.col + of.w + p.w - 1 <= 12 ? { col: of.col + of.w, row: of.row, w: p.w, h }
    : last && last.col + last.w + p.w - 1 <= 12 ? { col: last.col + last.w, row: last.row, w: p.w, h }
    : { col: 1, row: bottom, w: p.w, h };
  r = { ...r, col: Math.max(1, Math.min(r.col, 13 - r.w)) };
  rects.delete(item.id);
  while ([...rects.values()].some((o) => overlaps(o, r))) r = { ...r, row: r.row + 1 };
  rects.set(item.id, r);
  last = r;
  return r;
}

/* ---------- the turns ---------- */

interface Measured { firstItemMs: number | null; firstSayMs: number | null; totalMs: number; items: StreamItem[]; rejected: string[]; promptTokens: number | null; cachedTokens: number | null }

async function turn(input: BoardTurn["input"], events: BoardEvent[]): Promise<Measured> {
  console.log(`\n=== ${input.source}: "${input.text}"`);
  const t0 = performance.now();
  const since = () => Math.round(performance.now() - t0);
  const m: Measured = { firstItemMs: null, firstSayMs: null, totalMs: 0, items: [], rejected: [], promptTokens: null, cachedTokens: null };
  let number = 0;
  const { finished, turn: n } = await startTurn(boardId, { input, events }, (e: BoardStreamEvent) => {
    const at = `${String(since()).padStart(6)} ms`;
    if (e.type === "item") {
      const it = e.item;
      m.firstItemMs ??= since();
      if (it.type === "say") m.firstSayMs ??= since();
      m.items.push(it);
      const what = it.type === "say" ? `say ${it.sayId}${it.at ? ` @${it.at}` : ""} [${it.face}]: ${it.text}`
        : it.type === "write" ? `write ${it.id} ${it.kind} ${JSON.stringify(it.place)}: ${it.text}`
        : it.type === "widget" ? `widget ${it.id} ${it.widget.kind} "${it.widget.title}" ${JSON.stringify(it.place)} data ${JSON.stringify(it.widget.data).length} chars`
        : JSON.stringify(it);
      console.log(`${at}  ${++number}. ${what}`);
    } else if (e.type === "item.rejected") {
      m.rejected.push(e.reason);
      console.log(`${at}  REJECTED: ${e.reason}`);
    } else if (e.type === "error") console.log(`${at}  ERROR: ${e.message}`);
  });
  await finished;
  m.totalMs = since();
  await new Promise((r) => setTimeout(r, 50)); // the call's row is written right after it ends
  const call = (await db.select().from(calls).where(eq(calls.nodeKey, `${boardId}#${n}`)).orderBy(asc(calls.createdAt))).at(-1);
  m.promptTokens = call?.promptTokens ?? null;
  m.cachedTokens = call?.cachedPromptTokens ?? null;
  const says = m.items.filter((i) => i.type === "say");
  console.log(`--- turn ${n}: first item ${s(m.firstItemMs)}, first say ${s(m.firstSayMs)}, all ${s(m.totalMs)}; ${m.items.length} items (${says.length} says), ${m.rejected.length} rejected; prompt ${m.promptTokens} tokens, ${m.cachedTokens} cached; ${call?.completionTokens} written by ${call?.servedModel}`);
  ok(`turn ${n} starts with a say`, m.items[0]?.type === "say");
  ok(`turn ${n} has nothing rejected`, !m.rejected.length);
  for (const it of says) if (it.text.split(/\s+/).length > 40) ok(`${it.sayId} is one or two short sentences (${it.text.split(/\s+/).length} words)`, false);
  return m;
}

/** What the page would report after a turn: where things went, that every line was heard, and widgets ready. */
async function pageAfter(items: StreamItem[]): Promise<BoardEvent[]> {
  const out: BoardEvent[] = [];
  for (const it of items) {
    if (it.type === "write" || it.type === "widget" || it.type === "move") out.push({ type: "placed", id: it.id, rect: await place(it) });
    if (it.type === "remove") rects.delete(it.id);
    if (it.type === "say") out.push({ type: "heard", sayId: it.sayId!, words: "all" });
    if (it.type === "widget") out.push({ type: "widget", id: it.id, state: "ready", error: null });
  }
  return out;
}

const runs: Measured[] = [];
runs.push(await turn({ source: "open", text: topic }, []));
runs.push(await turn({ source: "typed", text: "why does it write a whole chunk of future joint targets instead of one at a time?" }, await pageAfter(runs[0].items)));
runs.push(await turn({ source: "typed", text: "show me with a lab" }, await pageAfter(runs[1].items)));
const lastEvents = await pageAfter(runs[2].items);
await store.applyEvents(boardId, lastEvents);

console.log("\nWhere things are (this script's rough placing):");
for (const t of await store.thingsOn(boardId)) console.log(`  ${t.id.padEnd(8)} ${t.item.type === "widget" ? `${t.item.widget.kind} "${t.item.widget.title}"` : t.item.kind}  col ${t.rect?.col} row ${t.rect?.row} w ${t.rect?.w} h ${t.rect?.h}`);
ok("the third turn puts up a lab", runs[2].items.some((i) => i.type === "widget" && i.widget.kind === "lab"));

const before = (await lib.getSession(session.id)).p2;
await store.applyEvents(boardId, [{ type: "pressed", button: "return", id: null }]);
console.log(`\nSession path line on closing:\n${(await lib.getSession(session.id)).p2.slice(before.length)}`);
console.log(`The board's log:\n${await readLog(boardId)}`);

console.log("turn | first item | first say | all | items | rejected | prompt | cached");
runs.forEach((m, i) => console.log(`${i + 1} | ${s(m.firstItemMs)} | ${s(m.firstSayMs)} | ${s(m.totalMs)} | ${m.items.length} | ${m.rejected.length} | ${m.promptTokens} | ${m.cachedTokens}`));
console.log(wrong ? `\n${wrong} WRONG` : "\nall ok");
process.exit(0);
