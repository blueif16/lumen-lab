// What the slide frame may say to the page. Messages come from a document that also runs untrusted scripts, so every field
// is checked and rebuilt here, and nothing else is passed on.
import type { BBox, FrameIssue, FrameReport, FrameSelection, FrameSnapshot } from "../types";

export type FrameMessage =
  | { type: "select"; selection: FrameSelection | null }
  /** The box while it is being dragged; null when the drag ends. */
  | { type: "band"; bbox: BBox | null }
  | { type: "key"; key: string }
  | { type: "report"; report: FrameReport }
  | { type: "snapshot"; id: string; snapshot: FrameSnapshot };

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
    case "key":
      return typeof data.key === "string" && data.key.length > 0 && data.key.length <= 20 ? { type: "key", key: data.key } : null;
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
