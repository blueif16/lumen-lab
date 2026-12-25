// What a widget frame may say to the page. The frame also runs a lab's script, so every field is checked and rebuilt here,
// and anything else is dropped. The token is checked first: nothing in the frame but runtime.js knows it.
import { trySchema, type PartRect, type StateValue, type WidgetEvent } from "../board/types";

export type WidgetFrameMessage =
  | WidgetEvent
  /** A key the widget didn't use itself, for the page's own keys (V to talk). */
  | { type: "key"; key: string; code: string; up: boolean; repeat: boolean };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
/** One line of at most 300 characters, as boardEventSchema keeps a widget's error. */
const oneLine = (s: string) => {
  const line = s.replace(/\s+/g, " ").trim() || "Something went wrong.";
  return line.length > 300 ? `${line.slice(0, 299)}…` : line;
};

/** As the frame keeps them (public/widget-frame/pure.js): a state's, an action's, a mark's or a part's name. */
const NAME = /^[\w.-]{1,40}$/;
/** More than any widget has: a lab has at most 8 controls and 6 readouts, and its script adds a few. */
const MAX_NAMES = 40;

function names(v: unknown): string[] {
  return Array.isArray(v) ? [...new Set(v.filter((n): n is string => typeof n === "string" && NAME.test(n)))].slice(0, MAX_NAMES) : [];
}
function stateValue(v: unknown): StateValue | undefined {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v === "boolean") return v;
  if (typeof v === "string") return v.length > 200 ? `${v.slice(0, 199)}…` : v;
  return undefined;
}
function stateValues(v: unknown): Record<string, StateValue> | null {
  if (!isObject(v)) return null;
  const out: Record<string, StateValue> = {};
  for (const [k, raw] of Object.entries(v).slice(0, MAX_NAMES)) {
    const value = stateValue(raw);
    if (NAME.test(k) && value !== undefined) out[k] = value;
  }
  return out;
}
function partRects(v: unknown): Record<string, PartRect> | null {
  if (!isObject(v)) return null;
  const out: Record<string, PartRect> = {};
  for (const [k, r] of Object.entries(v).slice(0, MAX_NAMES)) {
    if (!NAME.test(k) || !isObject(r)) continue;
    const { x, y, w, h } = r;
    if ([x, y, w, h].every((n) => typeof n === "number" && Number.isFinite(n))) out[k] = { x: x as number, y: y as number, w: w as number, h: h as number };
  }
  return out;
}

/** null for anything that isn't exactly one of our messages with this frame's token. */
export function parseWidgetMessage(data: unknown, token: string): WidgetFrameMessage | null {
  if (!isObject(data) || data.token !== token) return null;
  switch (data.type) {
    case "ready":
      return isObject(data.offers)
        ? { type: "ready", offers: { state: names(data.offers.state), actions: names(data.offers.actions), marks: names(data.offers.marks) } }
        : { type: "ready" };
    case "state": {
      const values = stateValues(data.values);
      return values ? { type: "state", values } : null;
    }
    case "mark":
      return typeof data.mark === "string" && NAME.test(data.mark) && typeof data.note === "string"
        ? { type: "mark", mark: data.mark.slice(0, 30), note: oneLine(data.note) }
        : null;
    case "parts": {
      const parts = partRects(data.parts);
      return parts ? { type: "parts", parts } : null;
    }
    case "answer": {
      const answer = trySchema.safeParse(data.answer);
      return answer.success ? { type: "answer", answer: answer.data } : null;
    }
    case "touch":
      return { type: "touch" };
    case "failed":
      return typeof data.error === "string" ? { type: "failed", error: oneLine(data.error) } : null;
    case "key":
      return typeof data.key === "string" && data.key.length > 0 && data.key.length <= 20 && typeof data.code === "string" && data.code.length <= 30
        ? { type: "key", key: data.key, code: data.code, up: data.up === true, repeat: data.repeat === true }
        : null;
    default:
      return null;
  }
}
