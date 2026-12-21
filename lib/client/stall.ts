// A sound that says it is playing but whose clock has stopped: it has its data, isn't paused, and doesn't move. It happens
// when the machine's sound output freezes (seen under WSL, where every open stream froze for minutes, 2026-12-20). The
// voice then goes on in words only, at reading pace, as it does for a voice that never comes.
//
// Kept apart from any one voice so that the board's voice and Play's can both use it.

/** A clock that hasn't moved for this long, while it should be playing, has stopped. */
export const STALL_MS = 3000;

export interface StallWatch {
  /**
   * The clock of a sound that should be playing (its currentTime), and the time now in ms. True once the clock hasn't moved
   * for STALL_MS. A new sound starts a new watch.
   */
  stalled(clock: number, now: number): boolean;
}

export function watchStall(stallMs = STALL_MS): StallWatch {
  let last = Number.NaN;
  let since = 0;
  return {
    stalled(clock, now) {
      if (clock !== last) {
        last = clock;
        since = now;
        return false;
      }
      return now - since >= stallMs;
    },
  };
}
