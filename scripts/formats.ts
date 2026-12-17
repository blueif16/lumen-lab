// Live check of the formats the router picks, run by hand:
//   LEARNEASE_DATA_DIR=/tmp/somewhere pnpm tsx --env-file=.env.local scripts/formats.ts [a|b] [--runs 2]
// Set "a" prints every miss. Set "b" prints only how many there were, and of which kind with --kinds.
import { parseArgs } from "node:util";
import { formatOf } from "../lib/formats";
import { FORMATS, type Plan } from "../lib/types";
import { SETS, type FormatQuestion } from "./format-questions";
import { average, liveCourse, seconds, type CourseName } from "./live-courses";

const { getSession, affinityKey, createSession, systemFor, warmedUp } = await import("../lib/sessions");
const { runRouter } = await import("../lib/router");

const { values: args, positionals } = parseArgs({
  args: process.argv.slice(2).filter((x) => x !== "--"), allowPositionals: true, options: { runs: { type: "string", default: "1" }, kinds: { type: "boolean", default: false } },
});
const set = positionals[0] === "b" ? "b" : "a";
const questions = SETS[set];

/** What the student gets, apart from words that come with it. */
const picked = ({ actions }: Plan): string[] => {
  const all = actions.flatMap((a) => (a.type === "slides" ? a.slides.map((s) => formatOf(s.template) as string) : [a.type]));
  return all.length > 1 ? all.filter((f) => f !== "answer") : all;
};

const sessions = new Map<CourseName, ReturnType<typeof createSession>>();
for (const course of new Set(questions.map((q) => q.course))) {
  const session = createSession(await liveCourse(course));
  await warmedUp(session.id);
  sessions.set(course, session);
}

async function ask(q: FormatQuestion) {
  const view = sessions.get(q.course)!;
  const session = getSession(view.id);
  const t0 = performance.now();
  const { plan, source } = await runRouter({
    system: systemFor(session), affinityKey: affinityKey(session), packVersion: session.packVersion, eventId: "formats", gate: (run) => run(),
    input: {
      label: String(q.slide), title: view.nodes.find((n) => n.label === String(q.slide))!.title, preset: null, question: q.question, justSaid: q.said,
      selection: { kind: q.about ? "text" : "slide", text: q.about ?? "" }, formats: [...FORMATS], off: [],
    },
  }, { onStatus: () => {}, onAnswer: () => {}, onShow: () => {}, onSlide: () => {} });
  const got = picked(plan);
  return { q, plan, got, source, ms: performance.now() - t0, first: got.length === 1 && got[0] === q.want[0], fine: got.length === 1 && (q.want as string[]).includes(got[0]) };
}

const results: Awaited<ReturnType<typeof ask>>[] = [];
for (let run = 0; run < Number(args.runs); run++) {
  for (const q of questions) {
    const r = await ask(q);
    results.push(r);
    if (set === "b") continue;
    console.log(`${r.first ? "  " : r.fine ? "~ " : "✗ "}${q.want.join(" or ").padEnd(24)} ${r.got.join(" + ").padEnd(16)} ${q.course} ${q.slide}: ${q.question}`);
    if (!r.first) console.log(`      ${r.plan.statusLine} | ${JSON.stringify(r.plan.actions)}`);
  }
}
const of = (n: number) => `${n} of ${results.length}`;
console.log(`\nSet ${set}: ${of(results.filter((r) => r.first).length)} as expected, ${of(results.filter((r) => r.fine).length)} as expected or also good. Plan after ${seconds(average(results.map((r) => r.ms)))} on average. Second tries: ${results.filter((r) => r.source !== "model").length}.`);
if (args.kinds) console.log(results.filter((r) => !r.fine).map((r) => `${r.q.want[0]} → ${r.got.join(" + ")}`).join("\n"));
process.exit(0);
