// What the companion says in its own words, and the names of what it can do.
import { copy } from "@/lib/copy";
import type { Exchange, News, NewsLine } from "@/lib/client/session-store";
import type { Format, TreeNode } from "@/lib/types";

// COPY: the whole object, for lib/copy.ts
export const words = {
  ask: "Ask about this slide",
  next: "Next",
  resume: "We stopped here last time. Shall we go on?",
  goOn: "Go on",
  noThanks: "No thanks",
  anotherWay: "Show it another way",
  whichWay: "How would you like to see it?",
  shownOnSlide: "I showed you this on the slide.",
  /** Beside copy.kind, copy.marker and copy.companion. */
  kindShow: "Shown on the slide",
  markerShown: "The companion can show you",
  shownReady: (label: string) => `I can show you the answer on slide ${label}.`,
  shownMany: (n: number) => `I can show you ${n} answers on their slides.`,
  show: "Show me",
  settings: "Settings",
  closeSettings: "Close the settings",
  teaching: "Teach me step by step",
  teachingAbout: "The companion explains each slide, one step at a time. When this is off, the arrow keys only change the slide.",
  formats: {
    answer: "In words", points: "As a short list", comparison: "Side by side", show: "On this slide", drawing: "As a drawing",
    worked_example: "With a worked example", question: "Ask me one question", pop_quiz: "Give me a short quiz", order: "Put it in order",
    sort: "Sort it into groups", match: "Match the pairs", gap: "Fill in the gaps", label: "Label the drawing",
  } satisfies Record<Format, string>,
} as const;

interface Known { talk: Exchange[]; nodes: TreeNode[] }

export function wordsFor({ kind, items, slides }: NewsLine, { talk, nodes }: Known): string {
  const { companion } = copy;
  const askedOn = () => nodes.find((n) => n.id === talk.find((x) => x.key === items[0].key)?.nodeId)?.label ?? "";
  if (kind === "answer") return items.length > 1 ? companion.answersReady(items.length) : companion.answerReady(askedOn());
  if (kind === "shown") return items.length > 1 ? words.shownMany(items.length) : words.shownReady(askedOn());
  if (kind === "failed") return items.length > 1 ? companion.failedMany(items.length) : companion.failed(askedOn());
  const slide = nodes.find((n) => n.id === slides[0]);
  return slides.length === 1 && slide ? companion.slideReady(slide.label, slide.title) : companion.slidesReady(slides.length);
}

export const ACTION: Record<News["kind"], string> = { answer: copy.companion.read, shown: words.show, slides: copy.companion.open, failed: copy.ask.retry };

/** The button has the colour of what it opens. */
export const ACT_LOOK: Record<News["kind"], string> = {
  answer: "bg-answer hover:bg-answer/70", shown: "bg-companion hover:bg-companion/70", slides: "bg-slide hover:bg-slide/70", failed: "bg-you hover:bg-you/70",
};

export const textButton = "h-8 shrink-0 cursor-pointer rounded-md px-2 text-sm font-semibold text-ink hover:bg-soft";
