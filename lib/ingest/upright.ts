// A page as somebody holds it who reads it. A PDF gives places on the sheet, and what is on a sheet can be turned: a wide
// table on its side, slides printed on upright paper, a landscape page that is stored upright. Everything after this
// (./lines.ts, ./drawings.ts) goes by "left to right" and "from the top down", so the page is turned first, by the way most
// of its characters run.
//
// Arabic, Hebrew and other scripts run from right to left. Such a page is mirrored, so that its lines, columns and tables
// begin on the left like all others, and the pieces of each line are put in the order they're read: programs draw them in
// any order, letter by letter or from the left. Numbers and Latin words in such a line still run from left to right.
import type { Matrix } from "./drawings";
import type { Piece } from "./lines";

interface Drawn { str: string; transform: number[] }
export interface Upright { matrix: Matrix; width: number; height: number }

/** Which way the text of an item runs: 0 to the right, 1 up, 2 to the left, 3 down. null: slanted. */
function turnOf([a, b, c, d]: number[]): 0 | 1 | 2 | 3 | null {
  const size = Math.hypot(a, b) || Math.hypot(c, d);
  if (Math.abs(b) < 0.1 * size) return a >= 0 ? 0 : 2;
  if (Math.abs(a) < 0.1 * size) return b > 0 ? 1 : 3;
  return null;
}

/** How to turn a page so that most of its text runs to the right, with its corner at 0, 0. `view`: the sheet, as PDF.js gives it. */
export function uprightOf(items: Drawn[], [x0, y0, x1, y1]: number[]): Upright {
  const chars = [0, 0, 0, 0];
  for (const it of items) { const t = turnOf(it.transform); if (t !== null) chars[t] += it.str.trim().length; }
  const most = Math.max(...chars);
  const [w, h] = [x1 - x0, y1 - y0];
  switch (chars[0] === most ? 0 : chars.indexOf(most)) {
    case 1: return { matrix: [0, -1, 1, 0, -y0, x1], width: h, height: w };
    case 2: return { matrix: [-1, 0, 0, -1, x1, y1], width: w, height: h };
    case 3: return { matrix: [0, 1, -1, 0, y1, -x0], width: h, height: w };
    default: return { matrix: [1, 0, 0, 1, -x0, -y0], width: w, height: h };
  }
}

const RIGHT_TO_LEFT = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}]/gu;
const LEFT_TO_RIGHT = /[\p{L}\p{Nd}]/u;
const count = (s: string) => s.match(RIGHT_TO_LEFT)?.length ?? 0;

/** Whether the page is read from right to left: most of its letters are. */
export function fromTheRight(items: { str: string }[]): boolean {
  let right = 0, all = 0;
  for (const { str } of items) { right += count(str); all += str.match(/\p{L}/gu)?.length ?? 0; }
  return right > 0.5 * all;
}

/** Arabic letters are often stored by the shape they have at their place in the word. Read as text, they are the same letter. */
const plainLetters = (s: string) => s.replace(/[\ufb1d-\ufdff\ufe70-\ufefc]+/g, (c) => c.normalize("NFKC"));

/** The pieces of a page that is read from the right, mirrored, and those of each line in the order they are read. */
export function mirrored(pieces: Piece[], width: number): Piece[] {
  const out: Piece[] = [];
  for (let i = 0; i < pieces.length;) {
    let j = i + 1;
    while (j < pieces.length && Math.abs(pieces[j].y - pieces[i].y) <= 0.12 * pieces[i].size) j++;
    const line = pieces.slice(i, j).map((p) => ({ ...p, str: plainLetters(p.str), x: width - p.x - p.width })).sort((a, b) => a.x - b.x);
    i = j;
    const isLatin = (p: Piece) => !count(p.str) && LEFT_TO_RIGHT.test(p.str);
    for (let k = 0; k < line.length; k++) {
      if (!isLatin(line[k])) { out.push(line[k]); continue; }
      // Up to the last of them before the next word of the page's own script, with the spaces and signs between.
      let last = k;
      for (let m = k + 1; m < line.length && !count(line[m].str); m++) if (isLatin(line[m])) last = m;
      const run = line.slice(k, last + 1).reverse();
      let str = "";
      run.forEach((p, n) => { const before = run[n - 1]; str += (before && before.x - (p.x + p.width) > 0.2 * p.size && !/\s$/.test(str) && !/^\s/.test(p.str) ? " " : "") + p.str; });
      out.push({ ...line[k], str, x: line[k].x, width: line[last].x + line[last].width - line[k].x });
      k = last;
    }
  }
  return out;
}

/** The same mirror for shapes and pictures. */
export const mirror = (width: number): Matrix => [-1, 0, 0, 1, width, 0];
