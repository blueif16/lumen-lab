// Every word a student reads on a picture (docs/design/picture.md), and the notes he gets about it.
import type { Mark } from "@/lib/board/types";
import type { Way } from "./geometry";

// COPY: "further up and to the left"
const way = ({ x, y }: Way) => [y, x && `to the ${x}`].filter(Boolean).join(" and ");

// COPY: the words on a picture.
export const words = {
  making: "Making the picture",
  finding: "Finding a picture",
  failed: "This picture didn't come out.",
  save: "Save to my library",
  open: "Open alone",
  generated: "Generated picture",
  source: "Source",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  whole: "Whole picture",
  // Spots to go through.
  start: "Look closer",
  next: "Next",
  again: "Look again",
  tapMark: "Tap a mark to look closer.",
  tapName: "Tap a name to look closer.",
  unmarked: "This one isn't marked in the picture. Can you see it?",
  progress: (n: number, of: number) => `${n} of ${of} looked at`,
  // Spots to find.
  toFind: (left: number, of: number) => (left < of ? (left === 1 ? "One more to find." : `${left} more to find.`) : of === 1 ? "Tap it in the picture." : `There are ${of} things to find. Tap what you see.`),
  show: "Show me one",
  notYet: "Not found yet",
  foundOf: (n: number, of: number) => `${n} of ${of} found`,
  miss: (w: Way, last: boolean) => (w.near ? `Very close. Try a little further ${way(w)}.` : `Not here. ${last ? "It's" : "The nearest one is"} further ${way(w)}.`),
  hint: (look: string) => `Look for: ${look}`,
  result: (found: number, of: number) => (found === of ? (of === 1 ? "You found it." : `You found all ${of}.`) : found === 0 ? `Now you've seen where ${of === 1 ? "it" : "everything"} is.` : `You found ${found} of ${of} yourself.`),
  readAgain: "Tap a mark to read about it again.",
  shown: "shown to you",
  blue: "The blue ones were shown to you.",
  finish: "See them all",
  aim: "Move the cross with the arrow keys and press Enter.",
  // Two states of one thing.
  divider: (a: string, b: string) => `Divider between ${a} and ${b}`,
  only: (name: string) => `Show only ${name}`,
};

/**
 * The language of what he wrote, by its commonest small words, so the browser can break a long word where that language does.
 * Undefined when it isn't clear: then no word is broken.
 */
export function langOf(text: string): string | undefined {
  const SMALL: Record<string, string> = {
    en: "the of and is it to in", de: "der die das und ist nicht ein eine von im", fr: "le la les des est une et dans du", es: "el los las una es del y con",
    it: "il gli che una di è nel", pt: "o os uma não é do da em", nl: "het een van en de is niet", sv: "och att det som är en på",
  };
  const said = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  const [first, second] = Object.entries(SMALL).map(([lang, list]) => { const set = new Set(list.split(" ")); return { lang, n: said.filter((w) => set.has(w)).length }; }).sort((a, b) => b.n - a.n);
  return first.n > second.n ? first.lang : undefined;
}

/** His, never the student's: what he hears when they are done, or stuck. A mark of the spec with the same id is used instead. */
export const NOTES = {
  spots: [{ id: "done", when: null, note: "They have looked at all {spots} spots in the picture." }],
  find: [
    { id: "done", when: null, note: "They found {found} of {spots} by themselves.{detail}" },
    { id: "stuck", when: null, note: "They missed {streak} times in a row, last near {near}. Still to find: {left}." },
  ],
  compare: [{ id: "done", when: null, note: "They pulled the divider all the way both ways, so they have seen {names} whole." }],
  look: [],
} satisfies Record<string, Mark[]>;
