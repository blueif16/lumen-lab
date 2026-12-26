// The tour's lines. Where one names a key or the mouse, somebody with a finger gets the line for theirs (lib/client/touch.ts).
import { copy } from "../copy";

/** The same lines, whatever they say. */
type Lines<T> = T extends string ? string : T extends (...args: infer A) => string ? (...args: A) => string : { readonly [K in keyof T]: Lines<T[K]> };

const { touch, ...keys } = copy.tour;
export type TourWords = Lines<typeof keys>;

const forTouch: TourWords = {
  ...keys,
  listen: { ...keys.listen, ...touch.listen },
  ask: { ...keys.ask, ...touch.ask },
  board: { ...keys.board, ...touch.board },
  make: { ...keys.make, ...touch.make },
  return: { ...keys.return, ...touch.return },
  game: { ...keys.game, ...touch.game },
  map: { ...keys.map, ...touch.map },
  import: { ...keys.import, ...touch.import },
  quick: {
    ...keys.quick,
    pause: { ...keys.quick.pause, ...touch.quick.pause },
    box: { ...keys.quick.box, ...touch.quick.box },
    map: { ...keys.quick.map, ...touch.quick.map },
    on: { ...keys.quick.on, ...touch.quick.on },
  },
};

export const tourWords = (isTouch: boolean): TourWords => (isTouch ? forTouch : keys);
