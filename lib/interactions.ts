// What each preset produces. The popover draws the icon from this table and the server plans from it,
// so a chip can never promise one thing and do another. See docs/INTERACTIONS.md.
import type { Preset, TemplateName } from "./types";

export type PresetOutput = { kind: "text" } | { kind: "slide"; template: TemplateName };

export const PRESET_OUTPUT: Record<Preset, PresetOutput> = {
  simpler: { kind: "text" },
  why: { kind: "text" },
  example: { kind: "slide", template: "worked_example" },
  visual: { kind: "slide", template: "concept_diagram" },
  steps: { kind: "slide", template: "worked_example" },
  quiz: { kind: "slide", template: "check_question" },
};

/** Presets say exactly what the student wants, so they skip the router. Typed words always go through it. */
export const needsRouter = (ask: { preset: Preset | null; question: string | null }) => !ask.preset || !!ask.question;
