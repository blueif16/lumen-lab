// How a person likes to learn: how fast he goes with them, whether pictures help them most, and the kinds of thing they like
// to learn with. They set it in the settings, it's kept with the rest of their settings (lib/prefs.ts), and `learningBlock`
// writes what he reads about it at the start of every prompt that plans teaching or answers a question (docs/design/prefs.md).
// The page and the server both import this file, so it stays free of server code.
import { z } from "zod";
import { WIDGET_KINDS, type WidgetKind } from "./board/types";
import { FORMAT_INFO, type FormatInfo } from "./formats";
import { FORMAT_NAMES } from "./interactions";
import { FORMATS, prefsSchema, type Format, type Prefs } from "./types";

export const PACES = ["slower", "normal", "faster"] as const;
export type Pace = (typeof PACES)[number];

/**
 * New fields go here with a default in DEFAULT_LEARNING: `readLearning` fills in what a stored set doesn't have yet.
 * The kinds are stored as what they unticked, so a kind that is added later starts ticked for everyone.
 */
export const learningSchema = z.object({
  /** slower: smaller steps and more checks. normal: as he does it anyway. faster: bigger steps. */
  pace: z.enum(PACES),
  /** Pictures help them most: more drawings, pictures and labs. false is no lean either way. */
  visual: z.boolean(),
  unticked: z.object({
    formats: z.array(z.enum(FORMATS)).max(FORMATS.length),
    widgets: z.array(z.enum(WIDGET_KINDS)).max(WIDGET_KINDS.length),
  }),
});
export type Learning = z.infer<typeof learningSchema>;
export const DEFAULT_LEARNING: Learning = { pace: "normal", visual: false, unticked: { formats: [], widgets: [] } };

/** Body of PUT /api/prefs. Here and not in lib/types.ts, which lib/board/types.ts imports: the two would import each other. */
export const prefsBodySchema = prefsSchema.extend({ learning: learningSchema.optional() });

/** What was stored, with every field it doesn't have (yet) at its default, and kinds that were taken out since left out. */
export function readLearning(raw: unknown): Learning {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const u = (r.unticked && typeof r.unticked === "object" ? r.unticked : {}) as Record<string, unknown>;
  const some = <T extends string>(all: readonly T[], v: unknown) => (Array.isArray(v) ? all.filter((k) => v.includes(k)) : []);
  return {
    pace: z.enum(PACES).safeParse(r.pace).data ?? DEFAULT_LEARNING.pace,
    visual: typeof r.visual === "boolean" ? r.visual : DEFAULT_LEARNING.visual,
    unticked: { formats: some(FORMATS, u.formats), widgets: some(WIDGET_KINDS, u.widgets) },
  };
}

/* ---------- the checklist ---------- */

/** One thing on the checklist: a format a question can turn into (lib/formats.ts), or a widget a board can have. */
export type Kind = { from: "format"; id: Format } | { from: "widget"; id: WidgetKind };

/** Showing something on the slide is how he talks, so it isn't on the list, as it isn't among the switches either. */
const LISTED_FORMATS = FORMATS.filter((f) => f !== "show");
/** Every format and every widget, from the code's own lists, so the checklist can't fall behind them. */
export const KINDS: Kind[] = [
  ...LISTED_FORMATS.map((id) => ({ from: "format" as const, id })),
  ...WIDGET_KINDS.map((id) => ({ from: "widget" as const, id })),
];
/** How the checklist is grouped: the formats' own groups, then the widgets. */
export const KIND_GROUPS = [...new Set(LISTED_FORMATS.map((f) => FORMAT_INFO[f].group)), "board"] as const satisfies readonly (FormatInfo["group"] | "board")[];
export const groupOf = (k: Kind): (typeof KIND_GROUPS)[number] => (k.from === "format" ? FORMAT_INFO[k.id].group : "board");

export const isTicked = (l: Learning, k: Kind) =>
  k.from === "format" ? !l.unticked.formats.includes(k.id) : !l.unticked.widgets.includes(k.id);

export function withTick(l: Learning, k: Kind, on: boolean): Learning {
  const flip = <T extends string>(list: T[], id: T) => (on ? list.filter((x) => x !== id) : list.includes(id) ? list : [...list, id]);
  return {
    ...l,
    unticked: k.from === "format"
      ? { ...l.unticked, formats: flip(l.unticked.formats, k.id) }
      : { ...l.unticked, widgets: flip(l.unticked.widgets, k.id) },
  };
}

// COPY: what the widgets are called on the checklist, under "On a board". The formats have theirs in FORMAT_NAMES.
export const WIDGET_NAMES: Record<WidgetKind, string> = { lab: "Lab", quiz: "Quiz", flashcards: "Flashcards", image: "Picture", steps: "Steps", graph: "Graph", timeline: "Timeline", concepts: "Concept map" };

/* ---------- what he reads ---------- */

/** For him: what each widget is, because outside a board the instructions don't say. A kind added to WIDGET_KINDS needs a line. */
const WIDGET_ABOUT: Record<WidgetKind, string> = {
  lab: "sliders, buttons or things to drag, and a drawing that moves",
  quiz: "a few questions with a reason for each answer",
  flashcards: "cards to flip",
  image: "a picture, drawn or found",
  steps: "a problem worked out line by line, with lines for them to fill in",
  graph: "functions, points and data on axes they can change and read off",
  timeline: "what happened when, on a line they can walk along and put in order",
  concepts: "ideas and how they hang together, with links they fill in",
};

const and = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
const named = (k: Kind) => (k.from === "format" ? `\`${k.id}\` ("${FORMAT_NAMES[k.id]}")` : `\`${k.id}\` (${WIDGET_ABOUT[k.id]})`);

export const LEARNING_HEADING = "# How this student likes to learn";

/**
 * What he reads about how this student likes to learn: a few plain lines that say what to lean towards and never rule
 * anything out. "" when they haven't set anything that changes how he teaches, so their prompts stay as they were.
 * teaching: every prompt of a study session, via buildSystem. course: the prompts that make a course of theirs alone.
 * `off` is the formats they switched off, which are never made: the list of what they like leaves those out.
 */
export function learningBlock(prefs: Pick<Prefs, "learning" | "off">, made: "teaching" | "course" = "teaching"): string {
  const l = prefs.learning ? readLearning(prefs.learning) : DEFAULT_LEARNING;
  const off = prefs.off ?? [];
  const teaching = made === "teaching";
  const lines: string[] = [];

  if (l.pace === "slower") lines.push("- Pace: slower. Take smaller steps than usual, with one new thing in each, and check more often that they've followed before you go on.");
  if (l.pace === "faster") lines.push("- Pace: faster. Take bigger steps than usual, check less often, and don't spend time on what they can read for themselves.");
  if (l.visual) {
    lines.push(teaching
      ? "- Pictures help them most. When something can be shown, show it as well as saying it: point at it on the slide, draw on it, make them a drawing, or put up a picture or a lab on a board."
      : "- Pictures help them most. When something can be shown, show it in a drawing as well as saying it.");
  }

  // A course is made of slides, so only formats count there, and a widget only where a board can be opened.
  const usable = KINDS.filter((k) => (k.from === "format" ? !off.includes(k.id) : teaching && !off.includes("board")));
  const liked = usable.filter((k) => isTicked(l, k));
  const unticked = KINDS.some((k) => !isTicked(l, k));
  if (unticked && liked.length && liked.length < usable.length) {
    lines.push(`- What they like to learn with: ${and(liked.map(named))}. When you give them something to do or make them something, pick from these first, as long as the material suits it. Anything else is still fine when they ask for it, or when none of these fits.`);
    const boardOnly = liked.filter((k) => k.from === "widget").map((k) => `\`${k.id}\``);
    if (boardOnly.length) lines.push(`- ${and(boardOnly)} ${boardOnly.length > 1 ? "are" : "is"} made on a board. On a slide, you get there by offering to open a board (format \`board\`).`);
  } else if (teaching && KINDS.every((k) => !isTicked(l, k))) {
    lines.push("- They unticked every kind of slide, game and board widget. Teach in words and on the slide itself, and make something new only when they ask for it.");
  }

  if (!lines.length) return "";
  const intro = teaching
    ? "The student set this in their settings. Lean towards it in everything you plan, say and make, but it rules nothing out: when they ask for something else, do what they ask. Where their own words in the user message (\"What this student wishes\") say something different, their words count."
    : "The student this course is for set this in their settings. Lean towards it in how you plan and write the course, but it rules nothing out.";
  return `${LEARNING_HEADING}\n\n${intro}\n\n${lines.join("\n")}`;
}
