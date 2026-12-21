// Live check of the teaching routes over HTTP, run by hand. The server and this script need the same LEARNEASE_DATA_DIR and
// the same database (the server's, DATABASE_URL):
//   pnpm dev -p 3103, then  LEARNEASE_DATA_DIR=/tmp/somewhere LEARNEASE_SHARED_DB=1 pnpm tsx --env-file=.env.local scripts/teaching.ts http://localhost:3103
import type { AskEvent, AskStreamEvent, Lesson, LessonStep, LessonStreamEvent, Play, Prefs, SessionView, Target, TrailEvent } from "../lib/types";
import { liveCourse, show, targetsOnSlide } from "./live-courses";

const { db, nodes } = await import("../lib/db");
const base = process.argv.slice(2).find((a) => a.startsWith("http")) ?? "http://localhost:3103";

async function send(method: string, url: string, body?: unknown) {
  const res = await fetch(base + url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return res;
}
/** Every event of a stream, with the time it came. */
async function stream<E>(url: string, body: unknown): Promise<{ e: E; ms: number }[]> {
  const t0 = performance.now();
  const res = await send("POST", url, body);
  if (!res.ok) throw new Error(`${url}: ${res.status} ${await res.text()}`);
  const out: { e: E; ms: number }[] = [];
  let text = "";
  for await (const chunk of res.body!.pipeThrough(new TextDecoderStream()) as unknown as AsyncIterable<string>) {
    const parts = (text + chunk).split("\n\n");
    text = parts.pop()!;
    for (const p of parts) {
      const data = p.split("\n").find((l) => l.startsWith("data:"));
      if (data) out.push({ e: JSON.parse(data.slice(5)), ms: Math.round(performance.now() - t0) });
    }
  }
  return out;
}
const print = (title: string, steps: LessonStep[]) => console.log(`\n${title}\n${steps.map((s) => `  ${show(s)}`).join("\n")}`);
let failed = 0;
const ok = (what: string, yes: boolean) => { console.log(`${yes ? "ok   " : "WRONG"} ${what}`); if (!yes) failed++; };

const courseId = await liveCourse("biology");
const session: SessionView = await (await send("POST", "/api/sessions", { courseId })).json();
const api = `/api/sessions/${session.id}`;
const node = (label: string) => session.nodes.find((n) => n.label === label)!;
const targetsFor = (label: string) => targetsOnSlide(courseId, Number(label));
const open = async (nodeId: string, targets: Target[], reason = "open") => {
  const events = await stream<LessonStreamEvent>(`${api}/lessons`, { nodeId, targets, reason });
  const last = events.at(-1)!.e;
  return { events, lesson: last.type === "lesson.ready" ? last.lesson : null };
};
const saw = (lesson: Lesson, ids: string[]): TrailEvent[] => ids.map((stepId) => ({ type: "step", nodeId: lesson.nodeId, lessonId: lesson.id, stepId, at: Date.now(), by: "next", target: null }));
const ask = (label: string, question: string | null, more: Partial<AskEvent> = {}) =>
  stream<AskStreamEvent>(`${api}/ask`, { nodeId: node(label).id, selection: { kind: "slide", shapeIds: [], text: "", bbox: [0, 0, 1, 1] }, preset: null, question, source: "popover", ...more });
const outcome = (events: { e: AskStreamEvent; ms: number }[]) => {
  const steps = events.flatMap(({ e }) => (e.type === "lesson.step" ? [e.step] : []));
  console.log(steps.map((s) => `  ${show(s)}`).join("\n"));
  for (const { e } of events) if (e.type === "slide.ready" || e.type === "slide.failed") console.log(`  ${e.type}:`, e.node.label, e.node.template, e.node.title);
  const aside = events.flatMap(({ e }) => (e.type === "lesson.ready" ? [e.lesson] : []))[0];
  ok("it comes back as steps beside the lesson", !!aside?.aside && aside.steps.length === steps.length);
  const said = events.flatMap(({ e }) => (e.type === "answer.done" ? [e.answer.text] : []))[0];
  ok("the transcript says the same", said === steps.map((s) => s.say).join("\n\n"));
  return { aside, made: events.flatMap(({ e }) => (e.type === "slide.ready" ? [e.node] : [])) };
};

/* a lesson, opened twice at once */
const targets = await targetsFor("3");
const [one, two] = await Promise.all([open(node("3").id, targets), open(node("3").id, targets)]);
print(`Lesson on slide 3 (first step after ${one.events.find((x) => x.e.type === "lesson.step")?.ms} ms, all after ${one.events.at(-1)!.ms} ms)`, one.lesson!.steps);
ok("two requests at once get the same lesson", JSON.stringify(one.lesson) === JSON.stringify(two.lesson));
const again = await open(node("3").id, targets);
ok("a finished lesson comes back whole, in one event", again.events.length === 1 && JSON.stringify(again.lesson) === JSON.stringify(one.lesson));

/* questions during the lesson */
let lesson = one.lesson!;
const at = lesson.steps[2];
ok("the trail is taken", (await send("POST", `${api}/trail`, { events: saw(lesson, lesson.steps.slice(0, 3).map((s) => s.id)), place: { nodeId: lesson.nodeId, lessonId: lesson.id, stepId: at.id, done: false } })).status === 204);
const here = () => ({ targets, lesson: { lessonId: lesson.id, version: lesson.version, stepId: at.id } });
console.log('\n"how do I read this table?"');
const first = outcome(await ask("3", "how do I read this table?", here()));
ok("it stands beside the step they're on", first.aside?.aside?.after === at.id);

console.log('\n"this is too hard for me, can you do the rest of this slide in easier words?"');
const events = await ask("3", "this is too hard for me, can you do the rest of this slide in easier words?", here());
outcome(events);
const change = events.flatMap(({ e }) => (e.type === "lesson.changed" ? [e.lesson] : []))[0];
ok("the rest of the lesson changed", !!change);
if (change) {
  const i = lesson.steps.findIndex((s) => s.id === at.id) + 1;
  print(`Version ${change.version}`, change.steps.slice(i));
  ok("the steps before are the same, byte for byte", JSON.stringify(change.steps.slice(0, i)) === JSON.stringify(lesson.steps.slice(0, i)));
  ok("the version went up by one", change.version === lesson.version + 1);
  ok("no id is used twice", new Set(change.steps.map((s) => s.id)).size === change.steps.length);
  lesson = change;
}

console.log("\nGoing on talking: a question in place of the one before");
const half = await ask("3", "why does the", here());
const halfId = half.flatMap(({ e }) => (e.type === "accepted" ? [e.eventId] : []))[0];
outcome(await ask("3", "why does the cell swell in pure water?", { ...here(), source: "voice", cut: true, replaces: halfId }));
const asks = ((await (await send("GET", `${api}/tree`)).json()) as SessionView).asks;
ok("the first half is gone", !asks.some((a) => a.eventId === halfId) && asks.at(-1)!.question === "why does the cell swell in pure water?");

/* formats */
const before: Prefs = await (await send("GET", "/api/prefs")).json();
ok("formats can be switched off", (await send("PUT", "/api/prefs", { ...before, off: ["sort", "drawing"] } satisfies Prefs)).ok);
console.log("\nSorting cards, while sorting is off");
const unsorted = outcome(await ask("4", "give me cards to sort into passive and active transport"));
ok("no sorting cards", unsorted.made.every((n) => n.template !== "game_sort"));
ok("and on again", (await send("PUT", "/api/prefs", before)).ok);
console.log("\nChosen format, no model asked first");
ok("a comparison", outcome(await ask("2", "why does the crowd thin out?", { format: "comparison" })).made[0]?.template === "comparison");

/* a game, put in by hand, so this doesn't hang on the model's markup */
const html = `<section class="slide game_sort" lang="en"><h2>Passive or active?</h2><p class="lead">Put each card under the way it crosses the membrane.</p><div class="body"><h3>Passive</h3><ul><li><b>Oxygen enters a muscle cell</b><p>Look at where there is more of it.</p></li><li><b>Water enters a root</b><p>Nothing pushes it.</p></li></ul><h3>Active</h3><ul><li><b>Sodium leaves a nerve cell</b><p>Outside there is already more sodium.</p></li><li><b>A root takes up scarce nitrate</b><p>The soil holds less of it than the root.</p></li></ul></div></section>`;
const gameId = `n_game_${Date.now()}`;
await db.insert(nodes).values({ id: gameId, sessionId: session.id, parentId: node("4").id, kind: "branch", label: "4.9", order: 9, title: "Passive or active?", status: "ready", html, summary: "Four cards to sort into passive and active transport.", template: "game_sort" });
const cards = ["Oxygen enters a muscle cell", "Water enters a root", "Sodium leaves a nerve cell", "A root takes up scarce nitrate"];
const gameTargets: Target[] = [{ n: 1, kind: "title", text: "Passive or active?" }, { n: 2, kind: "text", text: "Put each card under the way it crosses the membrane." }, { n: 3, kind: "box", text: "Passive" }, { n: 4, kind: "box", text: "Active" }, ...cards.map((text, i): Target => ({ n: 5 + i, kind: "card", text }))];
const game = (await open(gameId, gameTargets)).lesson!;
print("Before the game", game.steps);
ok("a game gets two steps at most, and none of them points at a card", game.steps.length <= 2 && game.steps.every((s) => s.anchors.every((a) => a.kind !== "card")));
const unplayed = await open(gameId, gameTargets, "played");
ok("no round played yet: the lesson stays as it is", JSON.stringify(unplayed.lesson) === JSON.stringify(game));
const move = (item: string, right: boolean, tries: number, got: number): TrailEvent => ({ type: "played", nodeId: gameId, at: Date.now() + got * 10 + tries, play: { item, right, tries, got, total: 4, done: got === 4 } satisfies Play });
await send("POST", `${api}/trail`, { events: [...saw(game, game.steps.map((s) => s.id)), move(cards[0], true, 1, 1), move(cards[3], false, 1, 1), move(cards[3], false, 2, 1), move(cards[2], true, 1, 2), move(cards[1], true, 1, 3), move(cards[3], true, 3, 4)], place: null });
const played = await open(gameId, gameTargets, "played");
print(`After the game (first new step after ${played.events.find((x) => x.e.type === "lesson.step")?.ms} ms)`, played.lesson!.steps.slice(game.steps.length));
ok("the steps before the game are the same", JSON.stringify(played.lesson!.steps.slice(0, game.steps.length)) === JSON.stringify(game.steps));
ok("asked twice, reviewed once", JSON.stringify((await open(gameId, gameTargets, "played")).lesson) === JSON.stringify(played.lesson));

/* what must be refused, and what a reload gets */
ok("a slide of another session: 404", (await send("POST", `${api}/lessons`, { nodeId: "nope", targets: [], reason: "open" })).status === 404);
ok("a broken request: 400", (await send("POST", `${api}/lessons`, { nodeId: 1 })).status === 400);
const reload: SessionView = await (await send("GET", `${api}/tree`)).json();
ok("a reload gets the lessons, the place and the prefs", reload.lessons?.filter((l) => !l.aside).length === 2 && !!reload.places && !!reload.prefs);
console.log(failed ? `\n${failed} WRONG` : "\nAll as it should be");
process.exit(failed ? 1 : 0);
