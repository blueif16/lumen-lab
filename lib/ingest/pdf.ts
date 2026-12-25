// A PDF → its text in reading order with its headings, and its pictures. Read on the server without a browser: unpdf is a
// build of Mozilla's PDF.js made for serverless runtimes (no worker file, no native code), so it runs the same here and in
// a Vercel function. Pictures are re-encoded with sharp, which the app already uses.
//
// A PDF only says where each piece of text is drawn and in which font, not what is a heading or a paragraph. So:
//   lines       pieces of text on one baseline, with raised and lowered characters, fractions and table rows (./lines.ts)
//   furniture   running headers, footers and page numbers: the same line at the top or foot of many pages, dropped
//   paragraphs  lines of one size and weight, closer together than the usual gap between paragraphs
//   headings    short paragraphs larger than the body text, short bold ones on a line of their own, and any that match
//               the document's bookmarks. Their sizes give their levels; the largest on page 1 is the title
//   pictures    images drawn big enough to be content, placed before the first paragraph below them, with their caption
// Some pages can't be read this way: a scan is a picture of a page, some pages are drawings with no text at all, and a page
// of formulas loses what stands above and below what. They are listed in `look`, for whoever can look at the page itself
// (lib/passages/look.ts).
import { createHash } from "node:crypto";
import sharp from "sharp";
import { extractImages, extractOutline, getDocumentProxy, getMeta, getResolvedPDFJS } from "unpdf";
import { PICTURE_SIDE, type DocBlock, type DocumentPicture, type PageToSee, type ReadDocument } from "./document";
import { boxOf, shapesOf, times, type Box, type Matrix } from "./drawings";
import { inReadingOrder, toLines, withDrawings, type Formulas, type Line, type Piece } from "./lines";
import { BadFile } from "./pptx";
import { fromTheRight, mirror, mirrored, uprightOf } from "./upright";
import { MATERIAL_BYTES } from "../roadmap/source";

export { toLines } from "./lines";

export const PDF_LIMITS = {
  bytes: MATERIAL_BYTES,
  /** Pages read. A longer document is read up to here. */
  pages: 2_000,
  pictures: 100,
  /** Stop reading more pages after this long; what was read is kept. An 875-page book takes about 15 s on a quiet machine. */
  ms: 150_000,
  /** Pixels in one image, so a declared size can't take gigabytes. */
  imagePixels: 16_000_000,
};

export type PdfBlock = DocBlock & { page: number };
export type PdfPicture = DocumentPicture & { page: number };
export interface PdfDocument extends ReadDocument {
  pages: number;
  read: number;
  blocks: PdfBlock[];
  pictures: PdfPicture[];
  /** Pages that are a picture of a page with no text: scans. */
  scanned: number[];
}

/** What a font's name says: that it's bold, that it's made for formulas, that it holds tall brackets and large operators. */
const BOLD = /bold|black|heavy|demi|medi(?!um)/i;
const MATH = /^(cm(mi|sy|ex|bsy|mib)|msam|msbm|eu[fsr]m|rsfs|symbol|mt(mi|sy|ex)|wasy|stmary|[tp]x(sy|ex|mi))|math|stix.*(siz|var)/i;
/** TeX's italic letters for formulas, where some PDFs don't say which character a few of its codes stand for. */
const TEX_ITALIC = /^cm(mi|bmi|mib)/i;
const fromTex = (s: string) => s.replace(/[\u000b-\u001f`]/g, (c) => (c === "`" ? "ℓ" : "αβγδϵζηθικλμνξπρστυφχ"[c.charCodeAt(0) - 0x0b]));
/** TeX's font of signs has no digits: a "6" in it is the stroke through ≠. */
const TEX_SIGNS = /^(cmb?sy|mtsy|[tp]xsy)/i;
const TALL = /^(cmex|mtex|euex|[tp]xex)|(size[1-4]|siz\w*sym)/i;

/* ---------- running headers, footers and page numbers ---------- */

const PAGE_NUMBER = /^(page\s*|p\.\s*|seite\s*|-\s*)?\d{1,4}(\s*(of|\/|von)\s*\d{1,4})?(\s*-)?$/i;
/** What makes two lines the same one again. Large words are a heading, and "Problem 1" on one page isn't "Problem 2" on the next. */
const furnitureKey = (l: Line, body: number) => (l.size >= body * 1.12 && /\p{L}{2}/u.test(l.text) ? l.text.toLowerCase() : l.text.toLowerCase().replace(/\d+/g, "#"));

/**
 * Lines in the top or bottom margin that come back on many pages, and page numbers there. The margin is the page's outer
 * 9%, and also its first or last line within the outer 20%: some layouts leave a wide margin around their headers.
 */
export function dropFurniture(lines: Line[], pages: number): Line[] {
  const edge = new Map<number, { top: number; foot: number }>();
  for (const l of lines) {
    const e = edge.get(l.page) ?? { top: -Infinity, foot: Infinity };
    edge.set(l.page, { top: Math.max(e.top, l.y), foot: Math.min(e.foot, l.y) });
  }
  const inMargin = (l: Line) => {
    const [at, e] = [l.y / l.pageHeight, edge.get(l.page)!];
    return at > 0.91 || at < 0.09 || (at > 0.8 && l.y >= e.top - 1) || (at < 0.2 && l.y <= e.foot + 1);
  };
  const body = bodySize(lines);
  const keyOf = (l: Line) => furnitureKey(l, body);
  const seen = new Map<string, Set<number>>();
  for (const l of lines) if (inMargin(l)) seen.set(keyOf(l), (seen.get(keyOf(l)) ?? new Set()).add(l.page));
  // A running header is often its chapter's name, so in a long document it comes back on far fewer than all pages, but on
  // most of those it runs over. A word that only happens to begin a page now and then ("Solution") doesn't.
  const often = Math.max(2, Math.min(5, Math.ceil(pages * 0.3)));
  const running = new Set([...seen].filter(([, on]) => on.size >= often && on.size >= 0.3 * (Math.max(...on) - Math.min(...on) + 1)).map(([key]) => key));
  return lines.filter((l) => !inMargin(l) || !(PAGE_NUMBER.test(l.text) || running.has(keyOf(l))));
}

/* ---------- paragraphs and headings ---------- */

const ENDS_SENTENCE = /[.!?:;。！？：；]["”’)」]?$/;
interface Para { lines: Line[]; text: string; size: number; bold: boolean; page: number; pageEnd: number; top: number; bottom: number }

/** A bullet of any shape, or "1." or "(a)". */
const LIST_ITEM = /^([^\p{L}\p{N}\s"'(“‘\[]|\(?\d{1,2}[.)]|\(?[a-z][.)])\s/u;
/** No bullet: a formula whose line begins with a large sign. */
const OPERATOR_FIRST = /^[∑∏∐∫∮⋃⋂√]/u;
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : 0);

/** The size most of the characters have. */
function bodySize(lines: Line[]): number {
  const chars = new Map<number, number>();
  for (const l of lines) chars.set(l.size, (chars.get(l.size) ?? 0) + l.text.length);
  return [...chars].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 12;
}

/** Scripts that put no space between words, so a line's end isn't one either. */
const UNSPACED = "[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}\\p{Script=Khmer}\\p{Script=Lao}，。、；：？！（）《》「」]";
const [ENDS_UNSPACED, STARTS_UNSPACED] = [new RegExp(`${UNSPACED}$`, "u"), new RegExp(`^${UNSPACED}`, "u")];
/** A word broken at the end of a line is joined again: "photo-" + "synthesis". */
const join = (a: string, b: string) => (/\p{Ll}-$/u.test(a) && /^\p{Ll}/u.test(b) ? a.slice(0, -1) + b : ENDS_UNSPACED.test(a) && STARTS_UNSPACED.test(b) ? a + b : `${a} ${b}`);
/** The dots that lead to a page number in a table of contents. */
const LEADERS = /(\s?[.·…]){4,}\s*/g;

export function toParagraphs(lines: Line[]): Para[] {
  const body = bodySize(lines);
  // The usual distance from one line of body text to the next; a paragraph break is clearly more.
  const gaps: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    const [a, b] = [lines[i - 1], lines[i]];
    const gap = a.y - b.y;
    if (a.page === b.page && a.size === body && b.size === body && gap > body * 0.9 && gap < body * 3) gaps.push(gap);
  }
  const usual = median(gaps) || body * 1.25;
  // Larger text has its lines further apart.
  const limit = (size: number) => Math.max(usual * 1.2, usual + body * 0.3) * Math.max(1, size / body);
  const paras: Para[] = [];
  let p: Para | null = null;
  for (const l of lines) {
    const gap = p ? p.bottom - l.y : 0;
    const sameLook = p && Math.abs(l.size - p.size) <= 0.6 && l.bold === p.bold;
    // A table goes on over a page break with a row that has as many cells.
    const cells = (row: string) => row.split(" | ").length;
    if (p?.lines.at(-1)!.table && l.row && l.page === p.pageEnd + 1 && cells(l.row) === cells(p.text.split("\n")[0])) {
      p.lines.push({ ...l, table: true });
      p.text += `\n${l.row}`;
      p.pageEnd = l.page;
      p.bottom = l.y;
      continue;
    }
    // A paragraph carries on over a page break when it hadn't finished its sentence. A heading doesn't: on slides kept as a
    // PDF the next page begins with one too.
    const carriesOn = p && l.size <= body * 1.08 && l.page === p.pageEnd + 1 && sameLook && !ENDS_SENTENCE.test(p.text);
    // Or from the foot of one column to the top of the next.
    const nextColumn = p && l.size <= body * 1.08 && l.page === p.pageEnd && sameLook && l.y > p.bottom + 4 * l.size && l.x > p.lines.at(-1)!.x + 6 * l.size && !ENDS_SENTENCE.test(p.text);
    const goesOn = p && sameLook && !l.table && !l.drawing && !p.lines.at(-1)!.table && !(LIST_ITEM.test(l.text) && !OPERATOR_FIRST.test(l.text)) && (carriesOn || nextColumn || (l.page === p.pageEnd && gap > 0 && gap <= limit(l.size)));
    if (p && goesOn) {
      p.lines.push(l);
      p.text = join(p.text, l.text);
      p.bottom = l.y;
      p.pageEnd = l.page;
      continue;
    }
    if (p) paras.push(p);
    p = { lines: [l], text: l.text, size: l.size, bold: l.bold, page: l.page, pageEnd: l.page, top: l.y + l.size, bottom: l.bottom ?? l.y };
  }
  if (p) paras.push(p);
  for (const q of paras) if (LEADERS.test(q.text)) q.text = q.text.replace(LEADERS, " … ").trim();
  return paras;
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

interface Outline { title: string; items: Outline[] }
function outlineLevels(items: Outline[], depth = 1, out = new Map<string, number>()): Map<string, number> {
  for (const i of items) {
    if (norm(i.title) && !out.has(norm(i.title))) out.set(norm(i.title), Math.min(3, depth));
    outlineLevels(i.items, depth + 1, out);
  }
  return out;
}

/** What a formula has of letters beside each other: indices such as E_{kin}, and the names of functions. */
const NO_WORDS = /[_^]\{[^{}]*\}|(?<!\p{L})(a?(sin|cos|tan)h?|log|ln|exp|lim|max|min|sup|inf|det)(?!\p{L})/gu;

/** What says that something is something, and the words there are beside it when that is more than a formula: mgh and nRT are none. */
const RELATION = /[=≈≠≤≥→⇌]/u, WORDS = /\p{L}{4}|\p{Lo}{2}|\p{L}{3}\s+\p{L}{3}/u;
/** Whether text says something in words. */
const hasWords = (s: string) => (RELATION.test(s) ? WORDS : /\p{L}{2}/u).test(s.replace(NO_WORDS, " "));

/** Which paragraphs are headings, at which level, and which one is the title. */
export function findHeadings(paras: Para[], outline: Map<string, number> = new Map()): { title: string | null; blocks: (PdfBlock & { para: Para })[] } {
  const body = bodySize(paras.flatMap((p) => p.lines));
  const wordy = (p: Para) => p.lines.length <= 3 && p.text.length <= 160 && hasWords(p.text) && !p.lines[0].table && !p.lines[0].drawing;
  const short = (p: Para) => wordy(p) && !LIST_ITEM.test(p.text);
  // "1. Introduction" looks like a list item. It's a heading when it is larger than the text, or as bold as the others and
  // has text of its own under it, which the items of a list don't: the next item follows at once.
  const numbered = (p: Para) => wordy(p) && /^\(?\d{1,2}[.)]\s+\p{Lu}|^\d{1,2}[.)]\s*\p{Script=Han}/u.test(p.text);
  const opens = new Set(paras.filter((p, i) => numbered(p) && paras[i + 1] && !LIST_ITEM.test(paras[i + 1].text)));
  // The labels in a drawing are short and large too, but the same ones come back, in several sizes or in one that no text
  // follows. The name of an author has an address under it.
  const seen = new Map<string, number[]>();
  for (const p of paras) if (wordy(p)) seen.set(norm(p.text), [...(seen.get(norm(p.text)) ?? []), p.size]);
  const person = new Set(paras.filter((p, i) => p.page === paras[0]?.page && paras[i + 1]?.text.length < 160 && /\S@\S+\.\w/.test(paras[i + 1].text)));
  const larger = (p: Para) => (short(p) || opens.has(p)) && p.size >= body * 1.12;
  const leads = new Set(paras.filter((p, i) => larger(p) && paras.slice(i + 1, i + 4).some((q) => !larger(q) && q.text.length >= 60 && q.page <= p.page + 1)).map((p) => p.size));
  const label = (p: Para) => person.has(p) || (wordy(p) && seen.get(norm(p.text))!.length > 1 && (!leads.has(p.size) || seen.get(norm(p.text))!.some((s) => Math.abs(s - p.size) > 0.6)));
  const bySize = (p: Para) => larger(p) && !label(p);
  const byWeight = (p: Para) => (short(p) || opens.has(p)) && !label(p) && p.bold && p.size >= body * 0.95 && p.text.length <= 100 && !/[.,;:]$/.test(p.text);
  const sizes = [...new Set(paras.filter(bySize).map((p) => p.size))].sort((a, b) => b - a);

  // The title: the largest text on the first page, when nothing else in the document is as large.
  let title: Para | null = null;
  const first = paras.find((p) => p.page === paras[0]?.page && bySize(p));
  if (first && first.size === sizes[0] && paras.filter((p) => bySize(p) && p.size === sizes[0]).length === 1) title = first;
  const levels = sizes.filter((s) => !title || s !== title.size);
  // Bookmarks often have the title as their one top entry, with the headings under it.
  const lift = (title && outline.get(norm(title.text))) || 0;

  // Headings that look the same but are numbered 3.1 and 3.1.1 stand at different levels.
  const deep = (p: Para) => /^\d{1,2}((?:\.\d{1,2})*)\.?\s/.exec(p.text)?.[1].split(".").length ?? null;
  const lookOf = (p: Para) => (bySize(p) ? p.size : 0);
  const shallowest = new Map<number, number>();
  for (const p of paras) { const d = bySize(p) || byWeight(p) ? deep(p) : null; if (d) shallowest.set(lookOf(p), Math.min(d, shallowest.get(lookOf(p)) ?? d)); }
  const under = (p: Para) => (deep(p) ?? 0) - (shallowest.get(lookOf(p)) ?? deep(p) ?? 0);

  const blocks = paras.filter((p) => p !== title).map((p) => {
    const marked = outline.get(norm(p.text));
    const level = marked && wordy(p) ? Math.max(1, marked - lift)
      : bySize(p) ? Math.min(3, levels.indexOf(p.size) + 1 + Math.max(0, under(p)))
      : byWeight(p) ? Math.min(3, levels.length + 1 + Math.max(0, under(p)))
      : 0;
    return { kind: level ? "heading" as const : "text" as const, level, text: p.text, page: p.page, ...(p.pageEnd > p.page && { pageEnd: p.pageEnd }), para: p };
  });
  // The top level in use is level 1.
  const top = Math.min(...blocks.filter((b) => b.level).map((b) => b.level));
  if (Number.isFinite(top) && top > 1) for (const b of blocks) if (b.level) b.level -= top - 1;
  return { title: title?.text ?? null, blocks };
}

/* ---------- pictures ---------- */

const CAPTION = /^(fig(ure|\.)?|table|tab\.|chart|diagram|graph|photo|image|plate|map|illustration|abb(ildung|\.)?|tabelle|bild|figura|tableau|tabla|图|表)\s*[\dIVXivx]*\s*[.:\-–—]?\s*/i;

/** A stencil (an image mask) comes out black where it paints: nothing to show on a slide. */
function isStencil(rgba: Uint8Array): boolean {
  const step = Math.max(4, Math.floor(rgba.length / 4 / 2000) * 4);
  for (let i = 0; i < rgba.length; i += step) if (rgba[i + 3] > 0 && (rgba[i] > 8 || rgba[i + 1] > 8 || rgba[i + 2] > 8)) return false;
  return true;
}

interface Found { page: number; bounds: { x: number; y: number; width: number; height: number }; width: number; height: number; webp: Buffer; hash: string }

/* ---------- the whole document ---------- */

/** A page with this many scraps of formulas left over has lost what they say. One with this many parts over each other reads badly. One part that is known to have come apart is enough. */
const SCRAPS = 3;
const STACKED = 14;
/** Less text than this is no page of text: a page number, or a word on a drawing. */
const NO_TEXT = 20;

/** Whether the document's own hidden title names what is in it: it is often left over from the file it was copied from. */
function fits(title: string, blocks: { text: string; page: number }[]): boolean {
  const words = norm(title).split(" ").filter((w) => w.length > 3 || !/^\p{Script=Latin}+$/u.test(w));
  const start = norm(blocks.filter((b) => b.page <= 3).map((b) => b.text).join(" "));
  return words.length > 0 && words.filter((w) => start.includes(w)).length >= words.length * 0.6;
}

/** Reads the text, headings and pictures of a PDF. Throws BadFile for a file that isn't a PDF we can open. */
export async function readPdf(data: Uint8Array, limits = PDF_LIMITS): Promise<PdfDocument> {
  if (data.length > limits.bytes) throw new BadFile("too large");
  if (Buffer.from(data.subarray(0, 1024)).indexOf("%PDF-") < 0) throw new BadFile("not a PDF");
  // PDF.js takes the bytes over, so it gets a copy.
  const pdf = await getDocumentProxy(new Uint8Array(data), { verbosity: 0, fontExtraProperties: true, maxImageSize: limits.imagePixels })
    .catch((e: Error) => { throw new BadFile(e?.name === "PasswordException" ? "protected by a password" : `can't be opened: ${e?.message ?? e}`); });
  const { OPS } = await getResolvedPDFJS();
  const DRAWS = new Set<number>([OPS.constructPath, OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintImageXObjectRepeat, OPS.shadingFill]);
  const started = performance.now();
  try {
    const pages = pdf.numPages;
    const lines: Line[] = [];
    const found: Found[] = [];
    const scanned: number[] = [];
    const look: PageToSee[] = [];
    const drawings = new Map<number, Box[]>();
    const blank: number[] = [];
    let read = 0;
    for (let n = 1; n <= Math.min(pages, limits.pages); n++) {
      if (performance.now() - started > limits.ms) break;
      // Reading a page keeps the process to itself; others on this server get their turn between two.
      await new Promise((r) => setImmediate(r));
      const page = await pdf.getPage(n);
      // The images first: drawing the page's operators loads its fonts, whose names say which text is bold.
      const images = found.length < limits.pictures * 2 ? await extractImages(pdf, n).catch((e) => {
        console.warn(`[pdf] page ${n}: its pictures couldn't be read:`, String(e).split("\n")[0]);
        return [];
      }) : [];
      const drawn = await page.getOperatorList().catch(() => null);
      const content = await page.getTextContent();
      const texts = content.items.filter((it) => "str" in it);
      const { matrix, width: w, height: h } = uprightOf(texts, page.view);
      const right = fromTheRight(texts);
      const turned: Matrix = right ? times(mirror(w), matrix) : matrix;
      const shapes = drawn && shapesOf(drawn, OPS, { width: w, height: h }, turned);
      if (shapes) drawings.set(n, shapes.drawings);
      const boundsOf = ({ x, y, width, height }: Found["bounds"]) => { const b = boxOf(turned, [x, y, x + width, y + height]); return { x: b.x, y: b.y, width: b.end - b.x, height: b.top - b.y }; };
      const fonts = new Map<string, { bold: boolean; math: boolean; tall: boolean; tex: boolean; signs: boolean }>();
      const fontOf = (font: string) => {
        if (!fonts.has(font)) {
          const face = page.commonObjs.has(font) ? (page.commonObjs.get(font) as { name?: string; bold?: boolean; black?: boolean }) : null;
          const name = (face?.name ?? "").replace(/^[A-Z]{6}\+/, "");
          fonts.set(font, { bold: !!face && (!!face.bold || !!face.black || BOLD.test(name)), math: MATH.test(name), tall: TALL.test(name), tex: TEX_ITALIC.test(name), signs: TEX_SIGNS.test(name) });
        }
        return fonts.get(font)!;
      };
      // Text that is turned another way than the page's own is a watermark or a note in the margin, such as arXiv's id up the side of a paper.
      const pieces: Piece[] = texts.flatMap((it) => {
        const t = times(matrix, it.transform as Matrix);
        if (Math.abs(t[1]) + Math.abs(t[2]) >= 0.1 * Math.abs(t[0])) return [];
        const { tex, signs, ...font } = fontOf(it.fontName);
        return [{ str: tex ? fromTex(it.str) : signs ? it.str.replaceAll("6", "\u0338") : it.str, x: t[4], y: t[5], width: it.width, eol: it.hasEOL, size: Math.hypot(t[2], t[3]) || it.height, ...font }];
      });
      const formulas: Formulas = { stacked: 0, scraps: 0, apart: 0 };
      const own = toLines(right ? mirrored(pieces, w) : pieces, n, h, formulas, shapes ?? {});
      lines.push(...own);
      const textChars = own.reduce((s, l) => s + l.text.length, 0);
      const shares = images.map((img) => (img.bounds.width * img.bounds.height) / (w * h));
      // The text on a scan is a stamp or a page number: less than a page has.
      if (textChars < 200 && shares.some((s) => s > 0.8)) { scanned.push(n); look.push({ page: n, why: "scan", bare: true }); }
      else if (textChars < NO_TEXT) { if (drawn?.fnArray.some((f) => DRAWS.has(f))) look.push({ page: n, why: "drawn", bare: true }); else blank.push(n); }
      else if (formulas.apart || formulas.scraps >= SCRAPS || formulas.stacked >= STACKED) look.push({ page: n, why: "formulas", much: 4 * (formulas.apart + formulas.scraps) + formulas.stacked });
      for (const [i, img] of images.entries()) {
        const share = shares[i];
        // A page that is one picture is a scan, also when a program has put its words behind it, or has a background.
        if (share > 0.8) continue;
        if (img.width < 64 || img.height < 64 || share < 0.015 || isStencil(img.data)) continue;
        if (found.length >= limits.pictures * 2) break;
        const hash = createHash("sha1").update(img.data).digest("hex");
        const same = found.find((f) => f.hash === hash);
        const webp = same?.webp ?? await sharp(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength), { raw: { width: img.width, height: img.height, channels: 4 } })
          .resize({ width: PICTURE_SIDE, height: PICTURE_SIDE, fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
        const scale = Math.min(1, PICTURE_SIDE / Math.max(img.width, img.height));
        found.push({ page: n, bounds: boundsOf(img.bounds), width: Math.round(img.width * scale), height: Math.round(img.height * scale), webp, hash });
      }
      page.cleanup();
      read = n;
    }

    // The same shapes at the same place on several pages are a logo or an ornament.
    const spot = (b: Box) => [b.x, b.y, b.end, b.top].map((v) => Math.round(v / 2)).join(" ");
    const placed = new Map<string, number>();
    for (const own of drawings.values()) for (const b of own) placed.set(spot(b), (placed.get(spot(b)) ?? 0) + 1);
    const byPage = Map.groupBy(dropFurniture(lines, read), (l) => l.page);
    const ordered: Line[] = [];
    for (let n = 1; n <= read; n++) {
      const own = inReadingOrder(byPage.get(n) ?? []);
      const overPicture = (b: Box) => found.some((f) => f.page === n && Math.min(b.end, f.bounds.x + f.bounds.width) - Math.max(b.x, f.bounds.x) > 0.5 * (b.end - b.x) && Math.min(b.top, f.bounds.y + f.bounds.height) - Math.max(b.y, f.bounds.y) > 0.5 * (b.top - b.y));
      const real = (drawings.get(n) ?? []).filter((b) => (placed.get(spot(b))! < 3 || read < 3) && !overPicture(b));
      if (!own.length || !real.length) { ordered.push(...own); continue; }
      const marked = withDrawings(own, real, n, own[0].pageHeight);
      ordered.push(...marked.lines);
      if (marked.marked && !look.some((l) => l.page === n)) look.push({ page: n, why: "drawn" });
    }
    look.sort((a, b) => a.page - b.page);

    const outline = outlineLevels(await extractOutline(pdf).catch(() => []));
    const { title: heading, blocks: all } = findHeadings(toParagraphs(ordered), outline);
    const info = (await getMeta(pdf).catch(() => null))?.info as { Title?: string } | undefined;
    const fileTitle = info?.Title?.trim();
    const realTitle = fileTitle && fits(fileTitle, all) && !/^(microsoft (word|powerpoint) - |untitled\b|document\d*$|slide\s*\d+$)|\.(docx?|pdf|tex|pptx?|odt|pages|rtf|txt|indd)$/i.test(fileTitle) ? fileTitle : null;

    // A logo or a rule that comes back on many pages is decoration.
    const pagesOf = new Map<string, Set<number>>();
    for (const f of found) pagesOf.set(f.hash, (pagesOf.get(f.hash) ?? new Set()).add(f.page));
    const kept = found.filter((f) => (pagesOf.get(f.hash)!.size < 3 || read < 3)).filter((f, i, list) => list.findIndex((g) => g.hash === f.hash) === i);

    const pictures: PdfPicture[] = [];
    const captions = new Set<number>();
    for (const f of kept.slice(0, limits.pictures)) {
      // Before the first paragraph of its page whose top is below the picture's bottom; else after the page's last one.
      let before = all.findIndex((b) => b.page === f.page && b.para.top <= f.bounds.y + 2);
      if (before < 0) before = all.findIndex((b) => b.page > f.page);
      if (before < 0) before = all.length;
      const near = (b: (typeof all)[number] | undefined, below: boolean) => !!b && b.page === f.page && b.kind === "text" && CAPTION.test(b.text) && b.text.length <= 400
        && (below ? f.bounds.y - b.para.top < b.para.size * 3 : b.para.bottom - (f.bounds.y + f.bounds.height) < b.para.size * 3);
      const at = near(all[before], true) ? before : near(all[before - 1], false) ? before - 1 : -1;
      if (at >= 0) captions.add(at);
      pictures.push({ page: f.page, width: f.width, height: f.height, webp: f.webp, caption: at >= 0 ? all[at].text : "", before });
    }
    // Captions go with their picture, so the text doesn't say them twice. Indexes move with the blocks taken out.
    const blocks: PdfBlock[] = [];
    const shift: number[] = [];
    all.forEach((b, i) => {
      shift[i] = blocks.length;
      if (!captions.has(i)) blocks.push({ kind: b.kind, level: b.level, text: b.text, page: b.page, ...(b.pageEnd && { pageEnd: b.pageEnd }) });
    });
    shift[all.length] = blocks.length;
    for (const p of pictures) p.before = shift[p.before];
    pictures.sort((a, b) => a.before - b.before || a.page - b.page);

    if (read < pages) console.warn(`[pdf] read ${read} of ${pages} pages`);
    console.log(`[pdf] ${read} pages, ${blocks.length} blocks, ${pictures.length} pictures, ${scanned.length} scanned pages, ${look.length - scanned.length} more to look at, in ${((performance.now() - started) / 1000).toFixed(1)} s`);
    return { title: heading ?? realTitle, pages, read, blocks, pictures, scanned, look, blank, original: data, ...(kept.length > limits.pictures && { morePictures: kept.length - limits.pictures }) };
  } finally {
    await pdf.loadingTask.destroy().catch(() => {});
  }
}
