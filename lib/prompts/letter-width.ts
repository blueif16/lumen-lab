// How wide the letters of a course's font are. SVG text doesn't wrap, so the model has to know how much fits in a box, and
// fonts differ a lot: a monospaced letter is about a third wider than an Arial one. Same tokens in, same number out.
import zlib from "node:zlib";
import type { StyleTokens } from "../types";

/** Ordinary label text. Its average is close to what a label in any Latin-script language needs. */
const SAMPLE = "the rate of change in water outside a cell grows 10 times over 25 steps and Energy Moves Back";
/** For fonts that aren't in the file, as a share of the font size. On the wide side, so a label in Arial gets a little too much room. */
const USUAL = { mono: 0.602, other: 0.53 };

/** Share of the font size that an average letter of the body font takes. */
export function letterWidth(style: StyleTokens): number {
  const faces = (style.fontFaces ?? []).filter((f) => style.fonts.body.includes(`"${f.family}"`) && f.style === "normal");
  const regular = faces.sort((a, b) => Math.abs(parseInt(a.weight) - 400) - Math.abs(parseInt(b.weight) - 400))[0];
  const data = regular?.src.match(/^data:[^,]*;base64,(.+)$/)?.[1];
  const measured = data ? measure(Buffer.from(data, "base64")) : null;
  return measured ?? (/mono/i.test(style.fonts.body) ? USUAL.mono : USUAL.other);
}

/** null when the file isn't a font we can read, or has no Latin letters. */
export function measure(font: Buffer): number | null {
  try {
    const t = tables(font);
    const count = t.hhea.data.readUInt16BE(34);
    // WOFF2 may store this table packed: one byte of flags, then only the widths.
    const advance = (glyph: number) => {
      const i = Math.min(glyph, count - 1);
      return t.hmtx.data.readUInt16BE(t.hmtx.packed ? 1 + i * 2 : i * 4);
    };
    const glyphs = [...SAMPLE].map((c) => glyphOf(t.cmap.data, c.charCodeAt(0)));
    if (glyphs.some((g) => !g)) return null;
    const width = glyphs.reduce((sum, g) => sum + advance(g), 0) / glyphs.length / t.head.data.readUInt16BE(18);
    return width > 0.2 && width < 1.2 ? width : null;
  } catch {
    return null;
  }
}

type Tables = Record<string, { data: Buffer; packed: boolean }>;

function tables(font: Buffer): Tables {
  const kind = font.toString("latin1", 0, 4);
  return kind === "wOFF" ? woff(font) : kind === "wOF2" ? woff2(font) : sfnt(font);
}

function sfnt(font: Buffer): Tables {
  const out: Tables = {};
  for (let i = 0, at = 12; i < font.readUInt16BE(4); i++, at += 16) {
    const start = font.readUInt32BE(at + 8);
    out[font.toString("latin1", at, at + 4)] = { data: font.subarray(start, start + font.readUInt32BE(at + 12)), packed: false };
  }
  return out;
}

function woff(font: Buffer): Tables {
  const out: Tables = {};
  for (let i = 0, at = 44; i < font.readUInt16BE(12); i++, at += 20) {
    const [start, stored, full] = [4, 8, 12].map((o) => font.readUInt32BE(at + o));
    const data = font.subarray(start, start + stored);
    out[font.toString("latin1", at, at + 4)] = { data: stored < full ? zlib.inflateSync(data) : data, packed: false };
  }
  return out;
}

/** The first tags of WOFF2's fixed list. We only need these four, but have to step over all the others. */
const WOFF2_TAGS = ["cmap", "head", "hhea", "hmtx"];
const WOFF2_OUTLINES = [10, 11]; // glyf and loca, where 3 means "not packed" and 0 means "packed"

function woff2(font: Buffer): Tables {
  let at = 48;
  const number = () => {
    let n = 0, byte: number;
    do { byte = font[at++]; n = n * 128 + (byte & 127); } while (byte & 128);
    return n;
  };
  const entries = Array.from({ length: font.readUInt16BE(12) }, () => {
    const flags = font[at++], tag = flags & 63, version = flags >> 6;
    if (tag === 63) at += 4;
    const full = number();
    const packed = WOFF2_OUTLINES.includes(tag) ? version !== 3 : version !== 0;
    return { name: WOFF2_TAGS[tag], packed, length: packed ? number() : full };
  });
  const all = zlib.brotliDecompressSync(font.subarray(at, at + font.readUInt32BE(20)));
  const out: Tables = {};
  let start = 0;
  for (const { name, packed, length } of entries) {
    if (name) out[name] = { data: all.subarray(start, start + length), packed };
    start += length;
  }
  return out;
}

/** Looks a character up in a format 4 map, which every web font has for the basic letters. 0 means it isn't there. */
function glyphOf(cmap: Buffer, code: number): number {
  for (let i = 0; i < cmap.readUInt16BE(2); i++) {
    const map = cmap.subarray(cmap.readUInt32BE(4 + i * 8 + 4));
    if (map.readUInt16BE(0) !== 4) continue;
    const size = map.readUInt16BE(6); // twice the number of segments
    for (let s = 0; s < size; s += 2) {
      if (code > map.readUInt16BE(14 + s)) continue;
      const first = map.readUInt16BE(16 + size + s), shift = map.readUInt16BE(16 + size * 2 + s);
      if (code < first) return 0;
      const rangeAt = 16 + size * 3 + s, range = map.readUInt16BE(rangeAt);
      if (!range) return (code + shift) & 0xffff;
      const glyph = map.readUInt16BE(rangeAt + range + (code - first) * 2);
      return glyph && (glyph + shift) & 0xffff;
    }
  }
  return 0;
}
