// Live check of quizzes and games as a student gets them, run by hand: the router plans each one and the builder writes it.
//   LEARNEASE_DATA_DIR=/tmp/somewhere pnpm tsx --env-file=.env.local scripts/games.ts [--runs 2] [--only pop_quiz]
// Prints the words, because the checks can't see a card that isn't true or a title that gives an answer away.
import { parseArgs } from "node:util";
import { formatOf, isGame } from "../lib/formats";
import { FORMATS, type Format, type Handoff, type PlannedSlide } from "../lib/types";
import { checkSlide, textBlocks } from "../lib/validate";
import { average, liveCourse, seconds, type CourseName } from "./live-courses";

const { getSession, affinityKey, createSession, systemFor, warmedUp } = await import("../lib/sessions");
const { runRouter } = await import("../lib/router");
const { callModel } = await import("../lib/fireworks");
const { agentUser } = await import("../lib/prompts/build");

const { values: args } = parseArgs({ args: process.argv.slice(2).filter((x) => x !== "--"), options: { runs: { type: "string", default: "1" }, only: { type: "string" } } });

/** `thin`: the course doesn't have enough for this game, so another format is right. */
const ASKS: { course: CourseName; slide: number; want: Format; thin?: string; question: string }[] = [
  { course: "vla", slide: 4, want: "order", question: "let me practise the steps of one forward pass in the right order" },
  { course: "vla", slide: 5, want: "order", question: "let me put the training stages in order" },
  { course: "vla", slide: 3, want: "sort", question: "let me practise which model belongs to which era" },
  { course: "vla", slide: 2, want: "gap", question: "fill in the blanks about action tokens please" },
  { course: "vla", slide: 5, want: "pop_quiz", question: "quiz me on the training" },
  { course: "biology", slide: 4, want: "sort", question: "let me practise telling passive and active transport apart" },
  { course: "biology", slide: 1, want: "match", question: "I want to learn by heart what each part of the cell does, as a game" },
  { course: "biology", slide: 5, want: "order", thin: "no sequence", question: "can I put something in order for this slide?" },
  { course: "biology", slide: 3, want: "pop_quiz", question: "test me on osmosis" },
  { course: "history", slide: 1, want: "order", question: "I need to drill the order of events in summer 1914" },
  { course: "history", slide: 5, want: "sort", thin: "nothing to group", question: "give me cards to sort about this slide" },
  { course: "history", slide: 2, want: "gap", question: "I have to know the terms of the treaty, give me sentences with holes in them" },
  { course: "history", slide: 4, want: "pop_quiz", question: "ask me some questions about this, exam tomorrow" },
  { course: "statistics", slide: 1, want: "match", question: "用配对游戏帮我记住这些符号" },
  { course: "statistics", slide: 2, want: "pop_quiz", question: "考考我贝叶斯公式" },
];

const sessions = new Map<CourseName, ReturnType<typeof createSession>>();
const times: number[] = [];
let right = 0, all = 0, leads = 0, quizzes = 0;
for (let run = 0; run < Number(args.runs); run++) {
  for (const q of ASKS.filter((a) => !args.only || a.want === args.only)) {
    if (!sessions.has(q.course)) {
      const made = createSession(await liveCourse(q.course));
      await warmedUp(made.id);
      sessions.set(q.course, made);
    }
    const view = sessions.get(q.course)!;
    const session = getSession(view.id);
    const call = { system: systemFor(session), affinityKey: affinityKey(session), packVersion: session.packVersion, eventId: "games" };
    const { plan } = await runRouter({
      ...call, gate: (go) => go(),
      input: { label: String(q.slide), title: view.nodes.find((n) => n.label === String(q.slide))!.title, preset: null, question: q.question, selection: { kind: "slide", text: "" }, formats: FORMATS.filter((f) => f !== "show"), off: [] },
    }, { onStatus: () => {}, onAnswer: () => {}, onShow: () => {}, onSlide: () => {} });
    const planned = plan.actions.flatMap((a): PlannedSlide[] => (a.type === "slides" ? a.slides : []));
    const got = planned.length ? planned.map((s): string => formatOf(s.template)) : plan.actions.map((a) => a.type as string);
    const ok = q.thin ? !got.includes(q.want) : got[0] === q.want;
    all++;
    if (ok) right++;
    console.log(`\n${ok ? "  " : "✗ "}${q.course} ${q.slide}: ${q.question}${q.thin ? ` (${q.thin})` : ""}\n   → ${got.join(" + ")} | ${plan.statusLine}`);
    for (const s of planned.filter((p) => isGame(p.template))) {
      console.log(`   title: ${s.title}\n   brief: ${s.brief}`);
      const handoff: Handoff = { role: "slide_builder", parent: `Slide ${q.slide}`, selectionText: "", studentQuestion: q.question, brief: s.brief, title: s.title, template: s.template, siblingTitles: [], maxWords: 90 };
      const t0 = performance.now();
      const { text, record } = await callModel({ ...call, role: "slide_builder", nodeKey: "games", user: agentUser(handoff) });
      times.push(performance.now() - t0);
      const slide = checkSlide(text, { title: s.title, template: s.template, truncated: record.status === "truncated" });
      for (const line of textBlocks(slide.html, (el) => el.tagName === "h1")) console.log(`     ${line}`);
      console.log(`     summary: ${slide.summary}${slide.issues.map((i) => `\n     ISSUE ${i.message}`).join("")}`);
      if (s.template === "pop_quiz") { quizzes++; if (/class="lead"/.test(slide.html)) { leads++; console.log("     HAS A LEAD"); } }
    }
  }
}
console.log(`\nFormat right in ${right} of ${all}. Pop quizzes with a lead: ${leads} of ${quizzes}. A game is written in ${seconds(average(times))} on average.`);
process.exit(0);
