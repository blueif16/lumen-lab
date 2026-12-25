// Where things are inside a thing on the board: its words, the terms of a formula, the strokes of a sketch. Everything is in the
// board's own pixels, from the corner of the element asked about, however the board is scaled on the screen.
import type { Box, Pt } from "@/lib/board/sketch";
import type { AnyThing, PenAnchor } from "@/lib/board/types";
import { linesOf } from "./writeIn";

const scaleOf = (el: HTMLElement) => (el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1) || 1;
const joined = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
export const around = (boxes: readonly Box[]): Box | null => (boxes.length ? boxes.reduce(joined) : null);

/** Screen rects as boxes in `el`, those on one line joined: words with maths between them are several rects of one line. */
function toBoxes(el: HTMLElement, rects: Iterable<DOMRect>): Box[] {
  const o = el.getBoundingClientRect(), k = scaleOf(el), out: Box[] = [];
  for (const r of rects) {
    if (r.width < 0.5 || r.height < 0.5) continue;
    const b = { x: (r.left - o.left) / k, y: (r.top - o.top) / k, w: r.width / k, h: r.height / k };
    const at = out.findIndex((p) => { const m = b.y + b.h / 2, n = p.y + p.h / 2; return (m > p.y && m < p.y + p.h) || (n > b.y && n < b.y + b.h); });
    if (at < 0) out.push(b);
    else out[at] = joined(out[at], b);
  }
  return out.sort((a, b) => a.y - b.y);
}

/** What is written in an element, one box for each line: the ink, not the empty rest of the line. */
export const inkOf = (el: HTMLElement): Box[] => linesOf(el).map((l) => ({ x: l.left, y: l.top, w: l.right - l.left, h: l.bottom - l.top }));

/** A run of characters on the page: a text node, or a piece of maths taken as a whole, known by its TeX. */
interface Piece { node: Text | HTMLElement; text: string }
function piecesOf(el: HTMLElement): Piece[] {
  const out: Piece[] = [];
  const walk = (node: Node) => {
    if (node instanceof Text) { if (node.data) out.push({ node, text: node.data }); return; }
    if (!(node instanceof HTMLElement)) return;
    if (node.classList.contains("katex")) { out.push({ node, text: node.querySelector("annotation")?.textContent ?? node.textContent ?? "" }); return; }
    node.childNodes.forEach(walk);
  };
  walk(el);
  return out;
}

/** Where some words of a text are, one box a line. */
export const wordsIn = (el: HTMLElement, words: string): Box[] => everyPlaceOf(el, words)[0] ?? [];

/** Every place some words stand at in a text. They are found as they read: spaces, bold and the $ of maths don't count. */
function everyPlaceOf(el: HTMLElement, words: string): Box[][] {
  const bare = (s: string) => s.replace(/\*\*|\$/g, "").toLowerCase();
  const want = bare(words).replace(/\s+/g, "");
  const pieces = piecesOf(el), at: { piece: number; offset: number }[] = [];
  let all = "";
  pieces.forEach((p, piece) => {
    for (let offset = 0; offset < p.text.length; offset++) {
      if (/\s/.test(p.text[offset])) continue;
      all += p.text[offset].toLowerCase().slice(0, 1);
      at.push({ piece, offset });
    }
  });
  if (!want) return [];
  // A word is meant as a word: "rate" isn't in "separate" while it stands alone further on.
  const found: number[] = [], whole: number[] = [];
  for (let i = all.indexOf(want); i >= 0; i = all.indexOf(want, i + 1)) {
    const a = at[i], z = at[i + want.length - 1];
    const before = pieces[a.piece].text[a.offset - 1] ?? "", after = pieces[z.piece].text[z.offset + 1] ?? "";
    found.push(i);
    if (!/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}]/u.test(after)) whole.push(i);
  }
  return (whole.length ? whole : found).map((from) => {
    const a = at[from], z = at[from + want.length - 1], rects: DOMRect[] = [];
    for (let i = a.piece; i <= z.piece; i++) {
      const { node } = pieces[i];
      if (node instanceof HTMLElement) { rects.push(...boxesOfMaths(node)); continue; }
      const range = document.createRange();
      range.setStart(node, i === a.piece ? a.offset : 0);
      range.setEnd(node, i === z.piece ? z.offset + 1 : node.data.length);
      rects.push(...range.getClientRects());
    }
    return toBoxes(el, rects);
  });
}

/** The rects of what a piece of maths shows. Its own box is as tall as its line, and its MathML twin isn't seen. */
function boxesOfMaths(el: Element): DOMRect[] {
  const html = el.classList.contains("katex") ? el.querySelector(".katex-html") ?? el : el;
  const out: DOMRect[] = [];
  html.querySelectorAll("*").forEach((n) => { if (![...n.childNodes].some((c) => c instanceof Text && c.data.trim())) return; const r = document.createRange(); r.selectNodeContents(n); out.push(...r.getClientRects()); });
  html.querySelectorAll(".frac-line, .sqrt svg").forEach((n) => out.push(n.getBoundingClientRect()));
  return out;
}

/** Where a marked term of a formula is (Written gave it its class), as one box. */
export function termIn(el: HTMLElement, index: number): Box[] {
  const rects = [...el.querySelectorAll(`.bd-term-${index}`)].flatMap(boxesOfMaths);
  if (!rects.length) return [];
  const o = el.getBoundingClientRect(), k = scaleOf(el);
  const box = around(rects.filter((r) => r.width > 0.5).map((r) => ({ x: (r.left - o.left) / k, y: (r.top - o.top) / k, w: r.width / k, h: r.height / k })));
  return box ? [tightened(box)] : [];
}
/** A glyph's box is as tall as its font's line; the ink in it is about the middle two thirds. */
const tightened = (b: Box): Box => ({ x: b.x, y: b.y + b.h * 0.1, w: b.w, h: b.h * 0.8 });

/** All that is written or shown in a thing, as one box. */
const wholeOf = (item: AnyThing, el: HTMLElement): Box | null => (item.type === "widget" ? { x: 0, y: 0, w: el.offsetWidth, h: el.offsetHeight } : around(inkOf(el)));

/** What a line of the student's is on, when these are the places it could mean words at: the words if there are some, else all of
 *  the thing. It stays on that when the text is laid out anew, at another width or size. */
export function anchorAt(item: AnyThing, el: HTMLElement, looks: readonly Box[]): PenAnchor | undefined {
  const whole = wholeOf(item, el);
  if (!whole) return undefined;
  const as = (b: Box) => [b.x, b.y, b.w, b.h].map((n) => Math.round(n * 10) / 10);
  // A formula is never wrapped, so all of it does; what stands in it isn't words.
  if (item.type === "write" && item.kind !== "formula") for (const look of looks) {
    const w = wordsAt(el, look, Infinity);
    if (!w || w.text.length > 200) continue;
    const places = everyPlaceOf(el, w.text).map((p) => around(p)), off = (b: Box | null) => (b ? Math.hypot(b.x - w.box.x, b.y - w.box.y) : Infinity);
    const nth = places.reduce((best, p, i) => (off(p) < off(places[best]) ? i : best), 0), at = places[nth];
    if (at) return { words: w.text, nth, box: as(at) };
  }
  return { words: null, nth: 0, box: as(whole) };
}

/** A line of the student's where what it was drawn on is now. */
export function movedWith(path: readonly Pt[], on: PenAnchor | undefined, item: AnyThing, el: HTMLElement): Pt[] {
  const now = on && (on.words ? around(everyPlaceOf(el, on.words)[on.nth] ?? []) ?? wholeOf(item, el) : wholeOf(item, el));
  if (!on || !now) return [...path];
  const [x, y, w, h] = on.box, by = (a: number, b: number) => Math.min(3, Math.max(0.35, a > 1 && b > 1 ? b / a : 1)), kx = by(w, now.w), ky = by(h, now.h);
  return path.map(([px, py]) => [now.x + (px - x) * kx, now.y + (py - y) * ky]);
}

/** The words that lie in a box, as they read, and where they are. Of a formula, its glyphs. */
export function wordsAt(el: HTMLElement, box: Box, most = 80): { text: string; box: Box } | null {
  const o = el.getBoundingClientRect(), k = scaleOf(el);
  const hits: { text: string; box: Box }[] = [];
  const look = (text: string, r: DOMRect) => {
    const b = { x: (r.left - o.left) / k, y: (r.top - o.top) / k, w: r.width / k, h: r.height / k };
    const x = b.x + b.w / 2, y = b.y + b.h / 2;
    if (b.w && x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.h) hits.push({ text, box: b });
  };
  const display = el.querySelector(".bd-formula-tex");
  if (display) {
    display.querySelectorAll(".katex-html *").forEach((n) => {
      for (const c of n.childNodes) if (c instanceof Text && c.data.trim()) { const r = document.createRange(); r.selectNodeContents(c); look(c.data.trim(), r.getBoundingClientRect()); }
    });
  } else {
    for (const { node, text } of piecesOf(el)) {
      if (node instanceof HTMLElement) { look(`$${text}$`, node.getBoundingClientRect()); continue; }
      // Languages that don't put spaces between words are cut where the browser would break them.
      for (const { segment, index } of new Intl.Segmenter(undefined, { granularity: "word" }).segment(text)) {
        if (!segment.trim()) continue;
        const r = document.createRange();
        r.setStart(node, index);
        r.setEnd(node, index + segment.length);
        look(segment, r.getBoundingClientRect());
      }
    }
  }
  if (!hits.length) return null;
  let text = "";
  hits.forEach((h, i) => {
    const last = hits[i - 1];
    // A space where there is room for one on the page, and at a new line.
    const apart = last && (h.box.x - last.box.x - last.box.w > last.box.h * 0.12 || h.box.y > last.box.y + last.box.h * 0.7);
    text += (apart && !display ? " " : "") + h.text;
  });
  return { text: text.length > most ? `${text.slice(0, most - 3)}...` : text, box: around(hits.map((h) => h.box))! };
}
