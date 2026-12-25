// The widget kind "flashcards": a deck they answer from memory, turn over and sort into forgot, hard and knew it. Everything
// about it on the server's side is in this file; its frame is public/widget-frame/cards.js and cards.css, which also judges
// what they type. A deck from before Dec 24, 2026 has only fronts and backs, and still works.
// What the frame keeps for a spacing schedule: docs/design/cards.md.
import { z } from "zod";
import type { Kind } from "./kind";

export const FLASHCARD_LIMITS = { cards: [2, 12], front: 200, back: 400, answers: 6, answer: 80, more: 200, picture: 400_000 } as const;
const L = FLASHCARD_LIMITS;

const words = (max: number) => z.string().trim().min(1, "can't be empty").max(max, `at most ${max} characters`);
/** What may be left out: null, "" and nothing at all are the same. */
const maybe = (max: number) => z.string().trim().max(max, `at most ${max} characters`).nullish();

/** The gaps in a front, "The {{yeast}} makes it rise", with maths stepped over: as gapIn reads them in cards.js. */
export const GAP = /\{\{((?:\$[^$]+\$|[^{}$])+)\}\}|\$(?:\\.|[^$\\])+?\$/g;
const gapsIn = (front: string) => [...front.matchAll(GAP)].flatMap((m) => (m[1]?.trim() ? [m[1].trim()] : []));
/** Braces that were meant as a gap and aren't one, such as "{{yeast}". */
const brokenGap = (front: string) => /\{\{|\}\}/.test(front.replace(GAP, ""));

const card = z
  .object({
    /** The question, or a sentence with one gap: {{word}}. */
    front: words(L.front),
    /** The answer. On a card with a gap: what it adds under the sentence, if anything. */
    back: maybe(L.back),
    /** Other right answers, for judging what they type. One may be written as a plain text. */
    answers: z.preprocess((v) => (typeof v === "string" ? [v] : v), z.array(z.string().trim().max(L.answer, `at most ${L.answer} characters`)).max(L.answers, `at most ${L.answers} other answers`).nullish()),
    example: maybe(L.more),
    hook: maybe(L.more),
    /** Put in by us, never by the model: the frame has no network, so an address becomes a data: URL first (cards.md). */
    picture: z.object({
      src: z.string().regex(/^data:image\/(png|jpeg|webp|gif|svg\+xml)[;,]/, "a card can't take a picture by its address: leave picture out").max(L.picture, "the picture is too big"),
      alt: words(L.more),
    }).nullish(),
  })
  .superRefine((c, ctx) => {
    const gaps = gapsIn(c.front).length;
    if (gaps > 1) ctx.addIssue({ code: "custom", path: ["front"], message: `one gap on a card, and this front has ${gaps}: make a card for each` });
    else if (brokenGap(c.front)) ctx.addIssue({ code: "custom", path: ["front"], message: "a gap is written {{word}}, around the words that are left out" });
    else if (!gaps && !c.back) ctx.addIssue({ code: "custom", path: ["back"], message: c.back === "" ? "can't be empty" : "a card needs a back, or a gap in its front: {{word}}" });
  });

/** Only what was written goes on: a deck reads the same after the check as before. */
export const flashcardsDataSchema = z
  .object({
    cards: z.array(card, { error: "a list of 2 to 12 cards" }).min(2, "2 to 12 cards").max(12, "2 to 12 cards"),
    /** They may also go through it from back to front. */
    both: z.boolean().nullish(),
  })
  .transform(({ cards, both }) => ({
    cards: cards.map(({ front, back, answers, example, hook, picture }) => {
      const others = answers?.filter(Boolean) ?? [];
      return { front, ...(back && { back }), ...(others.length && { answers: others }), ...(example && { example }), ...(hook && { hook }), ...(picture && { picture }) };
    }),
    // A sentence with a gap has no other way round, and one card is no deck.
    ...(both && cards.filter((c) => !gapsIn(c.front).length).length > 1 && { both: true }),
  }));
export type FlashcardsData = z.infer<typeof flashcardsDataSchema>;

const GUIDE = `### flashcards
2 to 12 cards for what has to be known by heart: words, terms, formulas, dates. They answer each one first (they say it, think it or type it), turn it over and put it into a box: forgot, hard or knew it. Forgotten cards come back until they're known, and the end shows which ones to see again.
- A card has a \`front\` (the question, up to 200 characters) and a \`back\` (the answer, up to 400). Ask for one thing. An answer of a few words, a number or a formula can be typed and is checked by the page; what explains it goes after a colon.
- Or its front is a sentence with one gap, \`"The {{yeast}} makes bread rise."\`: the words in double braces are left out and asked for. It needs no \`back\`.
- \`answers\` lists the other right answers: a synonym, a short form, for a number a range (\`"60 to 100"\`: anything in it counts). Give them all, because another word than the card's is told "not that one". Small slips and a formula written another way count without it.
- \`example\` (the word in a sentence, a case with numbers) and \`hook\` (a way to remember it), up to 200 characters each, wait on the back until they ask for them.
- \`"both": true\` on the deck lets them also go from back to front: for words in two languages, or terms and their meanings.

\`\`\`json
{"kind": "flashcards", "title": "Baking words", "data": {"cards": [
  {"front": "To work dough with your hands", "back": "knead", "example": "Knead it for ten minutes, until it's smooth.", "hook": "**Kn**ead with your **kn**uckles."},
  {"front": "To let dough rise", "back": "proof: it doubles in size", "answers": ["prove"]},
  {"front": "One cup of flour weighs about {{120 g}}."}]}, "marks": []}
\`\`\`

While they use it: \`set\` \`card\` brings up a card by its number. \`call\` \`turn\` turns it over, \`forgot\`, \`hard\` and \`knew\` put it into that box (when they say their answer to you), \`example\` and \`hook\` show those, and there are \`other_way\`, \`start_again\` and \`stop\`. You can point at \`card\`, \`answer\`, \`forgot\`, \`hard\` and \`knew\`, and at the end at \`card3\`. Its mark \`done\` tells you how each card went and what they wrote instead, \`stuck\` that they forgot the same card twice.`;

const dataOf = (data: unknown) => (data ?? {}) as Partial<FlashcardsData>;

export const flashcards: Kind = {
  schema: flashcardsDataSchema,
  guide: GUIDE,
  // The ones he needs most come first: he reads twelve of them in every turn (SNAPSHOT_LIMITS, lib/widgets/live.ts).
  state: ["card", "cards", "side", "typed", "judged", "known", "again", "missed", "hard", "see_again", "grades", "done", "way", "seen", "stuck_on"],
  marks: ["done", "stuck"],
  offers: (spec) => {
    const { cards, both } = dataOf(spec.data);
    const list = Array.isArray(cards) ? cards : [];
    if (!list.length) return {}; // it didn't pass the check
    return {
      state: both ? ["grades_front", "grades_back"] : [],
      settable: { card: { type: "number", min: 1, max: list.length } },
      actions: [
        "turn", "forgot", "hard", "knew", ...(list.some((c) => c?.example) ? ["example"] : []), ...(list.some((c) => c?.hook) ? ["hook"] : []),
        ...(both ? ["other_way"] : []), "stop", "start_again",
      ],
    };
  },
};
