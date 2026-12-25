// The question behind a try at a widget (docs/design/memory.md, "Boards and widgets"): the frame only names it ("q2", "card3",
// "p1.l2"), and here it is made again from the widget's own data, as one that can be asked by itself on another day: a sentence
// with one right answer and a few wrong ones, which somebody can answer who sees nothing else. So whatever the widget showed
// with it comes along: the lines of the working, the things to put in order, what a deck is about. null: it can't be asked
// again that way, because nothing wrong could be picked, or because it means nothing without the drawing, the scale line, the
// code or the graph it stood in. For the server, as lib/recall is.
//
// No words of ours go into it: a course may be in any language. What the writer wrote is put together with →, ___, (1) and ?.
import type { Try, WidgetSpec } from "../board/types";
import { cardQuestion, type Question } from "../recall/store";
import { partLike, type Lab3dData } from "./lab3d";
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
/** Chinese and Japanese have their own punctuation, with no space after it. */
const isWide = (s: string) => /(?:[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}][^\p{L}\p{N}]*|[。！？：；][”」』）]*)$/u.test(s);
const ENDED = /[.!?…:;。！？：；।؟][”"’'»“)」』）]*$/u;
/** One sentence after the other, each with its full stop: "t = 1.5 h" and "30 minutes are …" would run into each other. */
const sentences = (list: (string | null | undefined)[]) => list.filter((s): s is string => !!s).reduce((all, s) =>
  (all ? `${all}${ENDED.test(all) ? "" : isWide(all) ? "。" : "."}${isWide(all) ? "" : " "}${s}` : s), "");
/** What a question is asked of, in the question's own sentence: "Match each trip with its usual speed: Walking", "Which unit goes with
 *  which quantity: Force?". He says a question sentence by sentence, and only the last one stands over the answers (components/guide/pages.ts). */
const asked = (question: string, of: string) => {
  const [, words, end] = /^([\s\S]*?)([.!?…:。！？：।؟]*)$/u.exec(question.trim())!;
  return `${words}${isWide(words) ? "：" : ": "}${of}${ENDED.test(of) ? "" : /[?？؟]/.exec(end)?.[0] ?? ""}`;
};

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

/** Somebody's working, its lines numbered and in their order (isNumbered in lib/recall/store.ts keeps them so): the mistake can only
 *  be found by who sees all of them, whole. */
function fromLines(q: Extract<QuizQuestion, { lines: unknown }>): Question | null {
  const text = plainText(q.question), lines = q.lines.map((l, i) => `(${i + 1}) ${plainText(l.text) ?? ""}`);
  if (!text || text.length > ASK || q.lines.some((l) => !plainText(l.text)) || lines.some((l) => [...l].length > LABEL)) return null;
  const off = q.lines.find((l) => l.wrong)!, why = plainText(sentences([off.fix, q.why])) ?? plainText(q.why) ?? lines[q.lines.indexOf(off)];
  return { text, options: q.lines.map((l, i) => ({ label: lines[i], right: l === off, reply: l === off ? why : plainText(l.why ?? "") || why })) };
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
    const all = set(rights), sets = wrongs.map((w, i) => ({ text: set([...rights.filter((_, k) => k !== i % rights.length), w]), why: w.why }));
    // A set that has to be cut for its button can't be told from another: then it's one that fits, among those that don't.
    const whole = [all, ...sets.map((x) => x.text)].every((t) => [...(plainText(t) ?? "")].length <= LABEL);
    return whole ? made(q.question, { text: all, why: sentences(rights.map((o) => o.why)) }, sets) : made(q.question, rights[0], wrongs);
  }
  if ("order" in q) {
    // One place of it, as one pair of a match: what follows on those before it, or what the second one follows on.
    const right = q.order[part - 1], before = q.order.slice(0, Math.max(0, part - 1)).map((o) => o.text), after = q.order.slice(part);
    if (!right) return null;
    const ask = (line: string[]) => made(asked(q.question, line.join(ARROW)), { text: right.text, why: right.why ?? why }, before.length ? after : after.slice(1));
    return before.length ? ask([...before, HOLE]) ?? ask([before.at(-1)!, HOLE]) : after.length ? ask([HOLE, after[0].text]) : null;
  }
  if ("pairs" in q) {
    const pair = q.pairs[part - 1];
    return pair ? made(asked(q.question, pair.left), { text: pair.right, why: pair.why ?? why }, q.pairs.filter((p) => p !== pair).map((p) => ({ text: p.right, why: pair.why ?? why }))) : null;
  }
  if ("lines" in q) return fromLines(q);
  if ("mistakes" in q) return made(q.question, { text: q.answer[0], why }, q.mistakes.map((m) => ({ text: m.answer, why: m.why })), theirs);
  // "Where on this line …?", "Tap the place …": there's nothing to point at on another day.
  if ("spots" in q || "line" in q) return null;
  if ("text" in q) {
    let n = 0, want = "";
    const others: Answer[] = [];
    const sentence = q.text.replace(GAP, (_, word: string) => {
      if (++n === part) { want = word.trim(); return HOLE; }
      if (!q.any_order) others.push({ text: word.trim() });
      return word.trim();
    });
    return want ? made(sentences([q.question, sentence]), { text: want, why }, [...q.extra, ...others]) : null;
  }
  const unit = q.unit ?? "";
  const say = (v: number) => (!unit ? String(v) : /^[°%′″]($|[^\p{L}])/u.test(unit) ? `${v}${unit}` : `${v} ${unit}`);
  return made(q.question, { text: say(q.answer), why }, [...theirs.map((t) => ({ text: t })), ...otherNumbers(q.scale, q.answer, q.within).map((v) => ({ text: say(v), why: v < q.answer ? q.low : q.high }))]);
}

/* ---------- cards ---------- */

/** It says by itself what is asked: a question or a sentence, also one with a gap. "The spoon" doesn't. */
const isSentence = (s: string) => /___|[.!?…:。！？：।؟][”"’'»“)」』）]*$/u.test(s);

function fromCards(title: string, data: FlashcardsData, n: number, turned: boolean): Question | null {
  // "Which tree has a leaf like this?" needs its picture.
  if (data.cards[n - 1]?.picture) return null;
  const sides = data.cards.map((c) => {
    let word = "";
    const front = c.front.replace(/\{\{((?:\$[^$]+\$|[^{}$])+)\}\}/, (_, w: string) => { word = w.trim(); return HOLE; });
    const [a, b] = word ? [front, word] : turned ? [c.back ?? "", c.front] : [c.front, c.back ?? ""];
    return { front: plainText(a), back: plainText(b), gap: !!word };
  });
  const card = sides[n - 1];
  if (!card?.front || !card.back) return null;
  // Only a word or a name: what the deck is about says what to do with it.
  const front = isSentence(card.front) ? card.front : plainText(asked(title, card.front)) ?? card.front;
  if (front.length > ASK) return null;
  const readable = sides.flatMap((s) => (s.front && s.back ? [{ front: s.front, back: s.back, gap: s.gap }] : []));
  // A gap is filled with a word, so other words are offered first.
  return cardQuestion({ front, back: card.back }, [...readable.filter((s) => s.gap === card.gap), ...readable.filter((s) => s.gap !== card.gap)]);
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
  const next = how === "fill" ? gaps.reduce((s, g) => s.replace(`[[${g.answer}]]`, () => HOLE), line.line) : "?";
  // The numbers of a line are often only in the problem, and the second problem leans on the first ("The same car at 30 m/s").
  // Where that is too long together it isn't asked.
  const ask = sentences([p === 2 ? data.problem : null, problem.problem, `${filled}${did}${ARROW}${next}`]);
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
  // A date as the student read it, or a plain year. "-221" and "1835-12-07" are how the data has it.
  const when = event.when ?? (typeof event.at === "string" && /^[1-9]\d{2,3}$/.test(event.at) ? event.at : null);
  return made(asked(title, [HOLE, event.name, HOLE].join(ARROW)), { text: between(at), why: sentences([when, event.why ?? event.clue ?? event.text]) }, wrong.map((gap) => ({ text: between(gap), why: event.clue })));
}

/* ---------- a map of ideas ---------- */

function fromConcepts({ ideas, links }: ConceptsData, kind: "idea" | "link", which: string): Question | null {
  const name = (id: string) => ideas.find((x) => x.id === id)?.name ?? "";
  if (kind === "idea") {
    const idea = ideas.find((x) => x.id === which);
    const link = links.find((l) => (l.from === which || l.to === which) && l.find === null);
    if (!idea || !link) return null;
    return made(link.from === which ? `${HOLE} ${link.says} ${name(link.to)}` : `${name(link.from)} ${link.says} ${HOLE}`, { text: idea.name, why: idea.about }, idea.not);
  }
  const link = links[Number(which) - 1];
  if (!link) return null;
  // One they had to find is drawn, and only on the map.
  return link.not.length ? made(`${name(link.from)} ${HOLE} ${name(link.to)}`, { text: link.says, why: link.why }, link.not) : null;
}

/* ---------- a 3D lab's practice ---------- */

/** "Which part pumps the blood out?" can be asked in words. "Tap the aorta" only on the model. */
function fromPractice({ explore }: Lab3dData, n: number, labelOf: (part: string) => string | null, theirs: string[]): Question | null {
  const it = explore?.practice[n - 1];
  if (!explore || !it?.ask) return null;
  const label = (part: string) => partLike(part, explore.parts)?.label ?? labelOf(part) ?? "";
  if (!label(it.part)) return null;
  return made(it.ask, { text: label(it.part), why: it.why ?? partLike(it.part, explore.parts)?.about }, [...theirs.map((t) => ({ text: t })), ...explore.practice.filter((p) => p.part !== it.part).map((p) => ({ text: label(p.part) }))]);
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
        return name === "card" || name === "back" ? fromCards(widget.title, widget.data as FlashcardsData, n, name === "back") : null;
      case "steps":
        return name === "p" ? fromSteps(widget.data as StepsData, n, Number(more?.slice(1)), theirs) : null;
      case "timeline":
        return name === "event" && more ? fromTimeline(widget.title, widget.data as unknown as TimelineData, more) : null;
      case "concepts":
        return name === "idea" && more ? fromConcepts(widget.data as ConceptsData, "idea", more) : name === "link" ? fromConcepts(widget.data as ConceptsData, "link", at) : null;
      case "lab":
        return name === "find" && widget.data.stage === "3d" ? fromPractice(widget.data as unknown as Lab3dData, n, labelOf, theirs) : null;
      default:
        return null; // a picture asks nothing, and a graph's task means nothing without its graph
    }
  } catch {
    return null; // data from before a kind had these fields
  }
}
