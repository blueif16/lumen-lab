// A document that was read (lib/ingest/document.ts) → its passages. Every passage is on one page, or is one paragraph that
// goes over from a page to the next, so whatever is picked out of the document later still knows where it stands.
import type { DocBlock } from "../ingest/document";
import { cutAt } from "./text";
import { headingOf, SECTION_SEP, type Passage } from "./types";

/** A passage is closed once it has this many characters: about a paragraph or two, small enough to find one idea in. */
const FULL = 900;
/** A single paragraph longer than this is cut between two of its sentences. A table is cut between two rows. */
const LONGEST = 1_800;
/**
 * The passages of page 12 are numbered from 12 × this on, so what is read off a page's picture later (./look.ts) has its
 * place between them, and all of them stay in order.
 */
export const PER_PAGE = 10_000;
export const STEP = 10;
/** Gives passages their numbers. `after`: the last number that is taken before them. */
export function number(ps: Passage[], after = 0): Passage[] {
  let last = after;
  return ps.map((p) => ({ ...p, n: (last = Math.max(last, (p.page ?? 0) * PER_PAGE) + STEP) }));
}

/** Parts that only list other places to read, thank people, or say where things are. Numbering in front is allowed. */
const NOT_CONTENT = /^(?:[\dA-Z]{1,3}[.)]?\s+)?(references|bibliography|works cited|literature cited|sources|notes and references|footnotes|further reading|external links|see also|acknowledge?ments?|(table of )?contents|index|literatur(verzeichnis)?|quellen(verzeichnis)?|einzelnachweise|weblinks|siehe auch|danksagung|inhalt(sverzeichnis|sübersicht)?|stichwortverzeichnis|références|notes et références|voir aussi|liens externes|pour en savoir plus|bibliographie|remerciements|table des matières|sommaire|referencias|véase también|enlaces externos|bibliografía|agradecimientos|índice|contenido|参考文献|致谢|致謝|参考资料|參考資料|參考文獻|参见|參見|外部链接|外部連結|延伸阅读|延伸閱讀|目录|目錄|索引)$/i;
export const isAside = (heading: string) => NOT_CONTENT.test(heading.trim());

/** Cuts a long text at the ends of sentences, or of rows, into pieces of about `size`. */
export function pieces(text: string, size = FULL, longest = LONGEST): string[] {
  if (text.length <= longest) return [text];
  const table = text.includes("\n") && text.split("\n").every((r) => r.includes(" | "));
  const parts = table ? text.split(/(?<=\n)/) : text.split(/(?<=[.!?。！？…]["”’)」]?\s)|(?<=[。！？])|(?<=\n)/u);
  const out: string[] = [];
  let now = "";
  for (const part of parts) {
    if (now && now.length + part.length > size) { out.push(now.trim()); now = ""; }
    now += part;
    // A sentence without an end, such as a page of numbers.
    while (now.length > longest) {
      const space = now.lastIndexOf(" ", size);
      const cut = space > size / 2 ? space : cutAt(now, size);
      out.push(now.slice(0, cut).trim());
      now = now.slice(cut);
    }
  }
  if (now.trim()) out.push(now.trim());
  return out;
}

/**
 * `marks`: lines of our own that stand before the block with that index, such as "[Picture 2, page 3: …]". `under`: the
 * passage before these blocks, when they are a part of a document and go on under its headings.
 */
export function passagesOf(blocks: DocBlock[], marks: Map<number, { text: string; page: number | null }[]> = new Map(), under?: Pick<Passage, "section" | "kind">): Passage[] {
  const out: Passage[] = [];
  const path: string[] = under?.section ? under.section.split(SECTION_SEP) : [];
  let aside = under?.kind === "aside" ? Math.max(1, path.length) : 0;
  let open: Passage | null = null;
  const close = () => { if (open && (open.text || open.level)) out.push(open); open = null; };
  const begin = (page: number | null, level: number | null) => {
    close();
    open = { n: 0, page, pageEnd: page, section: path.filter(Boolean).join(SECTION_SEP), level, text: "", kind: aside ? "aside" : "text" };
    return open;
  };
  const put = (text: string, page: number | null, pageEnd: number | null) => {
    // Several drawings in a row without a word in them say no more than one.
    if (text === "[drawing]" && open?.text.endsWith(text)) return;
    for (const piece of pieces(text)) {
      let p = open;
      // A heading at the foot of a page belongs to the text that follows it.
      if (p && !p.text && p.level) { if (p.page !== page) { p.page = page; p.pageEnd = page; } }
      else if (!p || p.page !== page || p.pageEnd !== page || p.text.length + piece.length > FULL * 1.35 || p.text.length >= FULL) p = begin(page, null);
      p.text += (p.text ? "\n\n" : "") + piece;
      p.pageEnd = pageEnd;
    }
  };
  for (let i = 0; i <= blocks.length; i++) {
    for (const m of marks.get(i) ?? []) put(m.text, m.page, m.page);
    const b = blocks[i];
    if (!b) break;
    if (b.kind === "heading") {
      const level = Math.min(3, Math.max(1, b.level));
      // An aside goes on until the next heading of its own level or above.
      if (aside && level <= aside) aside = 0;
      if (!aside && isAside(b.text)) aside = level;
      path.length = level - 1;
      // Its own words must not look like the line between two headings.
      path[level - 1] = b.text.replace(/\s+/g, " ").trim().replaceAll(SECTION_SEP, " > ");
      for (let k = 0; k < level - 1; k++) path[k] ??= "";
      begin(b.page, level);
    } else put(b.text, b.page, b.pageEnd ?? b.page);
  }
  close();
  return number(out);
}

/**
 * Pages that are looked at are read in any order, and later than the text around them. So what goes on from the page before
 * may stand under a heading that wasn't the last one after all. This gives the passages that belong under other headings
 * now, with the right ones. `all`: the whole document in its order.
 */
export function resettled(all: Passage[]): Passage[] {
  const out: Passage[] = [];
  const path: string[] = [];
  let aside = 0;
  for (const p of all) {
    if (p.level) {
      if (aside && p.level <= aside) aside = 0;
      if (!aside && isAside(headingOf(p))) aside = p.level;
      for (let k = path.length; k < p.level - 1; k++) path[k] = "";
      path.length = p.level - 1;
      path.push(headingOf(p));
    }
    const section = path.filter(Boolean).join(SECTION_SEP);
    const kind = aside ? "aside" : p.kind === "aside" ? "seen" : p.kind;
    if (section !== p.section || kind !== p.kind) out.push({ ...p, section, kind });
  }
  return out;
}
