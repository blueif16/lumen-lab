// PPTX → one self-contained HTML page per slide. The drawing is done by @aiden0z/pptx-renderer inside headless
// Chromium; this file feeds it, then turns the live result into static HTML: pictures become files, charts become SVG
// with real text, and each shape is marked with what it is and when to read it.
import path from "node:path";
import JSZip from "jszip";
import type { Browser, Page } from "playwright";
import { CANVAS } from "../types";
import { FAKE_ORIGIN, openPage, within } from "./browser";
import type { StyleSample } from "./style";

/** A file we can't read as PowerPoint. The message is for the log. */
export class BadFile extends Error {}

const MB = 1024 * 1024;
// Real decks carry big pictures and clips, so the limits sit well above those and still far below a zip bomb.
const LIMITS = { entries: 6000, entry: 160 * MB, total: 640 * MB, xml: 24 * MB };
export const MAX_SLIDES = 300;

/* ---------- reading the package in Node ---------- */

export interface DeckSlide {
  /** 0-based position in the file, hidden slides included. */
  index: number;
  notes: string;
}

/** Inflates one entry and gives up as soon as it is larger than it should be, whatever the zip claims. */
function readText(zip: JSZip, name: string): Promise<string> {
  const entry = zip.file(name);
  if (!entry) throw new BadFile(`missing ${name}`);
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    let size = 0;
    const stream = entry.nodeStream();
    stream.on("data", (d: Buffer) => {
      size += d.length;
      if (size <= LIMITS.xml) return void parts.push(d);
      stream.pause();
      reject(new BadFile(`${name} is too large`));
    });
    stream.on("end", () => resolve(Buffer.concat(parts).toString("utf8")));
    stream.on("error", (e) => reject(new BadFile(String(e))));
  });
}

const unescape = (s: string) =>
  s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(lt|gt|quot|apos|amp));/gi, (_, dec, hex, name: string) => {
    if (name) return { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" }[name.toLowerCase()] ?? "";
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
const attribute = (tag: string, name: string) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag);
  return m ? unescape(m[1] ?? m[2]) : null;
};

async function relations(zip: JSZip, part: string): Promise<Map<string, { type: string; target: string }>> {
  const rels = path.posix.join(path.posix.dirname(part), "_rels", `${path.posix.basename(part)}.rels`);
  const out = new Map<string, { type: string; target: string }>();
  if (!zip.file(rels)) return out;
  for (const [tag] of (await readText(zip, rels)).matchAll(/<(?:\w+:)?Relationship\s[^>]*>/g)) {
    const [id, type, target] = [attribute(tag, "Id"), attribute(tag, "Type"), attribute(tag, "Target")];
    if (id && type && target && attribute(tag, "TargetMode") !== "External")
      out.set(id, { type: type.split("/").pop()!, target: target.startsWith("/") ? target.slice(1) : path.posix.join(path.posix.dirname(part), target) });
  }
  return out;
}

/** The text of the notes body. The page number and the slide picture on a notes page are placeholders of other types. */
function notesText(xml: string): string {
  const shapes = xml.match(/<p:sp[ >][\s\S]*?<\/p:sp>/g) ?? [];
  return shapes
    .filter((s) => /<p:ph\b[^>]*\btype="body"/.test(s))
    .flatMap((s) => s.match(/<a:p[ >][\s\S]*?<\/a:p>/g) ?? [])
    .map((p) => [...p.matchAll(/<a:t(?:\s[^>]*)?>([^<]*)<\/a:t>|<a:br\b/g)].map((m) => (m[1] === undefined ? "\n" : unescape(m[1]))).join("").trim())
    .filter(Boolean).join("\n");
}

/** Checks the zip and lists the slides in the order they are shown. Slides the teacher has hidden are left out. */
export async function readDeck(data: Buffer): Promise<{ slides: DeckSlide[]; hidden: number }> {
  if (data.length < 4 || data.readUInt32LE(0) !== 0x04034b50) throw new BadFile("not a zip file (an old .ppt, or protected by a password?)");
  const zip = await JSZip.loadAsync(data).catch((e) => { throw new BadFile(String(e)); });
  const entries = Object.values(zip.files);
  if (entries.length > LIMITS.entries) throw new BadFile(`${entries.length} files inside`);
  let total = 0;
  for (const e of entries) {
    const size = (e as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;
    total += size;
    if (size > LIMITS.entry || total > LIMITS.total) throw new BadFile("too large once unpacked");
  }
  const main = [...(await relations(zip, "").catch(() => new Map<string, { type: string; target: string }>())).values()].find((r) => r.type === "officeDocument")?.target ?? "ppt/presentation.xml";
  const [presentation, rels] = [await readText(zip, main), await relations(zip, main)];
  const parts = [...presentation.matchAll(/<p:sldId\s[^>]*>/g)].map(([tag]) => rels.get(attribute(tag, "r:id") ?? "")?.target);
  if (!parts.length) throw new BadFile("no slides inside");

  const slides: DeckSlide[] = [];
  let hidden = 0;
  for (const [index, part] of parts.entries()) {
    let notes = "";
    if (part && zip.file(part)) {
      const root = /<p:sld[\s>][^>]*>?/.exec(await readText(zip, part))?.[0] ?? "";
      if (/^(0|false)$/.test(attribute(root, "show") ?? "")) { hidden++; continue; }
      // Notes are a bonus: a broken notes page must not cost us the slide.
      const page = [...(await relations(zip, part)).values()].find((r) => r.type === "notesSlide")?.target;
      notes = page && zip.file(page) ? await readText(zip, page).then(notesText).catch(() => "") : "";
    }
    slides.push({ index, notes });
  }
  if (!slides.length) throw new BadFile("every slide is hidden");
  return { slides, hidden };
}

/* ---------- drawing it in Chromium ---------- */

export interface ConvertedSlide {
  html: string;
  theme: StyleSample["theme"];
  /** Parts that could not be drawn. For the log. */
  problems: string[];
}

export interface DeckPage {
  convert(index: number): Promise<ConvertedSlide>;
  close(): Promise<void>;
}

const modules = path.join(process.cwd(), "node_modules");
const SHELL = `<!doctype html><meta charset="utf-8"><body><script src="/echarts.js"></script><script type="module">
import * as deck from "/renderer.js"; globalThis.deckLib = deck;</script>`;

/** Stores an extracted file and returns the URL for it, or null if it isn't a type we keep. */
export type SaveFile = (bytes: Uint8Array, type: string) => Promise<string | null> | string | null;

export async function openDeck(browser: Browser, data: Buffer, save: SaveFile): Promise<DeckPage> {
  const { page, context } = await openPage(browser, {
    served: {
      "/": { body: SHELL, contentType: "text/html; charset=utf-8" },
      "/echarts.js": { path: path.join(modules, "echarts", "dist", "echarts.min.js"), contentType: "text/javascript" },
      "/renderer.js": { path: path.join(modules, "@aiden0z", "pptx-renderer", "dist", "aiden0z-pptx-renderer.browser.es.js"), contentType: "text/javascript" },
      "/deck.pptx": { body: data, contentType: "application/octet-stream" },
    },
  });
  try {
    await page.addInitScript(keepFonts);
    await page.goto(FAKE_ORIGIN);
    await page.waitForFunction("globalThis.deckLib");
    await within(page.evaluate(parseDeck, { maxEntries: LIMITS.entries, maxEntryUncompressedBytes: LIMITS.entry, maxTotalUncompressedBytes: LIMITS.total, maxMediaBytes: LIMITS.total }), 60_000, "Opening the deck");
  } catch (e) {
    await context.close().catch(() => {});
    throw e;
  }
  return {
    convert: async (index) => finish(await within(page.evaluate(drawSlide, index), 30_000, "Drawing the slide"), page, save),
    close: () => context.close().catch(() => {}),
  };
}

type Drawn = Awaited<ReturnType<typeof drawSlide>>;

async function finish(drawn: Drawn, page: Page, save: SaveFile): Promise<ConvertedSlide> {
  let body = drawn.body;
  const problems = [...drawn.problems];
  for (const blob of drawn.blobs) {
    const file = await within(page.evaluate(readBlob, blob), 30_000, "Copying a picture");
    const url = file && await save(Buffer.from(file.data, "base64"), file.type);
    if (!url) problems.push(`left out a file of type ${file?.type || "unknown"}`);
    body = body.replaceAll(blob, url || "data:,");
  }
  let faces = "";
  for (const f of drawn.fonts) {
    const bytes = Buffer.from(f.data, "base64");
    const magic = bytes.toString("latin1", 0, 4);
    const url = await save(bytes, magic === "OTTO" ? "font/otf" : magic === "wOFF" ? "font/woff" : magic === "wOF2" ? "font/woff2" : "font/ttf");
    if (url) faces += `@font-face{font-family:${JSON.stringify(f.family)};src:url(${url});font-weight:${f.weight};font-style:${f.style}}\n`;
  }
  const scale = Math.min(CANVAS.width / drawn.width, CANVAS.height / drawn.height);
  const px = (n: number) => `${Math.round(n * 100) / 100}px`;
  const [left, top] = [(CANVAS.width - drawn.width * scale) / 2, (CANVAS.height - drawn.height * scale) / 2];
  const html = `<!doctype html>
<html><head><meta charset="utf-8"><style>
${faces}html,body{margin:0}
body{position:relative;width:${CANVAS.width}px;height:${CANVAS.height}px;overflow:hidden;background:${drawn.edge}}
.slide{position:absolute;left:${px(left)};top:${px(top)};transform:scale(${Math.round(scale * 100_000) / 100_000});transform-origin:0 0}
</style></head><body>
<div class="slide">${body}</div>
</body></html>
`;
  return { html, theme: drawn.theme, problems };
}

/* ---------- runs inside the page ---------- */
// Sent to Chromium as source text, so these can't use anything from outside themselves.

type Lib = typeof import("@aiden0z/pptx-renderer");
type Deck = ReturnType<Lib["buildPresentation"]>;
interface InPage {
  deckLib: Lib;
  deck: Deck;
  media: Map<string, string>;
  fontFiles: { family: string; weight: string; style: string; bytes: Uint8Array }[];
  echarts: typeof import("echarts");
}

/** Embedded fonts are handed to the browser as bytes and would be lost with it, so note them down on the way. */
function keepFonts() {
  const g = globalThis as unknown as InPage;
  g.fontFiles = [];
  const Real = globalThis.FontFace;
  globalThis.FontFace = class extends Real {
    constructor(family: string, source: string | BufferSource, descriptors?: FontFaceDescriptors) {
      super(family, source, descriptors);
      if (typeof source === "string") return;
      const bytes = source instanceof ArrayBuffer ? new Uint8Array(source) : new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
      g.fontFiles.push({ family, weight: descriptors?.weight ?? "400", style: descriptors?.style ?? "normal", bytes: bytes.slice() });
    }
  };
}

async function parseDeck(limits: Parameters<Lib["parseZip"]>[1]) {
  const g = globalThis as unknown as InPage;
  const data = await (await fetch("/deck.pptx")).arrayBuffer();
  g.deck = g.deckLib.buildPresentation(await g.deckLib.parseZipLazyMedia(data, limits), { lazySlides: true });
  g.media = new Map();
}

async function readBlob(url: string) {
  const blob = await fetch(url).then((r) => r.blob()).catch(() => null);
  if (!blob) return null;
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  return { type: blob.type, data };
}

async function drawSlide(index: number) {
  const { deckLib: lib, deck, media, echarts, fontFiles } = globalThis as unknown as InPage;
  type Node = Deck["slides"][number]["nodes"][number];
  type Chart = ReturnType<typeof echarts.init>;
  const slide = deck.slides[index];
  if (!slide) throw new Error(`no slide ${index + 1} in this file`);
  lib.materializeSlideNodes(deck, slide);
  const problems: string[] = [];
  const charts = new Set<Chart>();
  const draw = (s: typeof slide) => lib.renderSlide(deck, s, {
    externalMedia: "block", pdfjs: false, mediaUrlCache: media, chartInstances: charts as never,
    onNodeError: (id, e) => problems.push(`shape ${id}: ${e}`),
  });

  // Shapes that come with the layout (logo, footer, page edge) are drawn first. Drawing the slide once without its own
  // shapes tells how many there are, and so which elements belong to which shape.
  const bare = draw({ ...slide, nodes: [] });
  const decoration = bare.element.childElementCount;
  bare.dispose();
  problems.length = 0;
  const { element: root, ready } = draw(slide);
  document.body.append(root);
  await ready;
  await document.fonts.ready;

  /* what each element is */
  const own = [...root.children].slice(decoration) as HTMLElement[];
  for (const el of [...root.children].slice(0, decoration)) el.setAttribute("data-le-kind", "skip");
  const drawn = slide.nodes.filter((n) => !n.hidden);
  const near = (css: string, n: number) => Math.abs(parseFloat(css) - n) < 1;
  const belongs = (el: HTMLElement, n: Node) => near(el.style.left, n.position.x) && near(el.style.top, n.position.y);
  const nodes: (Node | undefined)[] = own.length === drawn.length ? drawn : (() => {
    // Something wasn't drawn at all: pair up by position, in order.
    let from = 0;
    return own.map((el) => {
      const at = drawn.findIndex((n, i) => i >= from && belongs(el, n));
      if (at >= 0) from = at + 1;
      return drawn[at];
    });
  })();
  const altOf = (n: Node) => {
    const alt = n.source.element?.getElementsByTagNameNS("*", "cNvPr")[0]?.getAttribute("descr")?.trim() ?? "";
    return /^https?:|\.(png|jpe?g|gif|emf|wmf|bmp)$/i.test(alt) ? "" : alt; // a file name isn't a description
  };
  own.forEach((el, i) => {
    const node = nodes[i];
    const type = node?.placeholder?.type ?? "";
    if (/^(dt|ftr|sldNum|hdr)$/.test(type)) return el.setAttribute("data-le-kind", "skip");
    const kind = /^(title|ctrTitle)$/.test(type) ? "title" : node?.nodeType === "picture" ? "image" : node?.nodeType === "chart" ? "chart" : node?.nodeType === "table" ? "table" : "shape";
    el.setAttribute("data-le-kind", kind);
    const alt = node && altOf(node);
    if (alt && node.nodeType !== "group") el.setAttribute("data-le-text", alt);
  });

  /* parts the library could not draw leave a red or grey box with a message; the student gets an empty spot instead */
  for (const el of root.querySelectorAll<HTMLElement>("div, span")) {
    if (el.children.length) continue;
    const said = el.textContent?.trim() ?? "";
    if (!/^(Render Error|Chart render error|Unsupported format: .*)$/.test(said)) continue;
    if (said !== "Render Error") problems.push(said);
    // For a picture the message sits beside an icon, inside a grey box of its own.
    const holder = said.startsWith("Unsupported") ? el.parentElement ?? el : el;
    holder.textContent = "";
    holder.style.border = "none";
    holder.style.background = "none";
    holder.removeAttribute("title");
    // An empty spot says nothing, unless the teacher described the picture.
    const shape = el.closest("[data-le-kind]") ?? holder.closest("[data-le-kind]");
    if (shape?.getAttribute("data-le-kind") === "image" && !shape.getAttribute("data-le-text")) shape.setAttribute("data-le-kind", "skip");
  }

  // ECharts puts font names into style="…" as they are, and double quotes would end the attribute.
  const plainQuotes = (o: unknown, depth = 0): void => {
    if (typeof o !== "object" || o === null || depth > 12) return;
    for (const [key, value] of Object.entries(o)) {
      if (key === "fontFamily" && typeof value === "string") (o as Record<string, unknown>)[key] = value.replace(/"/g, "'");
      else plainQuotes(value, depth + 1);
    }
  };

  /* charts: the same options again, drawn as SVG so that their words stay words */
  for (const chart of charts) {
    const dom = chart.getDom();
    if (!root.contains(dom)) continue;
    const option = chart.getOption() as Record<string, unknown>;
    plainQuotes(option);
    const [width, height] = [chart.getWidth(), chart.getHeight()];
    let drawnAs: string;
    try {
      const svg = echarts.init(null, null, { renderer: "svg", ssr: true, width, height });
      svg.setOption({ ...option, animation: false });
      const markup = svg.renderToSVGString();
      svg.dispose();
      if (!markup.includes("<path") && !markup.includes("<text")) throw new Error("empty");
      drawnAs = markup;
    } catch (e) {
      problems.push(`chart kept as a picture: ${e}`);
      drawnAs = `<img alt="" style="width:100%;height:100%" src="${chart.getDataURL({ pixelRatio: 2 })}">`;
    }
    chart.dispose(); // empties its element, so this comes before we put ours in
    dom.innerHTML = drawnAs;
    dom.removeAttribute("_echarts_instance_");
    dom.style.userSelect = "";
    // What it shows, in words, for whoever has to explain it.
    type Axis = { data?: unknown[]; name?: string };
    type Series = { name?: string; type?: string; data?: unknown[] };
    const axes = [option.xAxis, option.yAxis].flat().filter(Boolean) as Axis[];
    const names = axes.find((a) => Array.isArray(a.data) && a.data.length)?.data?.map((v) => String((v as { value?: unknown })?.value ?? v)) ?? [];
    const said = ((option.series ?? []) as Series[]).map((s) => {
      const points = (s.data ?? []).map((p, i) => {
        const item = p as { name?: string; value?: unknown } | number | null;
        const value = typeof item === "object" && item !== null && !Array.isArray(item) ? item.value : item;
        if (value === null || value === undefined || value === "-") return "";
        const label = (typeof item === "object" && item !== null && !Array.isArray(item) && item.name) || (Array.isArray(value) ? "" : names[i] ?? "");
        return `${label ? `${label} = ` : ""}${Array.isArray(value) ? `(${value.join(", ")})` : value}`;
      }).filter(Boolean);
      return points.length ? `${s.name && !/^series\d*$/i.test(s.name) ? `${s.name}: ` : ""}${points.join(", ")}` : "";
    }).filter(Boolean).join("; ");
    const title = ([option.title].flat()[0] as { text?: string } | undefined)?.text;
    const holder = dom.closest("[data-le-kind]");
    const words = [holder?.getAttribute("data-le-text"), title, said].filter(Boolean).join(". ").slice(0, 1500);
    if (words) holder?.setAttribute("data-le-text", words);
  }
  for (const canvas of root.querySelectorAll("canvas")) {
    const img = document.createElement("img");
    img.alt = "";
    img.style.cssText = canvas.style.cssText;
    try { img.src = canvas.toDataURL(); canvas.replaceWith(img); } catch { canvas.remove(); }
  }

  /* reading order: shapes are stored in the order they were stacked, so work it out from where they are */
  type Item = { el: Element; l: number; t: number; r: number; b: number };
  const order = (items: Item[]): Item[] => {
    if (items.length < 2) return items;
    // Cut along the widest clear gap, across or down, and read each side in turn.
    const gap = (lo: "l" | "t", hi: "r" | "b") => {
      const sorted = [...items].sort((a, b) => a[lo] - b[lo]);
      let end = sorted[0][hi], best = { size: 0, at: 0 };
      for (const it of sorted.slice(1)) {
        if (it[lo] - end > best.size) best = { size: it[lo] - end, at: it[lo] };
        end = Math.max(end, it[hi]);
      }
      return best;
    };
    const [rows, columns] = [gap("t", "b"), gap("l", "r")];
    if (rows.size < 1 && columns.size < 1) return items;
    const side: "t" | "l" = rows.size >= columns.size ? "t" : "l";
    const at = side === "t" ? rows.at : columns.at;
    return [...order(items.filter((i) => i[side] < at)), ...order(items.filter((i) => i[side] >= at))];
  };
  const items = own.filter((el) => el.getAttribute("data-le-kind") !== "skip").map((el): Item => {
    const { left: l, top: t, right: r, bottom: b } = el.getBoundingClientRect();
    return { el, l, t, r, b };
  });
  const isTitle = (i: Item) => i.el.getAttribute("data-le-kind") === "title";
  [...items.filter(isTitle), ...order(items.filter((i) => !isTitle(i)))].forEach((i, n) => i.el.setAttribute("data-le-read", String(n + 1)));

  /* clean up: no scripts, no handlers, nothing that points outside */
  for (const el of root.querySelectorAll("script, iframe, object, embed, link, meta, base, form")) el.remove();
  for (const el of root.querySelectorAll<HTMLElement>("*")) {
    for (const { name, value } of [...el.attributes]) {
      if (/^on/i.test(name) || (/^(xlink:)?href$/i.test(name) && !/^(https?:|mailto:|#|blob:|data:image\/)/i.test(value.trim()))) el.removeAttribute(name);
      if (name === "src" && !/^(blob:|data:)/i.test(value)) el.removeAttribute(name);
    }
    if (el.localName === "a" && el.hasAttribute("href")) { el.setAttribute("target", "_blank"); el.setAttribute("rel", "noopener noreferrer"); }
    // Bullets come first in their paragraph, hanging in the margin or in a small box of their own.
    const boxed = el.style.position === "absolute" || (el.style.display === "inline-block" && el.style.whiteSpace === "pre");
    if (el.localName === "span" && boxed && el.parentElement?.firstElementChild === el && el.nextSibling) el.setAttribute("data-le-bullet", "");
  }

  const body = root.outerHTML;
  const blobs = [...new Set(body.match(/blob:[^"'()\s&]+/g) ?? [])];
  const base64 = (bytes: Uint8Array) => {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const fonts = fontFiles.filter((f, i) => body.includes(f.family) && fontFiles.findIndex((o) => o.family === f.family && o.weight === f.weight && o.style === f.style) === i)
    .map(({ family, weight, style, bytes }) => ({ family, weight, style, data: base64(bytes) }));

  const master = deck.layoutToMaster.get(deck.slideToLayout.get(index) ?? "") ?? "";
  const theme = deck.themes.get(deck.masterToTheme.get(master) ?? "") ?? [...deck.themes.values()][0];
  const hex = (name: string) => {
    const value = theme?.colorScheme.get(name)?.replace(/^#/, "");
    return value && /^[0-9a-f]{6}$/i.test(value) ? [`#${value.toLowerCase()}`] : [];
  };
  // The bars beside a 4:3 slide continue its colour, or stay neutral when it is a picture or a gradient.
  const flat = getComputedStyle(root).backgroundColor;
  const edge = root.querySelector(':scope > [data-pptx-background-gradient], :scope > [data-le-kind="skip"]:first-child svg') || getComputedStyle(root).backgroundImage !== "none" ? "#000" : flat;
  root.remove();
  return {
    body, blobs, fonts, problems, edge, width: deck.width, height: deck.height,
    theme: theme && { accents: ["accent1", "accent2", "accent3", "accent4"].flatMap(hex), heading: theme.majorFont.latin, body: theme.minorFont.latin },
  };
}
