// What the companion says in its own words, and the names of what it can do.
import { copy } from "@/lib/copy";
import type { Exchange, News, NewsLine } from "@/lib/client/session-store";
import type { TreeNode } from "@/lib/types";

// COPY: the whole object, for lib/copy.ts
export const words = {
  /** On the companion itself. */
  handle: "Ask about this slide, or drag me onto something",
  back: "Back",
  next: "Next",
  /** Back to the lesson, from an answer or another slide. */
  resumeLesson: "Resume",
  resumeTitle: "Back to where you left the lesson",
  stepOf: (i: number, n: number) => `Step ${i} of ${n}`,
  /** The rest of the answer is still being written. */
  more: "More coming",
  tapIt: "Tap it on the slide",
  /** Where the student's own words go, when it has asked for them. */
  yourWords: "Say it in your own words",
  /** When it has kept something about the student. */
  noted: "I've noted that.",
  seeNotes: "See my notes",
  /** In the chat: the words and numbers it has put on the slide. */
  drawn: (labels: string[]) => (labels.length ? `Marked on the slide: ${labels.join(", ")}` : "Marked on the slide"),
  /** What it's doing right now, beside its face. */
  doing: { listening: "Listening", thinking: "Thinking", answering: "Answering", making: "Making a slide", done: "Done" },
  goTo: (label: string) => `Go to slide ${label}`,
  /** The small buttons around it: what they do is in around.ts. */
  around: "More you can do",
  askMe: "Ask",
  talk: "Talk",
  stopTalking: "Stop listening",
  simpler: "Simpler",
  stuck: "I'm stuck",
  /** What "I'm stuck" asks. */
  stuckAsked: "I'm stuck, what should I do?",
  listening: "I'm listening.",
  /** Listening, but the sound doesn't get through right now. It's kept, and heard when it does. */
  late: "The connection is slow, so I can't hear you yet. I'll catch up when it's back.",
  /** Why it stopped listening by itself: TalkState.problem. */
  problem: <Record<string, string>>{
    quiet: "I haven't heard anything for five minutes, so I stopped listening. Press V when you want to talk.",
    noMicrophone: "I can't get any sound from your microphone. Check that it's connected and that the browser may use it here, then press V again.",
    failed: "I lost the connection, so I can't hear you right now. Press V to try again.",
  },
  /** The same for somebody with a finger and no keys (lib/client/touch.ts): the button to talk has a microphone on it, beside a slide and on a board. */
  problemTouch: <Record<string, string>>{
    quiet: "I haven't heard anything for five minutes, so I stopped listening. Press the microphone when you want to talk.",
    noMicrophone: "I can't get any sound from your microphone. Check that it's connected and that the browser may use it here, then try again.",
    failed: "I lost the connection, so I can't hear you right now. Press the microphone to try again.",
  },
  /** In the chat: how a question was asked, when it wasn't typed. */
  asked: { voice: "Spoken", option: "Picked", drop: "Dropped on the slide" },
  /** The question, when it was put on something and nothing was typed. */
  droppedOn: "What about this?",
  /** The course is opened again. told: he has explained something in it before. When he was away all that time, he hasn't. */
  resume: (told: boolean) => (told ? "We stopped here last time. Shall we go on?" : "We haven't started yet. Shall we begin?"),
  goOn: (told: boolean) => (told ? "Go on" : "Start"),
  /** They're back on another day, and questions from earlier are due. */
  welcomeBack: (n: number) => (n === 1
    ? "Welcome back. Before we go on, I'd like to ask you one question from last time, to see if it stayed."
    : `Welcome back. Before we go on, I'd like to ask you ${n} questions from last time, to see what stayed.`),
  askDue: "Ask me",
  notNow: "Not now",
  /** Under a question from another slide. */
  fromSlide: (order: number, title: string) => `This one is from slide ${order}: ${title}`,
  /** On the last step of a slide: what happens with its questions. open: missed, or only right with help. */
  slideEnd: ({ open, alone }: { open: number; alone: number }) => (open
    ? open === 1 ? "You didn't get one of the questions here on your own yet, so I'll ask you that one again on another day."
      : `You didn't get ${open} of the questions here on your own yet, so I'll ask you those again on another day.`
    : alone === 1 ? "You got the question here right on your own. I'll ask you again on another day, to see if it stays."
      : "You got the questions here right on your own. I'll ask you again on another day, to see if they stay."),
  /** At the end of a course, or of a unit when more units come. */
  courseEnd: {
    /** What he says there. `open`: some of its slides aren't finished. */
    unit: (n: number, open: boolean) => (open ? `That's the last slide of unit ${n}.` : `You've finished unit ${n}.`),
    /** While some are open, their names follow. */
    finished: (n: number, of: number) => (n < of ? `You finished ${n} of ${of} slides. ${of - n === 1 ? "This one is" : "These are"} still open:`
      : of === 1 ? "You finished it." : of === 2 ? "You finished both slides." : `You finished all ${of} slides.`),
    /** The unit after this one. `now`: they can make it, on the course's page. `wait`: until when they can't. */
    next: ({ n, title, status }: { n: number; title: string; status: string }, now: boolean, wait: string) => {
      const unit = `Unit ${n}, \u201c${title}\u201d,`;
      if (status === "ready") return `${unit} is ready for you.`;
      if (status === "making") return `${unit} is being made now.`;
      if (status === "failed") return `${unit} couldn't be made.`;
      return now ? `${unit} comes next, and you can make it now.` : `${unit} comes next. You can make it ${wait}.`;
    },
    toCourse: "Go to the course page",
    solid: (n: number) => (n === 1 ? "One answer has stayed: you still knew it on a later day." : `${n} answers have stayed: you still knew them on a later day.`),
    shaky: (n: number) => (n === 1 ? "One question isn't sure yet:" : `${n} questions aren't sure yet:`),
    more: (n: number) => (n === 1 ? "and one more" : `and ${n} more`),
    fresh: (n: number) => (n === 1 ? "You got one right just after I explained it, so I'll ask it again on another day." : `You got ${n} right just after I explained them, so I'll ask those again on another day.`),
    askMissed: "Ask me the ones I missed",
    noAnswer: "That didn't work just now. Check your connection and try again.",
    see: "See what you know",
  },
  /** In the settings, and at the end of a course: the page that lists it all (app/recall). */
  whatYouKnow: "What you know, and what I'll ask you again",
  anotherWay: "Show it another way",
  whichWay: "How would you like to see it?",
  shownOnSlide: "I showed you this on the slide.",
  /** In the settings. */
  wishes: "How I should teach you",
  wishesHint: "For example: go slowly, use more games, or just talk to me.",
  wishesAbout: "I read this before every lesson and every answer. My own notes about you go here too, and you can change them.",
  /** Also in the settings: how they like to learn (lib/learning.ts). */
  learning: "What helps you learn",
  learningAbout: "I lean towards what you pick here, and I'll still do anything you ask for.",
  paceLabel: "How fast we go",
  paces: { slower: "Slower", normal: "Normal", faster: "Faster" },
  paceAbout: { slower: "Smaller steps, and I check more often that you're with me.", normal: "", faster: "Bigger steps, and fewer checks." },
  visualLabel: "Do pictures help you most?",
  visual: { yes: "Yes", no: "No" },
  visualAbout: "Then I draw more, and put up more pictures and labs.",
  kindsLabel: "What you like to learn with",
  kindsAbout: "I pick from the ticked ones first.",
  /** The group of the widgets, beside the formats' groups. */
  onBoard: "On a board",
  /** On a kind that can't be made because its format is switched off. */
  kindOff: (switches: string) => `Switched off under ${switches}`,
  /** Beside copy.kind, copy.marker and copy.companion. */
  kindShow: "Shown on the slide",
  markerShown: "The companion can show you",
  shownReady: (label: string) => `I can show you the answer on slide ${label}.`,
  shownMany: (n: number) => `I can show you ${n} answers on their slides.`,
  show: "Show me",
  /** Under a sentence that says more than the course does. */
  notInSlides: (what: string) => `Not in your slides: ${what}`,
  settings: "Settings",
  closeSettings: "Close the settings",
  look: "Your companion",
} as const;

interface Known { talk: Exchange[]; nodes: TreeNode[] }

export function wordsFor({ kind, items, slides }: NewsLine, { talk, nodes }: Known): string {
  const { companion } = copy;
  const askedOn = () => nodes.find((n) => n.id === talk.find((x) => x.key === items[0].key)?.nodeId)?.label ?? "";
  if (kind === "answer") return items.length > 1 ? companion.answersReady(items.length) : companion.answerReady(askedOn());
  if (kind === "shown") return items.length > 1 ? words.shownMany(items.length) : words.shownReady(askedOn());
  if (kind === "failed") {
    if (items.length > 1) return companion.failedMany(items.length);
    // Asked again at once, it would fail again: they have to know to wait.
    return talk.find((x) => x.key === items[0].key)?.run?.error === "tooMany" ? copy.ask.tooMany : companion.failed(askedOn());
  }
  const slide = nodes.find((n) => n.id === slides[0]);
  return slides.length === 1 && slide ? companion.slideReady(slide.label, slide.title) : companion.slidesReady(slides.length);
}

export const ACTION: Record<News["kind"], string> = { answer: copy.companion.read, shown: words.show, slides: copy.companion.open, failed: copy.ask.retry };

/** The button has the colour of what it opens. */
export const ACT_LOOK: Record<News["kind"], string> = {
  answer: "bg-answer hover:bg-answer/70", shown: "bg-companion hover:bg-companion/70", slides: "bg-slide hover:bg-slide/70", failed: "bg-you hover:bg-you/70",
};

/** A small extra under an answer. What to do next is for the companion to offer, with the answer itself. */
export const smallButton = "h-7 shrink-0 cursor-pointer rounded-md px-2 text-[13px] font-medium text-ink-dim hover:bg-soft hover:text-ink";
export const textButton = "h-8 shrink-0 cursor-pointer rounded-md px-2 text-sm font-semibold text-ink hover:bg-soft";
