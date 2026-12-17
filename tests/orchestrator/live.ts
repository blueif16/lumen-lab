// Live check against Fireworks, run by hand:
//   LEARNEASE_DATA_DIR=/tmp/somewhere pnpm tsx --env-file=.env.local tests/orchestrator/live.ts [1|2] [out-folder]
// 1 and 2 are two sets of questions: work with one, then check on the other that nothing was fitted to it. Asks varied questions in three subjects, prints what was planned and how long it took, and writes the slides to out-folder.
import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { AskEvent, AskStreamEvent, BBox, Preset } from "../../lib/types";
import { biology, history, statistics } from "./courses";

if (!process.env.LEARNEASE_DATA_DIR) throw new Error("Set LEARNEASE_DATA_DIR to a temp folder first");
const [set = "1", out] = process.argv.slice(2);
const { calls, db, events } = await import("../../lib/db");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const { startAsk } = await import("../../lib/orchestrator");
const { createSession, sessionView } = await import("../../lib/sessions");
const { seedCourse } = await import("./seed");

interface Try { slide: string; preset?: Preset; question?: string; box?: BBox; text?: string; source?: AskEvent["source"] }
const left: BBox = [0.06, 0.25, 0.45, 0.6], right: BBox = [0.55, 0.3, 0.9, 0.7];
const first: Record<string, Try[]> = {
  biology: [
    { slide: "3", preset: "simpler", box: left },
    { slide: "3", preset: "quiz" },
    { slide: "4", preset: "visual", box: [0.5, 0.45, 0.95, 0.65] },
    { slide: "5", preset: "steps", text: "When the side doubles, the ratio halves." },
    { slide: "2", question: "do the particles stop moving once it's even?" },
    { slide: "3", question: "What does hypertonic mean again?", text: "Hypertonic" },
    { slide: "4", question: "What's the difference between this and diffusion? I keep mixing them up" },
    { slide: "3.a", question: "why is this the right one and not the others?", source: "chat" },
  ],
  history: [
    { slide: "3", preset: "example", box: left },
    { slide: "2", preset: "why", box: [0.06, 0.7, 0.9, 0.85] },
    { slide: "4", preset: "visual", box: left },
    { slide: "1", preset: "steps" },
    { slide: "4", question: "so did unemployment cause the Nazi vote?", source: "chat" },
    { slide: "3", question: "Who actually won from this? And how did they stop it in the end?", box: right },
    { slide: "5", question: "Was Hitler elected?" },
    { slide: "2", question: "How does this compare to what Germany did to Russia at Brest-Litovsk?" },
  ],
  statistics: [
    { slide: "2", preset: "visual", box: [0.06, 0.46, 0.9, 0.85] },
    { slide: "1", preset: "simpler", box: [0.06, 0.25, 0.9, 0.4] },
    { slide: "2", question: "为什么检测这么准，阳性的人却大多没病？" },
    { slide: "1", preset: "quiz" },
  ],
};

const second: Record<string, Try[]> = {
  biology: [
    { slide: "2", preset: "example" },
    { slide: "2.a", preset: "simpler" },
    { slide: "2", preset: "visual", box: [0.06, 0.7, 0.9, 0.85] },
    { slide: "5", preset: "quiz" },
    { slide: "4", preset: "why", text: "A nerve cell spends up to two thirds of its energy on this pump." },
    { slide: "5", question: "¿Por qué no puede una célula ser tan grande como una pelota?" },
    { slide: "1", question: "is a ribosome inside the nucleus?" },
    { slide: "3", question: "Show me what happens to a red blood cell in pure water, in normal saline and in seawater" },
    { slide: "3", question: "I have an exam tomorrow, can you test me on this whole slide", source: "chat" },
  ],
  history: [
    { slide: "1", preset: "visual" },
    { slide: "2", preset: "simpler", box: [0.06, 0.7, 0.9, 0.85] },
    { slide: "3", preset: "steps", box: left },
    { slide: "4", preset: "example" },
    { slide: "5", preset: "why", text: "the Enabling Act lets the cabinet pass laws without parliament" },
    { slide: "5", question: "what's article 48" },
    { slide: "3", question: "How bad is that compared to normal inflation, like 2% a year? And what would it do to someone's savings?", box: right },
    { slide: "1", question: "hm ok but why didn't Italy join in?", source: "chat" },
  ],
  statistics: [
    { slide: "1", preset: "example" },
    { slide: "2", preset: "steps", box: [0.06, 0.25, 0.9, 0.4] },
    { slide: "2", preset: "why" },
    { slide: "2", question: "what if the disease was more common, like 20%?" },
    { slide: "1", question: "P(A|B) 和 P(B|A) 到底差在哪" },
  ],
};

const tries = set === "2" ? second : first;
const courses = { biology, history, statistics };
const rows: Record<string, unknown>[] = [];
for (const [id, list] of Object.entries(tries)) {
  seedCourse(id, courses[id as keyof typeof courses], SLIDE_TEMPLATES_MD);
  const session = createSession(id).id;
  await new Promise((r) => setTimeout(r, 3000)); // a student reads for a moment; the warm-up call finishes
  for (const [i, t] of list.entries()) {
    const node = sessionView(session).nodes.find((n) => n.label === t.slide) ?? sessionView(session).nodes.find((n) => n.label === t.slide.split(".")[0])!;
    const ask: AskEvent = {
      nodeId: node.id, preset: t.preset ?? null, question: t.question ?? null, source: t.source ?? "popover",
      selection: t.box ? { kind: "region", bbox: t.box, text: "" } : t.text ? { kind: "text", bbox: null, text: t.text } : { kind: "slide", bbox: null, text: "" },
    };
    const seen: AskStreamEvent[] = [];
    const { eventId, finished } = startAsk(session, ask, (e) => seen.push(e));
    await finished;
    await new Promise((r) => setTimeout(r, 50)); // telemetry is written just after
    const ev = db.select().from(events).where(eq(events.id, eventId)).get()!;
    const made = db.select().from(calls).where(eq(calls.eventId, eventId)).all();
    const slides = seen.flatMap((e) => (e.type === "slide.ready" || e.type === "slide.failed" ? [e.node] : []));
    const answer = seen.flatMap((e) => (e.type === "answer.done" ? [e.answer] : []))[0];
    const tm = ev.timings as unknown as Record<string, number & number[]>;
    console.log(`\n=== ${id} ${node.label} · ${[t.preset && `[${t.preset}]`, t.question].filter(Boolean).join(" ")}`);
    console.log(`  ${ev.plan!.statusLine}  |  status ${tm.statusMs}  first action ${tm.firstActionMs}  plan ${tm.routerMs}  answer ${tm.firstAnswerMs}  slides ${tm.slideReadyMs}  (${tm.planSource})`);
    for (const a of ev.plan!.actions) {
      if (a.type === "answer") console.log(`  ANSWER (${a.maxWords}) ${a.brief}`);
      else if (a.type !== "slides") console.log(`  ${a.type.toUpperCase()} ${JSON.stringify(a)}`);
      else for (const s of a.slides) console.log(`  SLIDE ${s.key}${s.dependsOn ? `<-${s.dependsOn}` : ""} ${s.template} "${s.title}" ${s.brief}`);
    }
    if (answer) console.log(`  > ${answer.status} ${answer.text.split(/\s+/).length}w: ${answer.text.replace(/\n+/g, " / ")}`);
    for (const s of slides) {
      console.log(`  # ${s.label} ${s.status} repairs ${s.repairs}${s.fallback ? " FALLBACK" : ""} ${s.html.length} chars: ${s.summary}`);
      if (out) {
        fs.mkdirSync(out, { recursive: true });
        fs.writeFileSync(path.join(out, `${id}-${i + 1}-${s.label}-${s.id}.html`), s.html);
      }
    }
    for (const c of made) console.log(`    ${c.role} ${c.nodeKey ?? ""} ${c.servedModel.split("/").at(-1)} ttft ${Math.round(c.clientTtftMs ?? 0)} total ${Math.round(c.totalMs)} out ${c.completionTokens} cached ${c.cachedPromptTokens}/${c.promptTokens} ${c.status}${c.error ? ` ${c.error}` : ""}`);
    rows.push({
      kind: [answer && "answer", slides.length && "slides"].filter(Boolean).join("+"), ...tm, calls: made, words: answer?.text.split(/\s+/).length,
    });
  }
}

const median = (v: (number | null | undefined)[]) => {
  const s = v.filter((x): x is number => typeof x === "number").sort((a, b) => a - b);
  return s.length ? `${Math.round((s[Math.floor((s.length - 1) / 2)] + s[Math.ceil((s.length - 1) / 2)]) / 2)} (n=${s.length}, ${Math.round(s[0])}–${Math.round(s.at(-1)!)})` : "none";
};
const all = rows.flatMap((r) => r.calls as (typeof calls.$inferSelect)[]);
const get = (k: string) => median(rows.map((r) => r[k] as number));
console.log("\n=== medians, ms");
console.log("plan mix", Object.entries(Object.groupBy(rows, (r) => r.kind as string)).map(([k, v]) => `${k}: ${v!.length}`).join(", "));
console.log("status line", get("statusMs"), "\nfirst action", get("firstActionMs"), "\nwhole plan", get("routerMs"));
console.log("first answer text", get("firstAnswerMs"), "\nfirst visible (answer text or slide)", get("firstVisibleMs"));
console.log("slide ready, each", median(rows.flatMap((r) => r.slideReadyMs as number[])), "\nfirst slide ready", median(rows.map((r) => (r.slideReadyMs as number[])[0])));
console.log("everything done", get("endToEndMs"));
for (const role of ["router", "answer", "slide_builder", "repair"] as const) {
  const c = all.filter((x) => x.role === role);
  if (c.length) console.log(role, "ttft", median(c.map((x) => x.clientTtftMs)), "total", median(c.map((x) => x.totalMs)), "out tokens", median(c.map((x) => x.completionTokens)), "tok/s", median(c.map((x) => x.outputTps)), "server s", c.map((x) => x.serverProcessingS?.toFixed(2)).join(" "));
}
console.log("cached share of prompt, %", median(all.map((x) => (x.promptTokens ? (100 * (x.cachedPromptTokens ?? 0)) / x.promptTokens : null))), "prompt tokens", median(all.map((x) => x.promptTokens)));
console.log("repairs", rows.reduce((s, r) => s + (r.repairs as number), 0), "fallbacks", rows.reduce((s, r) => s + (r.fallbacks as number), 0), "not ok:", all.filter((x) => x.status !== "ok").map((x) => `${x.role} ${x.status}`).join(", ") || "none");
console.log("models", Object.entries(Object.groupBy(all, (x) => x.servedModel)).map(([k, v]) => `${k}: ${v!.length}`).join(", "));
