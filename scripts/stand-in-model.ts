// A stand-in for Fireworks, for building without the model (its plan ended on Dec 23, 2026; user, Dec 24: "we know how the
// format is, just assume the response and stuff for now"). It speaks the same streaming format at about the same speed, and
// answers in the roles' own formats with words that say they are a stand-in's. So the whole app runs, from the student's
// question to the widget on the board, through the real parsing, checks, database, streams and player. It says nothing
// about how well the companion teaches: never judge, measure, demo or deploy with it.
//
//   pnpm tsx scripts/stand-in-model.ts [3190]
//   MODEL_PROVIDER=fireworks FIREWORKS_BASE_URL=http://localhost:3190/v1 FIREWORKS_API_KEY=stand-in pnpm dev -p 3111
//   curl -d 402 localhost:3190/outage     the plan is over (or 429, 503, hang); -d over: it works again (docs/design/outage.md)
//
// On a board, name a kind of widget ("quiz", "graph", "a 3D lab") or a fixture ("steps-equation") and it puts up one of
// tests/widgets/fixtures or tests/lab3d/fixtures; tests/stand-in/board/<name>.json holds whole turns ({"items": [...]}), such
// as drawings, asked for by <name>. A course is made from a document you give it (tests/stand-in/material.ts), not from a
// topic. What it has no answer for (a topic's plan, games) is refused with a 501.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { checkAnswers, drawingAsked } from "../tests/stand-in/checks";
import { materialAnswers } from "../tests/stand-in/material";
import { taught, teachingAnswers } from "../tests/stand-in/teaching";
import { sceneAsked, sceneSlide } from "../tests/stand-in/scenes";

const ROOT = path.resolve(import.meta.dirname, "..");
const FOLDERS = ["tests/widgets/fixtures", "tests/lab3d/fixtures"];
const TURNS = "tests/stand-in/board";

const names = (dir: string) => (existsSync(path.join(ROOT, dir)) ? readdirSync(path.join(ROOT, dir)).filter((f) => f.endsWith(".json") && !/broken|^probe-/.test(f)).map((f) => f.slice(0, -5)).sort() : []);
const read = (dir: string, name: string) => JSON.parse(readFileSync(path.join(ROOT, dir, `${name}.json`), "utf8"));

/* ---------- the steps on a slide ---------- */

const step = (say: string, at: string | null = null, more: Record<string, unknown> = {}) =>
  ({ at, move: at ? "ring" : "none", to: null, say, added: null, face: "attentive", pace: "press", check: null, act: null, ...more });

/** "3 Tank" for the first few things on the slide: a line of the numbered list, its number and up to 5 words. */
function stops(user: string, most = 3): string[] {
  const list = user.split("\nOn the slide:\n")[1]?.split("\n\n")[0] ?? "";
  return list.split("\n").map((l) => /^\W*(\d+)[.:)]?\s+(.+)$/.exec(l)).filter((m) => m !== null)
    .map((m) => `${m[1]} ${m[2].replace(/\s*[[(].*$/, "").split(/\s+/).slice(0, 5).join(" ")}`).slice(0, most);
}

function lesson(user: string) {
  const at = stops(user);
  return {
    missed: "stand-in", ask: "stand-in", stops: at, alone: "stand-in",
    steps: [
      step("This is the stand-in talking, because the model is away.", null, { face: "curious" }),
      ...at.map((a, i) => step(`This is stop number ${i + 1} on this slide.`, a)),
      step("Which of these three is the second one?", null, {
        face: "curious",
        act: { type: "choose", options: [
          { label: "The first one", right: false, reply: "That comes before it. Count one further." },
          { label: "The second one", right: true, reply: "Yes, that's the one." },
          { label: "The third one", right: false, reply: "That's one too far. Go back one." }] },
      }),
      step("That was the last step here. The next slide goes on from it.", null, { face: "pleased" }),
    ],
  };
}

/** What he has to say beyond a slide (lib/teaching/notes.ts). */
function notes(user: string) {
  const question = (use: "first" | "fresh", ask: string) => ({
    use, ask, working: "stand-in", right: { label: "The second one", reply: "Yes, that's the one." },
    wrong: ["The first one", "The third one"].map((label) => ({ label, belief: "stand-in", nudge: "That's the one beside it." })),
  });
  return {
    why: `The stand-in's reason behind "${/^Slide \d+: (.*)$/m.exec(user)?.[1] ?? "this slide"}".`, everyday: null, mistake: null, terms: [], before: [],
    questions: [question("first", "The stand-in asks before it explains. Which one is it?"), question("fresh", "The stand-in asks once more at the end. Which one is it?")], beyond: [],
  };
}

const field = (user: string, name: string) => new RegExp(`"${name}": "((?:[^"\\\\]|\\\\.)*)"`).exec(user)?.[1] ?? "";

function live(user: string) {
  const asked = field(user, "question");
  const board = /\bboard\b/i.test(`${asked} ${field(user, "wants")}`);
  const drawing = sceneAsked(asked) ?? drawingAsked(asked);
  if (drawing) return { want: "stand-in", steps: [step("The stand-in is drawing this for you.", null, { act: drawing })], said: [], rest: null };
  const other = taught(user, step); // "get it wrong", "how do we know that?" and more (tests/stand-in/teaching.ts)
  if (other) return { want: "stand-in", steps: other, said: [], rest: null };
  const act = board ? { type: "board", board: "new", layout: "full", topic: asked.slice(0, 60) || "Stand-in board" } : null;
  return {
    want: "stand-in",
    // What it was told about them (lib/recall/learner.ts), so it can be seen that it gets there.
    steps: /\bwrong\b/i.test(asked) && /^- .*Right is/m.test(user) ? [step(`The stand-in was told this about you. ${/^- (.*Right is[^\n]*)/m.exec(user)![1]}`)] : board
      ? [step("Let's go to the board for this.", null, { act })]
      : [step("I heard your question. This answer comes from the stand-in.", stops(user, 1)[0] ?? null), step("With the model back, the real answer would be here.")],
    said: [], rest: null,
  };
}

/* ---------- a turn on the board ---------- */

const place = (where: string, w: number, h: number | null, of: string | null = null) => ({ where, of, col: null, row: null, w, h });
const say = (text: string, at: string | null = null) => ({ type: "say", text, at, face: "attentive" });
const write = (id: string, kind: string, text: string, w = 12) => ({ type: "write", id, place: place("next", w, null), kind, text });

export function boardTurn(user: string) {
  const turn = Number(/Turn (\d+)\./.exec(user)?.[1] ?? 1);
  // What the student said, and only on the first turn what the board is for.
  const said = (/^[^\n]*?: "([^\n]*)"$/m.exec(user.split("\n").slice(2).join("\n"))?.[1] ?? "") + (turn === 1 ? ` ${/^Board "([^"]*)"/m.exec(user)?.[1] ?? ""}` : "");
  const words = said.toLowerCase();
  const whole = names(TURNS).find((n) => words.includes(n));
  if (whole) return read(TURNS, whole);
  const all = FOLDERS.flatMap((dir) => names(dir).map((name) => ({ dir, name, spec: read(dir, name) as { kind: string; title: string; data?: { stage?: string } } })));
  // The longest name first: "quiz-chinese" has "quiz" in it.
  const wanted = all.filter((f) => words.includes(f.name)).sort((a, b) => b.name.length - a.name.length);
  const kinds = all.filter((f) => (/\b3d\b/.test(words) ? f.spec.data?.stage === "3d" : words.includes(f.spec.kind) || words.includes(f.spec.kind.replace(/s$/, ""))));
  const found = wanted[0] ?? kinds[turn % Math.max(1, kinds.length)];
  if (!found) {
    return { items: [
      say("This board is run by the stand-in."),
      write(`h${turn}`, "heading", "Stand-in board"),
      say("Name a kind of widget and I'll put one up."),
      write(`t${turn}`, "text", `Ask for: ${[...new Set([...all.map((f) => f.spec.kind), "3D", ...names(TURNS)])].join(", ")}`),
    ] };
  }
  const id = `w${turn}`;
  return { items: [
    say(`Here is ${found.name.replace(/-/g, " ")}.`),
    write(`h${turn}`, "heading", found.spec.title),
    { type: "widget", id, place: place("next", 8, 12), widget: { marks: [], ...found.spec } },
    say("Try it, and tell me what you see.", id),
  ] };
}

/* ---------- reading a course in ---------- */

function digest(user: string) {
  const lines = (user.split("Text on the slide:\n")[1] ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  return { title: /^Slide \d+: (.*)$/m.exec(user)?.[1] ?? lines[0]?.slice(0, 80) ?? "Slide", keyPoints: lines.slice(0, 4), concepts: [], prerequisites: [], likelyConfusions: [], summary: lines.join(" ").slice(0, 280) };
}

const ANSWERS: Record<string, (user: string) => unknown> = {
  ...checkAnswers, // a slide of his own, and the checks: "draw it with a mistake" (tests/stand-in/checks.ts)
  ...teachingAnswers, // what he says compared with the course, and the students of scripts/teaching-eval
  ...materialAnswers, // a course from a document, and the pages of it that are pictures (tests/stand-in/material.ts)
  slide_builder: (user) => sceneSlide(user) ?? checkAnswers.slide_builder(user), // "draw the pulley" (tests/stand-in/scenes.ts)
  warmup: () => "ok", lesson, live, board: boardTurn, digest, notes,
  lesson_change: () => ({ steps: [step("The game is over. This comment is the stand-in's.")] }),
  opening: (user) => ({ steps: [step(`Before this slide, the stand-in was told that you picked "${field(user, "picked")}". The right one was "${field(user, "right")}".`, stops(user, 1)[0] ?? null)] }),
  course_summary: (user) => ({ goal: "Stand-in summary.", conceptMap: [...user.matchAll(/^Slide \d+: (.*)$/gm)].map((m) => ({ text: m[1], level: 0 })), misconceptions: [], tone: "Plain." }),
};

/** The reply to a request's user message, or null for a role it has no answer for. */
export function answerTo(user: string): string | null {
  const role = /^ROLE: (\w+)/m.exec(user)?.[1] ?? "";
  const make = Object.hasOwn(ANSWERS, role) ? ANSWERS[role] : null;
  if (!make) return null;
  const answer = make(user);
  if (answer === null) return null;
  return typeof answer === "string" ? answer : JSON.stringify(answer);
}

/* ---------- the server ---------- */

/** About what we measured with the real one: a first word after 0.9 s, then 1,200 tokens a second. */
const WAIT_MS = Number(process.env.STAND_IN_WAIT ?? 900);
const LETTERS = 96;
const EVERY_MS = 20;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Set by POST /outage: a status that every call gets, or "hang" for no answer at all. null: it works. */
let outage: string | null = null;

/** Resolves to the port once it listens. 0: any that is free. */
export function serve(port: number, log: (...line: unknown[]) => void = console.log): Promise<number> {
  const server = createServer(async (req, res) => {
    if (req.method !== "POST" || !/\/(chat\/completions|outage)$/.test(req.url ?? "")) return void res.writeHead(404).end();
    let body = "";
    for await (const part of req) body += part;
    if (req.url!.endsWith("/outage")) {
      outage = body.trim() === "over" ? null : body.trim();
      return void res.end(`${outage ? `Away: ${outage}` : "Working"}\n`);
    }
    if (outage === "hang") return void log("no answer: hang");
    if (outage) return void res.writeHead(Number(outage), { "content-type": "application/json" }).end(JSON.stringify({ error: { message: "The stand-in was told to be away." } }));
    const { messages } = JSON.parse(body) as { messages: { role: string; content: string | { type: string; text?: string }[] }[] };
    const last = messages.at(-1)!.content;
    const user = typeof last === "string" ? last : last.map((p) => p.text ?? "").join("");
    const answer = answerTo(user);
    log(new Date().toISOString().slice(11, 19), /^ROLE: \w+/m.exec(user)?.[0] ?? "no role", answer ? `${answer.length} letters` : "refused");
    if (answer === null) {
      res.writeHead(501, { "content-type": "application/json" });
      return void res.end(JSON.stringify({ error: { message: "The stand-in model has no answer for this role.", code: "STAND_IN" } }));
    }
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
    const send = (choices: unknown[], more = {}) => res.write(`data: ${JSON.stringify({ id: "stand-in", object: "chat.completion.chunk", model: "stand-in", choices, ...more })}\n\n`);
    await sleep(WAIT_MS);
    for (let i = 0; i < answer.length && !res.destroyed; i += LETTERS) {
      send([{ index: 0, delta: { content: answer.slice(i, i + LETTERS) }, finish_reason: null }]);
      await sleep(EVERY_MS);
    }
    const tokens = (s: string) => Math.ceil(s.length / 4);
    send([{ index: 0, delta: {}, finish_reason: "stop" }]);
    send([], { usage: { prompt_tokens: tokens(body), completion_tokens: tokens(answer), total_tokens: tokens(body) + tokens(answer) } });
    res.end("data: [DONE]\n\n");
  });
  return new Promise((ready) => server.listen(port, "127.0.0.1", () => {
    const { port: at } = server.address() as AddressInfo;
    log(`Stand-in model on http://localhost:${at}/v1`);
    ready(at);
  }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) void serve(Number(process.argv[2] ?? 3190));
