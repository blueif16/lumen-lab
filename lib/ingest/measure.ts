// Opens a finished slide in Chromium and reads off what the student will see: text blocks with their boxes, pictures,
// tables, charts, and the colours and type in use. PPTX and HTML slides both go through here, in the same document the
// deck's frame builds, so the boxes match what is tapped later.
import type { Browser } from "playwright";
import { buildSrcdoc } from "../slide-kit/srcdoc";
import { CANVAS, DEFAULT_TOKENS, type BBox, type Shape } from "../types";
import { FAKE_ORIGIN, openStage, within } from "./browser";
import type { StyleSample } from "./style";

/* ---------- hints that pptx.ts leaves in its HTML ---------- */
// data-le-kind   title | image | table | chart | shape | skip
// data-le-text   what a chart shows, or a picture's alt text
// data-le-read   position in reading order
// data-le-bullet marks a bullet, so it isn't taken for a word

export interface RawBlock {
  kind: Shape["kind"];
  text: string;
  /** px on the canvas: left, top, right, bottom */
  box: [number, number, number, number];
  read: number;
  /** "- " or "2. ", with two spaces per level, for the running text. Shapes don't get it. */
  prefix: string;
  heading: boolean;
  /** The label of a button: something to press, not something the slide says. */
  button: boolean;
  size: number;
  color: string;
  font: string;
}

export interface Measured {
  title: string;
  shapes: Shape[];
  text: string;
  style: StyleSample | null;
}

const MAX_SHAPES = 400;
const MAX_TEXT = 40_000;

/**
 * `slide` is the slide's number in a file that holds more than one: only what is inside it counts, as with the parts a
 * PowerPoint slide gets from its layout.
 */
export async function measureSlide(
  browser: Browser, html: string, opts: { web: boolean; style: boolean; slide?: number; log?: string },
): Promise<Measured> {
  const doc = buildSrcdoc({ html, title: "", tokens: DEFAULT_TOKENS }, { token: "ingest", origin: FAKE_ORIGIN, source: "upload", interactive: false });
  const stage = await openStage(browser, doc, { web: opts.web });
  try {
    await within(stage.frame.evaluate(fontsReady), 6_000, "Loading the fonts").catch(() => {});
    await stage.settle();
    const { blocks, ...look } = await within(stage.frame.evaluate(readPage, { ...CANVAS, slide: opts.slide ?? null }), 12_000, "Reading the slide");
    const shapes = toShapes(blocks, opts.log); // also settles which block is the title
    let style: StyleSample | null = null;
    if (opts.style) {
      const png = (await stage.page.screenshot({ timeout: 10_000 })).toString("base64");
      style = { background: await within(stage.page.evaluate(mainColour, png), 8_000, "Reading the colours"), blocks: typeSummary(blocks), faces: await within(stage.frame.evaluate(embeddedFonts), 3_000, "Reading the fonts").catch(() => []), ...look };
    }
    return { ...shapes, style };
  } finally {
    await stage.close();
  }
}

/* ---------- from raw blocks to shapes and text ---------- */

const round = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 10_000) / 10_000;
export const toBBox = ([l, t, r, b]: RawBlock["box"]): BBox =>
  [round(l / CANVAS.width), round(t / CANVAS.height), round(r / CANVAS.width), round(b / CANVAS.height)];

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;

/** A slide without a marked title usually still has one: the largest short text near the top. */
function findTitle(blocks: RawBlock[]): RawBlock | undefined {
  const marked = blocks.find((b) => b.kind === "title");
  if (marked) return marked;
  const words = blocks.filter((b) => b.kind === "text" && b.size > 0 && !b.button);
  const usual = median(words.flatMap((b) => Array<number>(Math.ceil(b.text.length / 20)).fill(b.size)));
  return words
    .filter((b) => b.box[1] < CANVAS.height * 0.45 && b.text.length <= 160 && (b.heading || b.size >= usual * 1.25 || words.length === 1))
    .sort((a, b) => b.size - a.size || a.box[1] - b.box[1])[0];
}

export function toShapes(all: RawBlock[], log?: string): Omit<Measured, "style"> {
  const sorted = all.map((b, i) => [b, i] as const).sort(([a, i], [b, j]) => a.read - b.read || i - j).map(([b]) => b);
  if (sorted.length > MAX_SHAPES) console.warn(`[ingest] ${log ?? "slide"}: ${sorted.length} blocks, kept the first ${MAX_SHAPES}`);
  const blocks = sorted.slice(0, MAX_SHAPES);
  const title = findTitle(blocks);
  if (title) title.kind = "title";

  const shapes = blocks.map((b, i): Shape => ({ id: `s${i + 1}`, kind: b.kind, text: b.text, bbox: toBBox(b.box) }))
    .filter(({ bbox: [x0, y0, x1, y1] }) => x1 > x0 && y1 > y0);
  let text = blocks.map((b) => {
    if (b.kind === "image") return b.text && `[Image: ${b.text}]`;
    if (b.kind === "chart") return b.text && `[Chart] ${b.text}`;
    if (b.button) return b.text && `[Button: ${b.text}]`;
    return b.text && b.prefix + b.text;
  }).filter(Boolean).join("\n");
  if (text.length > MAX_TEXT) {
    console.warn(`[ingest] ${log ?? "slide"}: ${text.length} characters of text, kept the first ${MAX_TEXT}`);
    text = text.slice(0, MAX_TEXT);
  }
  return { title: title?.text.replace(/\s+/g, " ").slice(0, 200) ?? "", shapes, text };
}

/** Characters per combination of size, colour and font: enough to work out the type scale later. */
function typeSummary(blocks: RawBlock[]): StyleSample["blocks"] {
  const sums = new Map<string, StyleSample["blocks"][number]>();
  for (const b of blocks) {
    if (!b.size || !b.text || b.button) continue;
    const entry = { title: b.kind === "title", heading: b.heading, size: Math.round(b.size), color: b.color, font: b.font, chars: 0, left: Math.round(b.box[0]) };
    const key = JSON.stringify([entry.title, entry.heading, entry.size, entry.color, entry.font]);
    const sum = sums.get(key) ?? entry;
    sum.chars += b.text.length;
    sum.left = Math.min(sum.left, entry.left);
    sums.set(key, sum);
  }
  return [...sums.values()];
}

/* ---------- runs inside the page ---------- */
// These are sent to Chromium as source text, so they can't use anything from outside themselves.

const fontsReady = async () => void (await document.fonts.ready);

/** The @font-face rules whose file is embedded in the page. */
function embeddedFonts() {
  const faces: { family: string; weight: string; style: string; src: string }[] = [];
  for (const sheet of document.styleSheets) {
    let rules: CSSRule[] = [];
    try { rules = [...sheet.cssRules]; } catch { continue; } // a stylesheet from another site
    for (const rule of rules) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const get = (name: string) => rule.style.getPropertyValue(name).trim();
      const src = /url\(\s*["']?(data:[^"')]+)["']?\s*\)/.exec(get("src"))?.[1];
      if (src) faces.push({ family: get("font-family").replace(/^["']|["']$/g, ""), weight: get("font-weight") || "400", style: get("font-style") || "normal", src });
    }
  }
  return faces;
}

function readPage(canvas: { width: number; height: number; slide: number | null }) {
  type Box = [number, number, number, number];
  const blocks: RawBlock[] = [];
  const SKIP = new Set(["script", "style", "noscript", "template", "link", "meta", "head", "title", "iframe", "object", "embed"]);
  const MEDIA = new Set(["img", "svg", "canvas", "video", "picture"]);
  const MATHS = ".katex, math, mjx-container";
  const tidy = (s: string) => s.replace(/[ \t\r\f\v ]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{2,}/g, "\n").trim();
  const visible = (el: Element) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const grouped = (s: string) => (s.length > 1 ? `(${s})` : s);

  /* colours, as #rrggbb */
  const pen = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
  const seen = new Map<string, { hex: string; alpha: number }>();
  const colour = (css: string) => {
    let c = seen.get(css);
    if (!c) {
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = "rgba(0,0,0,0)";
      pen.fillStyle = css;
      pen.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
      c = { hex: "#" + [r, g, b].map((x) => x.toString(16).padStart(2, "0")).join(""), alpha: a / 255 };
      seen.set(css, c);
    }
    return c;
  };

  /** Maths as one readable line: (a+b)/c, x^2, sqrt(y). */
  const line = (n: Element): string => {
    const k = [...n.children].map(line);
    switch (n.localName) {
      case "mfrac": return `${grouped(k[0] ?? "")}/${grouped(k[1] ?? "")}`;
      case "msup": case "mover": return `${k[0] ?? ""}^${grouped(k[1] ?? "")}`;
      case "msub": case "munder": return `${k[0] ?? ""}_${grouped(k[1] ?? "")}`;
      case "msubsup": case "munderover": return `${k[0] ?? ""}_${grouped(k[1] ?? "")}^${grouped(k[2] ?? "")}`;
      case "msqrt": return `sqrt(${k.join("")})`;
      case "mroot": return `root(${k[0] ?? ""}, ${k[1] ?? ""})`;
      case "mtable": return `[${k.join("; ")}]`;
      case "mtr": return k.join(", ");
      case "semantics": return k[0] ?? "";
      case "annotation": case "annotation-xml": return "";
      default: return n.children.length ? k.join("") : (n.textContent ?? "").trim();
    }
  };
  const maths = (el: Element): string => {
    const tex = el.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim();
    if (tex) return `$${tex}$`;
    const ml = el.localName === "math" ? el : el.querySelector("math");
    return ml ? line(ml) : el.getAttribute("aria-label") ?? el.textContent ?? "";
  };

  const textOf = (n: Node): string => {
    if (n.nodeType === Node.TEXT_NODE) {
      const pre = n.parentElement && getComputedStyle(n.parentElement).whiteSpaceCollapse.startsWith("preserve");
      return pre ? (n as Text).data : (n as Text).data.replace(/\s+/g, " ");
    }
    if (!(n instanceof Element) || SKIP.has(n.localName) || MEDIA.has(n.localName) || n.hasAttribute("data-le-bullet")) return "";
    if (n.localName === "br") return "\n";
    if (!visible(n)) return "";
    if (n.matches(MATHS)) return ` ${maths(n)} `;
    const inner = [...n.childNodes].map(textOf).join("");
    const raised = getComputedStyle(n).verticalAlign;
    const shift = raised === "super" ? 30 : raised === "sub" ? -30 : raised.endsWith("%") ? parseFloat(raised) : 0;
    return inner.trim() && Math.abs(shift) >= 20 ? (shift > 0 ? "^" : "_") + grouped(inner.trim()) : inner;
  };

  const join = (boxes: DOMRect[]): Box | null => {
    let out: Box | null = null;
    for (const r of boxes) {
      if (r.width < 0.5 || r.height < 0.5) continue;
      out = out ? [Math.min(out[0], r.left), Math.min(out[1], r.top), Math.max(out[2], r.right), Math.max(out[3], r.bottom)] : [r.left, r.top, r.right, r.bottom];
    }
    return out;
  };
  const rectsOf = (n: Node): DOMRect[] => {
    const range = document.createRange();
    range.selectNodeContents(n);
    return n instanceof Element && n.matches(MATHS) ? [n.getBoundingClientRect()] : [...range.getClientRects()];
  };
  const onCanvas = ([l, t, r, b]: Box) =>
    Math.min(r, canvas.width) - Math.max(l, 0) >= 2 && Math.min(b, canvas.height) - Math.max(t, 0) >= 2;

  /** What is left of a box after everything around it has cut it off. Closed panels often hide their content this way. */
  const clipped = (box: Box, from: Element): Box | null => {
    let [l, t, r, b] = box;
    for (let a: Element | null = from; a && a !== document.body; a = a.parentElement) {
      const css = getComputedStyle(a);
      const [x, y] = [css.overflowX, css.overflowY].map((o) => o === "hidden" || o === "clip");
      const box = a.getBoundingClientRect();
      const shut = css.overflowY !== "visible" && box.height < 4;
      if (a instanceof SVGElement && a.localName !== "svg") continue;
      if (x || shut) { l = Math.max(l, box.left); r = Math.min(r, box.right); }
      if (y || shut) { t = Math.max(t, box.top); b = Math.min(b, box.bottom); }
    }
    const whole = (box[2] - box[0]) * (box[3] - box[1]);
    return r > l && b > t && (r - l) * (b - t) >= whole * 0.25 ? [l, t, r, b] : null;
  };

  const add = (kind: RawBlock["kind"], text: string, full: Box | null, from: Element, more: Partial<RawBlock> = {}) => {
    const box = full && clipped(full, from);
    if (!box || !onCanvas(box)) return;
    const read = Number(from.closest("[data-le-read]")?.getAttribute("data-le-read") ?? 0);
    blocks.push({ kind, text, box, read, prefix: "", heading: false, button: false, size: 0, color: "", font: "", ...more });
  };

  const prefixOf = (first: Element, run: Node[]) => {
    const bullet = run.find((n): n is Element => n instanceof Element && n.hasAttribute("data-le-bullet"));
    if (bullet) return /[\p{L}\p{N}]/u.test(bullet.textContent ?? "") ? `${bullet.textContent!.trim()} ` : "- ";
    const li = first.closest("li");
    if (!li) return "";
    // Only the item's first line carries its mark.
    if (blocks.some((b) => owner.get(b) === li)) return "";
    let depth = 0;
    for (let up = li.parentElement?.closest("li"); up; up = up.parentElement?.closest("li")) depth++;
    const list = li.parentElement;
    const mark = list instanceof HTMLOListElement ? `${list.start + [...list.children].filter((c) => c.localName === "li").indexOf(li)}. ` : "- ";
    return "  ".repeat(depth) + mark;
  };
  const owner = new Map<RawBlock, Element | null>();

  const flush = (run: Node[], el: Element) => {
    const text = tidy(run.map(textOf).join(""));
    if (!text) return;
    // The look of the first words stands for the block.
    let first: Element = el;
    const walk = (n: Node): boolean => {
      if (n.nodeType === Node.TEXT_NODE && (n as Text).data.trim()) { first = n.parentElement!; return true; }
      return n instanceof Element && !n.hasAttribute("data-le-bullet") && !SKIP.has(n.localName) && [...n.childNodes].some(walk);
    };
    run.some(walk);
    const css = getComputedStyle(first);
    let host: Element | null = first;
    while (host && !(host instanceof HTMLElement && host.offsetWidth)) host = host.parentElement;
    const scale = host instanceof HTMLElement ? host.getBoundingClientRect().width / host.offsetWidth : 1;
    const title = !!el.closest('h1, [data-le-kind="title"]');
    const before = blocks.length;
    add(title ? "title" : "text", text, join(run.filter((n) => !(n instanceof Element && n.hasAttribute("data-le-bullet"))).flatMap(rectsOf)), el, {
      prefix: title ? "" : prefixOf(el, run), heading: !!el.closest("h1, h2, h3, h4, [role=heading]"), button: !!first.closest("button, [role=button]"),
      size: parseFloat(css.fontSize) * scale, color: colour(css.color).hex, font: css.fontFamily,
    });
    if (blocks.length > before) owner.set(blocks[before], el.closest("li"));
  };

  const inline = (el: Element): boolean => {
    if (el.matches(MATHS) || el.localName === "br" || el.hasAttribute("data-le-bullet")) return true;
    const flows = (d: string) => d.startsWith("inline") || d === "contents" || d.startsWith("ruby");
    return flows(getComputedStyle(el).display) &&
      [...el.querySelectorAll("*")].every((d) => !d.textContent?.trim() || d.closest(`${MATHS}, svg`) || flows(getComputedStyle(d).display));
  };

  const visitMedia = (el: Element) => {
    const r = el.getBoundingClientRect();
    if (r.width < 24 || r.height < 24) return; // an icon
    const box: Box = [r.left, r.top, r.right, r.bottom];
    const named = el.getAttribute("data-le-text") ?? el.closest("[data-le-text]")?.getAttribute("data-le-text") ?? el.getAttribute("alt") ?? el.getAttribute("aria-label");
    if (el.localName !== "svg") {
      const alt = tidy(named ?? el.querySelector("img")?.alt ?? "");
      // A picture behind the whole slide would otherwise be under every tap.
      if (alt || r.width * r.height < canvas.width * canvas.height * 0.9) add("image", alt, box, el);
      return;
    }
    const labels = [...el.querySelectorAll("text")].filter(visible).map((t) => ({ t, text: tidy([...t.childNodes].map((c) => c.textContent ?? "").join(" ")) })).filter((l) => l.text);
    const few = labels.length <= 60;
    add("image", tidy([named ?? el.querySelector(":scope > title")?.textContent ?? "", few ? "" : labels.map((l) => l.text).join(", ")].filter(Boolean).join(": ")), box, el);
    if (few) for (const l of labels) add("text", l.text, join([l.t.getBoundingClientRect()]), el);
  };

  const visit = (el: Element) => {
    if (SKIP.has(el.localName) || !visible(el)) return;
    const kind = el.getAttribute("data-le-kind");
    if (kind === "skip") return;
    const r = el.getBoundingClientRect();
    const box: Box = [r.left, r.top, r.right, r.bottom];
    if (kind === "chart" || kind === "image") return add(kind, el.getAttribute("data-le-text") ?? "", box, el);
    if (el.localName === "table" && !el.querySelector("table")) {
      const rows = [...(el as HTMLTableElement).rows].map((row) => [...row.cells].map((c) => tidy([...c.childNodes].map((n) => textOf(n) + (n instanceof Element && !inline(n) ? "\n" : "")).join("")).replace(/\n/g, " / ")).join(" | "));
      return add("table", rows.filter((t) => t.replace(/[ |]/g, "")).join("\n"), box, el);
    }
    if (MEDIA.has(el.localName)) {
      // In a converted deck an svg is the outline of a shape, not a picture.
      if (!(el.localName === "svg" && el.closest("[data-le-kind]"))) visitMedia(el);
      return;
    }
    const before = blocks.length;
    let run: Node[] = [];
    for (const child of el.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        if (run.length || (child as Text).data.trim()) run.push(child);
      } else if (child instanceof Element && !SKIP.has(child.localName) && visible(child)) {
        if (MEDIA.has(child.localName)) visit(child);
        else if (inline(child)) {
          run.push(child);
          if (!child.matches(MATHS)) child.querySelectorAll([...MEDIA].join(",")).forEach((m) => { if (visible(m) && !m.parentElement?.closest([...MEDIA].join(","))) visit(m); });
        } else {
          flush(run, el);
          run = [];
          visit(child);
        }
      }
    }
    flush(run, el);
    // A drawn shape without words is still something to point at, unless it is a line or a speck.
    if (kind === "shape" && blocks.length === before && r.width * r.height > canvas.width * canvas.height * 0.004 && Math.min(r.width, r.height) > 12)
      add("other", el.getAttribute("data-le-text") ?? "", box, el);
  };
  const start = (canvas.slide !== null && document.querySelector(`[data-le-slide="${canvas.slide}"]`)) || document.body;
  visit(start);

  /* what the slide looks like */
  const fills = new Map<string, number>();
  const radii: number[] = [];
  for (const el of start.querySelectorAll("*")) {
    if (!visible(el)) continue;
    const drawn = el instanceof SVGGeometryElement;
    if (!drawn && !(el instanceof HTMLElement)) continue;
    const css = getComputedStyle(el);
    const c = colour(drawn ? css.fill : css.backgroundColor);
    const r = el.getBoundingClientRect();
    const area = (Math.max(0, Math.min(r.right, canvas.width) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, canvas.height) - Math.max(r.top, 0))) / (canvas.width * canvas.height);
    if (c.alpha < 0.6 || area < 0.0005) continue;
    fills.set(c.hex, (fills.get(c.hex) ?? 0) + area);
    if (!drawn && area > 0.01 && area < 0.8) radii.push(Math.round(parseFloat(css.borderTopLeftRadius) || 0));
  }
  const vars: Record<string, string> = {};
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList;
    try { rules = sheet.cssRules; } catch { continue; }
    for (const rule of rules) {
      if (!(rule instanceof CSSStyleRule) || !/(^|,)\s*(:root|html|body)\s*(,|$)/.test(rule.selectorText)) continue;
      for (const name of rule.style) {
        if (!name.startsWith("--") || Object.keys(vars).length >= 60) continue;
        const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || rule.style.getPropertyValue(name).trim();
        if (CSS.supports("color", value)) vars[name] = colour(value).hex;
      }
    }
  }
  return {
    blocks,
    fills: [...fills].map(([color, area]) => ({ color, area: Math.round(area * 10_000) / 10_000 })).sort((a, b) => b.area - a.area || (a.color < b.color ? -1 : 1)).slice(0, 24),
    radii: radii.slice(0, 24),
    vars,
  };
}

/** The colour that covers most of the picture, which is the background on nearly every slide. */
async function mainColour(png: string): Promise<string> {
  const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }), { resizeWidth: 240, resizeHeight: 135, resizeQuality: "pixelated" });
  const pen = new OffscreenCanvas(240, 135).getContext("2d")!;
  pen.drawImage(bitmap, 0, 0);
  const { data } = pen.getImageData(0, 0, 240, 135);
  // Near colours count together, and the most common exact colour of the winning group is the answer.
  const groups = new Map<number, { n: number; exact: Map<string, number> }>();
  for (let i = 0; i < data.length; i += 4) {
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    const g = groups.get(key) ?? { n: 0, exact: new Map() };
    const hex = "#" + [data[i], data[i + 1], data[i + 2]].map((x) => x.toString(16).padStart(2, "0")).join("");
    g.n++;
    g.exact.set(hex, (g.exact.get(hex) ?? 0) + 1);
    groups.set(key, g);
  }
  const top = [...groups.values()].sort((a, b) => b.n - a.n)[0];
  return [...top.exact].sort((a, b) => b[1] - a[1])[0][0];
}
