// A Word file → its text in order with its headings, and its pictures. Unlike a PDF it says itself what is a heading, a list
// or a table: in its styles, by how deep they stand in the outline, whatever language the styles are named in.
//
// A Word file has no pages of its own: they come about when a program lays it out. Word leaves a mark where each page began
// the last time it did, and how many there were. Where the two agree, pages are given like a PDF's; else there are none,
// and he names the heading instead.
import sharp from "sharp";
import { PICTURE_SIDE, type DocBlock, type DocumentPicture, type ReadDocument } from "./document";
import { formula } from "./formulas";
import { at, child, nodes, on, openPackage, textIn, val, type Node, type Package } from "./ooxml";
import { BadFile } from "./pptx";

export const DOCX_LIMITS = { bytes: 50 * 1024 * 1024, pictures: 100, imagePixels: 40_000_000 };

interface Style { name: string; outline: number | null; num: { id: string; level: number } | null; bold: boolean; size: number | null; based: string | undefined }
interface Look { bold: boolean; size: number }
interface Para {
  text: string;
  style: string;
  /** 1 to 9 for a heading. */
  level: number;
  /** All of its words look like this. */
  look: Look;
  item: boolean;
  page: number;
  pageEnd: number;
  table?: boolean;
}

const CAPTION = /^(fig(ure|\.)?|abb(ildung|\.)?|table|tab(elle|\.)?|tableau|figura|tabla|图|圖|図|表)\s*\d/i;
const ENDS_SENTENCE = /[.!?:;,。！？：；，]["”’)」]?$/;

/** Counts as Word does: "%1.%2" with the numbers of the levels above. */
class Numbers {
  private formats = new Map<string, { format: string; text: string; start: number }[]>();
  private counts = new Map<string, number[]>();
  constructor(numbering: Node | undefined) {
    const abstract = new Map(nodes(numbering).filter((n) => n.name === "w:abstractNum").map((n) => [n.attrs["w:abstractNumId"], n]));
    for (const num of nodes(numbering).filter((n) => n.name === "w:num")) {
      const levels = nodes(abstract.get(val(child(num, "w:abstractNumId")) ?? "")).filter((l) => l.name === "w:lvl");
      const own: { format: string; text: string; start: number }[] = [];
      for (const l of levels) own[Number(l.attrs["w:ilvl"])] = { format: val(child(l, "w:numFmt")) ?? "decimal", text: val(child(l, "w:lvlText")) ?? "", start: Number(val(child(l, "w:start")) ?? 1) };
      this.formats.set(num.attrs["w:numId"], own);
    }
  }
  next(id: string, level: number): string {
    const formats = this.formats.get(id);
    const f = formats?.[level];
    if (!f || f.format === "none") return "";
    const counts = this.counts.get(id) ?? [];
    this.counts.set(id, counts);
    counts[level] = (counts[level] ?? f.start - 1) + 1;
    counts.length = level + 1;
    if (f.format === "bullet") return "•";
    return f.text.replace(/%(\d)/g, (_, n) => { const i = Number(n) - 1; return written(counts[i] ?? formats![i]?.start ?? 1, formats![i]?.format ?? "decimal"); });
  }
}
function written(n: number, format: string): string {
  if (/letter/i.test(format)) { const c = String.fromCharCode(96 + (((n - 1) % 26) + 1)).repeat(Math.ceil(n / 26)); return /^upper/.test(format) ? c.toUpperCase() : c; }
  if (/roman/i.test(format)) {
    let out = "", left = n;
    for (const [v, s] of [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]] as const) while (left >= v) { out += s; left -= v; }
    return /^upper/.test(format) ? out.toUpperCase() : out;
  }
  return String(n);
}

function stylesOf(root: Node | undefined): Map<string, Style> {
  const out = new Map<string, Style>();
  for (const s of nodes(root).filter((n) => n.name === "w:style")) {
    const [p, r] = [child(s, "w:pPr"), child(s, "w:rPr")];
    const [outline, size, num] = [val(child(p, "w:outlineLvl")), val(child(r, "w:sz")), child(p, "w:numPr")];
    out.set(s.attrs["w:styleId"], {
      name: (val(child(s, "w:name")) ?? "").toLowerCase(), outline: outline === undefined ? null : Number(outline), based: val(child(s, "w:basedOn")),
      num: num ? { id: val(child(num, "w:numId")) ?? "", level: Number(val(child(num, "w:ilvl")) ?? 0) } : null, bold: on(child(r, "w:b")), size: size ? Number(size) / 2 : null,
    });
  }
  return out;
}

/** Reads the paragraphs of a document in order. Pictures go into `pictures` with the index of the paragraph they come before. */
class Reader {
  paras: Para[] = [];
  pictures: { id: string; alt: string; before: number; wide: number; page: number }[] = [];
  page = 1;
  private depth = 0;
  constructor(private styles: Map<string, Style>, private numbers: Numbers, private notes: Map<string, string>, private bodySize: number) {}

  private chain(id: string | undefined): Style[] {
    const out: Style[] = [];
    for (let s = this.styles.get(id ?? ""); s && out.length < 20; s = this.styles.get(s.based ?? "")) out.push(s);
    return out;
  }

  blocks(parent: Node) {
    if (++this.depth > 60) { this.depth--; return; }
    for (const n of nodes(parent)) {
      if (n.name === "w:p") this.para(n);
      else if (n.name === "w:tbl") this.table(n);
      else if (n.name === "w:sdt") this.blocks(child(n, "w:sdtContent") ?? n);
      else if (/^w:(ins|moveTo|customXml|smartTag|sdtContent)$/.test(n.name)) this.blocks(n);
    }
    this.depth--;
  }

  private para(p: Node) {
    const props = child(p, "w:pPr");
    const id = val(child(props, "w:pStyle"));
    const chain = this.chain(id);
    const name = chain[0]?.name ?? "";
    const before = this.page;
    const runs: { text: string; look: Look }[] = [];
    const boxes: Node[] = [];
    this.runs(p, runs, boxes, { bold: chain.some((s) => s.bold), size: chain.find((s) => s.size !== null)?.size ?? this.bodySize });
    const text = runs.map((r) => r.text).join("").replace(/[ \t\u00a0]+/g, " ").replace(/ ?\n ?/g, "\n").trim();
    if (text && !/^toc\b|^table of figures/.test(name)) {
      const direct = val(child(props, "w:outlineLvl"));
      const outline = direct !== undefined ? Number(direct) : chain.find((s) => s.outline !== null)?.outline ?? null;
      const level = outline !== null && outline < 9 ? outline + 1 : Number(/^heading (\d)/.exec(name)?.[1] ?? 0);
      const numPr = child(props, "w:numPr");
      const num = numPr ? { id: val(child(numPr, "w:numId")) ?? "", level: Number(val(child(numPr, "w:ilvl")) ?? 0) } : chain.find((s) => s.num)?.num ?? null;
      const label = num && num.id !== "0" ? this.numbers.next(num.id, num.level) : "";
      const words = runs.filter((r) => r.text.trim());
      this.paras.push({
        text: label ? `${label} ${text}` : text, style: name, level, item: !!label && !level, page: before, pageEnd: this.page,
        look: { bold: words.every((r) => r.look.bold), size: Math.min(...words.map((r) => r.look.size)) },
      });
    }
    for (const box of boxes) this.blocks(box);
  }

  private runs(parent: Node, out: { text: string; look: Look }[], boxes: Node[], look: Look) {
    for (const n of nodes(parent)) {
      switch (n.name) {
        case "w:r": this.run(n, out, boxes, look); break;
        case "m:oMath": out.push({ text: ` ${formula(n).replace(/\s+/g, " ").trim()} `, look }); break;
        case "w:pPr": case "w:del": case "w:moveFrom": case "w:rPr": break;
        default: this.runs(n, out, boxes, look);
      }
    }
  }

  private run(r: Node, out: { text: string; look: Look }[], boxes: Node[], inherited: Look) {
    const props = child(r, "w:rPr");
    if (on(child(props, "w:vanish"))) return;
    const [bold, size] = [child(props, "w:b"), val(child(props, "w:sz"))];
    const look = { bold: bold ? on(bold) : inherited.bold, size: size ? Number(size) / 2 : inherited.size };
    const raised = { superscript: "^", subscript: "_" }[val(child(props, "w:vertAlign")) ?? ""];
    let text = "";
    const read = (n: Node) => {
      switch (n.name) {
        case "w:t": text += textIn(n); break;
        case "w:tab": text += "\t"; break;
        case "w:br": if (n.attrs["w:type"] !== "page") text += "\n"; break;
        case "w:cr": text += "\n"; break;
        case "w:noBreakHyphen": text += "-"; break;
        case "w:sym": { const c = parseInt(n.attrs["w:char"] ?? "", 16); text += SYMBOLS[c & 0xff] && /symbol/i.test(n.attrs["w:font"] ?? "") ? SYMBOLS[c & 0xff] : ""; break; }
        case "w:lastRenderedPageBreak": this.page++; break;
        case "w:footnoteReference": case "w:endnoteReference": { const note = this.notes.get(`${n.name.slice(2, -9)} ${n.attrs["w:id"]}`); if (note) text += ` (${note})`; break; }
        case "mc:AlternateContent": for (const c of nodes(child(n, "mc:Choice") ?? child(n, "mc:Fallback"))) read(c); break;
        case "w:drawing": case "w:pict": case "w:object": this.drawing(n, boxes); break;
      }
    };
    for (const n of nodes(r)) read(n);
    if (!text) return;
    if (raised && text.trim()) text = text.trim().length === 1 ? `${raised}${text.trim()}` : `${raised}{${text.trim()}}`;
    out.push({ text, look });
  }

  private drawing(n: Node, boxes: Node[]) {
    let alt = "", wide = 0;
    const look = (d: Node) => {
      if (d.name.endsWith(":docPr")) alt = d.attrs.descr ?? "";
      if (d.name.endsWith(":extent")) wide = Number(d.attrs.cx ?? 0) / 12_700;
      if (d.name === "w:txbxContent") return void boxes.push(d);
      const id = d.name === "a:blip" ? d.attrs["r:embed"] : d.name === "v:imagedata" ? d.attrs["r:id"] : undefined;
      if (id) this.pictures.push({ id, alt, before: this.paras.length, wide, page: this.page });
      nodes(d).forEach(look);
    };
    look(n);
  }

  private table(t: Node) {
    const rows = nodes(t).filter((r) => r.name === "w:tr").map((r) => cellsOf(r));
    const inner = (cell: Node) => { const r = new Reader(this.styles, this.numbers, this.notes, this.bodySize); r.page = this.page; r.depth = this.depth + 1; if (r.depth < 60) r.blocks(cell); return r; };
    const page = this.page;
    const read = rows.map((row) => row.map((c) => inner(c)));
    const several = rows.some((r) => r.length > 1);
    // A table can also only be a frame around text, or two columns of it.
    const frame = !several || read.flat().some((c) => c.paras.length > 6 || c.paras.some((p) => p.level));
    this.page = Math.max(page, ...read.flat().map((c) => c.page));
    if (frame) {
      for (const c of read.flat()) {
        for (const x of c.pictures) this.pictures.push({ ...x, before: this.paras.length + x.before });
        this.paras.push(...c.paras);
      }
      return;
    }
    for (const c of read.flat()) for (const x of c.pictures) this.pictures.push({ ...x, before: this.paras.length });
    const lines = read.map((row) => row.map((c) => c.paras.map((p) => p.text.replace(/\n/g, " ")).join("; ")).join(" | ")).filter((l) => l.replace(/[ |]/g, ""));
    if (lines.length) this.paras.push({ text: lines.join("\n"), style: "", level: 0, item: false, page, pageEnd: this.page, table: true, look: { bold: false, size: this.bodySize } });
  }
}
const cellsOf = (row: Node): Node[] => nodes(row).flatMap((c) => (c.name === "w:tc" ? [c] : c.name === "w:sdt" ? cellsOf(child(c, "w:sdtContent") ?? c) : []));
/** The letters of the Symbol font that Word puts in as signs. */
const SYMBOLS: Record<number, string> = { 0x61: "α", 0x62: "β", 0x67: "γ", 0x64: "δ", 0x65: "ε", 0x6c: "λ", 0x6d: "μ", 0x70: "π", 0x73: "σ", 0x71: "θ", 0x77: "ω", 0x44: "Δ", 0x53: "Σ", 0x57: "Ω", 0xae: "→", 0xac: "←", 0xde: "⇒", 0xa3: "≤", 0xb3: "≥", 0xb9: "≠", 0xbb: "≈", 0xb1: "±", 0xb4: "×", 0xa5: "∞", 0xb0: "°", 0xce: "∈", 0xd6: "√", 0xe5: "∑", 0xf2: "∫", 0xb6: "∂", 0xb7: "·" };

async function notesOf(pack: Package, part: string | undefined, kind: "footnote" | "endnote", out: Map<string, string>) {
  if (!part || !pack.has(part)) return;
  for (const n of nodes(await pack.xml(part))) {
    if (n.name !== `w:${kind}` || n.attrs["w:type"]) continue;
    const text = nodes(n).filter((p) => p.name === "w:p").map((p) => wordsIn(p)).join(" ").replace(/\s+/g, " ").trim();
    if (text) out.set(`${kind} ${n.attrs["w:id"]}`, text);
  }
}
const wordsIn = (n: Node): string => (n.name === "w:t" ? textIn(n) : n.name === "w:del" || n.name === "w:pPr" ? "" : nodes(n).map(wordsIn).join(""));

/**
 * Many people never touch the styles and make a line bold or larger instead. In a file without a single heading, a short
 * line that stands out all the way through and has text below it is one: larger ones above those that are only bold.
 */
function standingOut(paras: Para[], body: number) {
  const stands = (p: Para, next: Para | undefined) => !p.level && !p.item && !p.table && p.text.length <= 100 && !p.text.includes("\n") && !ENDS_SENTENCE.test(p.text) && /\p{L}/u.test(p.text)
    && (p.look.size >= body + 1.5 || p.look.bold) && !!next && !CAPTION.test(p.text);
  const heads = paras.filter((p, i) => stands(p, paras[i + 1]));
  if (heads.length > paras.length * 0.6) return;
  const looks = [...new Set(heads.map((h) => h.look.size))].sort((a, b) => b - a);
  for (const h of heads) h.level = Math.min(3, looks.indexOf(h.look.size) + 1);
}

/** Throws BadFile when it can't be opened. */
export async function readDocx(data: Uint8Array): Promise<ReadDocument> {
  const pack = await openPackage(data);
  const main = [...(await pack.relations("")).values()].find((r) => r.type === "officeDocument")?.target ?? "word/document.xml";
  if (!pack.has(main)) throw new BadFile("no document inside");
  const rels = await pack.relations(main);
  const part = (type: string) => [...rels.values()].find((r) => r.type === type)?.target;
  const optional = async (name: string | undefined) => (name && pack.has(name) ? await pack.xml(name).catch(() => undefined) : undefined);
  const [root, styleRoot, numbering, core, app] = [await pack.xml(main), await optional(part("styles")), await optional(part("numbering")), await optional("docProps/core.xml"), await optional("docProps/app.xml")];
  const body = child(root, "w:body");
  if (!body) throw new BadFile("no document inside");
  const styles = stylesOf(styleRoot);
  const notes = new Map<string, string>();
  await notesOf(pack, part("footnotes"), "footnote", notes);
  await notesOf(pack, part("endnotes"), "endnote", notes);
  const normal = [...styles.values()].find((s) => s.name === "normal")?.size ?? Number(val(at(styleRoot, "w:docDefaults", "w:rPrDefault", "w:rPr", "w:sz")) ?? 22) / 2;
  const reader = new Reader(styles, new Numbers(numbering), notes, normal);
  reader.blocks(body);
  const paras = reader.paras;
  if (!paras.some((p) => p.level)) standingOut(paras, normal);

  // Word writes both when it saves; other programs write a made-up number of pages, or no marks.
  const told = Number(textIn(child(app, "Pages")) || 0);
  const pages = reader.page > 1 && told === reader.page ? told : null;

  const captions = new Map<Para, string>();
  const pictures: DocumentPicture[] = [];
  let more = 0;
  const seen = new Set<string>();
  const kept: { p: (typeof reader.pictures)[number]; picture: Omit<DocumentPicture, "before"> }[] = [];
  for (const p of reader.pictures) {
    const target = rels.get(p.id)?.target;
    if (!target || seen.has(target)) continue;
    seen.add(target);
    if (p.wide && p.wide < 60) continue; // an icon, less than an inch wide
    if (kept.length >= DOCX_LIMITS.pictures) { more++; continue; }
    const bytes = await pack.bytes(target);
    const image = bytes && await sharp(bytes, { limitInputPixels: DOCX_LIMITS.imagePixels }).rotate().resize({ width: PICTURE_SIDE, height: PICTURE_SIDE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 }).toBuffer({ resolveWithObject: true }).catch(() => null);
    // Windows' own drawing formats can't be read here, and it is said that something is missing.
    if (!image) { more++; continue; }
    if (image.info.width < 64 || image.info.height < 64) continue;
    const near = [paras[p.before], paras[p.before - 1], paras[p.before + 1]].find((x) => x && !captions.has(x) && x.text.length < 400 && (/^caption|^beschriftung|^légende/.test(x.style) || CAPTION.test(x.text)));
    if (near) captions.set(near, near.text);
    kept.push({ p, picture: { page: pages && p.page, width: image.info.width, height: image.info.height, webp: image.data, caption: (near?.text ?? p.alt).replace(/\s+/g, " ").slice(0, 300) } });
  }

  const titled = paras.find((p) => p.style === "title") ?? null;
  // A single top heading at the very start is the title too.
  const top = Math.min(...paras.filter((p) => p.level).map((p) => p.level));
  const first = titled ?? (paras[0]?.level === top && paras.filter((p) => p.level === top).length === 1 && paras.length > 2 ? paras[0] : null);
  const own = textIn(child(core, "dc:title")).replace(/\s+/g, " ").trim();
  const levels = [...new Set(paras.filter((p) => p.level && p !== first).map((p) => p.level))].sort((a, b) => a - b);
  const blocks: DocBlock[] = [];
  const place: number[] = [];
  let items: Para | null = null;
  for (const p of paras) {
    place.push(blocks.length);
    if (p === first || captions.has(p)) { items = null; continue; }
    const pageOf = { page: pages && p.page, ...(pages && p.pageEnd !== p.page && { pageEnd: p.pageEnd }) };
    if (p.level) blocks.push({ kind: "heading", level: Math.min(3, levels.indexOf(p.level) + 1), text: p.text.replace(/\n/g, " "), ...pageOf });
    // The points of a list stay together.
    else if (p.item && items && blocks.at(-1)!.page === pageOf.page) blocks.at(-1)!.text += `\n${p.text}`;
    else blocks.push({ kind: "text", level: 0, text: p.text, ...pageOf });
    items = p.item ? p : null;
  }
  place.push(blocks.length);
  for (const { p, picture } of kept) pictures.push({ ...picture, before: place[Math.min(p.before, place.length - 1)] });
  return {
    title: first?.text.replace(/\s+/g, " ").slice(0, 200) || own || null, pages, read: pages, blocks, pictures, ...(more > 0 && { morePictures: more }), look: [], blank: [],
  };
}
