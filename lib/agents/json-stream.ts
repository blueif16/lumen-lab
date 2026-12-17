// Reads a model's JSON while it streams and hands over each part the moment it closes.
// It tracks where in the document it is (a stack of open objects and arrays) instead of re-parsing the text.

interface Frame {
  kind: "object" | "array";
  start: number;
  /** Object: the key whose value comes next. Array: null. */
  key: string | null;
}

/**
 * What to hand over, by the keys that lead to it. Places in a list are left out, so "actions.slides" is every slide of
 * every action. The value is an object or a string and is not validated yet.
 */
export type Wanted = Record<string, (value: unknown) => void>;

export class JsonStream {
  private buf = "";
  private pos = 0;
  private stack: Frame[] = [];
  private stringStart = -1;
  private escaped = false;
  /** In an object, the next string is a key until a colon has been seen. */
  private afterColon = false;
  /** The top-level object has closed. */
  complete = false;

  /** `onBroken`: a part that was wanted has closed but isn't valid JSON. */
  constructor(private wanted: Wanted, private onBroken: (message: string) => void) {}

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
    if (!this.stack.length) {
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
    if (this.afterColon) return this.handOver(raw);
    const key = this.parse(raw);
    if (typeof key === "string") top.key = key;
  }

  private close() {
    const frame = this.stack.pop()!;
    this.afterColon = true; // whatever just closed was a value
    if (!this.stack.length) this.complete = true;
    else if (frame.kind === "object") this.handOver(this.buf.slice(frame.start, this.pos + 1));
  }

  private handOver(raw: string) {
    const path = this.stack.flatMap((f) => f.key ?? []).join(".");
    if (!Object.hasOwn(this.wanted, path)) return;
    const value = this.parse(raw);
    if (value !== undefined) this.wanted[path](value);
  }

  private parse(raw: string): unknown {
    try {
      return JSON.parse(raw);
    } catch (e) {
      this.onBroken(`invalid JSON (${(e as Error).message})`);
      return undefined;
    }
  }
}
