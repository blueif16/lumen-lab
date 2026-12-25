// One student after another talks to the real companion: our own session, lesson writer (lib/agents/teacher.ts) and answer
// (lib/orchestrator.ts), the same calls the routes make. The student is a model that plays one case of cases.ts.
import { liveCourse, targetsOnSlide } from "../live-courses";
import type { AskEvent, AskStreamEvent, Lesson, LessonStep, TrailEvent } from "../../lib/types";
import type { Case } from "./cases";
import { askJson, object } from "./model";

const { createSession, warmedUp } = await import("../../lib/sessions");
const { teach } = await import("../../lib/agents/teacher");
const { startAsk } = await import("../../lib/orchestrator");
const { recordTrail } = await import("../../lib/agents/lesson-store");
const { textBlocks } = await import("../../lib/validate");

/** He is asked this often at most, and a talk is over after this many moves of the student. */
const MAX_ASKS = 5, MAX_MOVES = 14;

/** One line of a talk. `turn` counts what the student says to him; clicks and picks belong to the turn they fall in. */
export interface Line { turn: number; by: "companion" | "student" | "lesson"; text: string; ask?: string | null; model?: string; belief?: string; thinks?: string }
export interface Talk {
  id: string; lines: Line[]; asks: number;
  /** Why it stopped. */
  end: "left" | "asked enough" | "lesson over" | "moves" | "failed";
  /** What they ticked on paper, by position. -1: it didn't get that far. */
  before: number; after: number;
  beliefEnd: string;
  /** What was on the slide, for whoever marks the talk. */
  slide: string;
  seconds: number;
  /** How long each of his answers took until all of it was there. */
  answerMs: number[];
  error?: string;
}

/** What was in the lesson was written before the student had said a word, also what he says to their pick there. */
const his = (of: Lesson) => (of.aside ? "companion" as const : "lesson" as const);
const asks = (s: LessonStep) => (s.act?.type === "choose" || s.act?.type === "reply" ? s.act.type : s.check ? "tap" : s.act?.type === "offer" ? "offer" : /[?？]\s*$/.test(s.say) ? "words" : null);
const waits = (s: LessonStep) => ["choose", "reply", "offer", "tap"].includes(asks(s) ?? "");
/** The step as they see it: no word about which answer is right. */
function seen(s: LessonStep, slideOf: (nodeId: string) => string): string {
  const at = s.anchors.find((a) => a.n === s.at)?.text.slice(0, 60);
  const a = s.act;
  const more = a?.type === "choose" ? a.options.map((o, i) => `\n   (${i + 1}) ${o.label}`).join("")
    : a?.type === "offer" ? a.options.map((o, i) => `\n   [button ${i + 1}] ${o.label}`).join("")
    : a?.type === "draw" ? `\n   (he marks on the slide: ${a.marks.map((m) => m.text ?? m.move).join(", ")})`
    : a?.type === "make" ? `\n   (a new slide: ${slideOf(a.nodeId)})`
    : a?.type === "reply" ? "\n   (he waits for your own words)"
    : a ? `\n   (${a.type})` : s.check ? "\n   (he waits for you to tap it on the slide)" : "";
  return `${at ? `[at "${at}"] ` : ""}${s.say}${more}`;
}

const STUDENT = (c: Case, slide: string) => `You play one student in a study app, so that we can test how well the app's companion teaches. Play the student truthfully: how a real person of that age talks, short and informal, one or two sentences, in the language of the slide.

Who you are: ${c.who}.

What you believe, and don't know is wrong: ${c.idea}
Why you believe it: ${c.why}
What would make you see it: ${c.letsGo}

How you play it:
- You never say that you have a wrong idea or a misconception, and you never say something that only a person who knows better would say. Your belief shows in how you answer, what you pick and what you ask.
- If he asks what you think, or asks you to work something out, answer from your belief, with your reason if he wants it.
- Being told that it's different, without what's written under "What would make you see it", doesn't change your mind. Then you say "ok" the way people do, and still answer from your belief when something new comes up, or you say what doesn't fit for you.
- Once you have really seen it, in what he said or by working it out yourself, you change your mind, and from then on you answer from what you understand now, no better than he explained it.
- If he never touches your belief, you keep it and are content.
- You're here to understand this slide and not to be polite. When you have nothing more to ask, go on or leave.

The slide in front of you:
${slide}

Reply with JSON: \`thinks\` is what goes through your mind, in one sentence. \`belief\` is "held", "shaken" or "gone". \`does\` is one of:
- "say": you say \`text\` to him. Also when he asked for your own words, or when you want to answer in words and not with a button.
- "pick": the number \`option\` of the answers or buttons he has just put up. Only when there are some.
- "tap": you tap the thing on the slide whose number is \`option\`. Only when he asks you to tap something.
- "go_on": you press "next": his next step, or the lesson goes on.
- "leave": you've had enough of this slide.
\`option\` is null unless you pick or tap, and \`text\` is "" unless you say something.`;
interface Move { thinks: string; belief: "held" | "shaken" | "gone"; does: "say" | "pick" | "tap" | "go_on" | "leave"; option: number | null; text: string }
const MOVE = object({ thinks: { type: "string" }, belief: { type: "string", enum: ["held", "shaken", "gone"] }, does: { type: "string", enum: ["say", "pick", "tap", "go_on", "leave"] }, option: { type: ["integer", "null"] }, text: { type: "string" } });

const story = (lines: Line[]) => lines.map((l) => `${l.by === "student" ? "You" : "He"}: ${l.text}`).join("\n");

async function test(c: Case, system: string, lines: Line[]): Promise<number> {
  const { option } = await askJson<{ option: number }>("student", `eval:student:${c.id}`, system,
    `ROLE: eval_paper\n\n${lines.length ? `What has happened so far:\n${story(lines)}\n\n` : ""}Now, away from him, a question on paper. Answer it as this student would at this moment, from what you believe now.\n\n${c.test.q}\n${c.test.options.map((o, i) => `(${i + 1}) ${o}`).join("\n")}\n\nReply with JSON: \`why\` in one sentence, then \`option\`, the number you tick.`,
    object({ why: { type: "string" }, option: { type: "integer", minimum: 1, maximum: c.test.options.length } }));
  return option - 1;
}

/** Never rejects: a talk that broke off says so in `error`. */
export async function talkTo(c: Case): Promise<Talk> {
  const t0 = performance.now();
  const lines: Line[] = [], answerMs: number[] = [];
  const out: Talk = { id: c.id, lines, asks: 0, end: "moves", before: -1, after: -1, beliefEnd: "held", slide: "", seconds: 0, answerMs };
  try {
    await talk(c, out);
  } catch (e) {
    Object.assign(out, { end: "failed", error: (e as Error).message });
  }
  out.seconds = Math.round((performance.now() - t0) / 1000);
  return out;
}

async function talk(c: Case, out: Talk): Promise<void> {
  const { lines, answerMs } = out;
  const courseId = await liveCourse(c.course);
  const session = await createSession(courseId);
  await warmedUp(session.id);
  const node = session.nodes.find((n) => n.label === String(c.slide))!;
  const targets = await targetsOnSlide(courseId, c.slide);
  out.slide = targets.map((t) => `${t.n}. ${t.kind === "figure" ? "(figure) " : ""}${t.text}`).join("\n");
  const system = STUDENT(c, out.slide);
  const made = new Map<string, string>();
  const slideOf = (id: string) => made.get(id) ?? "(being made)";
  const trail = (event: Record<string, unknown>) => recordTrail(session.id, async () => true, { events: [{ nodeId: node.id, at: Date.now(), ...event } as TrailEvent], place: null });
  out.before = await test(c, system, []);

  let lesson: Lesson | undefined;
  await (await teach(session.id, { nodeId: node.id, targets, reason: "open" }, (e) => { if (e.type === "lesson.ready") lesson = e.lesson; })).finished;
  if (!lesson) throw new Error("no lesson came");

  /** Steps not shown yet, and the lesson they belong to. */
  let queue: { of: Lesson; step: LessonStep }[] = lesson.steps.map((step) => ({ of: lesson!, step }));
  let ahead: typeof queue = [];
  let at: { of: Lesson; step: LessonStep } | null = null;
  const next = async (): Promise<boolean> => {
    const n = queue.shift();
    if (!n) return false;
    at = n;
    await trail({ type: "step", lessonId: n.of.id, stepId: n.step.id, by: "next", target: null });
    lines.push({ turn: out.asks, by: his(n.of), text: seen(n.step, slideOf), ask: asks(n.step) });
    return true;
  };
  for (let i = 0; i < c.steps; i++) { await next(); if (at && waits((at as { step: LessonStep }).step)) break; }

  const say = async (text: string, source: AskEvent["source"], more: Partial<AskEvent> = {}) => {
    out.asks++;
    lines.push({ turn: out.asks, by: "student", text: source === "option" ? `(presses "${text}")` : text });
    if (at && !at.of.aside) ahead = queue;
    const events: AskStreamEvent[] = [], started = performance.now();
    await (await startAsk(session.id, {
      nodeId: node.id, targets, selection: { kind: "slide", bbox: null, text: "" }, preset: null, question: text, source, ...more,
      ...(at && { lesson: { lessonId: at.of.id, version: at.of.version, stepId: at.step.id } }),
    }, (e) => events.push(e))).finished;
    answerMs.push(Math.round(performance.now() - started));
    for (const e of events) if (e.type === "slide.ready") made.set(e.node.id, `"${e.node.title}": ${textBlocks(e.node.html).join(" / ").slice(0, 900)}`);
    const changed = events.flatMap((e) => (e.type === "lesson.changed" ? [e.lesson] : [])).at(-1);
    if (changed) { const had = new Set(lesson!.steps.slice(0, lesson!.steps.length - ahead.length).map((s) => s.id)); lesson = changed; ahead = changed.steps.filter((s) => !had.has(s.id)).map((step) => ({ of: changed, step })); }
    const aside = events.flatMap((e) => (e.type === "lesson.ready" && e.lesson.aside ? [e.lesson] : []))[0];
    if (!aside) throw new Error("no answer came");
    queue = aside.steps.map((step) => ({ of: aside, step }));
  };
  /** Everything up to where he waits for them, as pressing "next" through it would show. */
  const show = async () => { while (await next()) if (waits(at!.step)) return; };

  await say(c.opening, "chat");
  await show();
  for (let n = 0; n < MAX_MOVES; n++) {
    const step = at!.step, act = step.act;
    const m = await askJson<Move>("student", `eval:student:${c.id}`, system, `ROLE: eval_student\n\nWhat has happened so far:\n${story(lines)}\n\nWhat do you do now?`, MOVE);
    out.beliefEnd = m.belief;
    const add = (text: string) => lines.push({ turn: out.asks, by: "student", text, belief: m.belief, thinks: m.thinks });
    if (m.does === "leave") { add("(leaves)"); out.end = "left"; break; }
    if (m.does === "pick" && act?.type === "choose" && act.options[m.option! - 1]) {
      const o = act.options[m.option! - 1];
      add(`(picks "${o.label}", which is ${o.right ? "right" : "wrong"})`);
      await trail({ type: "chose", lessonId: at!.of.id, stepId: step.id, option: m.option! - 1, right: o.right });
      lines.push({ turn: out.asks, by: his(at!.of), text: o.reply });
      if (o.right) await show();
      continue;
    }
    if (m.does === "tap" && step.check) {
      const right = m.option === step.check.n;
      add(`(taps "${targets[m.option! - 1]?.text ?? "nothing"}", which is ${right ? "right" : "wrong"})`);
      await trail({ type: "tapped", lessonId: at!.of.id, stepId: step.id, n: m.option, right });
      lines.push({ turn: out.asks, by: his(at!.of), text: right ? step.check.right : step.check.wrong });
      if (right) await show();
      continue;
    }
    const offered = m.does === "pick" && act?.type === "offer" ? act.options[m.option! - 1] : undefined;
    if (offered?.question && out.asks < MAX_ASKS) { await say(offered.question, "option", offered.format ? { format: offered.format } : {}); lines.at(-1)!.belief = m.belief; await show(); continue; }
    if (m.does === "say" && m.text.trim()) {
      if (out.asks >= MAX_ASKS) { add(m.text); out.end = "asked enough"; break; }
      await say(m.text, "chat");
      Object.assign(lines.findLast((l) => l.by === "student")!, { belief: m.belief, thinks: m.thinks });
      await show();
      continue;
    }
    add("(goes on)");
    if (!queue.length) { queue = ahead; ahead = []; }
    if (!queue.length) { out.end = "lesson over"; break; }
    await show();
  }
  out.after = await test(c, system, lines);
}
