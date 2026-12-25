// A browser that prints a page draws its text first, and after it everything a style sheet has moved from its place, even by
// nothing: on many web pages all raised and lowered letters (x² comes as "x", and "2" at the end), whole formulas where
// KaTeX sets them, and links or bold words now and then. In the file they stand behind the page's text, and in the text there
// is a gap for each. This puts them back into it, before lines are worked out (lines.ts). What is drawn in the order it is
// read stays as it is. What finds no gap stays where it was drawn, and lines.ts counts it as a part that came apart.

import type { Box } from "./drawings";
import type { Piece } from "./lines";

/** A page with more pieces than this is a map or a chart, and looking for places would take seconds. */
const MOST = 3_000;

const end = (p: Piece) => p.x + p.width;
const hasText = (p: Piece) => !!p.str.trim();
const small = (p: Piece, h: Piece) => p.size <= 0.88 * h.size;
const level = (p: Piece, h: Piece) => Math.abs(p.y - h.y) <= 0.12 * h.size;
/** Within the height of a line: a raised or lowered part of it stands there. */
const near = (p: Piece, h: Piece) => Math.abs(p.y - h.y) <= 0.8 * h.size;
/** What is lowered hangs no deeper than this. The next cell of a table row, set halfway between two lines, does. */
export const DEEPEST = 0.4;
const tooDeep = (p: Piece, h: Piece) => h.y - p.y > DEEPEST * h.size;
/** `p` begins where `h` ends, give or take so much of the text's size. */
const follows = (p: Piece, h: Piece, by: number) => near(p, h) && Math.abs(p.x - end(h)) <= by * h.size;
/** A limit over or under a large sign, or under lim. */
const isLimit = (p: Piece, h: Piece) => small(p, h) && /^\s*([∑∏∐∫∮⋃⋂]|lim|max|min|sup|inf)\s*$/.test(h.str)
  && Math.abs(p.x + end(p) - h.x - end(h)) < 2 * h.size && Math.abs(p.y - h.y) <= 2 * h.size;

/** `bars` are the short level lines of the page: between two pieces, that is a fraction. */
export function lateInPlace(pieces: Piece[], bars: Box[]): Piece[] {
  if (pieces.length > MOST) return pieces;
  const out: Piece[] = [];
  const find = (test: (h: Piece, i: number) => boolean) => out.findLastIndex((h, i) => hasText(h) && test(h, i));
  /** Whether other text stands between `from` and `to` at the height of `h`. */
  const taken = (from: number, to: number, h: Piece) => out.some((n) => n !== h && hasText(n) && level(n, h) && n.x < to && end(n) > from);
  /** The bar of the fraction a piece is a part of. A line right under its letters only underlines it. */
  const barOf = (p: Piece) => bars.find((b) => b.x < p.x + 0.3 * p.size && b.end > end(p) - 0.3 * p.size && b.y > p.y - 0.8 * p.size && b.y < p.y + 1.4 * p.size && !(b.y < p.y && b.y > p.y - 0.15 * p.size));
  /** The place behind the text at `i` and all that hangs on it or makes a fraction beside it, and the next text after that. */
  const behind = (i: number) => {
    let [at, next] = [i + 1, i + 1];
    for (; next < out.length; next++) {
      if (!hasText(out[next])) continue;
      if (level(out[next], out[i]) || !(small(out[next], out[i]) || barOf(out[next]))) break;
      at = next + 1;
    }
    return { at, next: out[next] as Piece | undefined };
  };
  /** The place from `x` to `to` in the line of a text `on` says yes to: between two pieces of it that were drawn one after the other, or before its first one. */
  const gap = (x: number, to: number, on: (h: Piece) => boolean) => {
    const i = find((h, k) => {
      if (!on(h) || x < end(h) - 0.1 * h.size) return false;
      const { next } = behind(k);
      return !!next && level(next, h) && next.x >= to - 0.1 * h.size;
    });
    return i >= 0 ? behind(i).at : find((h) => on(h) && h.x - to > -0.1 * h.size && h.x - to < 0.5 * h.size && !taken(x, h.x - 0.1 * h.size, h));
  };
  /** Before the letter it belongs to, where a line begins with it: the number of a footnote or an isotope. */
  const ahead = (p: Piece) => find((h) => small(p, h) && !level(p, h) && near(p, h) && !tooDeep(p, h) && h.x - end(p) > -0.1 * h.size && h.x - end(p) < 0.35 * h.size
    && !out.some((n) => hasText(n) && near(n, h) && n.x < p.x && end(n) > p.x - 0.5 * h.size && Math.abs(end(n) - end(p)) > 0.1 * h.size));

  /** The last piece with text in it, whether it went back, the plain text it hangs on then, and the blanks since. */
  let last: Piece | null = null, went = false, host: Piece | null = null, blanks: Piece[] = [];
  /** Where a piece goes, or -1 when it stays where it was drawn. */
  const placeOf = (p: Piece): number => {
    if (!last || (!went && follows(p, last, 0.5))) return -1;
    const on = p.tall ? -1 : find((h) => isLimit(p, h) || (!h.tall && small(p, h) && !level(p, h) && !tooDeep(p, h) && follows(p, h, 0.35) && !taken(p.x + 0.1 * h.size, end(p) - 0.35 * h.size, h)));
    if (on >= 0) {
      if (!host || !small(out[on], host)) host = out[on];
      return behind(on).at;
    }
    // The part before it went back, and this goes on there: x_1 and then its power, or k_B and then T in one power.
    if (host && small(p, host) && near(p, host)) {
      const space = p.x - end(last);
      const free = () => !out.some((n) => n !== last && hasText(n) && Math.abs(n.y - last!.y) <= last!.size && n.x < p.x && end(n) > end(last!));
      if (Math.abs(space) <= 0.35 * host.size || (level(p, last) && space > 0 && space < p.size && free())) return out.indexOf(last) + 1;
    }
    host = null;
    const line = gap(p.x, end(p), (h) => level(p, h) && p.size >= 0.75 * h.size && p.size <= 1.35 * h.size);
    if (line >= 0) return line;
    const first = ahead(p);
    if (first >= 0) return first;
    // The bar of a fraction goes through the middle of the letters it stands beside.
    const bar = barOf(p);
    return bar ? gap(bar.x, bar.end, (h) => Math.abs(bar.y - h.y - 0.25 * h.size) <= 0.12 * h.size && p.size <= 1.12 * h.size) : -1;
  };

  for (const p of pieces) {
    if (!hasText(p)) { blanks.push(p); continue; }
    const at = placeOf(p);
    went = at >= 0 && at < out.length;
    if (went) {
      out.splice(at, 0, p);
      // The gap was for this piece, and isn't a space.
      if (!hasText(out[at + 1])) out.splice(at + 1, 1);
      // The limit under a large sign can be drawn before it.
      while (isLimit(out.at(-1)!, p)) out.splice(at + 1, 0, out.pop()!);
    } else {
      out.push(...blanks, p);
      host = null;
    }
    blanks = [];
    last = p;
  }
  return [...out, ...blanks];
}
