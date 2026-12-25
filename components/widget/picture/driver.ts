// A picture's side of the widget protocol (docs/design/widgets.md, "The outside, for every widget"). Every other widget talks to
// the page through public/widget-frame/runtime.js, inside its frame; a picture has no frame, so this does the same for it:
// its state, its marks, where its parts are, and his set and call. How marks fire, notes are filled in and messages are spaced
// is the frames' own code (pure.js), so a mark on a picture behaves as on any other widget.
import "@/public/widget-frame/pure.js";
import type { Mark, PartRect, StateValue, WidgetEvent } from "@/lib/board/types";
import type { FrameCommand, WidgetHub } from "@/lib/widgets/live";

type Values = Record<string, StateValue>;
interface Pure {
  markWatch(marks: Mark[], quietMs: number): { prime(v: Values): void; see(v: Values, now: number): string[]; fire(id: string, now: number): boolean };
  fillNote(note: string, values: Values): string;
  throttle(send: () => void, ms: number, clock: { now(): number; later(f: () => void, ms: number): void }): { poke(): void; flush(): void };
}
const pure = () => (globalThis as unknown as { widgetPure: Pure }).widgetPure;

const STATE_MS = 100;
const MARK_QUIET_MS = 10_000;

export interface Driver {
  /** The board's hub, when there is one. Returns how to let go of it. */
  attach(hub: WidgetHub | null, id: string): () => void;
  ready(offers: { state: string[]; actions: string[]; marks: string[] }): void;
  state(changes: Values): void;
  /** One of its own marks, or the spec's with the same id. `more` fills in what the state doesn't hold. */
  mark(id: string, more?: Values): void;
  parts(rects: Record<string, PartRect>): void;
}

export function createDriver(o: {
  /** The spec's marks come first: one with the same id as its own is used instead. */
  marks: Mark[]; own: Mark[];
  tell: (e: WidgetEvent) => void;
  command: (c: FrameCommand) => void;
}): Driver {
  const marks = [...o.marks, ...o.own.filter((m) => !o.marks.some((x) => x.id === m.id))];
  const watch = pure().markWatch(marks, MARK_QUIET_MS);
  const clock = { now: () => performance.now(), later: (f: () => void, ms: number) => void setTimeout(f, ms) };
  const values: Values = {};
  let parts: Record<string, PartRect> = {};
  let hub: WidgetHub | null = null;
  let id = "";
  let offers: { state: string[]; actions: string[]; marks: string[] } | null = null;
  const say = (e: WidgetEvent) => { hub?.event(id, e); o.tell(e); };
  const stateOut = pure().throttle(() => say({ type: "state", values: { ...values } }), STATE_MS, clock);
  const partsOut = pure().throttle(() => say({ type: "parts", parts }), STATE_MS, clock);
  const fire = (name: string, more: Values = {}) => {
    const m = marks.find((x) => x.id === name);
    if (!m) return;
    stateOut.flush();
    say({ type: "mark", mark: name, note: pure().fillNote(m.note, { ...values, ...more }) });
  };

  return {
    attach(to, as) {
      hub = to;
      id = as;
      const off = to?.attach(as, { send: o.command });
      // A hub that comes after it was ready is told what the first one was.
      if (to && offers) {
        to.event(as, { type: "ready", offers });
        to.event(as, { type: "state", values: { ...values } });
        to.event(as, { type: "parts", parts });
      }
      return () => { off?.(); if (hub === to) hub = null; };
    },
    ready(what) {
      if (offers) return;
      offers = what;
      watch.prime(values);
      say({ type: "ready", offers: what });
      say({ type: "state", values: { ...values } });
      say({ type: "parts", parts });
    },
    state(changes) {
      let changed = false;
      for (const [k, v] of Object.entries(changes)) if (values[k] !== v) { values[k] = v; changed = true; }
      if (!changed || !offers) return;
      stateOut.poke();
      for (const name of watch.see(values, clock.now())) fire(name);
    },
    mark(name, more) {
      if (offers && watch.fire(name, clock.now())) fire(name, more);
    },
    parts(rects) {
      if (JSON.stringify(rects) === JSON.stringify(parts)) return;
      parts = rects;
      if (offers) partsOut.poke();
    },
  };
}
