// What the slide frame may say to the page. Messages come from a document that also runs untrusted scripts, so every field
// is checked and rebuilt here, and nothing else is passed on.
import {
  MAX_TARGETS, playSchema, targetSchema,
  type BBox, type FrameIssue, type FrameReport, type FrameSelection, type FrameSnapshot, type FrameTap, type FrameTarget, type Play,
} from "../types";

export type FrameMessage =
  | { type: "select"; selection: FrameSelection | null }
  /** The box while it is being dragged; null when the drag ends. */
  | { type: "band"; bbox: BBox | null }
  | { type: "tap"; tap: FrameTap }
  /** id: the answer to a question of ours. null: things on the slide have moved since. */
  | { type: "targets"; id: string | null; targets: FrameTarget[] }
  /** Where the slide has something on it, for keeping the bubble off. It comes before the targets. */
  | { type: "print"; print: string }
  | { type: "play"; play: Play }
  /** The student took hold of one of the slide's own controls. */
  | { type: "touch" }
  /** A pointer went down anywhere else on the slide: a tap, a box or a selection is beginning. */
  | { type: "down" }
  | { type: "key"; key: string; /** It's being held down. */ repeat?: true; /** It has come up. */ up?: true }
  | { type: "report"; report: FrameReport }
  | { type: "snapshot"; id: string; snapshot: FrameSnapshot };

/** The map of what is on a slide, words and drawing: row by row, "1" where there is some. */
export const PRINT = { columns: 96, rows: 54 };
const isPrint = (v: unknown): v is string => typeof v === "string" && v.length === PRINT.columns * PRINT.rows && /^[01]*$/.test(v);

const MAX_TEXT = 8000; // the limit of selectionSchema
const MAX_HTML = 12_000_000; // the limit of pictureRequestSchema
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

export function parseBBox(v: unknown): BBox | null {
  if (!Array.isArray(v) || v.length !== 4 || !v.every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  const [x0, y0, x1, y1] = v.map((n: number) => Math.min(1, Math.max(0, n)));
  return x1 > x0 && y1 > y0 ? [x0, y0, x1, y1] : null;
}

function parseSelection(v: unknown): FrameSelection | null {
  if (!isObject(v) || (v.kind !== "region" && v.kind !== "text") || typeof v.text !== "string") return null;
  const bbox = parseBBox(v.bbox);
  return bbox && { kind: v.kind, bbox, text: v.text.slice(0, MAX_TEXT), ...(v.visual === true && { visual: true }) };
}

/** What isn't right is left out. The numbers stay as they are, because scripts refer to them. */
function parseTargets(v: unknown[]): FrameTarget[] {
  const seen = new Set<number>();
  return v.slice(0, MAX_TARGETS).flatMap((t) => {
    const bbox = isObject(t) && parseBBox(t.bbox);
    const target = isObject(t) && targetSchema.safeParse({ ...t, text: typeof t.text === "string" ? t.text.slice(0, 160) : "" });
    if (!bbox || !target || !target.success || seen.has(target.data.n)) return [];
    seen.add(target.data.n);
    return [{ ...target.data, bbox }];
  });
}

/** null for anything that isn't exactly one of our messages with this frame's token. */
export function parseFrameMessage(data: unknown, token: string): FrameMessage | null {
  if (!isObject(data) || data.token !== token) return null;
  switch (data.type) {
    case "select": {
      if (data.selection === null) return { type: "select", selection: null };
      const selection = parseSelection(data.selection);
      return selection && { type: "select", selection };
    }
    case "band": {
      if (data.bbox === null) return { type: "band", bbox: null };
      const bbox = parseBBox(data.bbox);
      return bbox && { type: "band", bbox };
    }
    case "tap": {
      const selection = data.selection === null ? null : parseSelection(data.selection);
      if (data.selection !== null && !selection) return null;
      const n = Number.isInteger(data.n) && Number(data.n) >= 1 && Number(data.n) <= MAX_TARGETS ? Number(data.n) : null;
      return { type: "tap", tap: { selection, n } };
    }
    case "targets":
      return Array.isArray(data.targets) ? { type: "targets", id: typeof data.id === "string" ? data.id.slice(0, 40) : null, targets: parseTargets(data.targets) } : null;
    case "print":
      return isPrint(data.print) ? { type: "print", print: data.print } : null;
    case "play": {
      const play = playSchema.safeParse(data);
      return play.success ? { type: "play", play: play.data } : null;
    }
    case "touch":
      return { type: "touch" };
    case "down":
      return { type: "down" };
    case "key":
      return typeof data.key === "string" && data.key.length > 0 && data.key.length <= 20 ? { type: "key", key: data.key, ...(data.repeat === true && { repeat: true }), ...(data.up === true && { up: true }) } : null;
    case "report": {
      if (!Array.isArray(data.issues) || typeof data.ms !== "number" || !Number.isFinite(data.ms)) return null;
      const issues: FrameIssue[] = data.issues
        .slice(0, 12)
        .filter((i): i is Record<string, unknown> => isObject(i) && typeof i.message === "string")
        .map((i) => ({ kind: i.kind === "layout" ? "layout" : "error", message: String(i.message).slice(0, 300) }));
      // ok follows from the issues, so the two can't disagree.
      return { type: "report", report: { ok: data.issues.length === 0, issues, ms: Math.round(data.ms) } };
    }
    case "snapshot":
      return typeof data.id === "string" && typeof data.html === "string" && data.html.length <= MAX_HTML && typeof data.text === "string"
        ? { type: "snapshot", id: data.id.slice(0, 40), snapshot: { html: data.html, text: data.text.slice(0, MAX_TEXT) } } : null;
    default:
      return null;
  }
}
