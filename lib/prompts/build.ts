// Assembles the system prompt: P0 (p0.md) + P1 (the course pack) + how this student likes to learn + P2 (the session path).
// The same state must always give the same bytes, or the provider can't reuse its prompt cache. So: no dates,
// no ids, fixed key order in JSON, and P2 only ever grows at the end.
// How they like to learn is the person's, so it comes after the pack: everyone who studies the same course shares P0 and P1.
import fs from "node:fs";
import path from "node:path";
import { getPack } from "../ingest/pack";
import { FORMAT_NAMES, SWITCHES_TITLE } from "../interactions";
import type { SeenStep, SoFar } from "../agents/lesson-store";
import { learnerNow } from "../recall/current";
import { guessesOf } from "../validate";
import { COURSE_PACK, SESSION_PATH } from "./parts";
import type { AskEvent, Format, FrameIssue, Handoff, Play, Preset, Target } from "../types";

let p0: string | undefined;
export const getP0 = () =>
  (p0 ??= fs.readFileSync(path.join(process.cwd(), "lib/prompts/p0.md"), "utf8").trim());

/** Pure, so tests can build it twice and compare. `packMarkdown` goes in untouched. `learning` is learningBlock's, or "". */
export const assembleSystem = (packMarkdown: string, p2: string, learning = "") =>
  `${getP0()}${COURSE_PACK}${packMarkdown}${learning && `\n\n${learning}`}${SESSION_PATH}${p2}`;

export interface PromptState {
  sessionId: string;
  courseId: string;
  packVersion: number;
  p2: string;
  /** How the session's owner likes to learn: learningBlock (lib/learning.ts), read again for every call. "" or missing: nothing set. */
  learning?: string;
}

// One string per session, replaced when its state moves on.
const KEEP = 50;
const built = new Map<string, { state: PromptState; system: string }>();

export async function buildSystem(state: PromptState): Promise<string> {
  const hit = built.get(state.sessionId);
  if (hit && hit.state.courseId === state.courseId && hit.state.packVersion === state.packVersion && (hit.state.learning ?? "") === (state.learning ?? "")) {
    if (hit.state.p2 === state.p2) return hit.system;
    if (state.p2.startsWith(hit.state.p2)) {
      const system = hit.system + state.p2.slice(hit.state.p2.length);
      built.set(state.sessionId, { state, system });
      return system;
    }
  }
  const pack = await getPack(state.courseId, state.packVersion);
  if (!pack) throw new Error(`No course pack ${state.courseId} v${state.packVersion}`);
  const system = assembleSystem(pack.markdown, state.p2, state.learning);
  built.delete(state.sessionId);
  built.set(state.sessionId, { state, system });
  if (built.size > KEEP) built.delete(built.keys().next().value!);
  return system;
}

/* ---------- P2 lines: one per finished agent ---------- */

/** One line, cut at a word or, in scripts without spaces, at a character. */
export function oneLine(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const chars = [...flat];
  if (chars.length <= max) return flat;
  const cut = chars.slice(0, max - 1).join("");
  const space = cut.lastIndexOf(" ");
  return `${(space > cut.length * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export interface AskedFor {
  question: string | null;
  preset: Preset | null;
  /** The student chose it themselves. */
  format?: Format;
}

const asked = ({ question, preset, format }: AskedFor) =>
  question ? `asked "${oneLine(question, 160)}"` : preset ? `pressed "${preset}"` : format ? `chose "${format}"` : "put the companion on it";

export const slideLine = (s: { label: string; title: string; summary: string } & AskedFor) =>
  `- Slide ${s.label} "${oneLine(s.title, 100)}": ${oneLine(s.summary, 220)} (student ${asked(s)})\n`;

export const answerLine = (a: { label: string; selection: string; text: string } & AskedFor) =>
  `- On slide ${a.label} the student ${asked(a)}${
    a.selection ? ` about "${oneLine(a.selection, 100)}"` : ""
  }. Answered: ${oneLine(a.text.replace(/[*_#`>]+/g, ""), 260)}\n`;

/* ---------- user messages (T): the only part that differs between calls ---------- */

// Each one ends with the language to write in. p0.md says it too, but after thousands of tokens of course in one language
// the model wrote in that language whatever the student had typed.

/** What the attached picture is, for the models that get one. */
export type Pictured = "drawing" | "region" | null;
const pictureNote = (p: Pictured | undefined) => p
  ? `\n\nThe picture is the slide as the student sees it right now. ${p === "drawing"
    ? "What they drew on it with a pen is in bright magenta, and is not part of the slide. Work out what the drawing points at or asks about: a ring or an underline picks something out, an arrow or a line joins two things or shows a direction, and a word or a sign says what they mean."
    : "The magenta frame is theirs and shows the part they mean."} The selection text was read from the same area and can leave things out, so where the two disagree, trust the picture. Never mention the picture, the colour magenta or the frame to the student.`
  : "";

export function agentUser(h: Handoff & { justSaid?: string }): string {
  const { role, parent, title, template, brief, selectionText, justSaid, studentQuestion, siblingTitles, maxWords, pictured } = h;
  return `ROLE: ${role}\n${JSON.stringify(
    { parent, title, template, brief, selectionText, justSaid, studentQuestion, siblingTitles, maxWords },
    null, 1,
  )}${pictureNote(pictured)}\n\nWrite every word in the language the student typed in, also when the course is in another one. If they typed nothing, use the language of ${parent}.`;
}

export const repairUser = (r: { title: string; html: string; issues: FrameIssue[] }) =>
  `ROLE: repair\nTitle: ${oneLine(r.title, 200)}\n\nWhat's wrong:\n${
    r.issues.map((i) => `- ${oneLine(i.message, 400)}`).join("\n")
  }\n\nThe slide:\n${r.html}`;

/* ---------- lessons ---------- */

export interface LessonSlide {
  label: string;
  title: string;
  /** Where the student goes after the last step. null at the end of the course. */
  next: string | null;
  /** The question this slide was made for. null for the teacher's own slides. */
  madeFor: AskedFor | null;
  /** Language code of a slide we made. The teacher's slides don't say. */
  lang: string | null;
  /** How this student wants it, from Prefs. */
  wishes: string | null;
  /** How they're doing in this course (learnerNote in lib/recall/learner.ts). Missing: what the lessons route has read for this request. */
  learner?: string;
}

/** It comes near the end, where it's read last. It changes from student to student, so it isn't part of the cached prompt. */
export const wishesNote = (wishes: string | null) =>
  wishes ? `\n\nWhat this student wishes. It counts more than our default and everything else about how you do this, also for which kinds of slide you pick:\n${wishes}` : "";
/** How they're doing goes just before their wishes: it changes with every answer, so it isn't part of the cached prompt either. */
export const learnerPart = (learner: string | undefined) => (learner ? `\n\n${learner}` : "");
const wishing = ({ wishes, learner }: LessonSlide) => learnerPart(learner ?? learnerNow()) + wishesNote(wishes);

/** Stands for a thing without words, such as a picture nobody described. */
export const NO_WORDS = "(no words)";
/** Roughly where a thing is, in thirds: enough to say "on the left" or "below", which the model can't see otherwise. */
export function placeOf([x0, y0, x1, y1]: [number, number, number, number]): string {
  const third = (a: number, b: number, [low, mid, high]: string[]) => ((a + b) / 2 < 1 / 3 ? low : (a + b) / 2 < 2 / 3 ? mid : high);
  if (x1 - x0 > 0.6 && y1 - y0 > 0.6) return "most of the slide";
  const across = x1 - x0 > 0.6 ? "full width" : third(x0, x1, ["left", "centre", "right"]);
  return `${third(y0, y1, ["top", "middle", "bottom"])}, ${across}`;
}
/** "3 Tank → Filter [arrow, top, left]", with the words next to the number, because that's how the model names a thing. */
const numbered = (targets: Target[]) =>
  targets.length ? targets.map((t) => `${t.n} ${oneLine(t.text, 160) || NO_WORDS} [${t.kind}${t.bbox ? `, ${placeOf(t.bbox)}` : ""}]`).join("\n") : "(nothing that can be pointed at)";
/** The same for a thing an earlier step was about. It carries today's number, or the model writes its own steps without one too. */
const named = ({ text, kind }: Target, targets: Target[]) => {
  const n = targets.find((t) => t.text === text && t.kind === kind)?.n;
  return `${n ? `${n} ` : ""}${oneLine(text, 60) || NO_WORDS}`;
};
const inLanguage = (s: LessonSlide) => (s.lang ? `the language of this slide ("${s.lang}")` : "the language of this slide");
/** What a step asked of the student, and what they did. A follow-up such as "why not the second one?" is about this. */
function asks({ act, check, anchors, did }: SeenStep): string {
  const list = (all: string[]) => all.map((t) => `"${t}"`).join(", ");
  const what = check ? `it asks them to tap "${oneLine(anchors.find((a) => a.n === check.n)?.text ?? "", 60)}"`
    : act?.type === "choose" ? `it asks them to pick: ${list(act.options.map((o) => o.label))}. Right: ${list(act.options.filter((o) => o.right).map((o) => o.label))}`
    : act?.type === "offer" ? `it offers: ${list(act.options.map((o) => o.question ?? o.label))}`
    : act?.type === "make" ? "it makes them a slide"
    : act?.type === "reply" ? "it asks for their own words"
    : act?.type === "draw" ? `it draws on: ${list(act.marks.map((m) => oneLine(anchors.find((a) => a.n === m.at)?.text ?? "", 40)))}`
    : act?.type === "board" ? `it opens a board for "${oneLine(act.topic, 120)}"` : null;
  return what ? ` [${what}${did ? `. Then ${did}` : ""}]` : "";
}
/** Steps that are written already, with what the cursor was on. */
const script = (steps: SeenStep[], targets: Target[], withIds = false) =>
  steps.length ? steps.map((s) => `- ${withIds ? `${s.id}: ` : ""}${oneLine(s.say, 320)}${s.anchors[0] && !s.check ? ` [at: ${named(s.anchors[0], targets)}]` : ""}${asks(s)}${s.wrong ? " [you had this wrong and have taken it back: what is so stands in the course]" : ""}`).join("\n") : "(none)";

const slideHead = (s: LessonSlide, more: Record<string, unknown> = {}) =>
  JSON.stringify({ slide: `Slide ${s.label}`, title: s.title, madeFor: s.madeFor ? `The student ${asked(s.madeFor)}` : undefined, next: s.next, ...more }, null, 1);

export const lessonUser = (s: LessonSlide & { targets: Target[]; playing: boolean }) =>
  `ROLE: lesson\n${slideHead(s, { kind: s.playing ? "a quiz or game the student is about to play" : undefined })}\n\nOn the slide:\n${numbered(s.targets)}${wishing(s)}\n\nWrite every step in ${inLanguage(s)}.`;

/** What they got wrong on the slide before, for the step that takes it up here. */
export interface Missed { label: string; title: string; question: string; picked: string | null; right: string; /** What he said to it. */ reply: string | null; solved: boolean }
/**
 * The lesson on a slide is written before the student has answered on the slide before it. When that answer shows a wrong
 * idea, this asks for the one step that goes in front (lib/recall/opening.ts). It has no section in p0.md, so everything is here.
 */
export const openingUser = (s: LessonSlide & { targets: Target[]; missed: Missed; first: string }) =>
  `ROLE: opening\n${slideHead(s, { missed: { on: `Slide ${s.missed.label}: ${s.missed.title}`, asked: s.missed.question, picked: s.missed.picked ?? undefined, right: s.missed.right, youSaid: s.missed.reply ?? undefined, foundItInTheEnd: s.missed.solved } })
  }\n\nThe lesson for this slide is written already, and it begins with: "${oneLine(s.first, 200)}"\nSince then the student got a question wrong on the slide before (\`missed\`). Write the one step that goes in front of the lesson and takes this up: name what they thought, kindly and in a few words, and show at a thing on this slide what it changes about that idea, or what to watch for here because of it. It then runs on into the lesson's first sentence. If nothing on this slide touches the idea, say in one sentence what to keep from it. It tells them something and asks nothing: the question itself comes back another day.\n\nReply with JSON only, with one step as in "How a step is written": {"steps": [{…}]}\n\nOn the slide:\n${
    numbered(s.targets)}${wishesNote(s.wishes)}\n\nWrite the step in ${inLanguage(s)}.`;

/** More than this says nothing new about where the student is. */
const MAX_BEFORE = 20;
/** How the question reached us, for the model. */
const HOW: Record<AskEvent["source"], string> = {
  popover: "typed it", chat: "typed it", option: "picked it from the questions you offered",
  voice: "said it out loud, and it was written down by a machine, so a word can be wrong",
  drop: "put the companion on the thing in `selection` and said nothing",
};

export interface LiveInput extends LessonSlide {
  ask: Pick<AskEvent, "source" | "selection" | "question" | "cut">;
  /** What they pointed at, as readSelection in the orchestrator describes it. */
  selectionText: string;
  /** What the button or the format they pressed stands for. */
  wants: string | null;
  pictured: Pictured;
  targets: Target[];
  playing: boolean;
  soFar: SoFar;
  /** What a new slide can be. */
  formats: Format[];
  /** What the student has switched off. */
  off: Format[];
  /** The boards already opened from this slide. */
  boards?: { id: string; title: string }[];
}

export const liveUser = (r: LiveInput) =>
  `ROLE: live\n${slideHead(r, {
    kind: r.playing ? "a quiz or game the student is still playing" : undefined,
    selection: { kind: r.ask.selection.kind, text: r.selectionText },
    student: r.ask.question || r.ask.source === "drop" ? HOW[r.ask.source] : "pressed a button",
    question: r.ask.question ?? undefined, wants: r.wants ?? undefined, interrupted: r.ask.cut || undefined, formats: r.formats,
    boards: r.boards?.length ? r.boards.map(({ id, title }) => ({ id, title })) : undefined,
  })}${pictureNote(r.pictured)}${r.off.length
    ? `\n\nThe student has switched off: ${r.off.map((f) => `${f} ("${FORMAT_NAMES[f]}")`).join(", ")}. If they ask for one of these by name, say that it's off and that they can switch it on under "${SWITCHES_TITLE}", and help in words meanwhile.`
    : ""}\n\nOn the slide:\n${numbered(r.targets)}\n\nWhat you've said on this slide, oldest first:\n${
    script(r.soFar.before.slice(-MAX_BEFORE), r.targets)}\n\nThe step they are on:\n${r.soFar.current ? script([r.soFar.current], r.targets) : "(none: the lesson isn't running)"}\n\nSteps of the lesson still to come:\n${
    script(r.soFar.ahead, r.targets, true)}${wishing({ ...r, learner: r.learner ?? r.soFar.learner })}\n\nWrite \`steps\` in the language ${r.ask.question ? "of the question, also when the course is in another one" : "of this slide"}. Write \`rest\` in ${inLanguage(r)}.`;

const MAX_SOURCE = 8000;
const MAX_WRONG = 20;
/** The words and marks of a slide without what only draws it, so the right places can be read off it. */
const source = (html: string) => html.replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, "").replace(/<!--[\s\S]*?-->/g, "").replace(/\s+/g, " ").slice(0, MAX_SOURCE);

/** The text of a guess as the slide sends it (public/slide-frame/game.js): the question, shortened when it's long, and what they said. */
const GUESSED = /^([\s\S]*) → ([\s\S]*)$/;
/** How the round went. A guess on a scale is neither right nor wrong: there it matters how far off it was. */
function roundOf(html: string, plays: Play[]): string {
  const guesses = guessesOf(html);
  if (!guesses) return `What went wrong, in order:\n${
    plays.filter((p) => !p.right).slice(0, MAX_WRONG).map((p) => `- "${oneLine(p.item, 120)}" in the wrong place, or the wrong choice (try ${p.tries})`).join("\n") || "(nothing)"
  }\n\nRight at the first try: ${plays.filter((p) => p.right && p.tries === 1).length} of ${plays.at(-1)!.total}`;
  return `What they guessed before they were told. No guess is a mistake: go by how far off it was, and by the idea that leads there.\n${plays.map((p) => {
    const [, asked, guess] = GUESSED.exec(p.item) ?? [null, p.item, null];
    const g = guesses.find((q) => q.name.replace(/\s+/g, " ").startsWith(asked.replace(/\s+/g, " ").trim()));
    return `- ${oneLine(asked, 160)}${guess === null ? "" : ` They guessed ${guess}`}, ${p.right ? "close" : "far off"}.${g ? ` It is ${g.answer}, on a scale from ${g.low} to ${g.high}.` : ""}`;
  }).join("\n")}\n\nClose: ${plays.filter((p) => p.right).length} of ${plays.at(-1)!.total}`;
}

export const reviewUser = (s: LessonSlide & { targets: Target[]; html: string; plays: Play[] }) =>
  `ROLE: lesson_change\n${slideHead(s, { kind: "a quiz or game the student has just finished" })}\n\nOn the slide:\n${numbered(s.targets)}\n\nThe slide's source, with the right answers:\n${
    source(s.html)}\n\n${roundOf(s.html, s.plays)}${wishing(s)}\n\nWrite every step in ${inLanguage(s)}.`;
