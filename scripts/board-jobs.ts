// A real run of the board's job threads with the live model, by hand: a session on the sample deck, a board on slide 1, and
// turns that call for widgets, then a second board opened without a question. Like the page, it starts each job through its
// route the moment the job item arrives, so the job writes while the turn goes on; it runs every widget in a real frame
// (scripts/board-frame.ts), sends a job the frame's error when one fails, so its thread repairs it, and when the jobs of a
// turn work it starts the short turn (source "job") in which he introduces them. A widget he writes himself goes through the
// route too ({}), as the page will. Prints, per turn and per widget: the times, how many passed checkWidget the first time
// and why the others didn't, how they did in the frame, repairs, and every call's prompt and cached tokens.
//   LEARNEASE_DATA_DIR=<a folder of its own> pnpm tsx --env-file=.env.local scripts/board-jobs.ts [out.json] [shots folder]
// The page isn't here, so between turns the script stands in for it: it places things roughly, says every line was heard,
// and reports each widget as its frame did.
import fs from "node:fs";
import { asc, eq, like } from "drizzle-orm";
import path from "node:path";
import type { BoardEvent, BoardTurn, JobStreamEvent, Rect, StreamItem, WidgetSpec } from "../lib/board/types";
import { openFrames, type FrameResult } from "./board-frame";
import { liveCourse } from "./live-courses";

const { db, calls, DATA_DIR } = await import("../lib/db");
const { images } = await import("../lib/db/schema");
const lib = await import("../lib/sessions");
const store = await import("../lib/board/store");
const { startTurn } = await import("../lib/agents/board");
const { readLog } = await import("../lib/board/log");
const route = await import("../app/api/boards/[id]/jobs/[jobId]/route");

const s = (ms: number | null | undefined) => (ms === null || ms === undefined ? "–" : `${(ms / 1000).toFixed(2)} s`);
const out = process.argv[2] ?? null;
const shots = process.argv[3] ?? null;
let wrong = 0;
const ok = (what: string, yes: boolean) => { console.log(`${yes ? "ok   " : "WRONG"} ${what}`); if (!yes) wrong++; };

console.log(`data: ${DATA_DIR}`);
const courseId = await liveCourse("vla");
const session = await lib.createSession(courseId);
await lib.warmedUp(session.id);
const slide = session.nodes.find((n) => n.label === "1")!;
let boardId = (await store.createBoard({ sessionId: session.id, nodeId: slide.id, title: "How a VLA turns what it sees into motion" })).id;
console.log(`board ${boardId} on slide 1 of "VLAs in one sitting"`);
const frames = await openFrames(session.tokens, shots);

/* ---------- a job, through its route, as the page runs it ---------- */

interface Ask {
  /** All times from the moment it was asked. */
  firstProgressMs: number | null; titleMs: number | null; controlsMs: number | null; drawingMs: number | null; endMs: number | null;
  result: "widget" | "failed" | "error" | null; error: string | null; widget: WidgetSpec | null; attempts: number;
}
interface JobRun extends Ask {
  id: string; kind: string; turn: number; own: boolean; place: { w: number; h: number | null };
  firstTry: boolean; why: string[];
  /** How the widget did in a real frame, and, if it failed there, the repair it was sent and how that did. */
  frame: FrameResult | null;
  repair: (Ask & { frame: FrameResult | null }) | null;
  /** When the rewrite failed too: the page's second {error}, to which the job gives up and says so in the log. */
  gaveUp: Ask | null;
  calls: { promptTokens: number | null; cachedTokens: number | null; ttftMs: number | null; totalMs: number; written: number | null; model: string; status: string }[];
}
/** What the page last saw of it: a widget that works, or the frame's error. */
const finalFrame = (j: JobRun) => j.repair ? j.repair.frame : j.frame;

/** One request to the job route and its stream, as the page reads it. */
async function ask(id: string, body: object): Promise<Ask> {
  const t0 = performance.now();
  const since = () => Math.round(performance.now() - t0);
  const run: Ask = { firstProgressMs: null, titleMs: null, controlsMs: null, drawingMs: null, endMs: null, result: null, error: null, widget: null, attempts: 0 };
  const res = await route.POST(new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: boardId, jobId: id }) });
  if (!res.ok || !res.body) {
    run.result = "error";
    run.error = `${res.status} ${await res.text()}`;
    return run;
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let cut: number;
    while ((cut = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, cut);
      buf = buf.slice(cut + 2);
      const data = block.split("\n").find((l) => l.startsWith("data: "));
      if (!data) continue; // only a sign that it's still there
      const e = JSON.parse(data.slice(6)) as JobStreamEvent;
      const at = since();
      if (e.type === "progress") {
        run.firstProgressMs ??= at;
        run.attempts = Math.max(run.attempts, e.job.attempts);
        if (e.job.stage === "title") run.titleMs ??= at;
        if (e.job.stage === "controls") run.controlsMs ??= at;
        if (e.job.stage === "drawing") run.drawingMs ??= at;
        console.log(`      ${String(at).padStart(6)} ms  job ${id}: ${e.job.state}${e.job.stage ? ` ${e.job.stage}` : ""} (try ${e.job.attempts})${e.job.stage === "title" ? ` "${e.title}"` : ""}${e.job.stage === "controls" ? ` [${e.controls?.at(-1)}]` : ""}`);
      } else if (e.type === "widget") {
        run.result = "widget";
        run.widget = e.widget;
        run.endMs = at;
        console.log(`      ${String(at).padStart(6)} ms  job ${id}: WIDGET ${e.widget.kind} "${e.widget.title}", data ${JSON.stringify(e.widget.data).length} chars`);
      } else if (e.type === "failed" || e.type === "error") {
        run.result = e.type === "failed" ? "failed" : "error";
        run.error = e.type === "failed" ? e.error : e.message;
        run.endMs = at;
        console.log(`      ${String(at).padStart(6)} ms  job ${id}: ${e.type.toUpperCase()}: ${run.error}`);
      }
    }
  }
  return run;
}

/** A picture has no frame: it works when its asset was made and its file is there (the page shows it with ImageWidget). */
async function pictureOf(id: string, widget: WidgetSpec, ms: number | null): Promise<FrameResult> {
  const asset = (widget.data as { asset?: string }).asset;
  const row = asset ? (await db.select().from(images).where(eq(images.id, asset)).limit(1))[0] : undefined;
  const file = row?.file ? path.join(DATA_DIR, row.file) : null;
  const ok = row?.status === "ready" && !!file && fs.existsSync(file) && fs.statSync(file).size > 0;
  console.log(`      picture ${id}: ${ok ? "READY" : "FAILED"}: ${row?.source} by ${row?.model}, ${row?.width}×${row?.height}, ${row?.bytes} bytes, made in ${row?.ms} ms (${JSON.stringify(row?.request)})`);
  return { state: ok ? "ready" : "failed", error: ok ? null : `picture ${row?.status ?? "missing"}`, ms: ms ?? 0, shot: file, after: null };
}

async function frameOf(id: string, widget: WidgetSpec, place: { w: number; h: number | null }) {
  if (widget.kind === "image") return pictureOf(id, widget, null);
  const f = await frames.run(id, widget, place);
  console.log(`      frame ${id}: ${f.state.toUpperCase()} in ${f.ms} ms${f.error ? `: ${f.error}` : ""}`);
  return f;
}

/** A job, as the page runs it: the brief the moment its item arrives, its widget in a frame, and the frame's error back. */
async function runJob(item: Extract<StreamItem, { type: "job" }> | Extract<StreamItem, { type: "widget" }>, turn: number): Promise<JobRun> {
  const own = item.type === "widget";
  const first = await ask(item.id, own ? {} : { brief: item.brief });
  const run: JobRun = {
    ...first, id: item.id, kind: own ? item.widget.kind : item.kind, turn, own, place: { w: item.place.w, h: item.place.h },
    firstTry: false, why: [], frame: null, repair: null, gaveUp: null, calls: [],
  };
  if (run.widget) run.frame = run.widget.kind === "image" ? await pictureOf(item.id, run.widget, run.endMs) : await frameOf(item.id, run.widget, run.place);
  if (!own && run.frame?.state === "failed") {
    const repair = await ask(item.id, { error: run.frame.error });
    run.repair = { ...repair, frame: repair.widget ? await frameOf(item.id, repair.widget, run.place) : null };
    // The page sends every failure of a job's widget: the job decides whether to rewrite it.
    if (run.repair.frame?.state === "failed") run.gaveUp = await ask(item.id, { error: run.repair.frame.error });
  }
  const job = own ? null : (await store.jobOn(boardId, item.id))!;
  run.firstTry = run.result === "widget" && (own || run.attempts === 1);
  run.why = (job?.thread ?? []).filter((m) => m.role === "user" && /^(It didn't pass the check|Your reply broke off)/.test(m.content)).map((m) => m.content.split("\n")[0]);
  await new Promise((r) => setTimeout(r, 50)); // a call's row is written right after it ends
  run.calls = own ? [] : (await db.select().from(calls).where(like(calls.nodeKey, `${boardId}/${item.id}#%`)).orderBy(asc(calls.createdAt))).map((c) => ({
    promptTokens: c.promptTokens, cachedTokens: c.cachedPromptTokens, ttftMs: c.clientTtftMs, totalMs: c.totalMs, written: c.completionTokens, model: c.servedModel, status: c.status,
  }));
  return run;
}

/* ---------- the page, roughly ---------- */

const rects = new Map<string, Rect>();
const overlaps = (a: Rect, b: Rect) => a.col < b.col + b.w && b.col < a.col + a.w && a.row < b.row + b.h && b.row < a.row + a.h;
let last: Rect | null = null;
async function place(id: string): Promise<Rect | null> {
  const thing = await store.thingOn(boardId, id);
  if (!thing) return null;
  const p = thing.item.place;
  const h = thing.item.type === "widget" ? (p.h ?? 8) : thing.item.kind === "heading" ? 1 : thing.item.kind === "formula" ? 2 : Math.max(1, Math.ceil(thing.item.text.length / (p.w * 9)));
  const of = p.of ? rects.get(p.of) : undefined;
  const bottom = Math.max(1, ...[...rects.values()].map((r) => r.row + r.h));
  let r: Rect =
    p.where === "cell" ? { col: p.col!, row: p.row!, w: p.w, h }
    : p.where === "below" && of ? { col: of.col, row: of.row + of.h, w: p.w, h }
    : p.where === "right" && of && of.col + of.w + p.w - 1 <= 12 ? { col: of.col + of.w, row: of.row, w: p.w, h }
    : last && last.col + last.w + p.w - 1 <= 12 ? { col: last.col + last.w, row: last.row, w: p.w, h }
    : { col: 1, row: bottom, w: p.w, h };
  r = { ...r, col: Math.max(1, Math.min(r.col, 13 - r.w)) };
  rects.delete(id);
  while ([...rects.values()].some((o) => overlaps(o, r))) r = { ...r, row: r.row + 1 };
  rects.set(id, r);
  last = r;
  return r;
}
async function pageAfter(items: StreamItem[], jobs: JobRun[]): Promise<BoardEvent[]> {
  const events: BoardEvent[] = [];
  for (const it of items) {
    if (it.type === "write" || it.type === "widget" || it.type === "job" || it.type === "move") {
      const r = await place(it.id);
      if (r) events.push({ type: "placed", id: it.id, rect: r });
    }
    if (it.type === "remove") rects.delete(it.id);
    if (it.type === "say") events.push({ type: "heard", sayId: it.sayId!, words: "all" });
  }
  for (const j of jobs) {
    const f = finalFrame(j);
    if (f) events.push({ type: "widget", id: j.id, state: f.state, error: f.error });
  }
  return events;
}

/* ---------- the turns ---------- */

interface TurnRun { n: number; input: BoardTurn["input"]; firstSayMs: number | null; firstWriteMs: number | null; jobItemMs: number[]; totalMs: number; items: StreamItem[]; rejected: string[]; promptTokens: number | null; cachedTokens: number | null; jobs: JobRun[] }

async function turn(input: BoardTurn["input"], events: BoardEvent[]): Promise<TurnRun> {
  console.log(`\n=== ${input.source}: "${input.text}"`);
  const t0 = performance.now();
  const since = () => Math.round(performance.now() - t0);
  const m: TurnRun = { n: 0, input, firstSayMs: null, firstWriteMs: null, jobItemMs: [], totalMs: 0, items: [], rejected: [], promptTokens: null, cachedTokens: null, jobs: [] };
  const jobs: Promise<JobRun>[] = [];
  let number = 0;
  const started = await startTurn(boardId, { input, events }, (e) => {
    const at = `${String(since()).padStart(6)} ms`;
    if (e.type === "item") {
      const it = e.item;
      m.items.push(it);
      if (it.type === "say") m.firstSayMs ??= since();
      if (it.type === "write" || it.type === "widget" || it.type === "job") m.firstWriteMs ??= since();
      if (it.type === "job" || it.type === "widget") {
        m.jobItemMs.push(since());
        jobs.push(runJob(it, e.item.turn)); // the page starts it at once
      }
      const what = it.type === "say" ? `say ${it.sayId}${it.at ? ` @${it.at}` : ""} [${it.face}]: ${it.text}`
        : it.type === "write" ? `write ${it.id} ${it.kind} ${JSON.stringify(it.place)}: ${it.text}`
        : it.type === "job" ? `JOB ${it.id} ${it.kind} "${it.title}" ${JSON.stringify(it.place)}: ${it.brief}`
        : it.type === "widget" ? `WIDGET ${it.id} ${it.widget.kind} "${it.widget.title}" ${JSON.stringify(it.place)}: ${JSON.stringify(it.widget.data).slice(0, 160)}…`
        : JSON.stringify(it);
      console.log(`${at}  ${++number}. ${what}`);
    } else if (e.type === "item.rejected") {
      m.rejected.push(e.reason);
      console.log(`${at}  REJECTED: ${e.reason}`);
    } else if (e.type === "error") console.log(`${at}  ERROR: ${e.message}`);
  });
  m.n = started.turn;
  await started.finished;
  m.totalMs = since();
  m.jobs = await Promise.all(jobs);
  await new Promise((r) => setTimeout(r, 50));
  const call = (await db.select().from(calls).where(like(calls.nodeKey, `${boardId}#${m.n}`)).orderBy(asc(calls.createdAt))).at(-1);
  m.promptTokens = call?.promptTokens ?? null;
  m.cachedTokens = call?.cachedPromptTokens ?? null;
  const firstSay = m.items.find((i) => i.type === "say");
  console.log(`--- turn ${m.n}: first say ${s(m.firstSayMs)} (${firstSay?.type === "say" ? firstSay.text.split(/\s+/).length : 0} words), first thing written ${s(m.firstWriteMs)}, widget items at ${m.jobItemMs.map(s).join(", ") || "–"}, all ${s(m.totalMs)}; ${m.items.length} items, ${m.rejected.length} rejected; prompt ${m.promptTokens}, ${m.cachedTokens} cached; ${call?.completionTokens} written by ${call?.servedModel}`);
  for (const j of m.jobs) {
    console.log(`    ${j.own ? "his own" : "job"} ${j.id} (${j.kind}): first progress ${s(j.firstProgressMs)}, title ${s(j.titleMs)}, controls ${s(j.controlsMs)}, drawing ${s(j.drawingMs)}, ${j.result} ${s(j.endMs)}; tries ${j.attempts}${j.why.length ? `, why: ${j.why.join(" | ")}` : ""}; frame ${j.frame?.state ?? "–"}${j.repair ? `, repair ${j.repair.result} ${s(j.repair.endMs)} (${j.repair.attempts} tries), its frame ${j.repair.frame?.state ?? "–"}${j.repair.frame?.error ? `: ${j.repair.frame.error}` : ""}` : ""}`);
    for (const c of j.calls) console.log(`      call: prompt ${c.promptTokens}, cached ${c.cachedTokens}, first token ${s(c.ttftMs)}, all ${s(c.totalMs)}, ${c.written} written by ${c.model} (${c.status})`);
  }
  ok(`turn ${m.n} starts with a say`, m.items[0]?.type === "say" || input.source === "mark");
  ok(`turn ${m.n} has nothing rejected`, !m.rejected.length);
  return m;
}

const runs: TurnRun[] = [];
const step = async (input: BoardTurn["input"]) => {
  const before = runs.at(-1);
  const r = await turn(input, before ? await pageAfter(before.items, before.jobs) : []);
  runs.push(r);
  // When its jobs are done and their widgets work, the page starts the short turn in which he introduces them.
  const made = r.jobs.filter((j) => !j.own && finalFrame(j)?.state === "ready").map((j) => j.id);
  if (made.length) {
    const j = await turn({ source: "job", text: made.join(", ") }, await pageAfter(r.items, r.jobs));
    runs.push(j);
  }
};

await step({ source: "open", text: "How a VLA turns camera images, the arm's state and an instruction into joint targets" });
await step({ source: "typed", text: "show me with a lab" });
await step({ source: "typed", text: "quiz me on this" });
await step({ source: "typed", text: "show me a photo of a real industrial robot arm, and a picture of what a robot's camera sees when it's told to put the dishes in the sink" });
await step({ source: "typed", text: "give me flashcards for the terms so far, and a lab where I can try how long a chunk should be" });
await store.applyEvents(boardId, await pageAfter(runs.at(-1)!.items, runs.at(-1)!.jobs));
const firstBoard = boardId;
const firstLog = await readLog(boardId);

// Boards opened only to work on the board, without saying on what: with the student's words, and with none.
const openings: { text: string | null; run: TurnRun }[] = [];
for (const text of ["let's do this one interactively", null]) {
  // As the slide's companion opens one (P0's board act): its topic, in the student's words, is the title and what it's for.
  boardId = (await store.createBoard({ sessionId: session.id, nodeId: slide.id, title: text ?? "Slide 1" })).id;
  rects.clear();
  last = null;
  const run = await turn({ source: "open", text }, []);
  runs.push(run);
  openings.push({ text, run });
}
await frames.close();

/* ---------- what came of it ---------- */

const allJobs = runs.flatMap((r) => r.jobs);
const jobs = allJobs.filter((j) => !j.own);
console.log("\nThe first board's log:\n" + firstLog);
console.log("turn | source | first say | first written | widget items | all | items | rejected | prompt | cached");
for (const r of runs) console.log(`${r.n} | ${r.input.source} | ${s(r.firstSayMs)} | ${s(r.firstWriteMs)} | ${r.jobItemMs.map(s).join(", ") || "–"} | ${s(r.totalMs)} | ${r.items.length} | ${r.rejected.length} | ${r.promptTokens} | ${r.cachedTokens}`);
console.log("\nwidget | by | kind | turn | first progress | title | widget | first try | tries | frame | repair | prompt / cached per call");
for (const j of allJobs) console.log(`${j.id} | ${j.own ? "him" : "job"} | ${j.kind} | ${j.turn} | ${s(j.firstProgressMs)} | ${s(j.titleMs)} | ${j.result} ${s(j.endMs)} | ${j.firstTry ? "yes" : "no"} | ${j.attempts} | ${j.frame ? `${j.frame.state} ${j.frame.ms} ms` : "–"} | ${j.repair ? `${j.repair.result} ${s(j.repair.endMs)}, frame ${j.repair.frame?.state ?? "–"}` : "–"} | ${j.calls.map((c) => `${c.promptTokens} / ${c.cachedTokens}`).join(", ")}`);
console.log(`\n${jobs.length} jobs: ${jobs.filter((j) => j.firstTry).length} passed checkWidget the first time, ${jobs.filter((j) => j.result === "widget" && !j.firstTry).length} on the retry, ${jobs.filter((j) => j.result !== "widget").length} failed; ${jobs.filter((j) => j.frame?.state === "ready").length} worked in the frame at once, ${jobs.filter((j) => j.repair).length} were repaired, ${jobs.filter((j) => j.repair?.frame?.state === "ready").length} of those then worked.`);
console.log(`${allJobs.length - jobs.length} widgets of his own: ${allJobs.filter((j) => j.own && j.frame?.state === "ready").length} worked in the frame.`);
for (const { text, run } of openings) {
  const says = run.items.filter((i) => i.type === "say").map((i) => (i.type === "say" ? i.text : ""));
  console.log(`\nThe board opened ${text ? `with "${text}"` : "with nothing"}: ${says.join(" ")}`);
  // As the instructions say: what they can do here in a sentence, and what they want to work on. Nothing taught or put up yet.
  ok(`the board opened ${text ? "with a wish" : "with nothing"} asks what they want`, says.length <= 2 && /\?\s*$/.test(says.at(-1) ?? "") && !run.items.some((i) => i.type === "write" || i.type === "widget" || i.type === "job"));
}
const turnOf = (text: string) => runs.find((r) => r.input.text?.startsWith(text));
ok("the lab turn hands a lab to a job", !!turnOf("show me with a lab")?.items.some((i) => i.type === "job" && i.kind === "lab"));
ok("the quiz turn writes the quiz itself", !!turnOf("quiz me on this")?.items.some((i) => i.type === "widget" && i.widget.kind === "quiz"));
ok("the last turn writes the flashcards itself and hands the lab to a job", !!turnOf("give me flashcards")?.items.some((i) => i.type === "widget" && i.widget.kind === "flashcards") && !!turnOf("give me flashcards")?.items.some((i) => i.type === "job" && i.kind === "lab"));
ok("every job ends with a widget", jobs.every((j) => j.result === "widget"));
const pictureTurn = turnOf("show me a photo");
const pictures = allJobs.filter((j) => j.kind === "image");
for (const j of pictures) {
  const data = j.widget?.data as { source?: string } | undefined;
  console.log(`picture ${j.id}: ${data?.source ?? "?"}, item at ${s(pictureTurn?.jobItemMs[pictures.indexOf(j)])} into the turn, which ended at ${s(pictureTurn?.totalMs)}; made ${s(j.endMs)} after its item; ${finalFrame(j)?.state}`);
}
ok("the picture turn puts up a web picture and a generated one", ["web", "generated"].every((src) => pictures.some((j) => (j.widget?.data as { source?: string } | undefined)?.source === src)));
ok("both pictures are made", pictures.length >= 2 && pictures.every((j) => finalFrame(j)?.state === "ready"));
ok("every widget works in its frame, after at most one repair", allJobs.every((j) => finalFrame(j)?.state === "ready"));
if (out) {
  fs.writeFileSync(out, JSON.stringify({ boardId: firstBoard, runs, log: firstLog }, null, 2));
  console.log(`\nwrote ${out}`);
}
console.log(wrong ? `\n${wrong} WRONG` : "\nall ok");
process.exit(0);
