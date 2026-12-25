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

/** The start of a text, up to `max` characters, ended where a sentence does if that isn't too early. */
export function startOf(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = Math.max(cut.lastIndexOf("\n"), ...[...cut.matchAll(/[.!?](?=\s)|[。！？]/gu)].slice(-1).map((m) => m.index + 1));
  return (end > max * 0.5 ? cut.slice(0, end) : cut.slice(0, Math.max(cut.lastIndexOf(" "), max * 0.8))).trimEnd();
}

/** Whether all of it goes into `max` characters. */
export const fits = (ps: Passage[], max: number) => sizeOf(ps) + ps.length * 6 <= max;

/** Every section gets at least this much of its start in the plan. */
const LEAST = 400;
const CONTENTS_SHARE = 0.2;

/**
 * What a plan is made from: the whole document while it fits into `max` characters. A longer one gives its contents, with
 * the page each part starts on, and then the start of each part: as many levels of headings as leave every part LEAST
 * characters, and more for the longer parts.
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
  // A document without headings gives something from every part of it all the same.
  const cut = parts.length < 4 ? slices(ps, Math.min(40, Math.floor(room / 1_500))) : parts;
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
