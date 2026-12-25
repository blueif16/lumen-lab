// The kinds of widget made of data alone, each in a file of its own (./kind.ts). A new one: its file here, its frame in
// public/widget-frame/<kind>.js and .css, and its name in WIDGET_KINDS (lib/board/types.ts); the compiler then asks for its words.
import { concepts } from "./concepts";
import { graph } from "./graph";
import type { Kind } from "./kind";
import { steps } from "./steps";
import { timeline } from "./timeline";

export type { Kind } from "./kind";
export const DATA_KINDS = { steps, graph, timeline, concepts } as const satisfies Record<string, Kind>;
export type DataKind = keyof typeof DATA_KINDS;
export const isDataKind = (kind: string): kind is DataKind => Object.hasOwn(DATA_KINDS, kind);

/** The guides of the kinds that are ready, for the board's prompt. */
export const DATA_KINDS_MD = Object.values(DATA_KINDS).map((k) => k.guide.trim()).filter(Boolean).join("\n\n");
