// Reads the router's JSON while it streams and hands over each part the moment it closes.
// It tracks where in the document it is (a stack of open objects and arrays) instead of re-parsing the text.

export interface PlanStreamHandlers {
  onStatusLine: (line: string) => void;
  /** A finished action that isn't a list of slides. Not validated yet. */
  onAction: (raw: unknown) => void;
  /** One finished slide of a slides action. Not validated yet. */
  onSlide: (raw: unknown) => void;
  /** A part closed but isn't valid JSON. */
  onBroken: (message: string) => void;
}

interface Frame {
  kind: "object" | "array";
  start: number;
  /** Object: the key whose value comes next. Array: null. */
  key: string | null;
}

export class PlanStream {
  private buf = "";
  private pos = 0;
  private stack: Frame[] = [];
  private stringStart = -1;
  private escaped = false;
  /** In an object, the next string is a key until a colon has been seen. */
  private afterColon = false;
  /** The top-level object has closed. */
  complete = false;

  constructor(private on: PlanStreamHandlers) {}

  push(chunk: string) {
    this.buf += chunk;
    for (; this.pos < this.buf.length && !this.complete; this.pos++) this.step(this.buf[this.pos]);
  }

  private step(ch: string) {
    if (this.stringStart >= 0) {
      if (this.escaped) this.escaped = false;
      else if (ch === "\\") this.escaped = true;
      else if (ch === '"') this.endString();
      return;
    }
    const top = this.stack.at(-1);
    if (!top) {
      // Anything before the first brace is a code fence or a lead-in.
      if (ch === "{") this.open("object");
      return;
    }
    if (ch === '"') this.stringStart = this.pos;
    else if (ch === "{") this.open("object");
    else if (ch === "[") this.open("array");
    else if (ch === ":") this.afterColon = true;
    else if (ch === ",") this.afterColon = false;
    else if (ch === "}" || ch === "]") this.close();
  }

  private open(kind: Frame["kind"]) {
    this.stack.push({ kind, start: this.pos, key: null });
    this.afterColon = false;
  }

  private endString() {
    const raw = this.buf.slice(this.stringStart, this.pos + 1);
    this.stringStart = -1;
    const top = this.stack.at(-1)!;
    if (top.kind === "array") return;
    const isKey = !this.afterColon;
    if (!isKey && !(this.stack.length === 1 && top.key === "statusLine")) return;
    const value = this.parse(raw);
    if (typeof value !== "string") return;
    if (isKey) top.key = value;
    else this.on.onStatusLine(value);
  }

  private close() {
    const frame = this.stack.pop()!;
    this.afterColon = true; // whatever just closed was a value
    if (!this.stack.length) {
      this.complete = true;
      return;
    }
    if (frame.kind !== "object") return;
    // Inside actions[i]: depth 2 (root, actions). Inside actions[i].slides[j]: depth 4.
    if (this.stack[0].key !== "actions") return;
    const isAction = this.stack.length === 2;
    const isSlide = this.stack.length === 4 && this.stack[2].key === "slides";
    if (!isAction && !isSlide) return;
    const value = this.parse(this.buf.slice(frame.start, this.pos + 1));
    if (value === undefined) return;
    if (isSlide) this.on.onSlide(value);
    else if (!Array.isArray((value as { slides?: unknown }).slides)) this.on.onAction(value);
  }

  private parse(raw: string): unknown {
    try {
      return JSON.parse(raw);
    } catch (e) {
      this.on.onBroken(`invalid JSON (${(e as Error).message})`);
      return undefined;
    }
  }
}
