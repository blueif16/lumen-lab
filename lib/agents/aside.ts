// The answer to one question: a stream of steps beside the slide's own lesson. Its sentences are also written down as an
// `answers` row, the transcript that the chat, the markers, "Make this a slide" and the session path live on.
import { eq } from "drizzle-orm";
import { answers, db } from "../db";
import { newId } from "../ids";
import { toAnswer } from "../sessions";
import type { AskEvent, AskStreamEvent, Lesson, LessonStep } from "../types";
import { saveLesson, stepIds } from "./lesson-store";

export interface Aside {
  /** What the student has been given so far. */
  steps: LessonStep[];
  add(step: Omit<LessonStep, "id" | "detour">): void;
  /** Nothing more is coming. Returns the transcript, or null when there is nothing in it. */
  end(complete: boolean): string | null;
}

/** It begins with its first step. Until then there is nothing to show and nothing to save. */
export function openAside(
  sessionId: string, eventId: string, ask: AskEvent, after: string | null, emit: (e: AskStreamEvent) => void,
): Aside {
  const start: Lesson = { id: newId("l"), nodeId: ask.nodeId, aside: { eventId, after }, version: 1, status: "writing", steps: [] };
  const nextId = stepIds(start.id, true);
  const answerId = newId("a");
  let lesson = start;
  let text = "";
  const set = (changes: Partial<Lesson>) => {
    lesson = { ...lesson, ...changes };
    saveLesson(sessionId, lesson, eventId);
  };
  return {
    get steps() { return lesson.steps; },
    add(written) {
      const step: LessonStep = { id: nextId(), detour: false, ...written };
      const isFirst = !lesson.steps.length;
      const more = `${isFirst ? "" : "\n\n"}${step.say}`;
      set({ steps: [...lesson.steps, step] });
      if (isFirst) emit({ type: "lesson.started", lesson: start });
      emit({ type: "lesson.step", lessonId: lesson.id, step });
      if (isFirst) {
        const row = db.insert(answers).values({
          id: answerId, sessionId, nodeId: ask.nodeId, eventId, source: ask.source, question: ask.question, preset: ask.preset,
          selection: ask.selection, status: "streaming", createdAt: Date.now(),
        }).returning().get();
        emit({ type: "answer.started", answer: toAnswer(row) });
      }
      text += more;
      db.update(answers).set({ text }).where(eq(answers.id, answerId)).run();
      emit({ type: "answer.delta", answerId, text: more });
    },
    end(complete) {
      if (!lesson.steps.length) return null;
      // What came of a call that broke off can still be read.
      set({ status: complete ? "ready" : "failed" });
      emit(complete ? { type: "lesson.ready", lesson } : { type: "lesson.failed", nodeId: lesson.nodeId, lessonId: lesson.id });
      const done = db.update(answers).set({ status: complete ? "ready" : "failed" }).where(eq(answers.id, answerId)).returning().get();
      emit({ type: "answer.done", answer: toAnswer(done) });
      return text;
    },
  };
}
