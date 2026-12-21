// A real run of the board's job threads with the live model, by hand: a session on the sample deck, a board on slide 1, and
// turns that call for widgets. Like the page, it starts each job through its route the moment the job item arrives, so the
// job writes while the turn goes on, and when the jobs of a turn are done it starts the short turn (source "job") in which
// he introduces them. Prints, per turn and per job: the times, how many widgets passed checkWidget the first time and why
// the others didn't, repairs, and every call's prompt and cached tokens from the calls table.
//   LEARNEASE_DATA_DIR=<a folder of its own> pnpm tsx --env-file=.env.local scripts/board-jobs.ts [out.json]
// The page isn't here, so between turns the script stands in for it: it places things roughly, says every line was heard,
// and reports each widget ready (there is no frame here to run it, so the repair path isn't exercised by this run).
import fs from "node:fs";
import { like } from "drizzle-orm";
import type { BoardEvent, BoardTurn, JobStreamEvent, Rect, StreamItem, WidgetSpec } from "../lib/board/types";
import { liveCourse } from "./live-courses";

const { db, calls, DATA_DIR } = await import("../lib/db");
const lib = await import("../lib/sessions");
const store = await import("../lib/board/store");
const { startTurn } = await import("../lib/agents/board");
const { readLog } = await import("../lib/board/log");
const route = await import("../app/api/boards/[id]/jobs/[jobId]/route");

const s = (ms: number | null | undefined) => (ms === null || ms === undefined ? "–" : `${(ms / 1000).toFixed(2)} s`);
const out = process.argv[2] ?? null;
let wrong = 0;
const ok = (what: string, yes: boolean) => { console.log(`${yes ? "ok   " : "WRONG"} ${what}`); if (!yes) wrong++; };

console.log(`data: ${DATA_DIR}`);
const courseId = await liveCourse("vla");
const session = lib.createSession(courseId);
await lib.warmedUp(session.id);
const slide = session.nodes.find((n) => n.label === "1")!;
const boardId = store.createBoard({ sessionId: session.id, nodeId: slide.id, title: "How a VLA turns what it sees into motion" }).id;
console.log(`board ${boardId} on slide 1 of "VLAs in one sitting"`);

/* ---------- a job, through its route, as the page runs it ---------- */

interface JobRun {
  id: string; kind: string; turn: number;
  /** All times from the moment the job item arrived. */
  firstProgressMs: number | null; titleMs: number | null; controlsMs: number | null; drawingMs: number | null; endMs: number | null;
  result: "widget" | "failed" | "error" | null; error: string | null; widget: WidgetSpec | null;
  attempts: number; firstTry: boolean; why: string[];
  calls: { promptTokens: number | null; cachedTokens: number | null; ttftMs: number | null; totalMs: number; written: number | null; model: string; status: string }[];
}

async function runJob(item: Extract<StreamItem, { type: "job" }>, turn: number): Promise<JobRun> {
  const t0 = performance.now();
  const since = () => Math.round(performance.now() - t0);
  const run: JobRun = {
    id: item.id, kind: item.kind, turn, firstProgressMs: null, titleMs: null, controlsMs: null, drawingMs: null, endMs: null,
    result: null, error: null, widget: null, attempts: 0, firstTry: false, why: [], calls: [],
  };
  const res = await route.POST(new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ brief: item.brief }) }),
    { params: Promise.resolve({ id: boardId, jobId: item.id }) });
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
      const e = JSON.parse(block.split("\n").find((l) => l.startsWith("data: "))!.slice(6)) as JobStreamEvent;
      const at = since();
      if (e.type === "progress") {
        run.firstProgressMs ??= at;
        run.attempts = Math.max(run.attempts, e.job.attempts);
        if (e.job.stage === "title") run.titleMs ??= at;
        if (e.job.stage === "controls") run.controlsMs ??= at;
        if (e.job.stage === "drawing") run.drawingMs ??= at;
        console.log(`      ${String(at).padStart(6)} ms  job ${item.id}: ${e.job.state}${e.job.stage ? ` ${e.job.stage}` : ""} (try ${e.job.attempts})${e.job.stage === "title" ? ` "${e.title}"` : ""}${e.job.stage === "controls" ? ` [${e.controls?.at(-1)}]` : ""}`);
      } else if (e.type === "widget") {
        run.result = "widget";
        run.widget = e.widget;
        run.endMs = at;
        console.log(`      ${String(at).padStart(6)} ms  job ${item.id}: WIDGET ${e.widget.kind} "${e.widget.title}", data ${JSON.stringify(e.widget.data).length} chars`);
      } else if (e.type === "failed" || e.type === "error") {
        run.result = e.type === "failed" ? "failed" : "error";
        run.error = e.type === "failed" ? e.error : e.message;
        run.endMs = at;
        console.log(`      ${String(at).padStart(6)} ms  job ${item.id}: ${e.type.toUpperCase()}: ${run.error}`);
      }
    }
  }
  const job = store.jobOn(boardId, item.id)!;
  run.firstTry = run.result === "widget" && run.attempts === 1;
  run.why = job.thread.filter((m) => m.role === "user" && /^(It didn't pass the check|Your reply broke off)/.test(m.content)).map((m) => m.content.split("\n")[0]);
  await new Promise((r) => setTimeout(r, 50)); // a call's row is written right after it ends
  run.calls = db.select().from(calls).where(like(calls.nodeKey, `${boardId}/${item.id}#%`)).all().map((c) => ({
    promptTokens: c.promptTokens, cachedTokens: c.cachedPromptTokens, ttftMs: c.clientTtftMs, totalMs: c.totalMs, written: c.completionTokens, model: c.servedModel, status: c.status,
  }));
  return run;
}

/* ---------- the page, roughly ---------- */

const rects = new Map<string, Rect>();
const overlaps = (a: Rect, b: Rect) => a.col < b.col + b.w && b.col < a.col + a.w && a.row < b.row + b.h && b.row < a.row + a.h;
let last: Rect | null = null;
function place(id: string): Rect | null {
  const thing = store.thingOn(boardId, id);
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
function pageAfter(items: StreamItem[], jobs: JobRun[]): BoardEvent[] {
  const events: BoardEvent[] = [];
  for (const it of items) {
    if (it.type === "write" || it.type === "job" || it.type === "move") {
      const r = place(it.id);
      if (r) events.push({ type: "placed", id: it.id, rect: r });
    }
    if (it.type === "remove") rects.delete(it.id);
    if (it.type === "say") events.push({ type: "heard", sayId: it.sayId!, words: "all" });
  }
  for (const j of jobs) if (j.result === "widget") events.push({ type: "widget", id: j.id, state: "ready", error: null });
  return events;
}

/* ---------- the turns ---------- */

interface TurnRun { n: number; input: BoardTurn["input"]; firstSayMs: number | null; jobItemMs: number[]; totalMs: number; items: StreamItem[]; rejected: string[]; promptTokens: number | null; cachedTokens: number | null; jobs: JobRun[] }

async function turn(input: BoardTurn["input"], events: BoardEvent[]): Promise<TurnRun> {
  console.log(`\n=== ${input.source}: "${input.text}"`);
  const t0 = performance.now();
  const since = () => Math.round(performance.now() - t0);
  const m: TurnRun = { n: 0, input, firstSayMs: null, jobItemMs: [], totalMs: 0, items: [], rejected: [], promptTokens: null, cachedTokens: null, jobs: [] };
  const jobs: Promise<JobRun>[] = [];
  let number = 0;
  const started = startTurn(boardId, { input, events }, (e) => {
    const at = `${String(since()).padStart(6)} ms`;
    if (e.type === "item") {
      const it = e.item;
      m.items.push(it);
      if (it.type === "say") m.firstSayMs ??= since();
      if (it.type === "job") {
        m.jobItemMs.push(since());
        jobs.push(runJob(it, e.item.turn)); // the page starts it at once
      }
      const what = it.type === "say" ? `say ${it.sayId}${it.at ? ` @${it.at}` : ""} [${it.face}]: ${it.text}`
        : it.type === "write" ? `write ${it.id} ${it.kind} ${JSON.stringify(it.place)}: ${it.text}`
        : it.type === "job" ? `JOB ${it.id} ${it.kind} "${it.title}" ${JSON.stringify(it.place)}: ${it.brief}`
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
  const call = db.select().from(calls).where(like(calls.nodeKey, `${boardId}#${m.n}`)).all().at(-1);
  m.promptTokens = call?.promptTokens ?? null;
  m.cachedTokens = call?.cachedPromptTokens ?? null;
  console.log(`--- turn ${m.n}: first say ${s(m.firstSayMs)}, job items at ${m.jobItemMs.map(s).join(", ") || "–"}, all ${s(m.totalMs)}; ${m.items.length} items, ${m.rejected.length} rejected; prompt ${m.promptTokens}, ${m.cachedTokens} cached; ${call?.completionTokens} written by ${call?.servedModel}`);
  for (const j of m.jobs) {
    console.log(`    job ${j.id} (${j.kind}): first progress ${s(j.firstProgressMs)}, title ${s(j.titleMs)}, controls ${s(j.controlsMs)}, drawing ${s(j.drawingMs)}, ${j.result} ${s(j.endMs)}; tries ${j.attempts}${j.why.length ? `, why: ${j.why.join(" | ")}` : ""}`);
    for (const c of j.calls) console.log(`      call: prompt ${c.promptTokens}, cached ${c.cachedTokens}, first token ${s(c.ttftMs)}, all ${s(c.totalMs)}, ${c.written} written by ${c.model} (${c.status})`);
  }
  ok(`turn ${m.n} starts with a say`, m.items[0]?.type === "say" || input.source === "mark");
  ok(`turn ${m.n} has nothing rejected`, !m.rejected.length);
  return m;
}

const runs: TurnRun[] = [];
const step = async (input: BoardTurn["input"]) => {
  const before = runs.at(-1);
  const r = await turn(input, before ? pageAfter(before.items, before.jobs) : []);
  runs.push(r);
  // When its jobs are done and their widgets are up, the page starts the short turn in which he introduces them.
  const made = r.jobs.filter((j) => j.result === "widget").map((j) => j.id);
  if (made.length) {
    const j = await turn({ source: "job", text: made.join(", ") }, pageAfter(r.items, r.jobs));
    runs.push(j);
  }
};

await step({ source: "open", text: "How a VLA turns camera images, the arm's state and an instruction into joint targets" });
await step({ source: "typed", text: "show me with a lab" });
await step({ source: "typed", text: "quiz me on this" });
await step({ source: "typed", text: "give me flashcards for the terms so far, and a lab where I can try how long a chunk should be" });
store.applyEvents(boardId, pageAfter(runs.at(-1)!.items, runs.at(-1)!.jobs));

/* ---------- what came of it ---------- */

const allJobs = runs.flatMap((r) => r.jobs);
console.log("\nThe board's log:\n" + readLog(boardId));
console.log("turn | source | first say | job items | all | items | rejected | prompt | cached");
for (const r of runs) console.log(`${r.n} | ${r.input.source} | ${s(r.firstSayMs)} | ${r.jobItemMs.map(s).join(", ") || "–"} | ${s(r.totalMs)} | ${r.items.length} | ${r.rejected.length} | ${r.promptTokens} | ${r.cachedTokens}`);
console.log("\njob | kind | turn | first progress | title | widget | first try | tries | prompt / cached per call");
for (const j of allJobs) console.log(`${j.id} | ${j.kind} | ${j.turn} | ${s(j.firstProgressMs)} | ${s(j.titleMs)} | ${j.result} ${s(j.endMs)} | ${j.firstTry ? "yes" : "no"} | ${j.attempts} | ${j.calls.map((c) => `${c.promptTokens} / ${c.cachedTokens}`).join(", ")}`);
const passed = allJobs.filter((j) => j.firstTry).length;
console.log(`\n${allJobs.length} jobs: ${passed} passed checkWidget the first time, ${allJobs.filter((j) => j.result === "widget" && !j.firstTry).length} on the retry, ${allJobs.filter((j) => j.result !== "widget").length} failed.`);
ok("the lab turn asks for a lab", runs.some((r) => r.input.text === "show me with a lab" && r.items.some((i) => i.type === "job" && i.kind === "lab")));
ok("the quiz turn asks for a quiz", runs.some((r) => r.input.text === "quiz me on this" && r.items.some((i) => i.type === "job" && i.kind === "quiz")));
ok("the last turn asks for two widgets", (runs.find((r) => r.input.text?.startsWith("give me flashcards"))?.items.filter((i) => i.type === "job").length ?? 0) >= 2);
ok("every job ends with a widget", allJobs.every((j) => j.result === "widget"));
if (out) {
  fs.writeFileSync(out, JSON.stringify({ boardId, runs, log: readLog(boardId) }, null, 2));
  console.log(`\nwrote ${out}`);
}
console.log(wrong ? `\n${wrong} WRONG` : "\nall ok");
process.exit(0);
