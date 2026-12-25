import type { CallOptions } from "../fireworks";

/** What every agent of one event shares. `call.system` is one snapshot, so all of them hit the same cached prompt. */
export interface AgentContext {
  call: Pick<CallOptions, "system" | "affinityKey" | "packVersion" | "eventId" | "picture" | "signal"> & {
    /** The places in the student's own document that the writer had at hand (lib/passages/part.ts). A check counts them like slide records. */
    document?: string | null | Promise<string | null>;
  };
  /** Runs a model call when one of the event's places is free. */
  gate: <T>(run: () => Promise<T>) => Promise<T>;
}

/**
 * Runs what it's given one after the other, in the order it was given: what a model's stream saves, item by item, from
 * callbacks that can't wait themselves. `done` settles when all of it has run, and rejects with the first error; nothing
 * given after an error runs.
 */
export function inOrder() {
  let last: Promise<void> = Promise.resolve();
  return {
    add(work: () => unknown) {
      last = last.then(async () => void (await work()));
    },
    done: () => last,
  };
}

/** What `work` comes to, or null when it isn't there after `ms`. The work itself goes on. */
export const inTime = <T>(work: Promise<T>, ms: number): Promise<T | null> => {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([work, new Promise<null>((done) => { timer = setTimeout(done, ms, null); })]).finally(() => clearTimeout(timer));
};

/** At most `limit` run at once; the rest wait in order. `peak` is the most that ever ran together. */
export function makeGate(limit: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  const gate = Object.assign(
    async <T>(run: () => Promise<T>): Promise<T> => {
      if (running >= limit) await new Promise<void>((go) => waiting.push(go));
      else running++;
      gate.peak = Math.max(gate.peak, running);
      try {
        return await run();
      } finally {
        const next = waiting.shift();
        if (next) next(); // hands its place over
        else running--;
      }
    },
    { peak: 0 },
  );
  return gate;
}
