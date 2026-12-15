// Assembles the system prompt: P0 (p0.md) + P1 (the course pack) + P2 (the session path).
// The same state must always give the same bytes, or Fireworks can't reuse its prompt cache. So: no dates,
// no ids, fixed key order in JSON, and P2 only ever grows at the end.
import fs from "node:fs";
import path from "node:path";
import { getPack } from "../ingest/pack";
import type { FrameIssue, Handoff, Preset, Selection } from "../types";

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

const asked = (question: string | null, preset: Preset | null) =>
  question ? `asked "${oneLine(question, 160)}"` : `pressed "${preset}"`;

export interface AskedFor {
  question: string | null;
  preset: Preset | null;
}

export const slideLine = (s: { label: string; title: string; summary: string } & AskedFor) =>
  `- Slide ${s.label} "${oneLine(s.title, 100)}": ${oneLine(s.summary, 220)} (student ${asked(s.question, s.preset)})\n`;

export const answerLine = (a: { label: string; selection: string; text: string } & AskedFor) =>
  `- On slide ${a.label} the student ${asked(a.question, a.preset)}${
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

export interface RouterInput {
  label: string;
  title: string;
  selection: { kind: Selection["kind"]; text: string };
  preset: Preset | null;
  question: string | null;
  pictured?: Pictured;
}

export const routerUser = (r: RouterInput) =>
  `ROLE: router\n${JSON.stringify(
    { on: `Slide ${r.label}`, slideTitle: r.title, selection: r.selection, button: r.preset, question: r.question },
    null, 1,
  )}${pictureNote(r.pictured)}\n\nWrite statusLine, title and brief in the language of the question, also when the course is in another one.`;

/** For the one retry. `running` names what has already started, so the new plan keeps it. */
export const routerRetryUser = (first: string, problem: string, running: string[]) =>
  `${first}\n\nYour last reply couldn't be used: ${problem}. Reply again with the whole plan as JSON.${
    running.length ? ` These have already started, so keep them in the plan with the same keys: ${running.join("; ")}.` : ""
  }`;

export function agentUser(h: Handoff): string {
  const { role, parent, title, template, brief, selectionText, studentQuestion, siblingTitles, dependsOnSummary, maxWords, pictured } = h;
  return `ROLE: ${role}\n${JSON.stringify(
    { parent, title, template, brief, selectionText, studentQuestion, siblingTitles, dependsOnSummary, maxWords },
    null, 1,
  )}${pictureNote(pictured)}\n\nWrite every word in the language the student typed in, also when the course is in another one. If they typed nothing, use the language of ${parent}.`;
}

export const repairUser = (r: { title: string; html: string; issues: FrameIssue[] }) =>
  `ROLE: repair\nTitle: ${oneLine(r.title, 200)}\n\nWhat's wrong:\n${
    r.issues.map((i) => `- ${oneLine(i.message, 400)}`).join("\n")
  }\n\nThe slide:\n${r.html}`;
