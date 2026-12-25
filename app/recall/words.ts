// The words of the page where they see what he thinks they know, and put it right.
import type { Standing } from "@/lib/recall/schedule";

// COPY: the whole object, for lib/copy.ts
export const WORDS = {
  title: "What you know",
  lede: "These are the questions I've asked you, and how they went. If I've got one wrong, you can change it here.",
  empty: "There's nothing here yet. When I ask you something in a lesson, it goes on this list with how it went, and I'll ask you again on a later day.",
  group: {
    shaky: { title: "Not sure yet", about: "You missed these the last time, or you had some help." },
    new: { title: "Right the first time", about: "You got these right just after I explained them. I'll ask again to see if they stay." },
    solid: { title: "These have stayed", about: "You still knew these on your own on a later day." },
    known: { title: "You told me you know these", about: "I don't ask you these any more." },
  } satisfies Record<Standing, { title: string; about: string }>,
  slide: (order: number, title: string) => `Slide ${order}: ${title}`,
  picked: (what: string) => `The last time you missed it, you picked "${what}".`,
  show: "Show the answer",
  comesBack: (day: string) => `I'll ask you again from ${day}.`,
  /** Its day has come. Only a few are asked on one visit, so it can take more than one. */
  comesSoon: "I'll ask you this one again on one of your next visits.",
  /** They pressed "Ask me again". */
  comesNext: "I'll ask you this one the next time you open the course.",
  /** It's answered by tapping on something on its slide. */
  comesThere: (order: number) => `You answer this one by tapping on slide ${order}, so I'll ask you when you're back on that slide.`,
  more: (n: number) => (n === 1 ? "Show one more" : `Show ${n} more`),
  know: "I know this",
  again: "Ask me again",
  remove: "Remove",
  /** On the same button, after the first press. */
  removeForGood: "Remove it for good?",
  failed: "That didn't get through. Please try again.",
} as const;
