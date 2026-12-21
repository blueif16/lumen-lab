// Items as the model writes them, for the board's tests. Nothing here knows a course.
import type { Place } from "../../lib/board/types";

export const next = (w = 6, h: number | null = null): Place => ({ where: "next", of: null, col: null, row: null, w, h });
export const below = (of: string, w = 6, h: number | null = null): Place => ({ where: "below", of, col: null, row: null, w, h });
export const cell = (col: number, row: number, w = 12, h: number | null = null): Place => ({ where: "cell", of: null, col, row, w, h });

export const say = (text: string, at: string | null = null) => ({ type: "say", text, at, face: "attentive" });
export const write = (id: string, text: string, place: Place = next(), kind = "text") => ({ type: "write", id, place, kind, text });
export const widget = (id: string, title: string, data: Record<string, unknown> = { cards: [{ front: "a", back: "b" }, { front: "c", back: "d" }] }, place: Place = next(6, 8)) =>
  ({ type: "widget", id, place, widget: { kind: "flashcards", title, data } });

/** Step 2: he asks a job for a widget instead of writing it. */
export const job = (id: string, title: string, kind = "flashcards", brief = `Cards for ${title}.`, place: Place = next(6, 8)) =>
  ({ type: "job", id, place, kind, title, brief });

export const reply = (...items: unknown[]) => JSON.stringify({ items });
