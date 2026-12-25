// What the buttons and the formats stand for. When one of them means a slide, nobody has to think about it first: the slide
// starts at once, and the companion says so.
import { slideFormat } from "./agents/acts";
import { copy } from "./copy";
import { formatOf } from "./formats";
import { FORMAT_NAMES, PRESET_OUTPUT } from "./interactions";
import type { AskedFor } from "./prompts/build";
import type { Format, Preset } from "./types";

/** What the button means, for whoever answers or builds. p0.md tells them how to settle the rest. */
const PRESET_BRIEF: Record<Preset, string> = {
  simpler: "The student wants this again in easier words. Say the same thing in plain words, with one concrete detail, and add no new ideas.",
  why: "The student wants to know why this matters. Say what it is for, and what would go wrong or be missing without it.",
  example: "The student wants to see a case. Pick one concrete case that shows it, with simple starting numbers or names, and work through it.",
  visual: "The student wants to see it. Draw how it is built, how much it is or what happens in it, so that the drawing does the explaining.",
  steps: "The student wants to be taken through it in order. Take it one step at a time, and say in each step why it follows from the one before.",
  quiz: "The student wants to test themselves. Ask one question that catches the mistake students most easily make here.",
};
/** The same for a format the student picked from an offer or with "Show it another way". */
const FORMAT_BRIEF: Record<Format, string> = {
  answer: "The student wants it in words. Answer what they asked.",
  show: "The student wants to be shown on the slide itself. Lead them over the parts it is about, in the order that makes it clear.",
  points: "The student wants the main points. Break it into the few points that together explain it.",
  comparison: "The student wants to see things side by side. Compare the things this is about on the points where they differ.",
  drawing: PRESET_BRIEF.visual,
  worked_example: PRESET_BRIEF.example,
  question: PRESET_BRIEF.quiz,
  pop_quiz: "The student wants to test themselves. Ask a few questions, each about another part of this, and each catching a mistake students easily make.",
  order: "The student wants to practise. Make cards of the steps or events this is about, to be put in the order in which each follows from the one before.",
  sort: "The student wants to practise. Make cards of the things this is about, to be sorted into the groups that matter here.",
  match: "The student wants to practise. Make pairs out of this, such as a term and what it does, to be matched.",
  gap: "The student wants to practise. Write sentences about this, with the words that carry the idea left out.",
  label: "The student wants to practise. Draw what this is about, with the names taken out, to be put back.",
  spot: "The student wants to practise. Work a case through line by line with one real mistake in it, the kind students make here, for them to find.",
  guess: "The student wants to guess before they're told. Ask for one to three amounts that show how this really is, best where a first guess is usually off.",
  board: "The student wants to be taught this live, step by step, on a board. Open one with the act board, and say in a sentence what you'll do there.",
};
// COPY: what the companion says when a button or a chosen format starts a slide.
const GO_ON = "Go on here, and I'll tell you when it's ready.";
const MAKING: Partial<Record<Format, string>> = {
  points: "I'm putting the main points on a slide for you.", comparison: "I'm putting it side by side on a slide for you.",
  drawing: "I'm drawing this for you.", worked_example: "I'm working out an example for you.", question: "I'm writing a question for you.",
  pop_quiz: "I'm writing a short quiz for you.", order: "I'm making cards for you to put in order.", sort: "I'm making cards for you to sort.",
  match: "I'm making pairs for you to match.", gap: "I'm writing sentences with gaps for you to fill.", label: "I'm making a drawing for you to label.",
  spot: "I'm working something out for you, with a mistake in it to find.", guess: "I'm making a scale for you to put your guess on.",
};

const placeholderTitle = (what: string, slideTitle: string) => `${what}: ${slideTitle}`;
/** The title a slide has to show, or null while it only has a placeholder: then the builder writes one. */
export const givenTitle = (title: string, slideTitle: string) =>
  [...Object.values(copy.presets), ...Object.values(FORMAT_NAMES)].some((what) => title === placeholderTitle(what, slideTitle)) ? null : title;

/**
 * What a button or a chosen format stands for, with what they were given before and want in another way (`seen`).
 * null when they only typed something.
 */
export function wantedBy({ preset, format }: AskedFor, seen: string | null): string | null {
  const brief = format ? FORMAT_BRIEF[format] : preset && PRESET_BRIEF[preset];
  return brief && `${brief}${seen ? ` They have already been given this, and want it another way: ${seen} Use another case or another angle.` : ""}`;
}

/** The slide to start without asking a model, and what to say. null: it takes words, or words came with the button. */
export function slideBy({ question, preset, format }: AskedFor, slideTitle: string, isOn: (f: Format) => boolean): { format: Format; title: string; say: string } | null {
  const output = preset && !question ? PRESET_OUTPUT[preset] : null;
  const wanted = format ?? (output?.kind === "slide" ? formatOf(output.template) : null);
  const made = wanted && slideFormat(wanted, isOn);
  if (!made) return null;
  const what = !format && preset && made === wanted ? copy.presets[preset] : FORMAT_NAMES[made];
  return { format: made, title: placeholderTitle(what, slideTitle), say: `${MAKING[made]} ${GO_ON}` };
}
