// What a library keeps of a thing from a board (docs/design/widgets.md, "Decided": every thing can be saved, text too). The
// same shape for the page that saves it, the route that checks it and the pages that open it. Safe for the browser.
import { z } from "zod";
import { wholeDrawing } from "../board/ink";
import { placeWidth } from "../board/place";
import { bareTex } from "../board/terms";
import { BOARD_COLUMNS, drawnStrokeSchema, TEXT_SIZES, WIDGET_KINDS, type AnyThing, type DrawnStroke, type Sketch, type TextSize, type WidgetSpec } from "../board/types";
import { plainText } from "./plain";

export const WRITE_KINDS = ["heading", "text", "formula", "note"] as const;
export type WriteKind = (typeof WRITE_KINDS)[number];
/** Every kind of thing: what he writes, a drawing (his, or the student's own), and every kind of widget. */
export type ThingKind = WriteKind | "sketch" | WidgetSpec["kind"];
export const THING_KINDS: readonly ThingKind[] = [...WRITE_KINDS, "sketch", ...WIDGET_KINDS];
/** Strokes of a drawing, those rubbed out with them: what was drawn from one of those stays where it is. */
const MOST_STROKES = 800;

/**
 * A thing as the library keeps it: what it shows and the size of its type, without its place on the board; of a drawing also how
 * many columns wide it was (`w`), since its words find their room at that width. `size` is left out at the kind's own size (m). A widget's spec is checked again by the library before it is kept (checkWidget).
 */
export type SavedThing =
  | { type: "write"; kind: WriteKind; text: string; size?: TextSize }
  | { type: "sketch"; kind: Sketch["kind"]; units: number[]; w: number; strokes: DrawnStroke[]; size?: TextSize }
  | { type: "widget"; widget: WidgetSpec; size?: TextSize };

const size = z.enum(TEXT_SIZES).optional();
/** The shape only, as a page sends it. The widget inside is checked by checkWidget. */
export const savedThingSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("write"), kind: z.enum(WRITE_KINDS), text: z.string().trim().min(1).max(600), size }),
  z.object({
    type: z.literal("sketch"), kind: z.enum(["sketch", "pen"]), units: z.array(z.number().positive()).length(2), w: z.number().int().min(1).max(BOARD_COLUMNS),
    strokes: z.array(drawnStrokeSchema).min(1).max(MOST_STROKES), size,
  }),
  z.object({ type: z.literal("widget"), widget: z.unknown(), size }),
]);

/** The same thing written the same way every time, so two saves of it compare equal. */
export function canonical(thing: SavedThing): SavedThing {
  const size = thing.size && thing.size !== "m" ? { size: thing.size } : {};
  switch (thing.type) {
    case "write": return { type: "write", kind: thing.kind, text: thing.text, ...size };
    case "sketch": return { type: "sketch", kind: thing.kind, units: thing.units, w: thing.w, strokes: thing.strokes, ...size };
    case "widget": return { type: "widget", widget: thing.widget, ...size };
  }
}

/** What the library keeps of a thing on the board: what it shows, without its place and without the marks on it. */
export const savedOf = (item: AnyThing): SavedThing => canonical(item.type === "sketch" ? { ...wholeDrawing(item), w: placeWidth(item.place) } : item);

/** A saved drawing as one that can be drawn (components/board/Drawing.tsx). */
export const sketchOf = ({ kind, units, w, strokes, size }: Extract<SavedThing, { type: "sketch" }>): Sketch =>
  ({ type: "sketch", id: "saved", kind, units, strokes, place: { where: "next", of: null, col: null, row: null, w, h: null }, ...(size && { size }) });

export const kindOf = (thing: SavedThing): ThingKind => (thing.type === "write" ? thing.kind : thing.type === "sketch" ? "sketch" : thing.widget.kind);

/** What was written, in plain letters. A formula that only reads as a drawing has none, and in a text it's left out. */
const lettersOf = ({ kind, text }: Extract<SavedThing, { type: "write" }>) =>
  kind === "formula" ? plainText(`$${bareTex(text)}$`) ?? "" : plainText(text) ?? text.replace(/\$\$?[^$]+\$\$?/g, (tex) => plainText(tex) ?? "…").replace(/\*\*/g, "").replace(/\s+/g, " ").trim();

/**
 * A name for it in a list: a widget's title, the first words of what was written, without its markup, or the words on a drawing.
 * "" when it has no words: a drawing without any, or a formula that can't be written in letters.
 */
export function titleOf(thing: SavedThing): string {
  if (thing.type === "widget") return thing.widget.title;
  const plain = thing.type === "sketch"
    ? thing.strokes.flatMap((s) => (s.draw === "pen" || s.rubbed || !s.label ? [] : [plainText(s.label) ?? ""])).filter(Boolean).join(", ")
    : lettersOf(thing);
  // Cut after the last whole word that fits, and without the comma or stop it may end on.
  return plain.length > 80 ? `${plain.slice(0, 81).replace(/\s+\S*$/, "").replace(/[,;:.]$/, "")}…` : plain;
}

/**
 * Saves a thing from a board to the asker's library (POST /api/library) and gives its id. Saving the same thing again
 * unchanged gives back the first one. Throws with the server's words when it can't.
 */
export async function saveThing(item: AnyThing, from: { boardId: string | null; thingId: string | null }): Promise<string> {
  const res = await fetch("/api/library", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ thing: savedOf(item), boardId: from.boardId, thingId: from.thingId }),
  });
  const body = (await res.json().catch(() => null)) as { id?: string; error?: string } | null;
  if (!res.ok || !body?.id) throw new Error(body?.error ?? `The library answered ${res.status}`);
  return body.id;
}
