// What a question can turn into. The student switches these on and off, the router picks among the ones that are on, and
// the companion offers them. A format that is off is never picked and never offered: code enforces that, not the prompt.
import { GAME_TEMPLATES, type Format, type GameTemplate, type TemplateName } from "./types";

export interface FormatInfo {
  /** How the switches are grouped. */
  group: "read" | "see" | "test" | "play";
  /** The slide it becomes. null: no new slide, but words, or steps on the slide the student is on. */
  template: TemplateName | null;
}

export const FORMAT_INFO: Record<Format, FormatInfo> = {
  answer: { group: "read", template: null },
  points: { group: "read", template: "concept_bullets" },
  comparison: { group: "read", template: "comparison" },
  show: { group: "see", template: null },
  drawing: { group: "see", template: "concept_diagram" },
  worked_example: { group: "see", template: "worked_example" },
  question: { group: "test", template: "check_question" },
  pop_quiz: { group: "test", template: "pop_quiz" },
  order: { group: "play", template: "game_order" },
  sort: { group: "play", template: "game_sort" },
  match: { group: "play", template: "game_match" },
  gap: { group: "play", template: "game_gap" },
  label: { group: "play", template: "game_label" },
  spot: { group: "play", template: "game_spot" },
  guess: { group: "play", template: "game_guess" },
  board: { group: "see", template: null },
};

export const formatOf = (template: TemplateName): Format =>
  (Object.keys(FORMAT_INFO) as Format[]).find((f) => FORMAT_INFO[f].template === template)!;

/** The student does something on it, so a tap that misses a card must not move the lesson on. */
export const isGame = (template: TemplateName | null): template is GameTemplate | "check_question" =>
  template === "check_question" || (GAME_TEMPLATES as readonly (string | null)[]).includes(template);
