// Makes the course that /showcase plays without a model, from a real session in a data folder: its slides, the lessons the
// model wrote for them, the game it made and the answers it gave. tests/deck/mock-api.js replays it (the option `course`).
//   pnpm tsx scripts/showcase-course.ts
// Reads the database and never writes to it. To use other runs, change SOURCE and run it again.
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import type { LessonStep, Selection, StyleTokens } from "../lib/types";

const SOURCE = {
  db: "/home/ran/learnEASE-wt/data-tour-heart/learnease.db",
  catalog: "heart",
  /** A tour run with lessons on slides 1 to 4, the order game on slide 3 and "Why is the left on the right?" on slide 2. */
  session: "s_xgz7rgintuqt",
  slides: 4,
  /** Answers from other runs of the same course. */
  more: ["a_fdqtr35dr31g", "a_a22cun6shpkn"],
  /** A typed question gets a recorded answer on the same slide when it has all of one list's words. */
  words: { "Why is the left on the right?": [["left", "right"]] } as Record<string, string[][]>,
  out: "public/showcase/heart/course.json",
};

const db = new Database(SOURCE.db, { readonly: true });
const course = db.prepare("select id, title from courses where catalog = ?").get(SOURCE.catalog) as { id: string; title: string };
const session = db.prepare("select id, course_id, pack_version from sessions where id = ?").get(SOURCE.session) as { id: string; course_id: string; pack_version: number };
if (!course || session?.course_id !== course.id) throw new Error("That session isn't on that course");
const style = (JSON.parse((db.prepare("select json from packs where course_id = ? and version = ?").get(course.id, session.pack_version) as { json: string }).json) as { style: StyleTokens }).style;

interface NodeRow { id: string; session_id: string; parent_id: string | null; kind: string; slide_id: string | null; label: string; ord: number; title: string; template: string | null; html: string; event_id: string | null }
interface LessonRow { id: string; version: number; node_id: string; steps: string; event_id: string | null; aside: string | null }
const nodesOf = (sessionId: string) => db.prepare("select * from nodes where session_id = ? order by ord").all(sessionId) as NodeRow[];
const lessonsOn = (nodeId: string) => db.prepare("select * from lessons where node_id = ? and status = 'ready' order by version").all(nodeId) as LessonRow[];
const steps = (row: LessonRow): LessonStep[] => {
  const all = JSON.parse(row.steps) as LessonStep[];
  for (const s of all) if (s.act?.type === "make" || s.act?.type === "go" || s.act?.type === "board") throw new Error(`${row.id} ${s.id}: ${s.act.type} can't be replayed`);
  return all;
};

// The ids the pretend server uses: n1, n2, … for the slides, "game" for the game on the third.
const mine = nodesOf(session.id);
const trunks = mine.filter((n) => n.kind === "trunk").slice(0, SOURCE.slides);
const html = (slideId: string) => (db.prepare("select html from slides where id = ?").get(slideId) as { html: string }).html;
const idOf = (n: NodeRow) => (n.kind === "trunk" ? `n${n.label}` : "game");

const own = (n: NodeRow) => lessonsOn(n.id).filter((l) => !l.aside);
const lessons: Record<string, LessonStep[]> = {};
for (const n of trunks) lessons[idOf(n)] = steps(own(n)[0]);

const made = mine.find((n) => n.kind === "branch" && n.template?.startsWith("game_") && trunks.some((t) => t.id === n.parent_id));
if (!made) throw new Error("No game in that session");
const gameLessons = own(made);
lessons.game = steps(gameLessons[0]);
const madeBy = db.prepare("select question from answers where event_id = ?").get(made.event_id) as { question: string };
const game = {
  parentId: idOf(trunks.find((t) => t.id === made.parent_id)!), label: made.label, title: made.title, template: made.template, html: made.html,
  question: madeBy.question,
  // After it's played without a mistake: the lesson as the model wrote it then.
  played: gameLessons.length > 1 ? steps(gameLessons.at(-1)!) : null,
};

interface AnswerRow { id: string; session_id: string; node_id: string; event_id: string; source: string; question: string | null; selection: string }
const answerRows = [
  ...(db.prepare("select * from answers where session_id = ? and status = 'ready' order by created_at").all(session.id) as AnswerRow[]),
  ...SOURCE.more.map((id) => db.prepare("select * from answers where id = ?").get(id) as AnswerRow),
];
const answers = answerRows.flatMap((a) => {
  const node = db.prepare("select * from nodes where id = ?").get(a.node_id) as NodeRow;
  if (node.kind !== "trunk" || Number(node.label) > SOURCE.slides) return [];
  const aside = (db.prepare("select * from lessons where session_id = ? and event_id = ? and aside is not null order by version desc").get(a.session_id, a.event_id) as LessonRow | undefined);
  if (!aside) return [];
  // A slide made for the question isn't replayed.
  if ((JSON.parse(aside.steps) as LessonStep[]).some((s) => s.act?.type === "make")) return [];
  const answerSteps = steps(aside);
  // The slide's own lesson as the model wrote it again after this question, and where in it they had asked.
  const after = (JSON.parse(aside.aside!) as { after: string | null }).after;
  const changed = lessonsOn(a.node_id).find((l) => !l.aside && l.event_id === a.event_id);
  const selection = JSON.parse(a.selection) as Selection;
  return [{
    from: `${a.session_id} ${a.id}`, on: idOf(node), source: a.source, question: a.question,
    words: a.question ? SOURCE.words[a.question] ?? [] : [],
    bbox: a.source === "drop" ? selection.bbox : null,
    steps: answerSteps,
    then: changed ? { after, steps: steps(changed) } : null,
  }];
});

// The fonts are the same in every slide and in the course's style: each is written once, and "blob:showcase/<n>" stands for it.
const blobs: string[] = [];
const shrink = (text: string) => text.replace(/data:[^"')\s\\]{20000,}/g, (uri) => {
  const at = blobs.indexOf(uri);
  return `blob:showcase/${at >= 0 ? at : blobs.push(uri) - 1}`;
});
const body = {
  id: course.id, title: course.title, tokens: style,
  slides: trunks.map((n) => ({ id: idOf(n), title: n.title, html: html(n.slide_id!) })),
  lessons, game, answers,
};
const out = { from: { data: path.basename(path.dirname(SOURCE.db)), session: session.id, more: SOURCE.more }, blobs: [] as string[], ...JSON.parse(shrink(JSON.stringify(body))) };
out.blobs = blobs;
fs.mkdirSync(path.dirname(SOURCE.out), { recursive: true });
fs.writeFileSync(SOURCE.out, JSON.stringify(out));
console.log(`${SOURCE.out}: ${body.slides.length} slides, ${Object.keys(lessons).length} lessons, ${answers.length} answers, ${blobs.length} blobs, ${(fs.statSync(SOURCE.out).size / 1024).toFixed(0)} KB`);
for (const a of answers) console.log(`  ${a.on} ${a.source} ${a.question ?? "(dropped)"}: ${a.steps.length} steps${a.then ? `, then the lesson again (asked after ${a.then.after})` : ""}`);
