// Passages → the text a prompt gets: headings as "## …", a "[Page 4]" line wherever a page starts, "[…]" where something is
// left out. The page is said again after every gap, so nothing that is left out can part a text from its page.
import { headingOf, SECTION_SEP, type Passage } from "./types";

export const GAP = "[…]";
type Shown = Pick<Passage, "n" | "page" | "pageEnd" | "section" | "level" | "text"> & { /** Its end was cut off. */ cut?: boolean };

/** "p. 12" or "pp. 12–13"; "" without pages. */
export const pagesOf = (p: Pick<Passage, "page" | "pageEnd">) => (p.page === null ? "" : p.pageEnd !== null && p.pageEnd !== p.page ? `pp. ${p.page}–${p.pageEnd}` : `p. ${p.page}`);
/** "2, 4–6, 9" */
export function ranges(pages: number[]): string {
  const out: [number, number][] = [];
  for (const p of [...new Set(pages)].sort((a, b) => a - b)) if (out.length && out.at(-1)![1] === p - 1) out.at(-1)![1] = p; else out.push([p, p]);
  return out.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(", ");
}

/**
 * What stands before a page's number in the languages of our courses. Chinese and Japanese have a word on both sides, and
 * 第3章 is a chapter.
 */
const PAGE_MARK = /(?<!\p{L})(?:pp?\.|pages?|pg\.|S\.|Seiten?|págs?\.|páginas?|pagin[ae]|str\.|стр\.|с\.|p(?=\d))(?=\s*\d)|第(?=\s*\d{1,4}(?:\s*[-–—~至到]\s*\d{1,4})?\s*(?:页|頁|ページ))/giu;
const PAGES_AFTER = /\s*(\d{1,4})(?:\s*[-–—~至到]\s*(\d{1,4}))?(?:\s*(?:,|、|，|&|and|und|et|y|и)\s*(?=\d))?/uy;

/** The pages a text names, each mark with those behind it: "pp. 4–6, 9" → [[4, 5, 6, 9]]. A range is followed for `most` pages. */
export function pagesNamedIn(text: string, most = 20): { at: number; pages: number[] }[] {
  return [...text.matchAll(PAGE_MARK)].map((m) => {
    const pages: number[] = [];
    PAGES_AFTER.lastIndex = m.index + m[0].length;
    for (let r = PAGES_AFTER.exec(text); r; r = PAGES_AFTER.exec(text)) {
      const from = Number(r[1]), to = Math.min(Number(r[2] ?? from), from + most);
      for (let n = from; n <= Math.max(from, to); n++) pages.push(n);
    }
    return { at: m.index, pages };
  });
}

/** `ps` in the document's order. `all`: every passage of the document, to know where something is missing between two. */
export function toText(ps: Shown[], all: Pick<Passage, "n">[]): string {
  const next = new Map(all.map((p, i) => [p.n, all[i + 1]?.n]));
  const parts: string[] = [];
  let page: number | null = null;
  let last: Shown | null = null;
  for (const p of ps) {
    const follows = last ? next.get(last.n) === p.n && !last.cut : all[0]?.n === p.n;
    if (!follows) { parts.push(GAP); page = null; }
    if (p.page !== null && p.page !== page) parts.push(`[Page ${p.page}]`);
    page = p.page;
    // After a gap the heading is said again, so that the text isn't without one.
    if (p.section && (p.level || !follows)) parts.push(`${"#".repeat((p.level ?? depth(p)) + 1)} ${headingOf(p)}`);
    if (p.text) parts.push(p.text);
    last = p;
  }
  if (last && (last.cut || next.get(last.n) !== undefined)) parts.push(GAP);
  return parts.join("\n\n");
}
const depth = (p: Pick<Passage, "section">) => Math.min(3, p.section.split(SECTION_SEP).length);

const length = (p: Pick<Passage, "text" | "section" | "level">) => p.text.length + (p.level ? headingOf(p).length + 6 : 0) + 4;
export const sizeOf = (ps: Pick<Passage, "text" | "section" | "level">[]) => ps.reduce((n, p) => n + length(p), 0);

/** The place at `at` or one before it where a text can be cut: never inside a character that takes two places, such as 𝑚 or 𠀀. Half of one can't be read back from the database. */
export const cutAt = (text: string, at: number) => { const i = Math.floor(at); return i > 0 && i < text.length && /[\ud800-\udbff]/.test(text[i - 1]) ? i - 1 : i; };

/** The start of a text, up to `max` characters, ended where a sentence does if that isn't too early. */
export function startOf(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, cutAt(text, max));
  const end = Math.max(cut.lastIndexOf("\n"), ...[...cut.matchAll(/[.!?](?=\s)|[。！？]/gu)].slice(-1).map((m) => m.index + 1));
  return (end > max * 0.5 ? cut.slice(0, end) : cut.slice(0, cutAt(cut, Math.max(cut.lastIndexOf(" "), max * 0.8)))).trimEnd();
}

/** Whether all of it goes into `max` characters. */
export const fits = (ps: Passage[], max: number) => sizeOf(ps) + ps.length * 6 <= max;

/** Every section gets at least this much of its start in the plan. */
const LEAST = 400;
const CONTENTS_SHARE = 0.2;

/**
 * What a plan is made from: the whole document while it fits into `max` characters. A longer one gives its contents, with
 * the page each part starts on, and then the start of each part: as many levels of headings as leave every part LEAST
 * characters, and more for the longer parts, from several places in the longest.
 */
export function planText(all: Passage[], max: number): string {
  const ps = all.filter((p) => p.kind !== "aside");
  if (fits(ps, max)) return toText(ps, ps);

  const heads = ps.filter((p) => p.level);
  const entry = (p: Passage) => `${"  ".repeat(p.level! - 1)}- ${headingOf(p)}${p.page === null ? "" : ` (p. ${p.page})`}`;
  const down = (room: number, cost: (ps: Passage[]) => number) => [3, 2, 1].find((l) => cost(heads.filter((p) => p.level! <= l)) <= room) ?? 0;
  const deep = down(max * CONTENTS_SHARE, (hs) => hs.reduce((n, h) => n + entry(h).length + 1, 0));
  const listed = heads.filter((p) => p.level! <= deep);
  const contents = listed.length > 1 ? `[The document is longer than what is shown here. Its contents, with the page each part starts on:]\n${listed.map(entry).join("\n")}\n[Now the start of each part. ${GAP} marks where text is left out.]` : "";

  let room = max - contents.length;
  const level = down(room, (hs) => (hs.length + 1) * (LEAST + 40));
  const parts: Passage[][] = [];
  for (const p of ps) if (!parts.length || (p.level && p.level <= level)) parts.push([p]); else parts.at(-1)!.push(p);
  // A part of a hundred pages says little by its first few, and a document without headings is one such part: with room for
  // more starts than there are parts, the long ones give several, spread over them.
  const starts = Math.min(40, Math.floor(room / 1_500));
  const each = parts.length < starts ? sizeOf(ps) / starts : Infinity;
  const cut = parts.flatMap((c) => slices(c, Math.max(1, Math.round(sizeOf(c) / each))));
  room -= cut.length * 30;
  const wants = cut.map((c) => sizeOf(c) + 12 * c.length);
  const share = shares(wants, room, Math.min(LEAST, Math.floor(room / cut.length)));

  const shown: Shown[] = [];
  cut.forEach((c, i) => {
    let left = share[i];
    for (const p of c) {
      const need = length(p) + 12;
      if (need <= left) { shown.push(p); left -= need; continue; }
      const text = startOf(p.text, Math.max(0, left - (need - p.text.length)));
      if (text.length > 80 || (!shown.includes(c[0]) && p === c[0])) shown.push({ ...p, text, cut: true });
      break;
    }
  });
  return [contents, toText(shown, ps)].filter(Boolean).join("\n\n");
}

/** `n` runs of passages of about the same length. */
export function slices(ps: Passage[], n: number): Passage[][] {
  const each = sizeOf(ps) / Math.max(1, n);
  const out: Passage[][] = [];
  let size = Infinity;
  for (const p of ps) {
    if (size >= each && out.length < n) { out.push([]); size = 0; }
    out.at(-1)!.push(p);
    size += length(p);
  }
  return out;
}

/** Divides `room`: `least` for each, then in proportion to what each still wants; nobody gets more than they want. */
function shares(wants: number[], room: number, least: number): number[] {
  const out = wants.map((w) => Math.min(w, least));
  let left = room - out.reduce((a, b) => a + b, 0);
  for (let round = 0; round < 8 && left > 50; round++) {
    const open = wants.reduce((n, w, i) => n + w - out[i], 0);
    if (open <= 0) break;
    const by = Math.min(1, left / open);
    wants.forEach((w, i) => { const more = (w - out[i]) * by; out[i] += more; left -= more; });
  }
  return out.map(Math.floor);
}
