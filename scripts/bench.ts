// pnpm bench [--runs 3] [--label before-booster]
// Asks the 20 fixed questions, renders and checks every new slide as the app does, and writes the numbers to docs/bench/.
// It keeps its own database in data/bench. The first time, it reads the sample deck into it, which takes about 20 seconds.
import { execSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium, type Page } from "playwright";
import type { BBox, FrameIssue, FrameSnapshot, Selection, StyleTokens, TreeNode } from "../lib/types";
import { SESSIONS, type BenchAsk } from "./bench-questions";

const ROOT = path.resolve(import.meta.dirname, "..");
const { values: args } = parseArgs({ args: process.argv.slice(2).filter((a) => a !== "--"), options: { runs: { type: "string", default: "1" }, label: { type: "string", default: "" } } });
const runs = Number(args.runs);
if (!Number.isInteger(runs) || runs < 1) throw new Error("--runs takes a whole number from 1");

process.env.LEARNEASE_DATA_DIR ||= path.join(ROOT, "data", "bench"); // read when lib/db loads, so before the imports below
await import("./own-db"); // its database is in that folder too
const { and, eq } = await import("drizzle-orm");
const { db, events, nodes, slides } = await import("../lib/db");
const { addUploads, ingestionDone } = await import("../lib/ingest/pipeline");
const { createCourse, listCourses } = await import("../lib/ingest/courses");
const { drawingOf } = await import("../lib/ink");
const { repairNode, startAsk } = await import("../lib/orchestrator");
const { startPicture } = await import("../lib/picture");
const { createSession, warmedUp } = await import("../lib/sessions");
const { buildSrcdoc } = await import("../lib/slide-kit/srcdoc");
const { firstSeen, speedReport, TARGETS } = await import("../lib/speed");
type Spread = import("../lib/speed").Spread;
type CallGroup = import("../lib/speed").CallGroup;

/* ---------- the sample course ---------- */

const TITLE = "Benchmark: VLAs in one sitting";
async function sampleCourse(): Promise<string> {
  const ready = (await listCourses()).find((c) => c.title === TITLE && c.ready);
  if (ready) return ready.id;
  console.log("Reading the sample deck. This happens once.");
  const { id } = await createCourse(TITLE);
  await addUploads(id, [{ name: "vla-deck.html", data: fs.readFileSync(path.join(ROOT, "samples", "vla-deck.html")) }]);
  await ingestionDone(id);
  if (!(await listCourses()).find((c) => c.id === id)?.ready) throw new Error("The sample deck couldn't be read, so there is nothing to measure.");
  return id;
}

/* ---------- the check every slide goes through in the browser ---------- */

const TYPES: Record<string, string> = { ".css": "text/css", ".js": "text/javascript", ".woff2": "font/woff2" };
const kit = http.createServer((req, res) => {
  const file = path.join(ROOT, "public", path.normalize(decodeURIComponent(req.url!.split("?")[0])));
  if (req.url === "/") return void res.setHeader("content-type", "text/html").end("<!doctype html><body style='margin:0'>");
  if (!fs.existsSync(file)) return void res.writeHead(404).end();
  res.setHeader("content-type", TYPES[path.extname(file)] ?? "application/octet-stream").setHeader("access-control-allow-origin", "*").end(fs.readFileSync(file));
}).listen(0);
const browser = await chromium.launch();
const pages: Page[] = [];
/** The sample deck draws itself in its first seconds, and a student asks about it once it has. */
const SETTLE_MS = 6000;

/** Puts a slide in a frame like the app's and waits for its report. With `spot`, also takes the slide as it then looks. */
async function open(source: "upload" | "generated", html: string, tokens: StyleTokens, spot: BBox | null = null): Promise<{ issues: FrameIssue[]; snapshot: FrameSnapshot | null }> {
  const origin = `http://localhost:${(kit.address() as AddressInfo).port}`;
  let page = pages.pop();
  if (!page) {
    page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.addInitScript("globalThis.__name = (f) => f"); // tsx wraps named functions in this, also the ones sent to the page
    await page.goto(origin);
  }
  const doc = buildSrcdoc({ html, title: "", tokens }, { token: "bench", origin, source, interactive: false });
  const seen = await page.evaluate(({ doc, spot, settle }) => new Promise<{ issues: FrameIssue[]; snapshot: FrameSnapshot | null }>((done) => {
    const frame = document.createElement("iframe");
    let issues: FrameIssue[] = [{ kind: "error", message: "The slide never reported back." }];
    const finish = (snapshot: FrameSnapshot | null) => { removeEventListener("message", hear); frame.remove(); done({ issues, snapshot }); };
    const hear = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow) return;
      if (e.data?.type === "snapshot") finish({ html: e.data.html, text: e.data.text });
      if (e.data?.type !== "report") return;
      issues = e.data.issues;
      if (!spot) return finish(null);
      setTimeout(() => frame.contentWindow!.postMessage({ type: "snapshot", id: "bench", bbox: spot }, "*"), settle);
    };
    addEventListener("message", hear);
    setTimeout(() => finish(null), 5000 + (spot ? settle + 2000 : 0));
    frame.setAttribute("sandbox", "allow-scripts");
    frame.style.cssText = "width:1920px;height:1080px;border:0";
    frame.srcdoc = doc;
    document.body.append(frame);
  }), { doc, spot, settle: SETTLE_MS });
  pages.push(page);
  return seen;
}
const check = async (html: string, tokens: StyleTokens) => (await open("generated", html, tokens)).issues;

interface Shown { ms: number; /** Still wrong with it. */ issues: FrameIssue[] }
/** Also repairs it once if it needs that, and writes down when it could be opened. */
async function show(node: TreeNode, tokens: StyleTokens, askedAt: number): Promise<Shown> {
  let issues = await check(node.html, tokens);
  if (issues.length && !node.repairs && !node.fallback) {
    const fixed = await repairNode(node.id, { reason: "check", issues });
    if (fixed.status === "ready") issues = await check(fixed.html, tokens);
  }
  const ms = Math.round(performance.now() - askedAt);
  await db.update(nodes).set({ shownMs: ms }).where(eq(nodes.id, node.id));
  return { ms, issues };
}

/* ---------- asking ---------- */

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** About as long as it takes to type a short question. The app makes the picture in that time. */
const TYPING_MS = 1500;

interface Result { what: string; came: string; seen: number | null; shown: Shown[] }

async function askOne(session: Awaited<ReturnType<typeof createSession>>, courseId: string, a: BenchAsk): Promise<Result> {
  const node = session.nodes.find((n) => n.label === String(a.slide))!;
  const drawing = a.drawn && drawingOf(a.drawn);
  const bbox = drawing?.bbox ?? a.box ?? null;
  const selection: Selection = { kind: a.drawn ? "drawing" : a.box ? "region" : a.text ? "text" : "slide", bbox, text: a.text ?? "", ...(a.drawn && { strokes: a.drawn }) };
  if (bbox) {
    const [{ html }] = await db.select({ html: slides.html }).from(slides).where(and(eq(slides.courseId, courseId), eq(slides.order, a.slide))).limit(1);
    const { snapshot } = await open("upload", html!, session.tokens, bbox);
    if (!snapshot) throw new Error(`Slide ${a.slide} didn't give a picture of itself, so this run would measure something else.`);
    selection.text = snapshot.text;
    selection.picture = startPicture({ html: snapshot.html, source: "upload", bbox, strokes: a.drawn ?? [] });
    await pause(TYPING_MS);
  }

  const askedAt = performance.now();
  const showing: Promise<Shown>[] = [];
  let came = "";
  const { eventId, finished } = await startAsk(session.id, { nodeId: node.id, selection, preset: a.preset ?? null, question: a.question ?? null, source: a.chat ? "chat" : "popover" }, (e) => {
    if (e.type === "slide.ready") showing.push(show(e.node, session.tokens, askedAt));
    if (e.type === "answer.done") came += "answer ";
    if (e.type === "slide.ready") came += "slide ";
    if (e.type === "slide.failed") came += "failed-slide ";
    if (e.type === "error") came += "error ";
  });
  await finished;
  const shown = await Promise.all(showing);
  const [{ timings }] = await db.select({ timings: events.timings }).from(events).where(eq(events.id, eventId)).limit(1);
  const made = await db.select().from(nodes).where(eq(nodes.eventId, eventId));
  const about = a.drawn ? "a drawing" : a.box ? "a box around a figure" : a.text ? `"${a.text}"` : "the whole slide";
  return {
    what: `Slide ${a.slide}, ${about}: ${a.question ?? `[${a.preset}]`}`, came: came.trim().replaceAll(" ", " + "),
    seen: timings && firstSeen(timings, made), shown,
  };
}

const courseId = await sampleCourse();
const startedAt = Date.now();
const results: Result[][] = [];
for (let run = 0; run < runs; run++) {
  const own: Result[] = [];
  for (const asks of SESSIONS) {
    const session = await createSession(courseId);
    await warmedUp(session.id);
    for (const a of asks) {
      const r = await askOne(session, courseId, a);
      own.push(r);
      console.log(`${String(run * 20 + own.length).padStart(3)}/${runs * 20}  ${sec(r.seen).padStart(6)}  ${r.came.padEnd(22)} ${r.what}`);
    }
  }
  results.push(own);
}
await pause(100); // the last call is written down just after it ends
await browser.close();
kit.close();

/* ---------- the summary ---------- */

function sec(ms: number | null) { return ms === null ? "–" : `${(ms / 1000).toFixed(2)} s`; }
const percent = (share: number | null) => (share === null ? "–" : `${Math.round(share * 100)}%`);
const cell = (s: string) => s.replaceAll("|", "\\|");
const table = (head: string[], rows: string[][]) => [head, head.map(() => "---"), ...rows].map((r) => `| ${r.map(cell).join(" | ")} |`).join("\n");

const report = await speedReport(startedAt);
const all = results.flat();
const flawed = all.flatMap((r) => r.shown.flatMap((s) => (s.issues.length ? [`- ${r.what}: ${s.issues.map((i) => i.message).join(" ")}`] : [])));
const target = (name: string, s: Spread, limit: number) => [name, sec(s.p50), sec(s.p90), `under ${limit / 1000} s`, s.p50 === null ? "–" : s.p50 < limit ? "yes" : "no", String(s.n)];
const calls = (groups: CallGroup[]) => table(
  ["", "Calls", "First word p50", "p90", "Whole call p50", "p90", "Tokens/s p50", "Prompt from cache", "Failed"],
  groups.map((g) => [g.name, String(g.calls), sec(g.firstWord.p50), sec(g.firstWord.p90), sec(g.total.p50), sec(g.total.p90), g.tokensPerSecond.p50 === null ? "–" : String(Math.round(g.tokensPerSecond.p50)), percent(g.cached), String(g.failed)]),
);
const git = (cmd: string) => { try { return execSync(`git ${cmd}`, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; } };
const stamp = new Date(startedAt).toISOString().slice(0, 16).replace("T", " ");
const { good, n, repaired } = report.slides;

const markdown = `# Benchmark ${stamp} UTC${args.label ? `: ${args.label}` : ""}

The 20 fixed questions in \`scripts/bench-questions.ts\`, asked ${runs === 1 ? "once" : `${runs} times`} about \`samples/vla-deck.html\`. Every four questions are a new study session, and one question is asked at a time.

- Code: ${git("rev-parse --short HEAD") || "unknown"}${git("status --porcelain -- app components lib public scripts") ? " with uncommitted changes" : ""}
- Model asked for: \`${process.env.FIREWORKS_MODEL || "auto"}\`, reasoning off
- Cache keys tried for each session: ${process.env.LEARNEASE_CACHE_KEYS || 4}

## Against the targets

${table(["", "p50", "p90", "Target for p50", "Met", "Measured"], [
    target("Plan ready (typed questions)", report.plan, TARGETS.plan),
    target("First thing to see", report.firstSeen, TARGETS.firstSeen),
    target("Slide on screen", report.slideShown, TARGETS.slideShown),
  ])}

Slides: ${n} made, ${good} as designed (${percent(n ? good / n : null)}, target ${percent(TARGETS.goodSlides)}), ${repaired} of them after one fix. ${all.flatMap((r) => r.shown).filter((s) => !s.issues.length).length} passed the check with nothing to report.

## Model calls by step

${calls(report.byRole)}

## Model calls by the model that answered

${calls(report.byModel)}

## Every question

${table(["", "Question", "What came back", "First thing to see", "Slides on screen"], SESSIONS.flat().map((_, i) => {
    const own = results.map((r) => r[i]);
    return [String(i + 1), own[0].what, [...new Set(own.map((r) => r.came))].join(" / "), own.map((r) => sec(r.seen)).join(", "), own.map((r) => r.shown.map((s) => sec(s.ms)).join(" and ") || "–").join(", ")];
  }))}
${flawed.length ? `\n## Still wrong after the check\n\n${flawed.join("\n")}\n` : ""}`;

const file = path.join(ROOT, "docs", "bench", `${stamp.replace(" ", "-").replace(":", "")}${args.label ? `-${args.label.replace(/[^\w-]+/g, "-")}` : ""}.md`);
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, markdown);
console.log(`\n${markdown.split("## Model calls by step")[0]}\nWritten to ${path.relative(ROOT, file)}`);
process.exit(0); // the browser that makes the pictures would keep this running
