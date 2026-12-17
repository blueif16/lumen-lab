import type { CallOptions } from "../fireworks";

/** What every agent of one event shares. `call.system` is one snapshot, so all of them hit the same cached prompt. */
export interface AgentContext {
  call: Pick<CallOptions, "system" | "affinityKey" | "packVersion" | "eventId" | "picture" | "signal">;
  /** Runs a model call when one of the event's places is free. */
  gate: <T>(run: () => Promise<T>) => Promise<T>;
}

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
