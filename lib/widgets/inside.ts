// What a widget holds, in words, for the board's log (lib/board/log.ts): enough for him to talk about it later without seeing
// it, all of its ideas, cards or events, with what is left for the student to work out. A widget's whole JSON is long and mostly
// not about its subject, so each kind says itself what counts.
//
// The log is part of every later turn, so one widget takes ROOM characters at most. What it holds comes in pieces, and pieces that
// don't fit any more are counted instead of being cut in the middle.
import type { WidgetKind, WidgetSpec } from "../board/types";
import type { ImageData } from "../images/schema";
import { oneLine } from "../prompts/build";
import type { ConceptsData } from "./kinds/concepts";
import type { FlashcardsData } from "./kinds/flashcards";
import type { GraphData } from "./kinds/graph";
import { GAP, type QuizData } from "./kinds/quiz";
import { asks, stepsLogic, type StepsData, type StepsProblem } from "./kinds/steps";
import type { TimelineData } from "./kinds/timeline";
import type { LabData } from "./schemas";

/** Room for the biggest map as a whole: 16 ideas and 24 links with names of a usual length. */
const ROOM = 2400;

const quote = (text: string | null | undefined, max: number) => `"${oneLine(text ?? "", max)}"`;
const and = (parts: string[]) => (parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0] ?? "");
type Maybe<T> = T | null | undefined | false | 0 | "";
/** Only what is said: null and "" are left out. */
const list = (parts: Maybe<string>[], by = ", ") => parts.filter(Boolean).join(by);

/** What there is of one sort ("7 ideas"), and each of them. */
interface Part { head: string; each: string[]; by?: string }
const part = (head: string, each: string[], by = ", "): Part => ({ head, each, by });
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const INSIDE: Record<WidgetKind, (data: never) => Maybe<Part | string>[]> = {
  lab: (d: LabData & { explore?: { parts?: { name: string; label?: string | null }[]; practice?: { part: string }[] } | null }) => [
    d.controls?.length && part("controls:", [and(d.controls.map((c) => `${c.type} ${quote(c.label, 40)} (${c.id})`))]),
    d.readouts?.length && `it shows ${and(d.readouts.map((r) => quote(r.label || r.id, 40)))}`,
    d.explore?.parts?.length && part("to look at:", d.explore.parts.map((p) => (p.label ? `${quote(p.label, 40)} (${p.name})` : p.name))),
    d.explore?.practice?.length && part("to find in the practice:", d.explore.practice.map((p) => p.part)),
  ],

  quiz: (d: QuizData) => [part(`${count(d.questions.length, "question")}:`, d.questions.map((q, i) => {
    const say = (answer: string) => `${i + 1}. ${quote(q.question, 160)} ${answer}`;
    if ("options" in q) {
      const [right, wrong] = [q.options.filter((o) => o.right), q.options.filter((o) => !o.right)].map((all) => all.map((o) => quote(o.text, 70)));
      return say(`right: ${right.join(", ")}, wrong: ${wrong.join(", ")}`);
    }
    if ("order" in q) return say(`in this order: ${q.order.map((o) => quote(o.text, 50)).join(", ")}`);
    if ("pairs" in q) return say(`pairs: ${q.pairs.map((p) => `${quote(p.left, 40)} with ${quote(p.right, 40)}`).join(", ")}`);
    if ("lines" in q) { const off = q.lines.find((l) => l.wrong); return say(`the line with the mistake: ${quote(off?.text, 80)}${off?.fix ? `, which should read ${quote(off.fix, 80)}` : ""}`); }
    if ("mistakes" in q) return say(`they type: ${quote(q.answer[0], 60)}`);
    if ("spots" in q) return say(`they point at ${and(q.spots.filter((s) => s.right).map((s) => (s.name ? quote(s.name, 40) : `[${s.at.join(", ")}]`)))} in a drawing`);
    if ("text" in q) return say(`they fill the gaps in ${quote(q.text.replace(GAP, "[$1]"), 240)}`);
    const [lo, hi] = "scale" in q ? q.scale : q.line;
    return say(`they set ${q.answer}${q.unit ? ` ${q.unit}` : ""} on a scale from ${lo} to ${hi}`);
  }), "; ")],

  flashcards: (d: FlashcardsData) => [part(`${count(d.cards.length, "card")}:`, d.cards.map((c, i) => {
    let word = "";
    const front = c.front.replace(/\{\{((?:\$[^$]+\$|[^{}$])+)\}\}/, (_, w: string) => { word = w.trim(); return "___"; });
    return `${i + 1}. ${quote(front, 100)} ${c.picture ? "(with a picture) " : ""}→ ${quote(word || c.back, 80)}`;
  }))],

  steps: (d: StepsData) => {
    // Other words that count as well stand after the first: [[vom|von dem]].
    const first = (a: string) => a.split("|")[0].trim();
    const problem = (p: StepsProblem) => p.lines.map((l, i) => {
      const how = asks(l), all = stepsLogic.gapsOf(l.line).map((g) => g.answer), gaps = all.map(first);
      const line = all.reduce((s, a) => s.replace(`[[${a}]]`, () => first(a)), l.line);
      return `${i + 1}. ${l.do ? `${oneLine(l.do, 90)}: ` : ""}${quote(line, 120)}${how === "fill" ? ` (they write ${and(gaps.map((a) => quote(a, 40)))})` : how === "line" ? " (they pick this line)" : how === "do" ? " (they pick what to do)" : ""}`;
    });
    return [
      `the problem ${quote(d.problem, 240)}`, part(`${count(d.lines.length, "line")}:`, problem(d)),
      d.again && `a second one like it ${quote(d.again.problem, 240)}`, d.again && part(`${count(d.again.lines.length, "line")}:`, problem(d.again)),
    ];
  },

  graph: (d: GraphData) => {
    const axis = (name: string, a?: { label?: string | null; unit?: string | null; range?: readonly number[] | null }) =>
      a && (a.label || a.range) && `${name}${a.label ? ` ${quote(a.label, 40)}` : ""}${a.unit ? ` in ${a.unit}` : ""}${a.range ? ` from ${a.range[0]} to ${a.range[1]}` : ""}`;
    const named = (label: string | null | undefined) => (label ? ` ${quote(label, 40)}` : "");
    return [
      d.curves?.length && part("curves:", d.curves.map((c) => `${c.id}${named(c.label)} = ${oneLine(c.f, 120)}`)),
      d.sliders?.length && part("sliders:", d.sliders.map((s) => `${s.id}${named(s.label)} from ${s.min} to ${s.max}, at ${s.value}`)),
      d.points?.length && part("points:", d.points.map((p) => `${p.id}${named(p.label)}${p.drag ? " (they can drag it)" : ""}`)),
      d.data?.length && part("data:", d.data.map((s, i) => `${s.label ? quote(s.label, 40) : `row ${i + 1}`}, ${count(s.points.length, "point")}`)),
      d.bars?.length && part("bars:", d.bars.map((b) => `${quote(b.name, 40)} ${b.value}`)),
      d.histogram && `a histogram of ${count(d.histogram.values.length, "value")}`,
      list([axis("x", d.x), axis("y", d.y)]),
      d.task && `they ${{ sketch: "draw it themselves first", match: "make it match", place: "put a point where it belongs" }[d.task.do]}${d.task.ask ? `: ${quote(d.task.ask, 200)}` : ""}`,
      d.notice && `what to notice: ${quote(d.notice, 240)}`,
    ];
  },

  timeline: (d: TimelineData) => [
    part(`${count(d.events.length, "event")}:`, d.events.map((e) => {
      const time = e.at === null ? e.when : `${e.at}${!e.ongoing && e.to !== null ? ` to ${e.to}` : ""}${d.scale === "unit" && d.unit ? ` ${d.unit}` : ""}${e.ongoing ? " until now" : ""}`;
      const inside = list([time, e.lane, e.from.length > 0 && `follows from ${and(e.from.map((f) => f.id))}`, e.place && "they put it in its place"]);
      return `${e.id} ${quote(e.name, 60)}${inside ? ` (${inside})` : ""}`;
    })),
    `the point: ${quote(d.point, 200)}`,
  ],

  concepts: (d: ConceptsData) => [
    part(`${count(d.ideas.length, "idea")}:`, d.ideas.map((x) => `${x.id} ${quote(x.name, 60)}${x.not.length ? " (they choose its name)" : ""}`)),
    part(`${count(d.links.length, "link")}:`, d.links.map((l) => `${l.from} ${oneLine(l.says, 40)} ${l.to}${l.find !== null ? " (they draw it)" : l.not.length ? " (they choose the word)" : ""}`)),
    d.start < d.ideas.length && `${d.start} of them there at first`,
    d.end && `the map says: ${quote(d.end, 240)}`,
  ],

  image: (d: ImageData) => [
    quote(d.alt, 240), d.source === "generated" ? `made from ${quote(d.prompt, 200)}` : d.query ? `searched for as ${quote(d.query, 100)}` : `from ${oneLine(d.link ?? d.url ?? "", 160)}`,
    d.compare && `${quote(d.compare.names[0], 30)} on the left of a divider, ${quote(d.compare.names[1], 30)} on the right`,
    d.find && `they look for the spots: ${quote(d.find, 120)}`,
    d.spots?.length && part("spots:", d.spots.map((s, i) => `${i + 1} ${quote(s.name, 40)}`)),
    d.caption && `under it: ${quote(d.caption, 160)}`,
  ],
};

/** What a widget holds, or null when its data isn't what its kind takes (a spec that was never checked). */
export function insideOf(w: WidgetSpec): string | null {
  let parts: Part[];
  try {
    parts = INSIDE[w.kind](w.data as never).flatMap((p) => (!p ? [] : typeof p === "string" ? [part("", [p])] : [p]));
  } catch {
    return null;
  }
  let text = "", left = ROOM;
  for (const { head, each, by = ", " } of parts) {
    let said = 0;
    for (const one of each) {
      if (one.length + by.length > left) break;
      text += said ? by : `${text ? "; " : ""}${head ? `${head} ` : ""}`;
      text += one;
      left -= one.length + by.length;
      said++;
    }
    if (said && said < each.length) text += ` and ${each.length - said} more`;
  }
  return text || null;
}
