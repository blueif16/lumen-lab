// What each preset and each format produces. The popover draws the icon from this table and the server plans from it,
// so a chip can never promise one thing and do another. See docs/INTERACTIONS.md and, for formats, docs/TEACHING.md.
// The page and the server both import this file, so it stays free of server code.
import { FORMAT_INFO, type FormatInfo } from "./formats";
import { FORMATS, type Format, type Preset, type TemplateName } from "./types";

export type PresetOutput = { kind: "text" } | { kind: "slide"; template: TemplateName };

export const PRESET_OUTPUT: Record<Preset, PresetOutput> = {
  simpler: { kind: "text" },
  why: { kind: "text" },
  example: { kind: "slide", template: "worked_example" },
  visual: { kind: "slide", template: "concept_diagram" },
  steps: { kind: "slide", template: "worked_example" },
  quiz: { kind: "slide", template: "check_question" },
};

/** Presets and chosen formats say exactly what the student wants. With other words, or only words, he decides what comes back. */
export const hasWords = (ask: { preset: Preset | null; question: string | null; format?: Format }) =>
  !ask.format && (!ask.preset || !!ask.question);

/** The format itself when it's on, or else the nearest one in its group that is, or a written answer. */
export function nearestOn(format: Format, isOn: (f: Format) => boolean): Format {
  const group = FORMATS.filter((f) => FORMAT_INFO[f].group === FORMAT_INFO[format].group);
  const distance = (f: Format) => Math.abs(group.indexOf(f) - group.indexOf(format));
  return group.filter(isOn).sort((a, b) => distance(a) - distance(b))[0] ?? "answer";
}

// COPY: what the formats are called, on their switches and in an answer that says one is switched off.
export const FORMAT_NAMES: Record<Format, string> = {
  answer: "Written answer", show: "Show it on the slide", points: "Key points", comparison: "Side by side", drawing: "Drawing",
  worked_example: "Worked example", question: "One question", pop_quiz: "Short quiz", order: "Put in order", sort: "Sort into groups",
  match: "Match pairs", gap: "Fill in the gaps", label: "Label a drawing", spot: "Spot the mistake", guess: "Guess first", board: "Teach me on a board",
};
// COPY: the heading of the switches. An answer about a format that's off says to look here.
export const SWITCHES_TITLE = "Formats";
// COPY:
export const GROUP_NAMES: Record<FormatInfo["group"], string> = { read: "Read", see: "See", test: "Test yourself", play: "Play" };
