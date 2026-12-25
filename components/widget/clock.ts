// How long a widget may take before it says it's ready (WidgetFrame). A slow one isn't a broken one: many frames that load at once,
// or a small phone, take their time, and what comes up late has to be shown and not called failed. So first it's late, which only
// the page says, and what comes after that still counts. A script that never answers has failed in the end: he hears of that and
// it is made again.

/** Ready within `usual`, or it's late; ready within `most`, or it has failed. In ms, and only of time in which it could have answered. */
export interface Patience { usual: number; most: number }
export const PATIENCE: Patience = { usual: 4000, most: 20_000 };
/** A 3D lab reads its models and compiles its shaders first; its time starts once the page has handed it its assets. */
export const PATIENCE_3D: Patience = { usual: 10_000, most: 40_000 };

/** Told of each `ms` that counted, says once when it's late and once when it has failed. */
export function readyClock({ usual, most }: Patience): (ms: number) => "late" | "failed" | null {
  let spent = 0;
  return (ms) => {
    const before = spent;
    spent += ms;
    return before < most && spent >= most ? "failed" : before < usual && spent >= usual ? "late" : null;
  };
}
