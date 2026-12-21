// The size of the type of a thing on the board (docs/design/widgets.md, "Decided": every thing has a text size). The same four
// steps for every kind of text and for the type inside widgets: each step multiplies the kind's own size by the same factor.
// Pure, so the board, the frame's runtime (which is told the factor) and the tests share it.
import { TEXT_SIZES, type TextSize } from "./types";

/** How much bigger than the kind's own size each step is. `m` is the kind's own. */
export const TYPE_SCALE: Record<TextSize, number> = { s: 0.8, m: 1, l: 1.25, xl: 1.5 };

/** The size a thing shows at: left out, the kind's own. */
export const sizeOf = (size: TextSize | undefined): TextSize => size ?? "m";

/** One step bigger (+1) or smaller (-1), or null at the end of the steps. */
export function stepSize(size: TextSize | undefined, by: 1 | -1): TextSize | null {
  const at = TEXT_SIZES.indexOf(sizeOf(size)) + by;
  return at >= 0 && at < TEXT_SIZES.length ? TEXT_SIZES[at] : null;
}
