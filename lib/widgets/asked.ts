// The question behind a try at a widget (docs/design/memory.md, "Boards and widgets"): the frame only names it ("q2", "card3",
// "p1.l2"), and here it is made again from the widget's own data, as one that can be asked by itself on another day: a sentence
// with one right answer and a few wrong ones. null: it can't be asked again that way, because nothing wrong could be picked, or
// because it means nothing without the drawing, the code or the graph it stood in. For the server, as lib/recall is.
//
// No words of ours go into it: a course may be in any language. What the writer wrote is put together with →, ___ and ?.
import type { Try, WidgetSpec } from "../board/types";
import { cardQuestion, type Question } from "../recall/store";
import type { Lab3dData } from "./lab3d";
import type { ConceptsData } from "./kinds/concepts";
import type { FlashcardsData } from "./kinds/flashcards";
import { GAP, type QuizData } from "./kinds/quiz";
import { asks, stepsLogic, type StepsData, type StepsProblem } from "./kinds/steps";
import type { TimelineData, TimelineEvent } from "./kinds/timeline";
import { HOLE, plainText } from "./plain";

/** What a button may say, and a question before them (lib/recall/store.ts keeps no more). */
const LABEL = 80, ASK = 320;
const ARROW = " → ";
const same = (a: string, b: string) => a.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim() === b.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
const clip = (s: string, max: number) => ([...s].length > max ? `${[...s].slice(0, max - 1).join("").trimEnd()}…` : s);

interface Answer { text: string; why?: string | null }
/** `theirs`: what they answered wrongly themselves, for a question that has too few wrong answers of its own. */
function made(ask: string, right: Answer, wrong: Answer[], theirs: string[] = []): Question | null {
  const [text, answer] = [plainText(ask), plainText(right.text)];
  if (!text || !answer || text.length > ASK) return null;
  const labels = [clip(answer, LABEL)];
  const why = plainText(right.why ?? "") || answer;
  const options = [{ label: labels[0], right: true, reply: why }];
  for (const w of [...wrong, ...theirs.map((t): Answer => ({ text: t }))]) {
    const label = clip(plainText(w.text) ?? "", LABEL);
    if (!label || options.length > 3 || labels.some((l) => same(l, label))) continue;
    labels.push(label);
    options.push({ label, right: false, reply: plainText(w.why ?? "") || why });
  }
  return options.length > 1 ? { text, options } : null;
}

/* ---------- a quiz ---------- */

type QuizQuestion = QuizData["questions"][number];
const joined = (list: { why?: string | null }[]) => list.map((o) => o.why).filter(Boolean).join(" ");

/** The order as one line, each thing cut to its share of a button. null when two would read the same. */
function inOrder(things: string[], order: number[]): string | null {
  const share = Math.floor((LABEL - ARROW.length * (things.length - 1)) / things.length);
  const short = things.map((t) => clip(plainText(t) ?? "", share));
  return short.some((s) => !s) || new Set(short.map((s) => s.toLowerCase())).size < things.length ? null : order.map((i) => short[i]).join(ARROW);
}

/** Numbers along the scale that are clearly not it, the nearest first. */
function otherNumbers([lo, hi]: [number, number], answer: number, within: number): number[] {
  const span = hi - lo;
  const digits = Math.max(0, 1 - Math.floor(Math.log10(span)));
  return [0.05, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95].map((share) => Number((lo + share * span).toFixed(digits)))
    .filter((n) => n >= lo && n <= hi && Math.abs(n - answer) > Math.max(within * 1.5, span / 10))
    .sort((a, b) => Math.abs(a - answer) - Math.abs(b - answer));
}

function fromQuiz(q: QuizQuestion, part: number, theirs: string[]): Question | null {
  const why = "why" in q ? q.why : "";
  if ("options" in q) {
    const [rights, wrongs] = [q.options.filter((o) => o.right), q.options.filter((o) => !o.right)];
    if (rights.length === 1) return made(q.question, rights[0], wrongs);
    // Several are right: which of these sets is it? In each wrong one, one that doesn't fit stands in for one that does.
    const set = (list: { text: string }[]) => q.options.filter((o) => list.includes(o)).map((o) => o.text).join("; ");
    return made(q.question, { text: set(rights), why: joined(rights) }, wrongs.map((w, i) => ({ text: set([...rights.filter((_, k) => k !== i % rights.length), w]), why: w.why })));
  }
  if ("order" in q) {
    const things = q.order.map((o) => o.text), n = things.length, at = things.map((_, i) => i);
    const swap = (a: number, b: number) => at.with(a, b).with(b, a);
    const line = inOrder(things, at);
    if (!line) return null;
    const others = n > 3 ? [swap(0, 1), swap(n - 2, n - 1), swap(1, 2)] : [swap(0, 1), swap(1, 2), swap(0, 2)];
    return made(q.question, { text: line, why }, others.map((o) => ({ text: inOrder(things, o)!, why })));
  }
  if ("pairs" in q) {
    const pair = q.pairs[part - 1];
    return pair ? made(`${q.question} ${pair.left}`, { text: pair.right, why: pair.why ?? why }, q.pairs.filter((p) => p !== pair).map((p) => ({ text: p.right, why: pair.why ?? why }))) : null;
  }
  if ("lines" in q) {
    const off = q.lines.find((l) => l.wrong);
    return off ? made(q.question, { text: off.text, why: [off.fix, why].filter(Boolean).join(" ") }, q.lines.filter((l) => l !== off)) : null;
  }
  if ("mistakes" in q) return made(q.question, { text: q.answer[0], why }, q.mistakes.map((m) => ({ text: m.answer, why: m.why })), theirs);
  if ("spots" in q) {
    // The drawing isn't there on another day, so only places with names can be asked for.
    const right = q.spots.find((s) => s.right && s.name);
    return right ? made(q.question, { text: right.name!, why }, q.spots.filter((s) => !s.right && s.name).map((s) => ({ text: s.name!, why: s.why }))) : null;
  }
  if ("text" in q) {
    let n = 0, want = "";
    const others: Answer[] = [];
    const sentence = q.text.replace(GAP, (_, word: string) => {
      if (++n === part) { want = word.trim(); return HOLE; }
      if (!q.any_order) others.push({ text: word.trim() });
      return word.trim();
    });
    return want ? made(`${q.question} ${sentence}`, { text: want, why }, [...q.extra, ...others]) : null;
  }
  const range = "scale" in q ? q.scale : q.line, unit = q.unit ?? "";
  const say = (v: number) => (!unit ? String(v) : /^[°%′″]($|[^\p{L}])/u.test(unit) ? `${v}${unit}` : `${v} ${unit}`);
  return made(q.question, { text: say(q.answer), why }, [...theirs.map((t) => ({ text: t })), ...otherNumbers(range, q.answer, q.within).map((v) => ({ text: say(v), why: v < q.answer ? q.low : q.high }))]);
}

/* ---------- cards ---------- */

function fromCards(data: FlashcardsData, n: number, turned: boolean): Question | null {
  // "Which tree has a leaf like this?" needs its picture.
  if (data.cards[n - 1]?.picture) return null;
  const sides = data.cards.map((c) => {
    let word = "";
    const front = c.front.replace(/\{\{((?:\$[^$]+\$|[^{}$])+)\}\}/, (_, w: string) => { word = w.trim(); return HOLE; });
    const [a, b] = word ? [front, word] : turned ? [c.back ?? "", c.front] : [c.front, c.back ?? ""];
    return { front: plainText(a), back: plainText(b), gap: !!word };
  });
  const card = sides[n - 1];
  if (!card?.front || !card.back || card.front.length > ASK) return null;
  const readable = sides.flatMap((s) => (s.front && s.back ? [{ front: s.front, back: s.back, gap: s.gap }] : []));
  // A gap is filled with a word, so other words are offered first.
  return cardQuestion({ front: card.front, back: card.back }, [...readable.filter((s) => s.gap === card.gap), ...readable.filter((s) => s.gap !== card.gap)]);
}

/* ---------- steps ---------- */

function fromSteps(data: StepsData, p: number, l: number, theirs: string[]): Question | null {
  const problem: StepsProblem | undefined | null = p === 1 ? data : p === 2 ? data.again : null;
  const [before, line] = [problem?.lines[l - 2], problem?.lines[l - 1]];
  // Tracing a program needs the program.
  if (!problem || !before || !line || problem.code) return null;
  const how = asks(line);
  if (!how) return null;
  const filled = before.line.replace(/\[\[([^|\]]+)(?:\|[^\]]*)?\]\]/g, "$1");
  const did = how === "do" || !line.do ? "" : ` (${line.do})`;
  const gaps = stepsLogic.gapsOf(line.line);
  const asked = how === "fill" ? gaps.reduce((s, g) => s.replace(`[[${g.answer}]]`, () => HOLE), line.line) : "?";
  const short = `${filled}${did}${ARROW}${asked}`;
  const whole = `${problem.problem} ${short}`;
  const ask = (plainText(whole)?.length ?? Infinity) <= ASK ? whole : short;
  if (how !== "fill") return made(ask, { text: (how === "do" ? line.do : line.line) ?? "", why: line.why }, (line.wrong ?? []).map((w) => ({ text: w[how] ?? "", why: w.why })));
  const maths = (g: { answer: string; where: string }, text: string) => (g.where === "maths" && !text.includes("$") ? `$${text}$` : text);
  const wrong = gaps.length === 1 ? (line.wrong ?? []).flatMap((w) => (w.answer ? [{ text: maths(gaps[0], w.answer), why: w.why }] : [])) : [];
  return made(ask, { text: gaps.map((g) => maths(g, g.answer.split("|")[0])).join(", "), why: line.why ?? line.hint }, wrong, theirs);
}

/* ---------- a timeline: where among the others does it go? ---------- */

function fromTimeline(title: string, data: TimelineData, id: string): Question | null {
  const event = data.events.find((e) => e.id === id);
  if (!event) return null;
  const others = data.events.filter((e) => e !== event);
  const at = others.filter((e) => e.t < event.t || (e.t === event.t && data.events.indexOf(e) < data.events.indexOf(event))).length;
  const share = Math.floor((LABEL - 2 * ARROW.length) / 3);
  const name = (e: TimelineEvent) => clip(plainText(e.name) ?? "", share);
  const between = (gap: number) => [others[gap - 1], event, others[gap]].filter(Boolean).map(name).join(ARROW);
  /** Two dates that aren't exact enough to tell which was first don't make a gap wrong. */
  const apart = (a: TimelineEvent, b: TimelineEvent) => a.upto <= b.t || b.upto <= a.t;
  const wrong = others.map((_, i) => i).concat(others.length)
    .filter((gap) => gap !== at && others.slice(Math.min(gap, at), Math.max(gap, at)).some((e) => apart(e, event)))
    .sort((a, b) => Math.abs(a - at) - Math.abs(b - at));
  return made(`${title}: ${event.name}?`, { text: between(at), why: [event.when ?? (event.at === null ? null : typeof event.at === "string" ? `${event.at}.` : null), event.why ?? event.clue ?? event.text].filter(Boolean).join(" ") }, wrong.map((gap) => ({ text: between(gap), why: event.clue })));
}

/* ---------- a map of ideas ---------- */

function fromConcepts({ ideas, links }: ConceptsData, kind: "idea" | "link", which: string, theirs: string[]): Question | null {
  const name = (id: string) => ideas.find((x) => x.id === id)?.name ?? "";
  if (kind === "idea") {
    const idea = ideas.find((x) => x.id === which);
    const link = links.find((l) => (l.from === which || l.to === which) && l.find === null);
    if (!idea || !link) return null;
    return made(link.from === which ? `${HOLE} ${link.says} ${name(link.to)}` : `${name(link.from)} ${link.says} ${HOLE}`, { text: idea.name, why: idea.about }, idea.not);
  }
  const link = links[Number(which) - 1];
  if (!link) return null;
  if (link.not.length) return made(`${name(link.from)} ${HOLE} ${name(link.to)}`, { text: link.says, why: link.why }, link.not);
  // A link they had to find: its question, and which two ideas it joins.
  return link.find ? made(link.find, { text: `${name(link.from)}${ARROW}${name(link.to)}`, why: link.why ?? `${name(link.from)} ${link.says} ${name(link.to)}` }, [], theirs) : null;
}

/* ---------- a 3D lab's practice ---------- */

/** "Which part pumps the blood out?" can be asked in words. "Tap the aorta" only on the model. */
function fromPractice({ explore }: Lab3dData, n: number, labelOf: (part: string) => string | null, theirs: string[]): Question | null {
  const it = explore?.practice[n - 1];
  if (!explore || !it?.ask) return null;
  const label = (part: string) => explore.parts.find((p) => p.name === part)?.label ?? labelOf(part) ?? "";
  if (!label(it.part)) return null;
  return made(it.ask, { text: label(it.part), why: it.why ?? explore.parts.find((p) => p.name === it.part)?.about }, [...theirs.map((t) => ({ text: t })), ...explore.practice.filter((p) => p.part !== it.part).map((p) => ({ text: label(p.part) }))]);
}

/**
 * The question this try was about. `labelOf`: what a part of a 3D lab's model is called, from its parts file, where the lab
 * doesn't say so itself.
 */
export function questionOf(widget: WidgetSpec, { q, picked, right, missed = [] }: Try, labelOf: (part: string) => string | null = () => null): Question | null {
  const theirs = [...missed, ...(!right && picked ? [picked] : [])];
  const [, name, at, more] = /^([a-z]+)(\d+)?(?:\.(.+))?$/.exec(q) ?? [];
  const n = Number(at);
  try {
    switch (widget.kind) {
      case "quiz": {
        const question = (widget.data as QuizData).questions[n - 1];
        return name === "q" && question ? fromQuiz(question, Number(more ?? 1), theirs) : null;
      }
      case "flashcards":
        return name === "card" || name === "back" ? fromCards(widget.data as FlashcardsData, n, name === "back") : null;
      case "steps":
        return name === "p" ? fromSteps(widget.data as StepsData, n, Number(more?.slice(1)), theirs) : null;
      case "timeline":
        return name === "event" && more ? fromTimeline(widget.title, widget.data as unknown as TimelineData, more) : null;
      case "concepts":
        return name === "idea" && more ? fromConcepts(widget.data as ConceptsData, "idea", more, theirs) : name === "link" ? fromConcepts(widget.data as ConceptsData, "link", at, theirs) : null;
      case "lab":
        return name === "find" && widget.data.stage === "3d" ? fromPractice(widget.data as unknown as Lab3dData, n, labelOf, theirs) : null;
      default:
        return null; // a picture asks nothing, and a graph's task means nothing without its graph
    }
  } catch {
    return null; // data from before a kind had these fields
  }
}
