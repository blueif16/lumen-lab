// Assembles the system prompt: P0 (p0.md) + P1 (the course pack) + P2 (the session path).
// The same state must always give the same bytes, or Fireworks can't reuse its prompt cache. So: no dates,
// no ids, fixed key order in JSON, and P2 only ever grows at the end.
import fs from "node:fs";
import path from "node:path";
import { getPack } from "../ingest/pack";
import { FORMAT_NAMES, SWITCHES_TITLE } from "../interactions";
import type { Format, FrameIssue, Handoff, LessonStep, Play, Preset, Selection, Target } from "../types";

let p0: string | undefined;
export const getP0 = () =>
  (p0 ??= fs.readFileSync(path.join(process.cwd(), "lib/prompts/p0.md"), "utf8").trim());

/** Pure, so tests can build it twice and compare. `packMarkdown` goes in untouched. */
export const assembleSystem = (packMarkdown: string, p2: string) =>
  `${getP0()}\n\n# Course pack\n\n${packMarkdown}\n\n# Session path\n\n${p2}`;

export interface PromptState {
  sessionId: string;
  courseId: string;
  packVersion: number;
  p2: string;
}

// One string per session, replaced when its state moves on.
const KEEP = 50;
const built = new Map<string, { state: PromptState; system: string }>();

export function buildSystem(state: PromptState): string {
  const hit = built.get(state.sessionId);
  if (hit && hit.state.courseId === state.courseId && hit.state.packVersion === state.packVersion) {
    if (hit.state.p2 === state.p2) return hit.system;
    if (state.p2.startsWith(hit.state.p2)) {
      const system = hit.system + state.p2.slice(hit.state.p2.length);
      built.set(state.sessionId, { state, system });
      return system;
    }
  }
  const pack = getPack(state.courseId, state.packVersion);
  if (!pack) throw new Error(`No course pack ${state.courseId} v${state.packVersion}`);
  const system = assembleSystem(pack.markdown, state.p2);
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
  question ? `asked "${oneLine(question, 160)}"` : preset ? `pressed "${preset}"` : `chose "${format}"`;

export const slideLine = (s: { label: string; title: string; summary: string } & AskedFor) =>
  `- Slide ${s.label} "${oneLine(s.title, 100)}": ${oneLine(s.summary, 220)} (student ${asked(s)})\n`;

const replyLine = (a: { label: string; selection: string } & AskedFor, how: string, text: string) =>
  `- On slide ${a.label} the student ${asked(a)}${
    a.selection ? ` about "${oneLine(a.selection, 100)}"` : ""
  }. ${how}: ${oneLine(text.replace(/[*_#`>]+/g, ""), 260)}\n`;

export const answerLine = (a: { label: string; selection: string; text: string } & AskedFor) => replyLine(a, "Answered", a.text);
export const shownLine = (a: { label: string; selection: string; steps: Pick<LessonStep, "say">[] } & AskedFor) =>
  replyLine(a, "Shown on that slide", a.steps.map((s) => s.say).join(" "));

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

export interface RouterInput {
  label: string;
  title: string;
  selection: { kind: Selection["kind"]; text: string };
  preset: Preset | null;
  question: string | null;
  pictured?: Pictured;
  /** The step of the lesson they were on when they asked. */
  justSaid?: string;
  /** What this question can become. */
  formats: Format[];
  /** What the student has switched off. */
  off: Format[];
}

export const routerUser = (r: RouterInput) =>
  `ROLE: router\n${JSON.stringify(
    { on: `Slide ${r.label}`, slideTitle: r.title, selection: r.selection, justSaid: r.justSaid, button: r.preset, question: r.question, formats: r.formats },
    null, 1,
  )}${pictureNote(r.pictured)}${r.off.length
    ? `\n\nThe student has switched off: ${r.off.map((f) => `${f} ("${FORMAT_NAMES[f]}")`).join(", ")}. If they ask for one of these by name, plan an answer. Its brief says which one is off, that they can switch it on under "${SWITCHES_TITLE}", and what would help them in words meanwhile.`
    : ""}\n\nWrite everything in the plan in the language of the question, also when the course is in another one.`;

/** For the one retry. `running` names what has already started, so the new plan keeps it. */
export const routerRetryUser = (first: string, problem: string, running: string[]) =>
  `${first}\n\nYour last reply couldn't be used: ${problem}. Reply again with the whole plan as JSON.${
    running.length ? ` These have already started, so keep them in the plan with the same keys: ${running.join("; ")}.` : ""
  }`;

export function agentUser(h: Handoff & { justSaid?: string }): string {
  const { role, parent, title, template, brief, selectionText, justSaid, studentQuestion, siblingTitles, dependsOnSummary, maxWords, pictured } = h;
  return `ROLE: ${role}\n${JSON.stringify(
    { parent, title, template, brief, selectionText, justSaid, studentQuestion, siblingTitles, dependsOnSummary, maxWords },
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
}

/** Stands for a thing without words, such as a picture nobody described. */
export const NO_WORDS = "(no words)";
/** "3 Tank → Filter [arrow]", with the words next to the number, because that's how the model names a thing. Positions stay in the page. */
const numbered = (targets: Target[]) =>
  targets.length ? targets.map((t) => `${t.n} ${oneLine(t.text, 160) || NO_WORDS} [${t.kind}]`).join("\n") : "(nothing that can be pointed at)";
const inLanguage = (s: LessonSlide) => (s.lang ? `the language of this slide ("${s.lang}")` : "the language of this slide");
/** Steps that are written already, with what the cursor was on. */
const script = (steps: LessonStep[], withIds = false) =>
  steps.length ? steps.map((s) => `- ${withIds ? `${s.id}: ` : ""}${oneLine(s.say, 320)}${s.anchors[0] ? ` [at: ${oneLine(s.anchors[0].text, 60)}]` : ""}`).join("\n") : "(none)";

const slideHead = (s: LessonSlide, more: Record<string, unknown> = {}) =>
  JSON.stringify({ slide: `Slide ${s.label}`, title: s.title, madeFor: s.madeFor ? `The student ${asked(s.madeFor)}` : undefined, next: s.next, ...more }, null, 1);

export const lessonUser = (s: LessonSlide & { targets: Target[]; playing: boolean }) =>
  `ROLE: lesson\n${slideHead(s, { kind: s.playing ? "a quiz or game the student is about to play" : undefined })}\n\nOn the slide:\n${numbered(s.targets)}\n\nWrite every step in ${inLanguage(s)}.`;

export const changeUser = (s: LessonSlide & {
  targets: Target[]; playing: boolean; brief: string; selectionText: string; studentQuestion: string; pictured: Pictured;
  before: LessonStep[]; current: LessonStep; ahead: LessonStep[];
}) =>
  `ROLE: lesson_change\n${slideHead(s, {
    kind: s.playing ? "a quiz or game the student is still playing" : undefined,
    brief: s.brief, selectionText: s.selectionText, studentQuestion: s.studentQuestion,
  })}${pictureNote(s.pictured)}\n\nOn the slide:\n${numbered(s.targets)}\n\nSteps they have seen:\n${script(s.before)}\n\nThe step they are on:\n${
    script([s.current])}\n\nSteps still to come:\n${script(s.ahead, true)}\n\nWrite \`steps\` in the language the student typed in, or ${
    inLanguage(s)} if they typed nothing. Write \`rest\` in ${inLanguage(s)}.`;

const MAX_SOURCE = 8000;
const MAX_WRONG = 20;
/** The words and marks of a slide without what only draws it, so the right places can be read off it. */
const source = (html: string) => html.replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, "").replace(/<!--[\s\S]*?-->/g, "").replace(/\s+/g, " ").slice(0, MAX_SOURCE);

export const reviewUser = (s: LessonSlide & { targets: Target[]; html: string; plays: Play[] }) =>
  `ROLE: lesson_change\n${slideHead(s, { kind: "a quiz or game the student has just finished" })}\n\nOn the slide:\n${numbered(s.targets)}\n\nThe slide's source, with the right answers:\n${
    source(s.html)}\n\nWhat went wrong, in order:\n${
    s.plays.filter((p) => !p.right).slice(0, MAX_WRONG).map((p) => `- "${oneLine(p.item, 120)}" in the wrong place, or the wrong choice (try ${p.tries})`).join("\n") || "(nothing)"
  }\n\nRight at the first try: ${s.plays.filter((p) => p.right && p.tries === 1).length} of ${s.plays.at(-1)!.total}\n\nWrite \`steps\` in ${inLanguage(s)}. Nothing is still to come, so \`said\` is [] and \`rest\` is null.`;
