// Prepared lessons: one per slide, checked, and about the slide only. It is played when the model can't write a lesson for this
// student or takes too long over it (lib/agents/teacher.ts), so he can always teach. Our catalog's courses bring theirs along
// (./kept). Any other course gets one per slide after a lesson has been written there: by a call of its own that is told
// nothing about any student, so nothing in it can be false about the one who gets it. A slide nobody has had a lesson on yet,
// such as the next one when the model goes away in the middle of a course, is taught from its notes. docs/design/notes.md
// says why.
import { randomUUID } from "node:crypto";
import { and, asc, eq, gt } from "drizzle-orm";
import { checkQuestions, questionOf, type Question } from "../agents/check";
import { readStep, writeSteps, writtenForm, type NewStep } from "../agents/lesson";
import { courses, db, first, preparedLessons, slideNotes, slides } from "../db";
import { dropLease, takeLease } from "../db/shared";
import { shorten } from "../ingest/digest";
import { getPack } from "../ingest/pack";
import { launch } from "../jobs/run";
import { fromDocument, putIn } from "../passages/part";
import { lessonUser } from "../prompts/build";
import { isAway, known } from "../service";
import type { LessonStep, Target } from "../types";
import { prepareRun } from "./flow";
import { keptLesson, keptNotes } from "./kept";
import { givenAway, keyWords, names, restated, unexplained } from "./measure";
import { asStep, neutralCall, startNotes, withNotes } from "./notes";
import type { NotedQuestion, PreparedStep, TeachingNotes } from "./types";

/** Counts up when lessons are written differently enough that the kept ones should be written again. */
export const PREPARED_VERSION = 1;
const MAX_STEPS = 8;

/* ---------- what there is for a slide ---------- */

export interface Teaching {
  slideId: string;
  courseId: string;
  notes: TeachingNotes | null;
  /** The notes were written, also when there was nothing to note. */
  isNoted: boolean;
  /** Its own, or one made of its notes. null: there is neither. */
  prepared: PreparedStep[] | null;
  /** It is one of ours, or was written the way lessons are written now. */
  isPrepared: boolean;
}

/** Notes and prepared lesson of a teacher's slide. null for a slide that was made for a student. */
export async function teachingOf(slideId: string | null): Promise<Teaching | null> {
  const row = slideId && await first(db.select({
    courseId: slides.courseId, title: slides.title, catalog: courses.catalog, noted: slideNotes.slideId, notes: slideNotes.notes,
    steps: preparedLessons.steps, checkedAt: preparedLessons.checkedAt, version: preparedLessons.version,
  }).from(slides).innerJoin(courses, eq(courses.id, slides.courseId)).leftJoin(slideNotes, eq(slideNotes.slideId, slides.id))
    .leftJoin(preparedLessons, eq(preparedLessons.slideId, slides.id)).where(eq(slides.id, slideId)).limit(1));
  if (!row) return null;
  const kept = keptNotes(row.catalog, row.title), ours = keptLesson(row.catalog, row.title);
  const notes = kept ?? row.notes ?? null;
  return {
    slideId: slideId!, courseId: row.courseId, notes, isNoted: !!kept || !!row.noted,
    prepared: ours ?? (row.checkedAt ? row.steps : null) ?? (notes && fromNotes(notes)), isPrepared: !!ours || (!!row.checkedAt && row.version === PREPARED_VERSION),
  };
}

/** What fits a step (writtenStepSchema), and what is pleasant to hear in one go. */
const MOST = 320, ENOUGH = 200;
/** A text in as few steps as it needs, cut where its sentences end. */
function inSteps(text: string): string[] {
  const out: string[] = [];
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: "sentence" }).segment(text)) {
    // A sentence brings the space after it along, where its script has one.
    if (out.length && out.at(-1)!.length + segment.length < ENOUGH) out[out.length - 1] += segment;
    else out.push(segment);
  }
  return out.map((s) => shorten(s, MOST)).filter(Boolean);
}

/**
 * A lesson out of the notes alone, in the same order as any other: they try, he explains, they do one by themselves. His notes
 * are sentences he can say, and nothing is put between them here, so it is in the slide's language, whichever that is. null
 * when the notes explain nothing.
 */
export function fromNotes(n: TeachingNotes): PreparedStep[] | null {
  const step = (say: string, more: Record<string, unknown> = {}): PreparedStep => ({ at: null, move: "none", to: null, say, added: null, face: "attentive", pace: "press", check: null, act: null, ...more });
  const ask = (q: NotedQuestion) => step(q.ask, { face: "curious", act: asStep(q).act });
  const explained = [...inSteps(n.why), ...inSteps(n.everyday ?? "")];
  if (!explained.length) return null;
  // What a word means is said at the word, just before he uses it.
  const words = n.terms.filter(({ term }) => explained.some((e) => names(e, term))).map(({ term, means }) => step(names(means, term) ? means : `${term}: ${means}`, { at: term, move: "point" }));
  const told = explained.map((e) => step(e));
  // What isn't from the slides is marked where he says it.
  for (const b of n.beyond) {
    const about = keyWords(b), fits = explained.map((e) => { const has = keyWords(e); return [...about].filter((w) => has.has(w)).length; });
    const best = Math.max(...fits);
    if (best) { const s = told[fits.indexOf(best)]; s.added = shorten([s.added, b].filter(Boolean).join("; "), 160); }
  }
  const before = n.questions.filter((q) => q.use === "first").slice(0, 1);
  return [...before.map(ask), ...words, ...told, ...n.questions.filter((q) => !before.includes(q)).map(ask)];
}

/** What a step asks: the same in one that is written and in one a student has. */
type Asking = { check?: NewStep["check"]; act?: NewStep["act"] | LessonStep["act"] | null };
const labelsOf = ({ act }: Asking) => (act?.type === "choose" ? act.options.map((o) => o.label).sort().join("\n") : null);
/**
 * What is played after the steps the student has when the model broke off or a question of its didn't hold, or nothing. A
 * lesson that asks first and then stops leaves them with a question and no answer, so the prepared one goes on from there:
 * after the same question where it has that, or else from its beginning. One that has explained something by then is left as
 * it is, and so is one that came whole (`isWhole`), however short: this student may want it that way.
 */
export function goesOnWith(kept: NewStep[], have: Asking[], isWhole: boolean): NewStep[] {
  const asks = (s: Asking) => !!s.check || s.act?.type === "choose" || s.act?.type === "reply";
  if (isWhole || have.slice(1).some((s) => !asks(s))) return [];
  const asked = new Set(have.map(labelsOf).filter((l) => l !== null));
  return kept.slice(kept.findLastIndex((k) => asked.has(labelsOf(k) ?? "")) + 1);
}

/** A prepared lesson on the slide as it is now. A step that asks for a thing that isn't there any more is left out. */
export const onSlide = (steps: PreparedStep[], targets: Target[]): NewStep[] =>
  steps.map((s) => readStep(s, { targets, playing: false })).filter((s) => typeof s !== "string");

const numbersIn = (s: string) => (s.match(/\p{N}+(?:[.,]\p{N}+)*/gu) ?? []).sort().join(" ");
/**
 * Whether this step asks one of the slide's noted questions with its answers: those have been checked. He says it in his own
 * voice, but with another number in it, or about something else, it's another question.
 */
export function isNoted({ say, act }: Pick<NewStep, "say" | "act">, questions: NotedQuestion[]): boolean {
  if (act?.type !== "choose") return false;
  const labels = (right: boolean) => act.options.filter((o) => o.right === right).map((o) => o.label.trim());
  const said = keyWords(say);
  return questions.some((q) => {
    const asked = [...keyWords(q.ask)];
    return labels(true).join() === q.right.label && labels(false).every((l) => q.wrong.some((w) => w.label === l))
      && numbersIn(say) === numbersIn(q.ask) && asked.filter((w) => said.has(w)).length >= asked.length / 2;
  });
}

/* ---------- writing one ---------- */

const key = (slideId: string) => `prepare:${slideId}`;
const LEASE_MS = 3 * 60_000;
/** After the model was refused, and after it answered and the lesson still didn't get to its end. */
const REST_MS = 10 * 60_000, CUT_OFF_MS = 3600_000;
/** After two lessons that didn't pass. */
const NOT_TODAY_MS = 24 * 3600_000;

const letters = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
/**
 * The things that are on the slide by its own words. Which things there are is said by the page of whoever is studying, and a
 * page can say anything, also what somebody typed into it. What is kept is for everyone, so nothing of that gets in here.
 */
export function onlyItsOwn(targets: Target[], slide: { title: string; text: string }): Target[] {
  const here = letters(`${slide.title} ${slide.text}`);
  return targets.filter((t) => t.text.split("→").every((part) => here.includes(letters(part))));
}

/** After a lesson was written on a slide: whatever is still missing for it is written beside the lessons. Never throws. */
export async function prepare({ slideId, courseId, isNoted: noted, isPrepared }: Teaching, targets: Target[]): Promise<void> {
  if (!noted) return startNotes(courseId);
  if (isPrepared || !targets.length) return;
  const holder = randomUUID();
  try {
    if (!(await takeLease(key(slideId), LEASE_MS, holder))) return;
    const slide = await first(db.select({ title: slides.title, text: slides.text }).from(slides).where(eq(slides.id, slideId)).limit(1));
    const own = slide ? onlyItsOwn(targets, slide) : [];
    if (!own.length) return;
    await db.insert(preparedLessons).values({ slideId, courseId, version: 0, targets: own, createdAt: Date.now() }).onConflictDoUpdate({ target: preparedLessons.slideId, set: { targets: own } });
    await launch(prepareRun, [slideId, holder]);
  } catch (e) {
    console.error(`[prepared] ${slideId}: couldn't be started:`, (e as Error).message);
  }
}

/** For the model, at the end of the lesson's own message. */
const FOR_ANYONE = `This lesson is kept, and played to anyone who studies the slide at a time when you can't be reached. So it says nothing about who they are or what they did before, its questions are picked from answers (\`choose\`) or tapped (\`click\`), and it offers nothing and asks for nothing in their own words.`;

interface Found {
  /** With one of these the lesson isn't kept. */
  wrong: string[];
  /** Worth another try, and no reason to go without a lesson. */
  weak: string[];
}

/** What code can see in a lesson that is to be kept. */
export function look(steps: NewStep[], slide: { text: string; notes: TeachingNotes | null }): Found {
  const wrong: string[] = [], weak: string[] = [];
  const about = { text: slide.text, terms: slide.notes?.terms ?? [] };
  if (steps.length < 2) wrong.push("There is hardly anything in it.");
  if (steps.some((s) => s.act && s.act.type !== "choose" && s.act.type !== "draw")) wrong.push("A step needs an answer from you: ask with `choose` or `click` only.");
  if (slide.notes?.questions.length && !steps.some((s) => s.check || s.act?.type === "choose")) wrong.push("It asks the student nothing.");
  const given = givenAway(steps, about), told = restated(steps, about), terms = unexplained(steps, about).which;
  for (const i of given.said) weak.push(`The answer to "${steps[i].say}" was said before it was asked.`);
  for (const i of given.printed) weak.push(`The answer to "${steps[i].say}" can be read off the slide.`);
  if (told.which.length > told.of / 2) weak.push(`These steps only say what the slide says: ${told.which.map((i) => `"${steps[i].say}"`).join(" ")}`);
  if (terms.length) weak.push(`These words are used and never explained: ${terms.join(", ")}.`);
  return { wrong, weak };
}

/** The run's step: writes the lesson, once more when something is wrong with it, and keeps the better one if it holds. */
export async function prepareTurn(slideId: string, holder: string): Promise<void> {
  const rest = (ms: number) => takeLease(key(slideId), ms, holder);
  const notNow = () => rest(isAway(known("model")) ? REST_MS : CUT_OFF_MS);
  const row = await first(db.select({ slide: slides, targets: preparedLessons.targets, notes: slideNotes.notes }).from(slides)
    .innerJoin(preparedLessons, eq(preparedLessons.slideId, slides.id)).leftJoin(slideNotes, eq(slideNotes.slideId, slides.id)).where(eq(slides.id, slideId)).limit(1));
  const pack = row && await getPack(row.slide.courseId);
  if (!pack) return void await dropLease(key(slideId), holder);
  const { slide, targets, notes } = row;
  const next = await first(db.select({ order: slides.order, title: slides.title }).from(slides)
    .where(and(eq(slides.courseId, slide.courseId), eq(slides.status, "ready"), gt(slides.order, slide.order))).orderBy(asc(slides.order)).limit(1));
  // The document belongs to the course, so what it says is for everyone who studies it.
  const own = await fromDocument(slide.courseId, { slide: { title: slide.title, html: "", slideId: slide.id } });
  const call = { ...neutralCall(pack), document: own.places }, label = String(slide.order), rules = { targets, playing: false };
  const user = `${putIn(withNotes(lessonUser({
    label, title: slide.title, next: next ? `Slide ${next.order}: ${next.title}` : null, madeFor: null, lang: null, wishes: null, learner: "", targets, playing: false,
  }), notes), own)}\n\n${FOR_ANYONE}`;

  const tries: { steps: NewStep[]; found: Found }[] = [];
  while (tries.length < 2) {
    const last = tries.at(-1)?.found;
    const steps: NewStep[] = [];
    const { complete } = await writeSteps(call, {
      role: "lesson", label, rules, max: MAX_STEPS,
      user: last ? `${user}\n\nYou've written it once, and this was wrong with it:\n${[...last.wrong, ...last.weak].map((f) => `- ${f}`).join("\n")}` : user,
    }, (s) => steps.push(s));
    if (!complete) return void await notNow();
    const found = look(steps, { text: slide.text, notes });
    // Each question on its own, with what was said before it, as a student meets it.
    for (const [i, step] of steps.entries()) {
      const question: Question | null = isNoted(step, notes?.questions ?? []) ? null : questionOf(step, targets);
      if (!question) continue;
      const [v] = await checkQuestions(call, [question], `Slide ${label}`, steps.slice(0, i).map((s) => s.say));
      if (v.verdict === "unchecked") return void await notNow();
      if (v.verdict === "wrong") found.wrong.push(`"${step.say}": ${v.reason}`);
    }
    tries.push({ steps, found });
    if (!found.wrong.length && !found.weak.length) break;
  }
  const good = tries.filter((t) => !t.found.wrong.length).sort((a, b) => a.found.weak.length - b.found.weak.length)[0];
  const { found } = good ?? tries.at(-1)!;
  await db.update(preparedLessons).set({
    problems: [...found.wrong, ...found.weak], ...(good && { steps: good.steps.map(writtenForm), version: PREPARED_VERSION, checkedAt: Date.now() }),
  }).where(eq(preparedLessons.slideId, slideId));
  if (good) return dropLease(key(slideId), holder);
  console.warn(`[prepared] slide ${label}: no lesson kept: ${found.wrong.join(" | ").slice(0, 300)}`);
  await rest(NOT_TODAY_MS);
}
