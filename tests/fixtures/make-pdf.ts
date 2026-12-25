// Writes small but real PDF files for the tests, object by object: a title, headings of two sizes, paragraphs that wrap
// over several lines (one with a word broken by a hyphen), a running header and page numbers on every page, pictures
// with and without a caption, a tiny icon, and bookmarks. The text uses the standard Helvetica fonts, so no font file
// is needed. The content is neutral on purpose; nothing in the app knows it.
import zlib from "node:zlib";

export type PdfItem =
  | { kind: "title" | "h1" | "h2" | "p" | "caption"; text: string }
  /** `px`: the picture's own size; `pt`: how wide it is drawn on the page. */
  | { kind: "picture"; px: [number, number]; pt: number; tint?: [number, number, number] }
  /** A picture of a page and no text: what a scanner makes. `image`: the page itself, three bytes a pixel. */
  | { kind: "scan"; tint?: [number, number, number]; image?: { width: number; height: number; rgb: Uint8Array } }
  /** PDF drawing operators at places of their own, such as a formula, a table or a chart. F3 is the Symbol font. */
  | { kind: "draw"; ops: string };

/** One piece of text at a place, for `draw`. */
export const at = (x: number, y: number, s: string, size = 11, font = "F1") => `BT /${font} ${size} Tf ${x} ${y} Td ${str(s)} Tj ET`;
/** A straight line, for `draw`. */
export const rule = (x0: number, y0: number, x1: number, y1: number) => `0.6 w ${x0} ${y0} m ${x1} ${y1} l S`;

export interface PdfSpec {
  /** The document information dictionary's title. */
  info?: string;
  /** A line at the top of every page. */
  header?: string;
  /** Page numbers at the foot of every page. */
  numbers?: boolean;
  /** Bookmarks for the h1 headings. */
  outline?: boolean;
  pages: PdfItem[][];
}

const W = 595, H = 842, MARGIN = 72;
const STYLE = {
  title: { font: "F2", size: 24, after: 14 },
  h1: { font: "F2", size: 16, after: 8 },
  h2: { font: "F2", size: 13, after: 6 },
  p: { font: "F1", size: 11, after: 9 },
  caption: { font: "F1", size: 9, after: 12 },
} as const;

/** WinAnsi text in a PDF string. */
const str = (s: string) => `(${s.replace(/[\\()]/g, (c) => `\\${c}`)})`;

/** Helvetica is about half an em wide per character on average, which is close enough to wrap lines. */
function wrap(text: string, size: number, width: number): string[] {
  const max = Math.floor(width / (size * 0.5));
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if (line && line.length + 1 + word.length > max) {
      // A long word near the end of a line is broken with a hyphen, as typesetters do.
      const room = max - line.length - 2;
      if (word.length > 9 && room >= 4) {
        lines.push(`${line} ${word.slice(0, room)}-`);
        line = word.slice(room);
        continue;
      }
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

function picturePixels([w, h]: [number, number], [r, g, b]: [number, number, number]): Buffer {
  const rows: Buffer[] = [];
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(w * 3);
    for (let x = 0; x < w; x++) {
      const shade = 0.55 + 0.45 * Math.sin((x / w) * Math.PI) * Math.cos((y / h) * Math.PI * 0.5);
      row[x * 3] = Math.round(r * shade);
      row[x * 3 + 1] = Math.round(g * shade);
      row[x * 3 + 2] = Math.round(b * shade);
    }
    rows.push(row);
  }
  return Buffer.concat(rows);
}

export function makePdf(spec: PdfSpec): Buffer {
  const objects: (string | Buffer)[] = [];
  const add = (body: string | Buffer) => objects.push(body) && objects.length;
  const later = () => add(""); // reserved, filled in below
  const catalog = later(), pagesId = later();
  const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const f3 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Symbol >>");
  const pageIds: number[] = [];
  const bookmarks: { title: string; page: number; y: number }[] = [];

  spec.pages.forEach((items, p) => {
    let y = H - MARGIN;
    const ops: string[] = [];
    const images: Record<string, number> = {};
    const text = (font: string, size: number, x: number, at: number, s: string) => ops.push(`BT /${font} ${size} Tf ${x} ${at} Td ${str(s)} Tj ET`);
    if (spec.header) text("F1", 9, MARGIN, H - 40, spec.header);
    if (spec.numbers) text("F1", 9, W / 2, 36, String(p + 1));
    for (const item of items) {
      if (item.kind === "draw") { ops.push(item.ops); continue; }
      if (item.kind === "picture" || item.kind === "scan") {
        const full = item.kind === "scan";
        const page = full ? item.image : undefined;
        const px: [number, number] = page ? [page.width, page.height] : full ? [W, H] : item.px;
        const [pw, ph] = px;
        const drawnH = full ? H : Math.round((item.pt * ph) / pw);
        const data = zlib.deflateSync(page?.rgb ?? picturePixels(px, item.tint ?? [40, 110, 200]));
        const id = add(Buffer.concat([
          Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${pw} /Height ${ph} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${data.length} >>\nstream\n`),
          data, Buffer.from("\nendstream"),
        ]));
        const name = `Im${Object.keys(images).length + 1}`;
        images[name] = id;
        if (full) { ops.push(`q ${W} 0 0 ${H} 0 0 cm /${name} Do Q`); continue; }
        y -= drawnH;
        ops.push(`q ${item.pt} 0 0 ${drawnH} ${MARGIN} ${y} cm /${name} Do Q`);
        y -= 10;
        continue;
      }
      const style = STYLE[item.kind];
      if (item.kind === "h1" && spec.outline) bookmarks.push({ title: item.text, page: p, y: y + style.size });
      for (const line of wrap(item.text, style.size, W - 2 * MARGIN)) {
        y -= style.size * 1.3;
        text(style.font, style.size, MARGIN, Math.round(y), line);
      }
      y -= style.after;
    }
    const content = Buffer.from(ops.join("\n"), "latin1");
    const contentId = add(Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`), content, Buffer.from("\nendstream")]));
    const xobjects = Object.entries(images).map(([n, id]) => `/${n} ${id} 0 R`).join(" ");
    pageIds.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R /F3 ${f3} 0 R >>${xobjects ? ` /XObject << ${xobjects} >>` : ""} >> /Contents ${contentId} 0 R >>`));
  });

  let outlines = "";
  if (bookmarks.length) {
    const root = later();
    const first = objects.length + 1;
    bookmarks.forEach((b, i) => add(`<< /Title ${str(b.title)} /Parent ${root} 0 R${i ? ` /Prev ${first + i - 1} 0 R` : ""}${i < bookmarks.length - 1 ? ` /Next ${first + i + 1} 0 R` : ""} /Dest [${pageIds[b.page]} 0 R /XYZ 0 ${b.y} 0] >>`));
    objects[root - 1] = `<< /Type /Outlines /First ${first} 0 R /Last ${first + bookmarks.length - 1} 0 R /Count ${bookmarks.length} >>`;
    outlines = ` /Outlines ${root} 0 R /PageMode /UseOutlines`;
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R${outlines} >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;
  const info = spec.info ? add(`<< /Title ${str(spec.info)} /Producer (learnease tests) >>`) : 0;

  const parts: Buffer[] = [Buffer.from("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n", "latin1")];
  const offsets: number[] = [];
  let length = parts[0].length;
  objects.forEach((body, i) => {
    offsets.push(length);
    const chunk = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.isBuffer(body) ? body : Buffer.from(body, "latin1"), Buffer.from("\nendobj\n")]);
    parts.push(chunk);
    length += chunk.length;
  });
  const xref = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`, ...offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`)].join("");
  parts.push(Buffer.from(`${xref}trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R${info ? ` /Info ${info} 0 R` : ""} >>\nstartxref\n${length}\n%%EOF\n`));
  return Buffer.concat(parts);
}

/** Two pages of notes on the tides, written for the tests. */
export const TIDES: PdfSpec = {
  info: "Microsoft Word - tides_v3.docx",
  header: "Ocean notes, week 4",
  numbers: true,
  outline: true,
  pages: [
    [
      { kind: "title", text: "How the tides work" },
      { kind: "p", text: "These notes explain why the sea rises and falls twice a day, and why some tides are much bigger than others." },
      { kind: "h1", text: "1 The pull of the Moon" },
      { kind: "p", text: "The Moon pulls on the whole Earth, but it pulls hardest on the side that faces it. The water there heaps up into a bulge. On the far side the Earth itself is pulled away from the water, so a second bulge forms there. As the Earth turns, a coastline passes through both bulges, which gives two high tides a day, about twelve hours and twenty-five minutes apart." },
      { kind: "picture", px: [480, 320], pt: 300 },
      { kind: "caption", text: "Figure 1: The two bulges of water, one under the Moon and one on the far side." },
      { kind: "h2", text: "1.1 Why the times move" },
      { kind: "p", text: "The Moon goes round the Earth in the same direction as the Earth turns, so each day a place needs about fifty minutes longer to catch up with it. High tide therefore comes a little later every day." },
    ],
    [
      { kind: "h1", text: "2 Spring and neap tides" },
      { kind: "p", text: "The Sun pulls on the oceans too, with a little less than half the Moon's effect. When the Sun, the Moon and the Earth are in a line, at new and full moon, the two pulls add up and the tides are large. These are called spring tides, although they have nothing to do with the season." },
      { kind: "picture", px: [24, 24], pt: 18, tint: [200, 60, 40] },
      { kind: "p", text: "When the Sun and the Moon pull at right angles, at the quarter moons, they partly cancel out. The difference between high and low water is then smallest, and these are the neap tides." },
      { kind: "picture", px: [400, 260], pt: 260, tint: [30, 150, 90] },
      { kind: "h2", text: "2.1 A worked case" },
      { kind: "p", text: "Say a harbour has a range of 4 metres at spring tide and 2 metres at neap tide. A boat that needs 3 metres of water over a sandbar that dries at low water can cross at every high tide during springs, but at neaps it never can." },
    ],
  ],
};
