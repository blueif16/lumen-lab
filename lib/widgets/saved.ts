// What a library keeps of a thing from a board (docs/design/widgets.md, "Decided": every thing can be saved, text too). The
// same shape for the page that saves it, the route that checks it and the pages that open it. Safe for the browser.
import { z } from "zod";
import { TEXT_SIZES, WIDGET_KINDS, type TextSize, type Thing, type WidgetSpec } from "../board/types";

export const WRITE_KINDS = ["heading", "text", "formula", "note"] as const;
export type WriteKind = (typeof WRITE_KINDS)[number];
/** Every kind of thing: what he writes, and every kind of widget. */
export type ThingKind = WriteKind | WidgetSpec["kind"];
export const THING_KINDS: readonly ThingKind[] = [...WRITE_KINDS, ...WIDGET_KINDS];

/**
 * A thing as the library keeps it: what it shows and the size of its type, without its place on the board. `size` is left out
 * at the kind's own size (m). A widget's spec is checked again by the library before it is kept (checkWidget).
 */
export type SavedThing =
  | { type: "write"; kind: WriteKind; text: string; size?: TextSize }
  | { type: "widget"; widget: WidgetSpec; size?: TextSize };

const size = z.enum(TEXT_SIZES).optional();
/** The shape only, as a page sends it. The widget inside is checked by checkWidget. */
export const savedThingSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("write"), kind: z.enum(WRITE_KINDS), text: z.string().trim().min(1).max(600), size }),
  z.object({ type: z.literal("widget"), widget: z.unknown(), size }),
]);

/** The same thing written the same way every time, so two saves of it compare equal. */
export function canonical(thing: SavedThing): SavedThing {
  const size = thing.size && thing.size !== "m" ? { size: thing.size } : {};
  return thing.type === "write"
    ? { type: "write", kind: thing.kind, text: thing.text, ...size }
    : { type: "widget", widget: thing.widget, ...size };
}

/** What the library keeps of a thing on the board. */
export function savedOf(item: Thing): SavedThing {
  return canonical(item.type === "write"
    ? { type: "write", kind: item.kind, text: item.text, size: item.size }
    : { type: "widget", widget: item.widget, size: item.size });
}

export const kindOf = (thing: SavedThing): ThingKind => (thing.type === "write" ? thing.kind : thing.widget.kind);

/** A name for it in a list: a widget's title, or the first words of what was written, without its markup. */
export function titleOf(thing: SavedThing): string {
  if (thing.type === "widget") return thing.widget.title;
  const plain = thing.text.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
  // Cut after the last whole word that fits, and without the comma or stop it may end on.
  return plain.length > 80 ? `${plain.slice(0, 81).replace(/\s+\S*$/, "").replace(/[,;:.]$/, "")}…` : plain;
}

/**
 * Saves a thing from a board to the asker's library (POST /api/library) and gives its id. Saving the same thing again
 * unchanged gives back the first one. Throws with the server's words when it can't.
 */
export async function saveThing(item: Thing, from: { boardId: string | null; thingId: string | null }): Promise<string> {
  const res = await fetch("/api/library", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ thing: savedOf(item), boardId: from.boardId, thingId: from.thingId }),
  });
  const body = (await res.json().catch(() => null)) as { id?: string; error?: string } | null;
  if (!res.ok || !body?.id) throw new Error(body?.error ?? `The library answered ${res.status}`);
  return body.id;
}
