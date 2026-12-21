// A PDF → its text in reading order with its headings, and its pictures. Read on the server without a browser: unpdf is a
// build of Mozilla's PDF.js made for serverless runtimes (no worker file, no native code), so it runs the same here and in
// a Vercel function. Pictures are re-encoded with sharp, which the app already uses.
//
// A PDF only says where each piece of text is drawn and in which font, not what is a heading or a paragraph. So:
//   lines       pieces of text on one baseline, in the order the file draws them, which is the reading order of
//               nearly every PDF a word processor, LaTeX or a browser writes
//   furniture   running headers, footers and page numbers: the same line at the top or foot of many pages, dropped
//   paragraphs  lines of one size and weight, closer together than the usual gap between paragraphs
//   headings    short paragraphs larger than the body text, short bold ones on a line of their own, and any that match
//               the document's bookmarks. Their sizes give their levels; the largest on page 1 is the title
//   pictures    images drawn big enough to be content, placed before the first paragraph below them, with their caption
// Drawings made of lines and shapes (most charts) aren't pictures to PDF.js and are left out; so are scanned pages,
// which have no text to read.
import { createHash } from "node:crypto";
import sharp from "sharp";
import { extractImages, extractOutline, getDocumentProxy, getMeta } from "unpdf";
import { BadFile } from "./pptx";

const MB = 1024 * 1024;
export const PDF_LIMITS = {
  bytes: 50 * MB,
  /** Pages read. A longer document is read up to here. */
  pages: 300,
  pictures: 30,
  /** Stop reading more pages after this long; what was read is kept. */
  ms: 45_000,
  /** Pixels in one image, so a declared size can't take gigabytes. */
  imagePixels: 16_000_000,
};

export interface PdfBlock {
  kind: "heading" | "text";
  /** 1 to 3 for a heading; 0 for text. */
  level: number;
  text: string;
  page: number;
}

export interface PdfPicture {
  page: number;
  /** Pixels, after scaling down to at most 1600 on the longer side. */
  width: number;
  height: number;
  webp: Buffer;
  /** Its caption, such as "Figure 2: …", or "". The caption is not in `blocks` then. */
  caption: string;
  /** The index in `blocks` it comes before: it is drawn above that block. blocks.length: after all of them. */
  before: number;
}

export interface PdfDocument {
  /** From the largest heading on page 1, or the file's own title when it is a real one. */
  title: string | null;
  pages: number;
  /** Pages read: fewer than `pages` when the document is longer than the limit. */
  read: number;
  blocks: PdfBlock[];
  pictures: PdfPicture[];
  /** Pages that are a picture of a page with no text: scans. */
  scanned: number[];
}

/* ---------- lines ---------- */

interface Line {
  text: string;
  page: number;
  /** Baseline and left edge, in PDF units from the page's bottom left. */
  x: number;
  y: number;
  /** The size most of its characters have, and whether most are bold. */
  size: number;
  bold: boolean;
  pageHeight: number;
}

interface Piece { str: string; x: number; y: number; width: number; size: number; bold: boolean; eol: boolean }

const BOLD = /bold|black|heavy|semibold|demi/i;

/** Joins the pieces a page draws into lines. A piece below or far to the left of the one before starts a new line. */
export function toLines(pieces: Piece[], page: number, pageHeight: number): Line[] {
  const lines: Line[] = [];
  let cur: { text: string; x: number; y: number; end: number; sizes: Map<number, number>; bold: number; chars: number } | null = null;
  const close = () => {
    if (cur && cur.text.trim()) {
      const size = [...cur.sizes].sort((a, b) => b[1] - a[1])[0][0];
      lines.push({ text: cur.text.replace(/\s+/g, " ").trim(), page, x: cur.x, y: cur.y, size, bold: cur.bold > cur.chars * 0.6, pageHeight });
    }
    cur = null;
  };
  for (const p of pieces) {
    if (!p.str) {
      if (p.eol) close();
      continue;
    }
    if (cur && (Math.abs(p.y - cur.y) > 0.5 * p.size || p.x < cur.end - 3 * p.size)) close();
    if (!cur) cur = { text: "", x: p.x, y: p.y, end: p.x, sizes: new Map(), bold: 0, chars: 0 };
    // Words placed one by one carry no space between them; a gap on the line is one.
    if (cur.text && p.x - cur.end > 0.2 * p.size && !/\s$/.test(cur.text) && !/^\s/.test(p.str)) cur.text += " ";
    cur.text += p.str;
    cur.end = Math.max(cur.end, p.x + p.width);
    const n = p.str.replace(/\s/g, "").length;
    const size = Math.round(p.size * 2) / 2;
    cur.sizes.set(size, (cur.sizes.get(size) ?? 0) + n);
    cur.chars += n;
    if (p.bold) cur.bold += n;
    if (p.eol) close();
  }
  close();
  return lines;
}

/* ---------- running headers, footers and page numbers ---------- */

const PAGE_NUMBER = /^(page\s*|p\.\s*|seite\s*|-\s*)?\d{1,4}(\s*(of|\/|von)\s*\d{1,4})?(\s*-)?$/i;
const inMargin = (l: Line) => l.y > l.pageHeight * 0.91 || l.y < l.pageHeight * 0.09;
const furnitureKey = (l: Line) => l.text.toLowerCase().replace(/\d+/g, "#");

/** Lines in the top or bottom margin that come back on many pages, and page numbers there. */
export function dropFurniture(lines: Line[], pages: number): Line[] {
  const seen = new Map<string, Set<number>>();
  for (const l of lines) if (inMargin(l)) seen.set(furnitureKey(l), (seen.get(furnitureKey(l)) ?? new Set()).add(l.page));
  const often = Math.max(2, Math.ceil(pages * 0.3));
  return lines.filter((l) => !inMargin(l) || !(PAGE_NUMBER.test(l.text) || (seen.get(furnitureKey(l))?.size ?? 0) >= often));
}

/* ---------- paragraphs and headings ---------- */

interface Para { lines: Line[]; text: string; size: number; bold: boolean; page: number; top: number; bottom: number }

/** A bullet of any shape, or "1." or "(a)". */
const LIST_ITEM = /^([^\p{L}\p{N}\s"'(“‘\[]|\(?\d{1,2}[.)]|\(?[a-z][.)])\s/u;
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : 0);

/** The size most of the characters have. */
function bodySize(lines: Line[]): number {
  const chars = new Map<number, number>();
  for (const l of lines) chars.set(l.size, (chars.get(l.size) ?? 0) + l.text.length);
  return [...chars].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 12;
}

/** A word broken at the end of a line is joined again: "photo-" + "synthesis". */
const join = (a: string, b: string) => (/\p{Ll}-$/u.test(a) && /^\p{Ll}/u.test(b) ? a.slice(0, -1) + b : `${a} ${b}`);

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
    // A paragraph carries on over a page break when it hadn't finished its sentence.
    const carriesOn = p && l.page === p.page + 1 && sameLook && !/[.!?:;]["”’)]?$/.test(p.text);
    const goesOn = p && sameLook && !LIST_ITEM.test(l.text) && (carriesOn || (l.page === p.page && gap > 0 && gap <= limit(l.size)));
    if (p && goesOn) {
      p.lines.push(l);
      p.text = join(p.text, l.text);
      p.bottom = l.y;
      continue;
    }
    if (p) paras.push(p);
    p = { lines: [l], text: l.text, size: l.size, bold: l.bold, page: l.page, top: l.y + l.size, bottom: l.y };
  }
  if (p) paras.push(p);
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

/** Which paragraphs are headings, at which level, and which one is the title. */
export function findHeadings(paras: Para[], outline: Map<string, number> = new Map()): { title: string | null; blocks: (PdfBlock & { para: Para })[] } {
  const body = bodySize(paras.flatMap((p) => p.lines));
  const short = (p: Para) => p.lines.length <= 3 && p.text.length <= 160 && /\p{L}/u.test(p.text) && !LIST_ITEM.test(p.text);
  const bySize = (p: Para) => short(p) && p.size >= body * 1.12;
  const byWeight = (p: Para) => short(p) && p.bold && p.size >= body * 0.95 && p.text.length <= 100 && !/[.,;:]$/.test(p.text);
  const sizes = [...new Set(paras.filter(bySize).map((p) => p.size))].sort((a, b) => b - a);

  // The title: the largest text on the first page, when nothing else in the document is as large.
  let title: Para | null = null;
  const first = paras.find((p) => p.page === paras[0]?.page && bySize(p));
  if (first && first.size === sizes[0] && paras.filter((p) => bySize(p) && p.size === sizes[0]).length === 1) title = first;
  const levels = sizes.filter((s) => !title || s !== title.size);
  // Bookmarks often have the title as their one top entry, with the headings under it.
  const lift = (title && outline.get(norm(title.text))) || 0;

  const blocks = paras.filter((p) => p !== title).map((p) => {
    const marked = outline.get(norm(p.text));
    const level = marked && short(p) ? Math.max(1, marked - lift)
      : bySize(p) ? Math.min(3, levels.indexOf(p.size) + 1)
      : byWeight(p) ? Math.min(3, levels.length + 1)
      : 0;
    return { kind: level ? "heading" as const : "text" as const, level, text: p.text, page: p.page, para: p };
  });
  // The top level in use is level 1.
  const top = Math.min(...blocks.filter((b) => b.level).map((b) => b.level));
  if (Number.isFinite(top) && top > 1) for (const b of blocks) if (b.level) b.level -= top - 1;
  return { title: title?.text ?? null, blocks };
}

/* ---------- pictures ---------- */

const CAPTION = /^(fig(ure|\.)?|table|tab\.|chart|diagram|graph|photo|image|plate|map|illustration|abb(ildung|\.)?|tabelle|bild|figura|tableau|tabla|图|表)\s*[\dIVXivx]*\s*[.:\-–—]?\s*/i;
const SIDE = 1600;

/** A stencil (an image mask) comes out black where it paints: nothing to show on a slide. */
function isStencil(rgba: Uint8Array): boolean {
  const step = Math.max(4, Math.floor(rgba.length / 4 / 2000) * 4);
  for (let i = 0; i < rgba.length; i += step) if (rgba[i + 3] > 0 && (rgba[i] > 8 || rgba[i + 1] > 8 || rgba[i + 2] > 8)) return false;
  return true;
}

interface Found { page: number; bounds: { x: number; y: number; width: number; height: number }; width: number; height: number; webp: Buffer; hash: string }

/* ---------- the whole document ---------- */

/** Reads the text, headings and pictures of a PDF. Throws BadFile for a file that isn't a PDF we can open. */
export async function readPdf(data: Uint8Array, limits = PDF_LIMITS): Promise<PdfDocument> {
  if (data.length > limits.bytes) throw new BadFile("too large");
  if (Buffer.from(data.subarray(0, 1024)).indexOf("%PDF-") < 0) throw new BadFile("not a PDF");
  // PDF.js takes the bytes over, so it gets a copy.
  const pdf = await getDocumentProxy(new Uint8Array(data), { verbosity: 0, fontExtraProperties: true, maxImageSize: limits.imagePixels })
    .catch((e: Error) => { throw new BadFile(e?.name === "PasswordException" ? "protected by a password" : `can't be opened: ${e?.message ?? e}`); });
  const started = performance.now();
  try {
    const pages = pdf.numPages;
    const lines: Line[] = [];
    const found: Found[] = [];
    const scanned: number[] = [];
    let read = 0;
    for (let n = 1; n <= Math.min(pages, limits.pages); n++) {
      if (performance.now() - started > limits.ms) break;
      const page = await pdf.getPage(n);
      const [, , w, h] = page.view;
      // The images first: drawing the page's operators loads its fonts, whose names say which text is bold.
      const images = found.length < limits.pictures * 2 ? await extractImages(pdf, n).catch((e) => {
        console.warn(`[pdf] page ${n}: its pictures couldn't be read:`, String(e).split("\n")[0]);
        return [];
      }) : [];
      const content = await page.getTextContent();
      const boldFont = new Map<string, boolean>();
      const isBold = (font: string) => {
        if (!boldFont.has(font)) {
          const face = page.commonObjs.has(font) ? (page.commonObjs.get(font) as { name?: string; bold?: boolean; black?: boolean }) : null;
          boldFont.set(font, !!face && (!!face.bold || !!face.black || BOLD.test(face.name ?? "")));
        }
        return boldFont.get(font)!;
      };
      // Turned text is a watermark or a note in the margin, such as arXiv's id up the side of a paper.
      const pieces: Piece[] = content.items.flatMap((it) => ("str" in it && Math.abs(it.transform[1]) + Math.abs(it.transform[2]) < 0.1 * Math.abs(it.transform[0]) ? [{
        str: it.str, x: it.transform[4], y: it.transform[5], width: it.width, eol: it.hasEOL,
        size: Math.hypot(it.transform[2], it.transform[3]) || it.height, bold: isBold(it.fontName),
      }] : []));
      const own = toLines(pieces, n, h);
      lines.push(...own);
      const textChars = own.reduce((s, l) => s + l.text.length, 0);
      for (const img of images) {
        const share = (img.bounds.width * img.bounds.height) / (w * h);
        if (share > 0.8 && textChars < 200) { scanned.push(n); continue; }
        if (img.width < 64 || img.height < 64 || share < 0.015 || isStencil(img.data)) continue;
        if (found.length >= limits.pictures * 2) break;
        const hash = createHash("sha1").update(img.data).digest("hex");
        const same = found.find((f) => f.hash === hash);
        const webp = same?.webp ?? await sharp(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength), { raw: { width: img.width, height: img.height, channels: 4 } })
          .resize({ width: SIDE, height: SIDE, fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
        const scale = Math.min(1, SIDE / Math.max(img.width, img.height));
        found.push({ page: n, bounds: img.bounds, width: Math.round(img.width * scale), height: Math.round(img.height * scale), webp, hash });
      }
      page.cleanup();
      read = n;
    }

    const outline = outlineLevels(await extractOutline(pdf).catch(() => []));
    const { title: heading, blocks: all } = findHeadings(toParagraphs(dropFurniture(lines, read)), outline);
    const info = (await getMeta(pdf).catch(() => null))?.info as { Title?: string } | undefined;
    const fileTitle = info?.Title?.trim();
    const realTitle = fileTitle && !/^(microsoft (word|powerpoint) - |untitled\b|document\d*$|slide\s*\d+$)|\.(docx?|pdf|tex|pptx?|odt|pages|rtf|txt|indd)$/i.test(fileTitle) ? fileTitle : null;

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
      if (!captions.has(i)) blocks.push({ kind: b.kind, level: b.level, text: b.text, page: b.page });
    });
    shift[all.length] = blocks.length;
    for (const p of pictures) p.before = shift[p.before];
    pictures.sort((a, b) => a.before - b.before || a.page - b.page);

    if (read < pages) console.warn(`[pdf] read ${read} of ${pages} pages`);
    console.log(`[pdf] ${read} pages, ${blocks.length} blocks, ${pictures.length} pictures, ${scanned.length} scanned pages in ${((performance.now() - started) / 1000).toFixed(1)} s`);
    return { title: heading ?? realTitle, pages, read, blocks, pictures, scanned };
  } finally {
    await pdf.loadingTask.destroy().catch(() => {});
  }
}
