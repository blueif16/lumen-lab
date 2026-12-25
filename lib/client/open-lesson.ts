// The lesson that is open on this page, for what stands beside it and not in it (components/check/Doubt.tsx).
import type { SessionStore } from "./session-store";

let lesson: SessionStore | null = null;
const listeners = new Set<() => void>();
const tell = () => { for (const l of listeners) l(); };

/** Called by the lesson itself. Returns what ends it. */
export function openLesson(store: SessionStore): () => void {
  lesson = store;
  const stop = store.subscribe(tell);
  tell();
  return () => {
    stop();
    if (lesson !== store) return;
    lesson = null;
    tell();
  };
}
export const lessonHere = (): SessionStore | null => lesson;
/** Also told when another lesson is open, or none. */
export function onLesson(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
