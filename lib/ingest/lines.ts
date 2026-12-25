// The pieces of text a PDF page draws → its lines, in reading order. A PDF only says where each piece stands, so everything
// here is worked out from positions and sizes, never from what the words say:
//   scripts     a smaller piece a little above or below the text it stands beside is raised or lowered: x^2, θ_j, 1^{st}.
//               That text can be raised or lowered itself, so each has its own scripts: e^{−t/t_1}
//   fractions   two pieces, one above the other and centred, with a bar drawn between them: (∂)/(∂θ_j)
//   apart       a part of a formula that found no place on its line, and still stands in its height, is counted, so that
//               its page is looked at as a picture or named to the student
//   rows        pieces on one line with a gap between them that no space in a sentence has. Two or more rows whose cells
//               stand under each other are a table, kept in one piece: "Plan | Customers | Price"
//   columns     prose drawn straight across two columns looks like a table with long cells: left column first, then right
//   order       a line drawn after the text it stands above goes back to where it stands (browsers draw headings late)
// What stays out of reach is what isn't text: formulas and charts that are drawings (lib/ingest/pdf.ts says which pages).

import type { Box, Grid, Root } from "./drawings";
import { DEEPEST, lateInPlace } from "./late";
import { signsLevel, wholeBrackets, withAccents, withRoots } from "./signs";

export interface Piece {
  str: string;
  x: number;
  /** Its baseline, from the page's bottom. */
  y: number;
  width: number;
  size: number;
  bold: boolean;
  eol: boolean;
  /** Drawn in a font made for formulas. */
  math?: boolean;
  /** From a font of tall brackets and large operators, whose glyphs hang from their own height and not from the line's. */
  tall?: boolean;
}

export interface Line {
  text: string;
  page: number;
  /** Left and right edge, and the baseline, in PDF units from the page's bottom left. */
  x: number;
  end?: number;
  y: number;
  /** The baseline of a table's last row; missing: y. */
  bottom?: number;
  /** The size most of its characters have, and whether most are bold. */
  size: number;
  bold: boolean;
  pageHeight: number;
  /** A whole table, one row on each line of `text`. */
  table?: boolean;
  /** A line with gaps like a table's, standing alone: how it would read as a row, for a table that goes on over a page. */
  row?: string;
  /** Stands for a drawing: "[drawing]", with the words in it. */
  drawing?: boolean;
  /** It holds signs or letters of a formula. */
  formula?: boolean;
}

/**
 * What a page's text says about its formulas: how many parts stand over each other and were put on one line, how many
 * scraps are left over that belong to a formula and couldn't be, such as the rows of a matrix, and how many parts are
 * known to have come apart, because they stand in another line's height and not on that line. One of those is enough to
 * make a formula wrong.
 */
export interface Formulas { stacked: number; scraps: number; apart: number }

/* ---------- pieces on one baseline ---------- */

interface Run { text: string; x: number; end: number; y: number; size: number; bold: number; chars: number; math: boolean; tall: boolean; spaced: boolean }

/** Glyphs without a meaning of their own. */
const PRIVATE = /[\ue000-\uf8ff]/g;
/** Thai fonts keep a second and third shape of the signs above and below a letter there, for tall letters, and many PDFs give those. */
const THAI = "ฐ\u0e34\u0e35\u0e36\u0e37\u0e48\u0e49\u0e4a\u0e4b\u0e4c\u0e48\u0e49\u0e4a\u0e4b\u0e4cญ\u0e31\u0e4d\u0e47\u0e48\u0e49\u0e4a\u0e4b\u0e4c\u0e38\u0e39\u0e3a";
const meant = (s: string) => (/[\ue000-\uf8ff]/.test(s) ? s.replace(/[\uf700-\uf71a]/g, (c) => THAI[c.charCodeAt(0) - 0xf700]).replace(PRIVATE, "") : s)
  // The two halves that "am" is drawn as.
  .replace(/\u0e4d([\u0e48-\u0e4b]?)\u0e32/g, "$1\u0e33");
/** What some fonts leave in place of a character they can't name. */
const CONTROL = /[\u0000-\u001f\u007f-\u009f\ufffd]+/g;
const count = (s: string) => s.replace(/\s/g, "").length;

function toRuns(pieces: Piece[]): Run[] {
  const runs: Run[] = [];
  let spaced = false;
  for (const p of pieces) {
    if (!p.str.trim()) { spaced ||= p.str.length > 0; continue; }
    const text = meant(p.str).replace(CONTROL, " ");
    if (!text.trim() && !p.tall) continue;
    const chars = count(text);
    const last = runs.at(-1);
    const gap = last ? p.x - last.end : 0;
    if (last && !last.tall && !p.tall && Math.abs(p.y - last.y) <= 0.12 * p.size && Math.abs(p.size - last.size) <= 0.08 * last.size && gap > -0.6 * p.size && gap < CELL_GAP * p.size) {
      const space = (spaced || gap > 0.2 * p.size) && !/\s$/.test(last.text) && !/^\s/.test(text);
      last.text += (space ? " " : "") + text;
      last.end = Math.max(last.end, p.x + p.width);
      last.chars += chars;
      last.math ||= !!p.math;
      if (p.bold) last.bold += chars;
    } else {
      runs.push({ text, x: p.x, end: p.x + p.width, y: p.y, size: p.size, bold: p.bold ? chars : 0, chars, math: !!p.math, tall: !!p.tall, spaced: spaced || (!!last && gap > 0.2 * p.size) });
    }
    spaced = false;
  }
  return runs;
}

/* ---------- runs on one line, with their scripts and fractions ---------- */

/** Large signs that have their limits over and under them, and words that have one under them. */
const OPERATOR = /[∑∏∐∫∮⋃⋂]\s*$/;
const WORD_OPERATOR = /(?:^|[^\p{L}])(lim|max|min|sup|inf)\s*$/u;
/** A gap wider than this many times the text's size stands between two cells, not between two words. */
const CELL_GAP = 1.2;
const SMALLER = 0.88;

/**
 * Text at one height: a line, or a part of it that is raised or lowered. What is small hangs on the text it stands beside,
 * and that can hang on something itself: in e^{−t/t_1} the 1 is an index of the t in the power, not a second power of e.
 */
interface Level {
  /** Its text up to what hangs on its last character. */
  plain: string;
  /** From where to where it goes, with all that hangs on it. */
  x: number; end: number;
  y: number; size: number;
  /** What hangs on its last character: at most one raised and one lowered part. */
  hung: Script[];
  /** It ends in a fraction. */
  over?: boolean;
}
interface Script extends Level { sign: "^" | "_"; /** There is a space before it. */ loose?: boolean }

interface Cell { text: string; x: number; end: number }
interface Open extends Level { text: string; sizes: Map<number, number>; bold: number; chars: number; cells: Cell[]; math: boolean; /** It ends in a tall bracket or a large operator, and whether it has one at all. */ big: boolean; tall: boolean }

const wrapped = (s: string) => ([...s.trim()].length === 1 ? s.trim() : `{${s.trim()}}`);
const inBrackets = (s: string) => (/^√?[\p{L}\p{N}.,]+$|^√\([^()]*\)$/u.test(s.trim()) ? s.trim() : `(${s.trim()})`);
/** Below a bar, 2T needs its brackets: n/2T could be half of n, times T. */
const asFraction = (top: string, below: string) => `${inBrackets(top)}/${/^\d[\p{N}.,]*\p{L}/u.test(below.trim()) ? `(${below.trim()})` : inBrackets(below)}`;
/** Raised by their own shape or by being set higher, they are written the same. */
const PRIMES = /^[′″‴]+$/;

/** Words in much smaller type are the caption of a large number, and only a mark such as * is set as small. */
const isScript = (r: Run, size: number) => !r.tall && r.size <= SMALLER * size && (r.size >= 0.4 * size || r.chars <= 4);

/** The line itself, what hangs on its end, what hangs on that, and so on. */
const levels = (l: Level): Level[] => [l, ...(l.hung.length ? levels(l.hung.at(-1)!) : [])];
const written = ({ plain, hung }: Level): string =>
  plain + hung.map((s) => { const text = written(s); return s.sign === "^" && PRIMES.test(text) ? text : s.sign + wrapped(text); }).join("");

/** Goes on at a level's own height. */
function goOn(l: Level, text: string) {
  const [a, b] = l.hung;
  // A number raised after a space belongs to the letter that comes next: the isotope ^{14}C.
  if (a?.loose && /^\d+$/.test(a.plain) && /^\p{L}/u.test(text)) l.plain += " ";
  // Two parts over each other, alone in brackets: n over k.
  if (b && /\($/.test(l.plain) && /^\s*\)/.test(text)) l.plain += (a.sign === "^" ? [a, b] : [b, a]).map(written).join(" over ");
  else {
    l.plain = written(l);
    // Without a space log_2 8 would be log_28, and 1/2 x would be 1/2x.
    if (l.over ? /^[\p{L}\p{N}(]/u.test(text) : /\d$/.test((b ?? a)?.plain ?? "") && /^\d/.test(text)) l.plain += " ";
  }
  l.plain += text;
  l.hung = [];
  l.over = false;
}
/** A raised number and a slash: with a lowered one after it, that is a fraction such as ½. */
const RAISED_SHARE = /\s?\^(\d|\{\d+\})[⁄∕/]$/;
function hangOn(l: Level, part: Omit<Script, "hung">) {
  const share = part.sign === "_" && !l.hung.length && /^\d+$/.test(part.plain) ? RAISED_SHARE.exec(l.plain) : null;
  if (share) {
    l.plain = `${`${l.plain.slice(0, share.index)} `.trimStart()}${share[1].replace(/[{}]/g, "")}/${part.plain}`;
    l.over = true;
  } else l.hung.push({ ...part, hung: [] });
}

/** Type gets no smaller than about this share of the line's: a power of a power is set as small as the power. */
const SMALLEST = 0.62;

/**
 * Hangs a small run on a line: on the innermost text it can belong to, or it goes on with a raised or lowered part. False
 * when it has no place there. `far`: beside a large operator its limits stand further away than a power does. `size`: that
 * of the whole line.
 */
function hang(line: Level, r: Run, size = line.size, far = false): boolean {
  const path = levels(line);
  const wider = (k: number) => { for (const p of path.slice(0, k + 1)) p.end = Math.max(p.end, r.end); return true; };
  const script = (sign: "^" | "_") => ({ sign, plain: r.text, x: r.x, end: r.end, y: r.y, size: r.size });
  for (let k = path.length - 1; k >= 0; k--) {
    const l = path[k];
    const [dy, gap, S] = [r.y - l.y, r.x - l.end, l.size];
    if (k && Math.abs(dy) <= 0.12 * S && Math.abs(r.size - S) <= 0.12 * S && gap > -0.35 * S && gap <= 0.5 * size) { goOn(l, (r.spaced ? " " : "") + r.text); return wider(k); }
    // The power of a bracket that is drawn larger, around a fraction, stands higher.
    const [reach, back, on] = far && !k ? [2, 2, 1.7] : [/[)\]]$/.test(l.plain) ? 1 : 0.8, 0.35, 0.5];
    const sign = dy > 0 ? "^" : "_";
    // What begins under a power isn't the text that goes on after it, however little it is lowered.
    const least = l.hung.length && dy < 0 && r.x < l.end - 0.2 * S ? 0.05 : 0.12;
    if (isScript(r, S) && Math.abs(dy) > least * S && Math.abs(dy) <= reach * S && r.x >= (l.hung[0]?.x ?? l.end) - back * S && gap <= on * S && !l.hung.some((s) => s.sign === sign)) { hangOn(l, script(sign)); return wider(k); }
  }
  // There the height alone says that it hangs on the last one.
  const l = path.at(-1)!;
  const [dy, gap] = [r.y - l.y, r.x - l.end];
  if (l.size > SMALLEST * size || (r.spaced && Math.abs(r.y - line.y) <= 0.12 * line.size) || Math.abs(r.size - l.size) > 0.12 * l.size || Math.abs(dy) <= 0.12 * l.size || Math.abs(dy) > 0.8 * l.size || gap <= -0.35 * l.size || gap > 0.5 * l.size) return false;
  hangOn(l, script(dy > 0 ? "^" : "_"));
  return wider(path.length - 1);
}

/** The limit over a large operator is drawn before it: puts it behind, where the one under it is. */
function limitsLast(runs: Run[]): Run[] {
  const out = [...runs];
  for (let i = 1; i < out.length; i++) {
    const o = out[i];
    if (!OPERATOR.test(o.text) || count(o.text) !== 1) continue;
    let from = i;
    while (from > 0 && isScript(out[from - 1], o.size)) from--;
    // Of the small runs before it, those that have their middle over its own: a power that ends before it isn't one of them.
    const off = (k: number) => Math.abs(Math.min(...out.slice(k, i).map((r) => r.x)) + Math.max(...out.slice(k, i).map((r) => r.end)) - o.x - o.end) / 2;
    for (let k = from + 1; k < i; k++) if (off(k) < off(from)) from = k;
    if (from < i && off(from) < (o.end - o.x) / 2 + 0.1 * o.size) out.splice(from, i - from + 1, o, ...out.slice(from, i));
  }
  return out;
}

/** The runs from `i` that make one side of a fraction: on one baseline, with their own scripts. `size`: that of the whole line. */
function side(runs: Run[], i: number, bars: Box[] | undefined, size: number) {
  const first = runs[i];
  const l: Level = { plain: first.text, x: first.x, end: first.end, y: first.y, size: first.size, hung: [] };
  let j = i + 1;
  while (j < runs.length) {
    const r = runs[j];
    const gap = r.x - l.end;
    if (r.tall || gap > 0.6 * first.size) break;
    const small = isScript(r, first.size) && fraction(runs, j, l, bars);
    if (small && small.on) { putFraction(l, small); j = small.next; continue; }
    if (Math.abs(r.y - first.y) <= 0.12 * first.size && !isScript(r, first.size) && gap >= -0.6 * first.size) goOn(l, (r.spaced ? " " : "") + r.text);
    else if (!hang(l, r, size)) break;
    l.end = Math.max(l.end, r.end);
    j++;
  }
  return { text: written(l), x: l.x, end: l.end, y: l.y, next: j };
}

interface Fraction { text: string; x: number; end: number; y: number; next: number; /** What it goes on with or hangs on, when it is smaller than its line. */ on?: Level; raised?: boolean }

/**
 * The fraction that begins at run `i`, if one does: `open` is the line it would stand on, or it starts a line. `bars` are the
 * short lines drawn on the page. Without them, two pieces above each other are a fraction when something stands beside them
 * at the height between; the entries of a matrix look the same, which is why the bars are better. A small one, within a line
 * or in a power, is told by its bar alone.
 */
function fraction(runs: Run[], i: number, open: Level | null, bars: Box[] | undefined): Fraction | null {
  const size = runs[i].size;
  const small = !!open && open.size - size > 0.12 * open.size;
  if (runs[i].tall || i + 1 >= runs.length || (small && !(bars && isScript(runs[i], open.size)))) return null;
  const first = side(runs, i, bars, open?.size ?? size);
  const second = runs[first.next];
  // With its bar it is one also when what stands below was drawn first.
  const apart = second && (bars ? Math.abs(first.y - second.y) : first.y - second.y);
  if (!second || second.tall || Math.abs(second.size - size) > 0.12 * size || apart < (bars ? 0.5 : 0.9) * size || apart > 2.4 * size) return null;
  const then = side(runs, first.next, bars, open?.size ?? size);
  const [top, below] = first.y > then.y ? [first, then] : [then, first];
  const wide = Math.max(top.end - top.x, below.end - below.x);
  if (Math.abs(top.x + top.end - below.x - below.end) / 2 > 0.2 * wide + 0.2 * size) return null;
  const [x, end] = [Math.min(top.x, below.x), Math.max(top.end, below.end)];
  const between = (y: number) => y > below.y + 0.2 * size && y < top.y - 0.2 * size;
  const bar = bars?.find((b) => b.y > below.y + 0.3 * size && b.y < top.y + 0.1 * size && b.x < x + 0.5 * size && b.end > end - 0.5 * size && b.end - b.x < wide + 1.5 * size);
  if (bars && !bar) return null;
  const is = { text: asFraction(top.text, below.text), x, end, next: then.next };
  if (small) {
    // The bar goes through the middle of the letters it stands beside, or as high as a power's.
    const beside = levels(open).reverse().filter((l) => size <= 1.12 * l.size && x - l.end >= -0.35 * l.size && x - l.end <= 1.5 * size);
    const high = (l: Level) => (bar!.y - l.y) / l.size;
    const on = beside.find((l) => high(l) > -0.05 && high(l) < 0.45);
    if (on) return { ...is, y: on.y, on };
    const base = beside.find((l) => !l.hung.length && high(l) >= 0.45 && high(l) < 1 && x - l.end < 0.5 * l.size);
    if (base) return { ...is, y: bar!.y - 0.25 * size, on: base, raised: true };
  }
  const next = runs[then.next];
  const beside = open && between(open.y) && x - open.end < 1.5 * size && x - open.end > -0.3 * size ? open.y
    : next && !next.tall && between(next.y) && next.x - end < 1.5 * size && next.x - end > -0.3 * size ? next.y : bar ? bar.y - 0.25 * size : null;
  return beside === null ? null : { ...is, y: beside };
}

/** Writes a small fraction where it stands on a line. */
function putFraction(line: Level, { on, raised, ...f }: Fraction) {
  if (raised) hangOn(on!, { sign: "^", plain: f.text, x: f.x, end: f.end, y: f.y, size: on!.size * 0.7, over: true });
  else { goOn(on!, /(^|[\s([{\-−/])$/.test(written(on!)) ? f.text : ` ${f.text}`); on!.over = true; }
  for (const l of levels(line)) { l.end = Math.max(l.end, f.end); if (l === on) break; }
}

/** The first plain run of a line that begins with raised or lowered ones, such as the number of a footnote or of an isotope. */
function baseOf(runs: Run[], i: number): Run | null {
  const j = runs.findIndex((r, k) => k > i && isScript(runs[i], r.size));
  if (j < 0 || j > i + 2) return null;
  const [b, before] = [runs[j], runs.slice(i, j)];
  const near = (r: Run) => !r.tall && r.chars <= 4 && isScript(r, b.size) && Math.abs(r.y - b.y) > 0.12 * b.size && r.y - b.y <= 0.8 * b.size && b.y - r.y <= DEEPEST * b.size;
  return !b.tall && before.every(near) && b.x >= runs[i].x && b.x - Math.max(...before.map((r) => r.end)) < 0.5 * b.size ? b : null;
}

interface Part { x: number; end: number; size: number; bold: number; chars: number; math: boolean }

function build(drawn: Run[], formulas: Formulas, bars?: Box[]): Open[] {
  const runs = limitsLast(drawn);
  const lines: Open[] = [];
  let open: Open | null = null;
  const start = (at: { x: number; y: number; size: number }): Open => {
    const o: Open = { text: "", plain: "", x: at.x, end: at.x, y: at.y, size: at.size, hung: [], sizes: new Map(), bold: 0, chars: 0, cells: [{ text: "", x: at.x, end: at.x }], math: false, big: false, tall: false };
    lines.push(o);
    return o;
  };
  /** Writes down what the line has become with a part more. */
  const note = (o: Open, r: Part) => {
    const c = o.cells.at(-1)!;
    c.text = written(o);
    c.end = Math.max(c.end, r.end);
    o.text = o.cells.map((k) => k.text).join(" ");
    o.end = Math.max(o.end, r.end);
    const size = Math.round(r.size * 2) / 2;
    o.sizes.set(size, (o.sizes.get(size) ?? 0) + r.chars);
    o.chars += r.chars;
    o.bold += r.bold;
    o.math ||= r.math;
  };
  /** Text at the line's own height. `cell`: it begins a new cell of the line. */
  const add = (o: Open, r: Part, text: string, cell = false) => {
    if (cell) { o.cells.push({ text: "", x: r.x, end: r.end }); o.plain = ""; o.hung = []; o.over = false; }
    o.big = false;
    goOn(o, text);
    note(o, r);
  };

  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    const f = fraction(runs, i, open, bars);
    if (f) {
      formulas.stacked++;
      const as = { x: f.x, end: f.end, y: f.y, size: r.size, bold: 0, chars: count(f.text), math: true };
      i = f.next - 1;
      if (open && f.on) { putFraction(open, f); note(open, as); open.big = false; continue; }
      if (!open || Math.abs(open.y - f.y) >= 0.2 * r.size || f.x < open.end - 0.6 * r.size) open = start(as);
      add(open, as, `${/[\s([{]$|^$/.test(open.text) ? "" : " "}${f.text}`);
      open.over = true;
      continue;
    }
    if (open) {
      const S: number = open.size;
      const dy = r.y - open.y;
      const gap = r.x - open.end;
      const space = r.spaced || gap > (WORD_OPERATOR.test(open.plain) ? 0.1 : 0.2) * r.size ? " " : "";
      // A tall bracket or a large operator belongs to the line it stands in, whatever its own height says.
      const onlyTall = open.cells.length === 1 && open.chars === 0;
      if (r.tall && gap > -0.8 * S && gap < 1.5 * S && Math.abs(dy) < 2.6 * S) {
        formulas.stacked++;
        add(open, { ...r, size: S }, `${OPERATOR.test(r.text) && gap > 0.1 * S && !/[\s([{]$|^$/.test(open.text) ? " " : ""}${r.text}`);
        open.big = open.tall = true;
        continue;
      }
      if (onlyTall && Math.abs(gap) < 1.5 * r.size && Math.abs(dy) < 2.6 * r.size) { open.y = r.y; open.size = r.size; add(open, r, r.text); continue; }
      // The limit under a word, such as h→0 under lim, stands in the middle below it.
      const word = WORD_OPERATOR.exec(open.plain);
      const under = !!word && !open.hung.length && isScript(r, S) && dy < -0.4 * S && dy > -1.4 * S && r.chars <= 20 && Math.abs((r.x + r.end) / 2 - open.end + 0.27 * S * word[1].length) < 0.6 * S;
      if (under) { hangOn(open, { sign: "_", plain: r.text, x: r.x, end: r.end, y: r.y, size: r.size }); note(open, r); continue; }
      // Text of the line's size goes on at its height: it isn't raised or lowered, but the next cell, which begins in small type.
      const next = runs[i + 1];
      const begins = !!next && !next.tall && Math.abs(dy) > 0.12 * S && isScript(r, next.size) && next.size >= 0.95 * S && Math.abs(next.y - r.y) <= 0.12 * S && Math.abs(next.x - r.end) < 0.5 * S;
      const alone = !open.hung.length;
      if (!begins && hang(open, r, S, open.big || OPERATOR.test(open.plain))) {
        if (alone && open.hung.length) open.hung[0].loose = r.spaced && gap > 0.15 * S;
        note(open, r);
        continue;
      }
      if (Math.abs(dy) <= 0.2 * Math.max(S, r.size) && gap > -0.6 * r.size) {
        const c: Cell = open.cells.at(-1)!;
        const cell = gap >= CELL_GAP * Math.min(S, r.size) && !(open.cells.length === 1 && BULLET.test(c.text));
        if (r.size > S) open.size = r.size;
        add(open, r, cell ? r.text : space && !/\s$/.test(open.text) && !/^\s/.test(r.text) ? ` ${r.text}` : r.text, cell);
        continue;
      }
    }
    // A line begins at the height of its text, also where a sign of a footnote or a large operator stands before that.
    const base = baseOf(runs, i) ?? (r.tall ? runs.slice(i + 1, i + 6).find((q) => !q.tall && q.size > SMALLER * r.size && Math.abs(q.y - r.y) < 2.6 * r.size && q.x > r.x && q.x - r.end < 6 * r.size) : null);
    open = start(base ? { ...base, x: r.x } : r);
    if (base && !r.tall && hang(open, r)) note(open, r);
    else add(open, r, r.text);
    open.big = open.tall = r.tall;
  }
  return lines;
}

/** What a list item begins with. It stands apart from its text the way a cell does. */
const BULLET = /^\s*([^\p{L}\p{N}\s]|\(?\d{1,3}[.)]|\(?[a-z][.)]|(\d{1,2}\.)+\d{0,2})\s*$/iu;

/** Signs that only a formula has, and marks that stand raised in any text. */
const FORMULA = /[=≈≠≤≥±√∑∏∫∂∞∈⇌⏞⏟]|[\u{1d400}-\u{1d7ff}]/u;
const MARK = /^[*†‡§¶™®©°\s]+$/;
/** What some publishers' fonts give for signs they have no letters for: "ð1 þ xÞ" is (1 + x), and the bar of a root is "ffiffiffi". No word begins with ð. */
const GARBLED = /(ffi){3}|(?<![\p{L}\p{M}])ð\S/u;
/** Arrows stand in any text. Between ions or with the numbers of atoms, one belongs to a reaction. */
const REACTION = /[_^].*→|→.*[_^]/;
const formula = (o: { math: boolean; text: string }) => o.math || FORMULA.test(o.text);
/** A part of a formula that stands above or below the rest of it has no more characters than this. */
const LONGEST_PART = 24;
/** What has parts over and under it. */
const LARGE = /[∑∏⏞⏟]|(?<!\p{L})(lim|max|min|sup|inf)(?!\p{L})/u;

/**
 * How many lines are parts of another one that nobody could put on it. In prose no line stands in the height of the next.
 * So a small one that does, right beside other text or within it, was raised or lowered from it, and one of the same size
 * is part of a fraction or a matrix when there are signs of a formula. Two at one height are parts of a line that was drawn
 * in another order than it is read, which matters where a formula's own letters are in it.
 */
function apart(all: Open[], drawings: Box[]): number {
  const lines = all.filter((o) => !MARK.test(o.text) && !drawings.some((d) => o.x >= d.x && o.end <= d.end && o.y >= d.y - 2 && o.y <= d.top));
  const chars = new Map<number, number>();
  for (const o of lines) chars.set(usual(o), (chars.get(usual(o)) ?? 0) + o.chars);
  const body = [...chars].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  // So many are the labels of a map or a chart.
  if (lines.length > 3_000) return 0;
  return lines.filter((o) => lines.some((l) => {
    const [far, S] = [Math.abs(o.y - l.y), l.size];
    // Before a line stands at most the number of an isotope or a footnote. A longer text there is the cell beside it.
    if (o === l || far > 2.2 * S || o.size > 1.12 * S || !o.cells.some((k) => l.cells.some((c) => overlap(k, c) > -0.5 * S && (o.chars <= 4 || k.end > c.x + 0.1 * S)))) return false;
    const small = o.size <= SMALLER * S;
    if (far <= 0.12 * S) return (o.math || l.math) && (small || !l.text.includes(o.text));
    // "max" and "min" stand in prose too.
    const large = l.tall || (LARGE.test(l.text) && (formula(o) || formula(l)));
    // One of the line's own size begins within the line and says nothing whole by itself: else it is the next line of the text.
    const reached = (small ? large || o.math : large && formula(o) && o.chars <= LONGEST_PART && !WHOLE.test(o.text)) && o.x > l.x + (small ? -1 : 0.3) * S && o.end < l.end + S;
    // What is lowered hangs no deeper than that: below it stands the next cell of a row, set between two lines.
    const over = !(small && l.y - o.y > DEEPEST * S) && Math.min(o.y + 0.7 * o.size, l.y + 0.7 * S) - Math.max(o.y - 0.2 * o.size, l.y - 0.2 * S) > 0.1 * Math.min(o.size, S);
    if (!over && !reached) return false;
    return small ? o.size >= 0.4 * S && o.chars <= LONGEST_PART && (S <= 1.3 * body || formula(l)) : formula(o) || formula(l);
  })).length;
}

/* ---------- rows and tables ---------- */

const usual = (o: Open) => [...o.sizes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? o.size;

interface Row { cells: Cell[]; y: number; bottom: number; next: number }

/** The row that begins at line `i`: its cells on one line, or drawn one after the other with their own lines below. */
function row(lines: Open[], i: number): Row | null {
  const first = lines[i];
  const S = first.size;
  const cells = first.cells.map((c) => ({ ...c }));
  let bottom = first.y, next = i + 1;
  const under = (o: Open, c: Cell, y: number) => o.cells.length === 1 && Math.abs(o.x - c.x) <= 0.6 * S && y - o.y > 0.7 * S && y - o.y < 1.8 * S && Math.abs(o.size - S) <= 0.15 * S;
  for (;;) {
    // The lines below the last cell, and then the next cell back up on the row's own line.
    let k = next, y = first.y;
    const more: string[] = [];
    while (k < lines.length && more.length < 6 && under(lines[k], cells.at(-1)!, y)) { more.push(lines[k].text); y = lines[k].y; k++; }
    const up = lines[k];
    const goesOn = up && Math.abs(up.y - first.y) <= 0.4 * S && up.x > cells.at(-1)!.end + 0.5 * S && Math.abs(up.size - S) <= 0.15 * S;
    // Lines below the last cell are its own when the row goes on, or when the row already has cells beside it.
    if (more.length && (goesOn || cells.length > 1)) {
      const c = cells.at(-1)!;
      c.text = [c.text, ...more].join(" ");
      c.end = Math.max(c.end, ...lines.slice(next, k).map((l) => l.end));
      bottom = Math.min(bottom, y);
      next = k;
    }
    if (!goesOn) break;
    cells.push(...up.cells.map((c) => ({ ...c })));
    next = k + 1;
  }
  return cells.length > 1 ? { cells, y: first.y, bottom, next } : null;
}

const overlap = (a: { x: number; end: number }, b: { x: number; end: number }) => Math.min(a.end, b.end) - Math.max(a.x, b.x);

/** The table that begins at line `i`: two or more rows under each other whose cells share at least two columns. */
function table(lines: Open[], i: number): { rows: Row[]; columns: Cell[]; next: number } | null {
  const rows: Row[] = [];
  const S = lines[i].size;
  let columns: Cell[] = [];
  let next = i;
  while (next < lines.length) {
    const r = row(lines, next);
    if (!r) break;
    const last = rows.at(-1);
    if (last) {
      if (last.bottom - r.y < 0.7 * S || last.bottom - r.y > 4 * S) break;
      const shared = r.cells.filter((c) => columns.filter((k) => overlap(c, k) > 0).length === 1);
      if (new Set(shared.map((c) => columns.findIndex((k) => overlap(c, k) > 0))).size < 2) break;
    }
    rows.push(r);
    next = r.next;
    // A cell that lies over two columns, such as a heading over both, joins neither.
    for (const c of r.cells) {
      const on = columns.filter((k) => overlap(c, k) > 0);
      if (!on.length) columns.push({ ...c });
      else if (on.length === 1) { on[0].x = Math.min(on[0].x, c.x); on[0].end = Math.max(on[0].end, c.end); }
    }
    columns = columns.sort((a, b) => a.x - b.x);
  }
  return rows.length > 1 ? { rows, columns, next } : null;
}

const rowText = (r: Row, columns: Cell[]) => {
  const out = columns.map(() => "");
  for (const c of r.cells) {
    const at = columns.reduce((best, k, i) => (overlap(c, k) > overlap(c, columns[best]) ? i : best), 0);
    out[at] = `${out[at]} ${c.text}`.replace(/\s+/g, " ").trim();
  }
  return out.join(" | ").trim();
};

/* ---------- the page ---------- */

const width = (l: Line) => ({ x: l.x, end: l.end ?? l.x + l.size });
const sameColumn = (a: Line, b: Line) => {
  const [p, q] = [width(a), width(b)];
  return overlap(p, q) > 0.5 * Math.min(p.end - p.x, q.end - q.x);
};

/**
 * Lines in the order they are drawn, with those drawn late put back where they stand. A line below the one drawn before it
 * goes on after that, past what is there already and stands above it too. Any other goes before the nearest line below it
 * in its column; with none there it begins a new column. A formula of its own, in the middle of the page, goes between the
 * two lines it stands between, also where these end before it begins. For the lines of one page. A word or two far below, such as a page
 * number drawn first, says nothing about order.
 */
export function inReadingOrder(lines: Line[]): Line[] {
  const above = (a: Line, b: Line) => a.y > b.y + 0.5 * Math.min(a.size, b.size) && sameColumn(a, b);
  const out: Line[] = [];
  let before = -1;
  /** Whether another column goes past a line. */
  const beside = (l: Line) => lines.some((o) => o !== l && Math.abs(o.y - l.y) < 0.8 * Math.max(o.size, l.size) && !sameColumn(l, o));
  const nearest = (l: Line, up: boolean) => lines.filter((o) => (up ? above(o, l) : above(l, o))).sort((a, b) => Math.abs(a.y - l.y) - Math.abs(b.y - l.y))[0];
  /** The place between two lines of plain text, one right above `l` and one right below it. -1 when there is none, or where the page has columns. */
  const between = (l: Line) => {
    const at = out.findIndex((b, i) => {
      const a = out[i - 1];
      if (!a || a.formula || b.formula || a.y - l.y < 0.8 * l.size || l.y - b.y < 0.8 * b.size || !sameColumn(a, b)) return false;
      const column = out.filter((o) => Math.abs(o.x - b.x) < o.size || Math.abs(o.x - a.x) < o.size).map(width);
      return l.x > Math.min(...column.map((w) => w.x)) - l.size && width(l).end < Math.max(...column.map((w) => w.end)) + l.size;
    });
    return at >= 0 && ![l, nearest(l, true), nearest(l, false)].some((o) => o && beside(o)) ? at : -1;
  };
  for (const l of lines) {
    const goesOn = before >= 0 && above(out[before], l);
    const into = goesOn || !l.formula ? -1 : between(l);
    if (into >= 0) { out.splice(into, 0, l); before = into; continue; }
    const below = goesOn ? [] : out.filter((o) => above(l, o) && (width(o).end - o.x >= 8 * o.size || l.y - o.y < 6 * l.size));
    let at = before + 1;
    if (below.length) {
      const top = Math.max(...below.map((o) => o.y));
      at = out.indexOf(below.find((o) => o.y > top - 0.5 * o.size)!);
    } else for (let k = at; k < out.length; k++) if (above(out[k], l)) at = k + 1;
    out.splice(at, 0, l);
    before = at;
  }
  return out;
}

/** A line of a formula with no more characters than this is a piece of it, unless it says that something is something. */
const SCRAP = 5;
const WHOLE = /\S\s*[=≈<>≤≥→]\s*\S/;
/** A line this long is prose: what is drawn around it is a frame. */
const PROSE = 60;
const MOST_WORDS = 300;

/**
 * Puts a mark where each drawing stands, with the words that are in it: on their own, the numbers of an axis and the names of
 * curves say nothing. Returns the lines, and how many of `drawings` were drawings and not a frame around text.
 */
export function withDrawings(lines: Line[], drawings: { x: number; y: number; end: number; top: number }[], page: number, pageHeight: number): { lines: Line[]; marked: number } {
  let out = lines;
  let marked = 0;
  for (const d of drawings) {
    const inside = new Set(out.filter((l) => {
      const [w, mid] = [width(l), l.y + l.size / 3];
      return mid > d.y - 2 && mid < d.top + 2 && overlap(w, d) > 0.6 * (w.end - w.x);
    }));
    if ([...inside].some((l) => l.text.length >= PROSE || l.table)) continue;
    marked++;
    const words = [...inside].map((l) => l.text).join(", ").slice(0, MOST_WORDS);
    const mark: Line = { text: words ? `[drawing: ${words}]` : "[drawing]", page, x: d.x, end: d.end, y: d.y, size: 0, bold: false, pageHeight, drawing: true };
    out = placeIn(out.filter((l) => !inside.has(l)), mark);
  }
  return { lines: out, marked };
}

/** Puts a line where it stands: before the first line below it in its column, else after the last one above it. */
function placeIn(lines: Line[], l: Line): Line[] {
  let at = lines.findIndex((o) => o.y < l.y + 2 && sameColumn(l, o));
  if (at < 0) at = lines.findLastIndex((o) => o.y > l.y && sameColumn(l, o)) + 1 || lines.length;
  return [...lines.slice(0, at), l, ...lines.slice(at)];
}

/** Cells longer than this on average are a page laid out in boxes, not a table. */
const LONGEST_CELLS = 200;

/** A table by its borders: which of its cells each piece is in. null when it is empty or no table after all. */
function gridTable(pieces: Piece[], { xs, ys }: Grid, page: number, pageHeight: number, bars: Box[] | undefined): { line: Line; own: Set<Piece>; apart: number } | null {
  const at = (p: Piece) => {
    const [x, y] = [p.x + p.width / 2, p.y + p.size / 3];
    return [ys.findIndex((top, i) => i + 1 < ys.length && y < top && y >= ys[i + 1]), xs.findIndex((left, i) => i + 1 < xs.length && x >= left && x < xs[i + 1])];
  };
  const own = new Set<Piece>();
  const cells = ys.slice(1).map(() => xs.slice(1).map((): Piece[] => []));
  for (const p of pieces) {
    const [r, c] = at(p);
    if (r < 0 || c < 0) continue;
    own.add(p);
    cells[r][c].push(p);
  }
  const read = cells.map((r) => r.map((c) => build(toRuns(c), { stacked: 0, scraps: 0, apart: 0 }, bars)));
  const rows = read.map((r) => r.map((c) => c.map((o) => o.text).join(" ").replace(/\s+/g, " ").trim())).filter((r) => r.some(Boolean));
  const full = rows.flat().filter(Boolean);
  // The lines behind a chart make cells too, but there is nothing in them.
  if (full.length < 0.5 * cells.length * (xs.length - 1) || rows.length < 2 || rows.filter((r) => r.filter(Boolean).length > 1).length < 2 || full.reduce((n, c) => n + c.length, 0) / full.length > LONGEST_CELLS) return null;
  const size = [...own][0].size;
  return { own, apart: read.flat().reduce((n, c) => n + apart(c, []), 0), line: { text: rows.map((r) => r.join(" | ").trim()).join("\n"), page, x: xs[0], end: xs.at(-1), y: ys[0] - size, bottom: ys.at(-1)!, size, bold: false, pageHeight, table: true } };
}

/** The lines of a page in the order they are drawn (inReadingOrder puts them right). `formulas` is added to when given; `grids` are the borders of its tables, `bars` its short lines, `roots` what is under a root, `drawings` where the words are labels. */
export function toLines(drawn: Piece[], page: number, pageHeight: number, formulas: Formulas = { stacked: 0, scraps: 0, apart: 0 }, { drawings = [], grids = [], bars, roots }: { drawings?: Box[]; grids?: Grid[]; bars?: Box[]; roots?: Root[] } = {}): Line[] {
  const all = withRoots(wholeBrackets(lateInPlace(signsLevel(withAccents(drawn)), bars ?? [])), bars ?? [], roots ?? []);
  const tables = grids.map((g) => gridTable(all, g, page, pageHeight, bars)).filter((t) => t !== null);
  const pieces = tables.length ? all.filter((p) => !tables.some((t) => t.own.has(p))) : all;
  const open = build(toRuns(pieces), formulas, bars).filter((o) => o.text.trim());
  formulas.apart += apart(open, drawings) + open.filter((o) => GARBLED.test(o.text)).length + tables.reduce((n, t) => n + t.apart, 0);
  formulas.scraps += open.filter((o) => o.chars <= SCRAP && (o.math || o.chars === 0) && !WHOLE.test(o.text)).length;
  const plain = (o: Open, c: { text: string; x: number; end: number } = o): Line => ({
    text: c.text.replace(/\s+/g, " ").trim(), page, x: c.x, end: c.end, y: o.y, size: usual(o), bold: o.bold > o.chars * 0.6, pageHeight, ...((formula(o) || REACTION.test(o.text)) && { formula: true }),
  });
  const lines: Line[] = [];
  for (let i = 0; i < open.length;) {
    const t = open[i].cells.length > 1 || open[i + 1] ? table(open, i) : null;
    if (!t) {
      const o = open[i++];
      lines.push({ ...plain(o), ...(o.cells.length > 1 && { row: o.cells.map((c) => c.text.replace(/\s+/g, " ").trim()).join(" | ") }) });
      continue;
    }
    const cells = t.rows.flatMap((r) => r.cells);
    const long = (own: Cell[], least: number) => own.reduce((n, c) => n + c.text.length, 0) >= least * own.length;
    if (t.columns.length === 2 && t.rows.length >= 4 && t.rows.every((r) => r.cells.length <= 2) && long(cells, 25) && t.columns.every((k) => long(cells.filter((c) => overlap(c, k) > 0), 12))) {
      // Prose drawn straight across two columns. The numbers beside equations are short.
      const own = open.slice(i, t.next);
      for (const k of t.columns) for (const o of own) for (const c of o.cells) if (overlap(c, k) > 0) lines.push(plain(o, c));
    } else {
      const first = open[i];
      lines.push({
        text: t.rows.map((r) => rowText(r, t.columns)).join("\n"), page, x: Math.min(...t.columns.map((c) => c.x)), end: Math.max(...t.columns.map((c) => c.end)),
        y: first.y, bottom: t.rows.at(-1)!.bottom, size: usual(first), bold: false, pageHeight, table: true,
      });
    }
    i = t.next;
  }
  return tables.reduce((out, t) => placeIn(out, t.line), lines);
}
