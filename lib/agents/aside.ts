// The answer to one question: a stream of steps beside the slide's own lesson. Its sentences are also written down as an
// `answers` row, the transcript that the chat, the markers, "Make this a slide" and the session path live on.
import { eq } from "drizzle-orm";
import { answers, type Tx } from "../db";
import { newId } from "../ids";
import { toAnswer, whileAsked } from "../sessions";
import type { AskEvent, AskStreamEvent, Lesson, LessonStep } from "../types";
import { saveLesson, stepIds } from "./lesson-store";

export interface Aside {
  /** What the student has been given so far. */
  steps: LessonStep[];
  /**
   * Saves the step and tells the page. Give them one at a time, in order (lib/agents/context.ts, inOrder). `alongside` is
   * saved with it, in the same transaction.
   */
  add(step: Omit<LessonStep, "id" | "detour">, alongside?: (tx: Tx) => Promise<void>): Promise<void>;
  /** Nothing more is coming. Returns the transcript, or null when there is nothing in it. */
  end(complete: boolean): Promise<string | null>;
  /** The question was taken back while this was saving (on this server or another): nothing more of it is saved. */
  readonly gone: boolean;
}

/**
 * It begins with its first step. Until then there is nothing to show and nothing to save. Everything is saved only while the
 * question is still asked (whileAsked).
 */
export async function openAside(
  sessionId: string, eventId: string, ask: AskEvent, after: string | null, emit: (e: AskStreamEvent) => void,
): Promise<Aside> {
  const start: Lesson = { id: newId("l"), nodeId: ask.nodeId, aside: { eventId, after }, version: 1, status: "writing", steps: [] };
  const nextId = await stepIds(start.id, true);
  const answerId = newId("a");
  let lesson = start;
  let text = "";
  let gone = false;
  const saved = async <T>(save: (tx: Tx) => Promise<T>): Promise<T | undefined> => {
    if (gone) return undefined;
    const out = await whileAsked(eventId, async (tx) => ({ value: await save(tx) }));
    if (!out) gone = true;
    return out?.value;
  };
  return {
    get steps() { return lesson.steps; },
    get gone() { return gone; },
    async add(written, alongside) {
      const step: LessonStep = { id: nextId(), detour: false, ...written };
      const isFirst = !lesson.steps.length;
      const more = `${isFirst ? "" : "\n\n"}${step.say}`;
      const next: Lesson = { ...lesson, steps: [...lesson.steps, step] };
      const started = await saved(async (tx) => {
        await alongside?.(tx);
        await saveLesson(sessionId, next, eventId, tx);
        const [row] = isFirst
          ? await tx.insert(answers).values({
            id: answerId, sessionId, nodeId: ask.nodeId, eventId, source: ask.source, question: ask.question, preset: ask.preset,
            selection: ask.selection, status: "streaming", createdAt: Date.now(),
          }).returning()
          : [];
        await tx.update(answers).set({ text: text + more }).where(eq(answers.id, answerId));
        return { row: row as typeof row | undefined };
      });
      if (!started) return;
      lesson = next;
      if (isFirst) emit({ type: "lesson.started", lesson: start });
      emit({ type: "lesson.step", lessonId: lesson.id, step });
      if (started.row) emit({ type: "answer.started", answer: toAnswer(started.row) });
      text += more;
      emit({ type: "answer.delta", answerId, text: more });
    },
    async end(complete) {
      if (!lesson.steps.length) return null;
      // What came of a call that broke off can still be read.
      const status = complete ? "ready" as const : "failed" as const;
      const done = await saved(async (tx) => {
        await saveLesson(sessionId, { ...lesson, status }, eventId, tx);
        return (await tx.update(answers).set({ status }).where(eq(answers.id, answerId)).returning())[0];
      });
      if (!done) return text;
      lesson = { ...lesson, status };
      emit(complete ? { type: "lesson.ready", lesson } : { type: "lesson.failed", nodeId: lesson.nodeId, lessonId: lesson.id });
      emit({ type: "answer.done", answer: toAnswer(done) });
      return text;
    },
  };
}
