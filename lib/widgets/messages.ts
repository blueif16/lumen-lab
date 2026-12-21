// What a widget frame may say to the page. The frame also runs a lab's script, so every field is checked and rebuilt here,
// and anything else is dropped. The token is checked first: nothing in the frame but runtime.js knows it.
import type { WidgetEvent } from "../board/types";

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

/** null for anything that isn't exactly one of our messages with this frame's token. */
export function parseWidgetMessage(data: unknown, token: string): WidgetFrameMessage | null {
  if (!isObject(data) || data.token !== token) return null;
  switch (data.type) {
    case "ready":
      return { type: "ready" };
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
