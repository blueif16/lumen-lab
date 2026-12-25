// The pieces of text a PDF page draws → its lines, in reading order. A PDF only says where each piece stands, so everything
// here is worked out from positions and sizes, never from what the words say:
//   scripts     a smaller piece beside the line and a little above or below it is raised or lowered: x^2, θ_j, 1^{st}
//   fractions   two pieces of the line's size, one above the other and centred, with a bar drawn between them: (∂)/(∂θ_j)
//   rows        pieces on one line with a gap between them that no space in a sentence has. Two or more rows whose cells
//               stand under each other are a table, kept in one piece: "Plan | Customers | Price"
//   columns     prose drawn straight across two columns looks like a table with long cells: left column first, then right
//   order       a line drawn after the text it stands above goes back to where it stands (browsers draw headings late)
// What stays out of reach is what isn't text: formulas and charts that are drawings (lib/ingest/pdf.ts says which pages).

import type { Box, Grid } from "./drawings";
import { wholeBrackets, withRoots } from "./signs";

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
}

/**
 * What a page's text says about its formulas: how many parts stand over each other and were put on one line, and how many
 * scraps are left over that belong to a formula and couldn't be, such as the rows of a matrix.
 */
export interface Formulas { stacked: number; scraps: number }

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

const OPERATOR = /[∑∏∫∐⋃⋂]\s*$/;
/** A gap wider than this many times the text's size stands between two cells, not between two words. */
const CELL_GAP = 1.2;
const SMALLER = 0.88;

interface Cell { text: string; x: number; end: number }
interface Open extends Cell { y: number; size: number; sizes: Map<number, number>; bold: number; chars: number; cells: Cell[]; /** Where its last script began. */ script: number | null; math: boolean; /** It ends in a fraction. */ over: boolean }

const wrapped = (s: string) => (count(s) === 1 ? s.trim() : `{${s.trim()}}`);
const inBrackets = (s: string) => (/^√?[\p{L}\p{N}.,]+$|^√\([^()]*\)$/u.test(s.trim()) ? s.trim() : `(${s.trim()})`);
/** Nothing a raised character could belong to: the start, a space, an operator or an opening bracket. */
const noBase = (s: string) => /(^|[\s=+\-−·×<>≤≥([{|,])$/.test(s);

const isScript = (r: Run, size: number) => !r.tall && r.size <= SMALLER * size;

/** The runs from `i` that make one side of a fraction: on one baseline, with their own scripts. */
function side(runs: Run[], i: number) {
  const first = runs[i];
  let { end } = first, text = first.text, j = i + 1;
  for (; j < runs.length; j++) {
    const r = runs[j];
    const gap = r.x - end;
    if (gap < -0.6 * first.size || gap > 0.6 * first.size || r.tall) break;
    if (Math.abs(r.y - first.y) <= 0.12 * first.size && !isScript(r, first.size)) text += (r.spaced ? " " : "") + r.text;
    else if (isScript(r, first.size) && Math.abs(r.y - first.y) <= 0.7 * first.size) text += (r.y > first.y ? "^" : "_") + wrapped(r.text);
    else break;
    end = Math.max(end, r.end);
  }
  return { text, x: first.x, end, y: first.y, next: j };
}

/**
 * The fraction that begins at run `i`, if one does: `open` is the line it would stand on, or it starts a line. `bars` are the
 * short lines drawn on the page. Without them, two pieces above each other are a fraction when something stands beside them
 * at the height between; the entries of a matrix look the same, which is why the bars are better.
 */
function fraction(runs: Run[], i: number, open: Open | null, bars: Box[] | undefined): { text: string; x: number; end: number; y: number; next: number } | null {
  const size = runs[i].size;
  if (runs[i].tall || i + 1 >= runs.length || (open && Math.abs(size - open.size) > 0.12 * open.size)) return null;
  const top = side(runs, i);
  const under = runs[top.next];
  if (!under || under.tall || Math.abs(under.size - size) > 0.12 * size || top.y - under.y < (bars ? 0.5 : 0.9) * size || top.y - under.y > 2.4 * size) return null;
  const below = side(runs, top.next);
  const wide = Math.max(top.end - top.x, below.end - below.x);
  if (Math.abs(top.x + top.end - below.x - below.end) / 2 > 0.2 * wide + 0.2 * size) return null;
  const [x, end] = [Math.min(top.x, below.x), Math.max(top.end, below.end)];
  const between = (y: number) => y > below.y + 0.2 * size && y < top.y - 0.2 * size;
  const bar = bars?.find((b) => b.y > below.y + 0.3 * size && b.y < top.y + 0.1 * size && b.x < x + 0.5 * size && b.end > end - 0.5 * size && b.end - b.x < wide + 1.5 * size);
  if (bars && !bar) return null;
  const next = runs[below.next];
  const beside = open && between(open.y) && x - open.end < 1.5 * size && x - open.end > -0.3 * size ? open.y
    : next && !next.tall && between(next.y) && next.x - end < 1.5 * size && next.x - end > -0.3 * size ? next.y : bar ? bar.y - 0.25 * size : null;
  return beside === null ? null : { text: `${inBrackets(top.text)}/${inBrackets(below.text)}`, x, end, y: beside, next: below.next };
}

interface Part { x: number; end: number; size: number; bold: number; chars: number; math: boolean }

function build(runs: Run[], formulas: Formulas, bars?: Box[]): Open[] {
  const lines: Open[] = [];
  let open: Open | null = null;
  const start = (r: Part & { text: string; y: number }): Open => {
    const o: Open = { text: "", x: r.x, end: r.x, y: r.y, size: r.size, sizes: new Map(), bold: 0, chars: 0, cells: [], script: null, math: false, over: false };
    lines.push(o);
    add(o, r, r.text);
    return o;
  };
  /** `cell`: the text begins a new cell of the line. */
  const add = (o: Open, r: Part, text: string, cell = false) => {
    if (o.over && !cell && /^[\p{L}\p{N}(]/u.test(text)) text = ` ${text}`;
    o.over = false;
    if (cell || !o.cells.length) o.cells.push({ text: "", x: r.x, end: r.end });
    const c = o.cells.at(-1)!;
    c.text += text;
    c.end = Math.max(c.end, r.end);
    o.text += (cell ? " " : "") + text;
    o.end = Math.max(o.end, r.end);
    const size = Math.round(r.size * 2) / 2;
    o.sizes.set(size, (o.sizes.get(size) ?? 0) + r.chars);
    o.chars += r.chars;
    o.bold += r.bold;
    o.math ||= r.math;
  };

  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    const f = fraction(runs, i, open, bars);
    if (f) {
      formulas.stacked++;
      const chars = count(f.text);
      const as = { ...f, size: r.size, bold: 0, chars, math: true };
      if (open && Math.abs(open.y - f.y) < 0.2 * r.size) add(open, as, `${/\s$|^$/.test(open.text) ? "" : " "}${f.text}`);
      else open = start(as);
      open.script = null;
      open.over = true;
      i = f.next - 1;
      continue;
    }
    if (!open) { open = start(r); continue; }
    const S: number = open.size;
    const dy = r.y - open.y;
    const gap = r.x - open.end;
    const space = r.spaced || gap > 0.2 * r.size ? " " : "";
    // A tall bracket or a large operator belongs to the line it stands in, whatever its own height says.
    const onlyTall = open.cells.length === 1 && open.chars === 0;
    if (r.tall && Math.abs(gap) < 1.5 * S && Math.abs(dy) < 2.6 * S) {
      formulas.stacked++;
      // An upper limit is drawn before the operator it stands over: α ∑^n, not α^n ∑.
      const over = OPERATOR.test(r.text) && open.script !== null && open.script >= r.x - 0.5 * S && open.script < r.end ? /\^(\{[^{}]*\}|.)$/u.exec(open.text)?.[0] ?? "" : "";
      const c: Cell = open.cells.at(-1)!;
      if (over && c.text.endsWith(over)) { open.text = open.text.slice(0, -over.length); c.text = c.text.slice(0, -over.length); }
      add(open, { ...r, size: S }, `${over && !/[\s([{]$|^$/.test(open.text) ? " " : ""}${r.text}${over}`);
      open.script = over ? open.script : null;
      continue;
    }
    if (onlyTall && Math.abs(gap) < 1.5 * r.size && Math.abs(dy) < 2.6 * r.size) { open.y = r.y; open.size = r.size; add(open, r, r.text); continue; }
    // Beside a large operator its limits stand further away than a power does.
    const nearTall = runs[i - 1]?.tall || runs[i + 1]?.tall || /[∑∏∫⋃⋂]$/.test(open.text);
    const from = open.script ?? open.end;
    if (isScript(r, S) && Math.abs(dy) > 0.12 * S && Math.abs(dy) <= (nearTall ? 2 : 0.8) * S && r.x >= from - (nearTall ? 2 : 0.35) * S && gap <= (nearTall ? 1.7 : 0.5) * S) {
      const stackedOn: number | null = open.script;
      const small = wrapped(r.text);
      const before = /\^(\{[^{}]*\}|.)$/u.exec(open.text);
      // Small characters above and below each other with nothing they could be raised from are a small fraction.
      if (dy < 0 && before && stackedOn !== null && r.x < open.end - 0.2 * r.size && noBase(open.text.slice(0, before.index))) {
        const text = ` ${inBrackets(before[1].replace(/^\{|\}$/g, ""))}/${inBrackets(r.text)}`;
        const cell = open.cells.at(-1)!;
        open.text = open.text.slice(0, before.index).trimEnd();
        cell.text = cell.text.slice(0, Math.max(0, cell.text.length - before[0].length)).trimEnd();
        add(open, r, text);
        formulas.stacked++;
      } else add(open, r, (dy > 0 ? "^" : "_") + small);
      open.script = stackedOn ?? r.x;
      continue;
    }
    // A raised character the line begins with, such as the number of a footnote.
    if (open.cells.length === 1 && isScript({ ...r, size: S, tall: false }, r.size) && open.sizes.size === 1 && open.chars <= 4 && Math.abs(dy) > 0.12 * r.size && Math.abs(dy) <= 0.8 * r.size && gap < 0.5 * r.size && r.x >= open.x) {
      const small = (dy < 0 ? "^" : "_") + wrapped(open.text);
      open.text = open.cells[0].text = small;
      open.y = r.y;
      open.size = r.size;
      add(open, r, space + r.text);
      continue;
    }
    if (Math.abs(dy) <= 0.2 * Math.max(S, r.size) && gap > -0.6 * r.size) {
      const c: Cell = open.cells.at(-1)!;
      const cell = gap >= CELL_GAP * Math.min(S, r.size) && !(open.cells.length === 1 && BULLET.test(c.text));
      if (r.size > S) open.size = r.size;
      add(open, r, cell ? r.text : space && !/\s$/.test(open.text) && !/^\s/.test(r.text) ? ` ${r.text}` : r.text, cell);
      open.script = null;
      continue;
    }
    open = start(r);
  }
  return lines;
}

/** What a list item begins with. It stands apart from its text the way a cell does. */
const BULLET = /^\s*([^\p{L}\p{N}\s]|\(?\d{1,3}[.)]|\(?[a-z][.)]|(\d{1,2}\.)+\d{0,2})\s*$/iu;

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
 * in its column; with none there it begins a new column. For the lines of one page. A word or two far below, such as a page
 * number drawn first, says nothing about order.
 */
export function inReadingOrder(lines: Line[]): Line[] {
  const above = (a: Line, b: Line) => a.y > b.y + 0.5 * Math.min(a.size, b.size) && sameColumn(a, b);
  const out: Line[] = [];
  let before = -1;
  for (const l of lines) {
    const below = before >= 0 && above(out[before], l) ? [] : out.filter((o) => above(l, o) && (width(o).end - o.x >= 8 * o.size || l.y - o.y < 6 * l.size));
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

/** A line of a formula with fewer characters than this is a piece of it. */
const SCRAP = 5;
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
function gridTable(pieces: Piece[], { xs, ys }: Grid, page: number, pageHeight: number): { line: Line; own: Set<Piece> } | null {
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
  const rows = cells.map((r) => r.map((c) => build(toRuns(c), { stacked: 0, scraps: 0 }).map((o) => o.text).join(" ").replace(/\s+/g, " ").trim())).filter((r) => r.some(Boolean));
  const full = rows.flat().filter(Boolean);
  // The lines behind a chart make cells too, but there is nothing in them.
  if (full.length < 0.5 * cells.length * (xs.length - 1) || rows.length < 2 || rows.filter((r) => r.filter(Boolean).length > 1).length < 2 || full.reduce((n, c) => n + c.length, 0) / full.length > LONGEST_CELLS) return null;
  const size = [...own][0].size;
  return { own, line: { text: rows.map((r) => r.join(" | ").trim()).join("\n"), page, x: xs[0], end: xs.at(-1), y: ys[0] - size, bottom: ys.at(-1)!, size, bold: false, pageHeight, table: true } };
}

/** The lines of a page in the order they are drawn (inReadingOrder puts them right). `formulas` is added to when given; `grids` are the borders of its tables, `bars` its short lines, `roots` what is under a root. */
export function toLines(drawn: Piece[], page: number, pageHeight: number, formulas: Formulas = { stacked: 0, scraps: 0 }, { grids = [], bars, roots }: { grids?: Grid[]; bars?: Box[]; roots?: Box[] } = {}): Line[] {
  const all = withRoots(wholeBrackets(drawn), bars ?? [], roots ?? []);
  const tables = grids.map((g) => gridTable(all, g, page, pageHeight)).filter((t) => t !== null);
  const pieces = tables.length ? all.filter((p) => !tables.some((t) => t.own.has(p))) : all;
  const open = build(toRuns(pieces), formulas, bars).filter((o) => o.text.trim());
  formulas.scraps += open.filter((o) => o.chars <= SCRAP && (o.math || o.chars === 0)).length;
  const plain = (o: Open, c: { text: string; x: number; end: number } = o): Line => ({
    text: c.text.replace(/\s+/g, " ").trim(), page, x: c.x, end: c.end, y: o.y, size: usual(o), bold: o.bold > o.chars * 0.6, pageHeight,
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
    if (t.columns.length === 2 && t.rows.length >= 4 && t.rows.every((r) => r.cells.length <= 2) && cells.reduce((n, c) => n + c.text.length, 0) / cells.length >= 25) {
      // Prose drawn straight across two columns.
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
