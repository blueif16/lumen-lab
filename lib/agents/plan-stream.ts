// The router's plan, part by part while it streams.
import { JsonStream } from "./json-stream";

export interface PlanStreamHandlers {
  onStatusLine: (line: string) => void;
  /** A finished action that isn't a list of slides. Not validated yet. */
  onAction: (raw: unknown) => void;
  /** One finished slide of a slides action. Not validated yet. */
  onSlide: (raw: unknown) => void;
  /** A part closed but isn't valid JSON. */
  onBroken: (message: string) => void;
}

export class PlanStream extends JsonStream {
  constructor(on: PlanStreamHandlers) {
    super({
      statusLine: (line) => { if (typeof line === "string") on.onStatusLine(line); },
      "actions.slides": on.onSlide,
      actions: (action) => { if (!Array.isArray((action as { slides?: unknown }).slides)) on.onAction(action); },
    }, on.onBroken);
  }
}
