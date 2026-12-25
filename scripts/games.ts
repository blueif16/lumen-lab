// Live check of quizzes and games as a student gets them, run by hand: the companion plans each one and the builder writes it.
//   LEARNEASE_DATA_DIR=/tmp/somewhere pnpm tsx --env-file=.env.local scripts/games.ts [--runs 2] [--only pop_quiz]
// Prints the words, because the checks can't see a card that isn't true or a title that gives an answer away.
import { parseArgs } from "node:util";
import { formatOf, isGame } from "../lib/formats";
import type { Format } from "../lib/types";
import { textBlocks } from "../lib/validate";
import { askLive, liveCourse, targetsOnSlide, type CourseName } from "./live-courses";

const { createSession, warmedUp } = await import("../lib/sessions");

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
  { course: "vla", slide: 4, want: "spot", question: "give me something with a mistake in it that I have to find" },
  { course: "biology", slide: 3, want: "spot", question: "can I play spot the mistake with this?" },
  { course: "statistics", slide: 2, want: "spot", question: "Rechne mir was dazu vor und bau einen Fehler ein, den ich finden muss" },
  { course: "history", slide: 1, want: "guess", question: "let me guess some numbers about this before you tell me" },
  { course: "vla", slide: 2, want: "guess", question: "let me guess first how big these numbers are" },
  { course: "statistics", slide: 1, want: "match", question: "用配对游戏帮我记住这些符号" },
  { course: "statistics", slide: 2, want: "pop_quiz", question: "考考我贝叶斯公式" },
];

const sessions = new Map<CourseName, { courseId: string; view: Awaited<ReturnType<typeof createSession>> }>();
let right = 0, all = 0, plain = 0;
for (let run = 0; run < Number(args.runs); run++) {
  for (const q of ASKS.filter((a) => !args.only || a.want === args.only)) {
    if (!sessions.has(q.course)) {
      const courseId = await liveCourse(q.course);
      const view = await createSession(courseId);
      await warmedUp(view.id);
      sessions.set(q.course, { courseId, view });
    }
    const { courseId, view } = sessions.get(q.course)!;
    const { steps, made } = await askLive(view.id, { nodeId: view.nodes.find((n) => n.label === String(q.slide))!.id, question: q.question, targets: await targetsOnSlide(courseId, q.slide) });
    const got = made.map((n) => n.template && formatOf(n.template));
    const ok = q.thin ? steps.length > 0 && !got.includes(q.want) : got[0] === q.want;
    all++;
    if (ok) right++;
    console.log(`\n${ok ? "  " : "✗ "}${q.course} ${q.slide}: ${q.question}${q.thin ? ` (${q.thin})` : ""}\n   → ${got.join(" + ") || "no slide"} | ${steps.map((s) => s.say).join(" / ")}`);
    for (const n of made) {
      if (n.fallback) plain++;
      console.log(`   ${n.title}${n.fallback ? " (a plain slide in its place)" : ""}${isGame(n.template) ? `\n     ${textBlocks(n.html, (el) => el.tagName === "h1").join("\n     ")}` : ""}\n     summary: ${n.summary}`);
    }
  }
}
console.log(`\nFormat right in ${right} of ${all}. Plain slides in place of a broken one: ${plain}.`);
process.exit(0);
