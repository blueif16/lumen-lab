// An uploaded HTML file → one page per slide. A file can be a single slide or a whole deck.
//
// The deck is opened once and walked through, which gives a reference for every slide: what it says and how it looks when
// its animations are over. Each slide is then tried in this order, and the first version that matches the reference wins:
//   live       the file without the other slides. Small, and the deck's own navigation has nowhere to go.
//   live-full  the whole file, brought to its slide and locked there, for scripts that need all the slides to be present.
//   snapshot   the settled slide without scripts. It looks right, but its buttons and animations are gone.
// The teacher's markup is never rewritten: slides are cut out of the source text, and what we add goes in the head.
import { parse, type DefaultTreeAdapterTypes } from "parse5";
import type { Browser, Frame } from "playwright";
import { CANVAS } from "../types";
import { timePart } from "../timing";
import { fetchPublic, openStage, within, type Stage } from "./browser";
import { shimTag, type Drive, type ShimConfig } from "./shim";

export type Method = "whole" | "live" | "live-full" | "snapshot";
export interface HtmlSlide {
  html: string;
  method: Method;
  problems: string[];
}

export const MAX_HTML_SLIDES = 150;
/** What the frame's own document adds before the slide. See lib/slide-kit/srcdoc.ts. */
const FRAME_HEAD = '<!doctype html><style data-le-frame>:where(html){overflow:hidden}:where(body){margin:0}</style>';
const stage = (browser: Browser, html: string) => openStage(browser, FRAME_HEAD + html, { web: true });

/* ---------- the source text ---------- */

export { decodeHtml } from "./encoding";

type El = DefaultTreeAdapterTypes.Element;
interface SourceElement {
  tag: string;
  attrs: Record<string, string>;
  start: number;
  /** Just after the tag name, where attributes can be added. */
  nameEnd: number;
  tagEnd: number;
  end: number;
  parent: SourceElement | null;
  children: SourceElement[];
}

/** Every element that is really written in the file, with where it starts and ends. */
function readSource(html: string): SourceElement[] {
  const out: SourceElement[] = [];
  const walk = (node: DefaultTreeAdapterTypes.Node, parent: SourceElement | null) => {
    let here = parent;
    const loc = (node as El).sourceCodeLocation;
    if ("tagName" in node && loc?.startTag) {
      here = {
        tag: node.tagName, attrs: Object.fromEntries(node.attrs.map((a) => [a.name, a.value])),
        start: loc.startOffset, nameEnd: loc.startTag.startOffset + 1 + node.tagName.length, tagEnd: loc.startTag.endOffset,
        end: loc.endOffset, parent, children: [],
      };
      parent?.children.push(here);
      out.push(here);
    }
    if ("childNodes" in node && !("tagName" in node && node.tagName === "svg")) for (const c of node.childNodes) walk(c, here);
  };
  walk(parse(html, { sourceCodeLocationInfo: true }), null);
  return out;
}

/** Replaces [from, to) ranges of the text. Ranges inside a removed range are dropped. */
function splice(html: string, edits: { from: number; to: number; text: string }[]): string {
  let out = "", at = 0;
  for (const e of [...edits].sort((a, b) => a.from - b.from || b.to - a.to)) {
    if (e.from < at) continue;
    out += html.slice(at, e.from) + e.text;
    at = e.to;
  }
  return out + html.slice(at);
}

const insert = (at: number, text: string) => ({ from: at, to: at, text });

function headStart(html: string, source: SourceElement[]): number {
  const head = source.find((e) => e.tag === "head") ?? source.find((e) => e.tag === "html");
  return head?.tagEnd ?? /^\s*<!doctype[^>]*>/i.exec(html)?.[0].length ?? 0;
}

const SCRIPT_LIMIT = 3 * 1024 * 1024;

/** The frame blocks scripts from other sites, so the ones a slide loads are put into the file itself. */
async function inlineScripts(html: string, problems: string[]): Promise<string> {
  const source = readSource(html);
  const scripts = source.filter((e) => e.tag === "script" && e.attrs.src !== undefined);
  let room = SCRIPT_LIMIT;
  const fetched = await Promise.all(scripts.map(async (s) => {
    if (!/^(https?:)?\/\//i.test(s.attrs.src)) return null;
    return fetchPublic(new URL(s.attrs.src, "https://x.invalid")).then((r) => r.body.toString("utf8"), () => null);
  }));
  const bodyEnd = /<\/body\s*>/i.exec(html)?.index ?? html.length;
  const late: string[] = [];
  const edits = scripts.flatMap((s, i) => {
    const code = fetched[i];
    if (code === null || s.attrs.type === "module" || code.length > room) {
      problems.push(`script not available: ${s.attrs.src.slice(0, 120)}`);
      return [];
    }
    room -= code.length;
    const safe = (js: string) => js.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
    const tag = `<script>${safe(code)}</script>${s.attrs.onload ? `<script>${safe(s.attrs.onload)}</script>` : ""}`;
    const waits = s.attrs.defer !== undefined || s.attrs.async !== undefined;
    if (waits) late.push(tag);
    return [{ from: s.start, to: s.end, text: waits ? "" : tag }];
  });
  if (late.length) edits.push(insert(bodyEnd, late.join("\n")));
  return splice(html, edits);
}

/* ---------- finding the slides ---------- */

export interface Found {
  /** One per slide, in deck order: the element's number in the source, or null when a script made it. */
  elements: (number | null)[];
}

const number = (html: string) => splice(html, readSource(html).map((e, i) => insert(e.nameEnd, ` data-le-n="${i}"`)));

/** How many slides are in this file? Never fails: a file we can't make sense of is one slide. */
export async function findHtmlSlides(browser: Browser, html: string): Promise<Found> {
  let s: Stage | undefined;
  try {
    s = await stage(browser, number(await inlineScripts(html, [])));
    await s.settle(2_000);
    const elements = await within(s.frame.evaluate(markSlides, CANVAS), 8_000, "Looking for slides");
    if (elements.length > MAX_HTML_SLIDES) console.warn(`[ingest] ${elements.length} slides in one HTML file, kept the first ${MAX_HTML_SLIDES}`);
    return { elements: elements.slice(0, MAX_HTML_SLIDES) };
  } catch (e) {
    console.warn("[ingest] couldn't look for slides in the file, taking it as one:", String(e));
    return { elements: [] };
  } finally {
    await s?.close();
  }
}

/* ---------- walking through the deck ---------- */

interface Reference {
  text: string;
  png: string;
  snapshot: string;
  steps: number;
}
interface Walk {
  drive: Drive | null;
  slides: (Reference | null)[];
  errors: Set<string>;
  /** Where the slides are, when a script made them. */
  marks?: string[];
}

const WAYS: Drive[] = [{ how: "key", key: " " }, { how: "key", key: "ArrowRight" }, { how: "key", key: "PageDown" }, { how: "key", key: "ArrowDown" }, { how: "click" }, { how: "scroll" }];
const MAX_STEPS = 40;
/** What a slide gets after it comes up, in the walk and in the version that is held against it: one that moves in a loop is then seen at the same moment of it. */
const ARRIVED_MS = 1_500;
/** How many moments of a slide that moves are held against the deck, and how far apart they are. */
const MOMENTS = 10, MOMENT_MS = 350;
/** This many presses in a row that change nothing, and the deck isn't listening. */
const MAX_IDLE = 3;

const currentOf = (f: Frame) => within(f.evaluate(() => (globalThis as unknown as DeckWindow).__leDeck.current()), 5_000, "Asking for the slide");
const press = async (s: Stage, drive: Drive, aim: number) => {
  await within(s.frame.evaluate(([d, n]) => { const deck = (globalThis as unknown as DeckWindow).__leDeck; deck.aim(n); deck.advance(d); }, [drive, aim] as const), 5_000, "Moving on");
  await s.settle(ARRIVED_MS);
};
interface DeckWindow {
  __leDeck: { current(): number; advance(d: Drive): void; hideChrome(): void; aim(n: number): void };
}

/** Opens the whole deck with its slides marked. Slides a script made are found again by the same rules. */
async function openWhole(browser: Browser, html: string, found: Found): Promise<Stage> {
  const s = await stage(browser, withShim(markAll(html, found), { slide: 1, lock: "all" }));
  await s.settle(2_000);
  if (found.elements.some((e) => e === null)) await within(s.frame.evaluate(markSlides, CANVAS), 8_000, "Looking for slides");
  return s;
}

/** Which input moves this deck, and how many presses each slide takes before the next one comes. */
async function findWay(browser: Browser, html: string, found: Found): Promise<{ drive: Drive; steps: number[] } | null> {
  const n = found.elements.length;
  for (const drive of WAYS) {
    const s = await openWhole(browser, html, found);
    try {
      const steps: number[] = [];
      if (drive.how === "scroll") {
        for (let k = 1; k <= n; k++) { await press(s, drive, k); if ((await currentOf(s.frame)) !== k) break; steps.push(0); }
      } else if ((await currentOf(s.frame)) === 1) {
        for (let k = 1; k < n; k++) {
          let presses = 0, idle = 0, before = await textOf(s.frame, k);
          while (presses < MAX_STEPS && idle < MAX_IDLE && (await currentOf(s.frame)) === k) {
            await press(s, drive, k);
            presses++;
            const after = await textOf(s.frame, k);
            idle = after === before ? idle + 1 : 0;
            before = after;
          }
          if ((await currentOf(s.frame)) !== k + 1) break;
          steps.push(presses - 1);
        }
        // The last slide has no next one to notice: press while its words still change.
        if (steps.length === n - 1) {
          let last = 0, before = await textOf(s.frame, n);
          for (let i = 1; i <= MAX_STEPS && i - last <= 2; i++) {
            await press(s, drive, n);
            if ((await currentOf(s.frame)) !== n) break;
            const after = await textOf(s.frame, n);
            if (after !== before) { last = i; before = after; }
          }
          steps.push(last);
        }
      }
      if (steps.length === n) return { drive, steps };
    } finally {
      await s.close();
    }
  }
  return null;
}

async function walkDeck(browser: Browser, html: string, found: Found): Promise<Walk> {
  const n = found.elements.length;
  const way = await findWay(browser, html, found);
  const s = await openWhole(browser, html, found);
  const slides: Walk["slides"] = [];
  let marks: Walk["marks"];
  try {
    if (found.elements.some((e) => e === null)) marks = await within(s.frame.evaluate(placesOf), 5_000, "Noting where the slides are");
    for (let k = 1; k <= n; k++) {
      if (way && way.drive.how === "scroll") await press(s, way.drive, k);
      else if (way && k > 1) await press(s, way.drive, k);
      if ((await currentOf(s.frame)) !== k) { slides.push(null); continue; }
      if (way) for (let i = 0; i < way.steps[k - 1]; i++) await press(s, way.drive, k);
      await s.frame.evaluate((i) => { const deck = (globalThis as unknown as DeckWindow).__leDeck; deck.aim(i); deck.hideChrome(); }, k);
      await s.settle();
      slides.push({ text: await textOf(s.frame, k), png: await shoot(s, k), steps: way?.steps[k - 1] ?? 0, snapshot: await within(s.frame.evaluate(freeze, k), 10_000, "Copying the slide") });
    }
  } finally {
    await s.close();
  }
  return { drive: way?.drive ?? null, slides, errors: new Set(s.errors), marks };
}

/** A picture of the slide itself. What lies around it in the deck, such as the next slide, isn't part of it. */
const shoot = async (s: Stage, k: number) => {
  const box = await within(s.frame.evaluate(contentBox, [k, CANVAS] as const), 8_000, "Measuring the slide");
  const [x, y] = [Math.max(0, box?.left ?? 0), Math.max(0, box?.top ?? 0)];
  const [w, h] = [Math.min(CANVAS.width, box?.right ?? CANVAS.width) - x, Math.min(CANVAS.height, box?.bottom ?? CANVAS.height) - y];
  return (await s.page.screenshot({ timeout: 10_000, ...(w > 20 && h > 20 && { clip: { x, y, width: w, height: h } }) })).toString("base64");
};
const textOf = (f: Frame, k: number) => within(f.evaluate(slideText, k), 8_000, "Reading the slide");

/* ---------- building and checking the versions ---------- */

const withShim = (html: string, config: ShimConfig) => splice(html, [insert(headStart(html, readSource(html)), shimTag(config))]);

const markAll = (html: string, found: Found) => {
  const source = readSource(html);
  return splice(html, found.elements.flatMap((e, i) => (e === null ? [] : [insert(source[e].nameEnd, ` data-le-slide="${i + 1}"`)])));
};

/** The file with only slide `k` (1-based) left. Wrappers that held nothing but other slides go too. */
export function keepOnly(html: string, found: Found, k: number): string | null {
  if (found.elements.some((e) => e === null)) return null;
  const source = readSource(html);
  const slides = found.elements.map((e) => source[e!]);
  const mine = slides[k - 1];
  const above = new Set<SourceElement>();
  for (let a: SourceElement | null = mine; a; a = a.parent) above.add(a);
  const cut = new Set(slides.filter((s) => s !== mine));
  for (const s of [...cut])
    for (let up = s.parent; up && !above.has(up) && up.children.every((c) => cut.has(c)); up = up.parent) cut.add(up);
  return splice(html, [...[...cut].map((s) => ({ from: s.start, to: s.end, text: "" })), insert(mine.nameEnd, ` data-le-slide="${k}"`)]);
}

/** Words that come and go while nobody touches anything are the slide's own animation: they say nothing about the keys. */
async function changesByItself(s: Stage, k: number): Promise<boolean> {
  const before = await textOf(s.frame, k);
  for (let i = 0; i < 6; i++) {
    await s.settle(3_000);
    if ((await textOf(s.frame, k)) !== before) return true;
  }
  return false;
}

/** null when the version shows the slide as the reference does, otherwise what is wrong with it. */
async function check(browser: Browser, html: string, k: number, ref: Reference | null, known: Set<string>, live: boolean): Promise<string | null> {
  const s = await stage(browser, html);
  try {
    // A deck that is brought to its slide has to be there before anyone would notice.
    await s.settle(live ? ARRIVED_MS : 0);
    const there = async () => live ? (await currentOf(s.frame)) === k : true;
    if (!(await there())) return "the slide doesn't come up";
    await s.settle();
    const fresh = s.errors.filter((e) => !known.has(e));
    if (live && fresh.length) return `script error: ${fresh[0].slice(0, 160)}`;
    let text = await textOf(s.frame, k);
    if (!ref && !text && live) return "its words differ from the deck";
    // What moves by itself since the page opened was at some moment of its own when the deck was looked at: that moment is waited for.
    for (let i = 0, seen = ""; ref; i++) {
      const png = await shoot(s, k);
      const off = text === ref.text ? await within(s.page.evaluate(difference, [png, ref.png] as const), 10_000, "Comparing") : null;
      if (off !== null && off <= 0.01) break;
      if (!live || i === MOMENTS || seen === text + png) return off === null ? "its words differ from the deck" : `it looks different from the deck (${Math.round(off * 100)}% of the picture)`;
      seen = text + png;
      await s.settle(MOMENT_MS);
      text = await textOf(s.frame, k);
    }
    if (live) {
      // Real key presses and a click on an empty spot must leave it where it is.
      await s.page.mouse.click(CANVAS.width - 12, CANVAS.height / 2);
      for (const key of ["ArrowRight", "ArrowLeft", "Space", "PageDown", "End"]) await s.page.keyboard.press(key);
      await s.settle(3_000);
      if (!(await there()) || ((await textOf(s.frame, k)) !== text && !(await changesByItself(s, k)))) return "the deck's navigation still moves it";
    }
    return null;
  } catch (e) {
    return String((e as Error).message ?? e).slice(0, 200);
  } finally {
    await s.close();
  }
}

/** Scales and moves the slide so that it fills the canvas, whatever size the deck was made for. */
async function fitToCanvas(browser: Browser, html: string, k: number | null): Promise<string> {
  const s = await stage(browser, html);
  try {
    await s.settle();
    const box = await within(s.frame.evaluate(contentBox, [k, CANVAS] as const), 8_000, "Measuring the slide");
    const [w, h] = [box.right - box.left, box.bottom - box.top];
    const scale = Math.min(CANVAS.width / w, CANVAS.height / h);
    const off = [box.left - (CANVAS.width - w) / 2, box.top - (CANVAS.height - h) / 2].some((x) => Math.abs(x) > 1);
    if (Math.abs(scale - 1) < 0.005 && !off) return html;
    const css = scale < 0.5
      ? "html{overflow-y:auto!important}" // a long page, not a slide: shrunk to fit it would be unreadable
      : `html{transform:translate(${((CANVAS.width - w * scale) / 2 - box.left * scale).toFixed(2)}px,${((CANVAS.height - h * scale) / 2 - box.top * scale).toFixed(2)}px) scale(${scale.toFixed(5)})!important;transform-origin:0 0!important}`;
    return splice(html, [insert(headStart(html, readSource(html)), `<style data-le-fit>${css}</style>`)]);
  } finally {
    await s.close();
  }
}

/* ---------- the whole job ---------- */

/** `onSlide` is called for each slide as soon as it is done, in any order. A slide that can't be made is reported, not thrown. */
export async function splitHtml(
  browser: Browser, original: string, found: Found, onSlide: (index: number, result: HtmlSlide | Error) => void | Promise<void>, parallel = 4,
  /** The slides to make, by index: an import reads a long deck a few slides at a time (lib/ingest/pipeline.ts). All when left out. */
  only?: ReadonlySet<number>,
): Promise<void> {
  const problems: string[] = [];
  const html = await inlineScripts(original, problems);
  // The kit under /slide-frame/ and the course's own files under /api/assets/ are served to every frame, so a slide may link
  // them (a course map's slides do, and the pictures of a PDF it was made from).
  if (/\b(src|href)\s*=\s*["'](?!https?:|\/\/|data:|#|mailto:|javascript:|blob:|about:|\/slide-frame\/|\/api\/assets\/)[^"'\s]+\.(png|jpe?g|gif|svg|webp|css|js|woff2?|mp4)\b/i.test(html))
    problems.push("refers to files next to it that weren't uploaded");

  const n = found.elements.length;
  if (n < 2) {
    const page = /<script\b/i.test(html) ? withShim(html, {}) : html;
    const fitted = await fitToCanvas(browser, page, null).catch(() => page);
    await onSlide(0, { html: fitted, method: "whole", problems });
    return;
  }

  // Timed (lib/timing.ts): the walk goes through the whole deck before any slide is made.
  const walk = await timePart("browser.walk", () => walkDeck(browser, html, found));
  const wanted = Array.from({ length: n }, (_, i) => i).filter((i) => !only || only.has(i));
  let next = 0;
  const worker = async () => {
    for (let k = next++; k < wanted.length; k = next++) {
      const i = wanted[k];
      try {
        await onSlide(i, await timePart("browser.slide", () => makeSlide(browser, html, found, walk, i + 1, problems)));
      } catch (e) {
        await onSlide(i, e instanceof Error ? e : new Error(String(e)));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, wanted.length) }, worker));
}

async function makeSlide(browser: Browser, html: string, found: Found, walk: Walk, k: number, shared: string[]): Promise<HtmlSlide> {
  const ref = walk.slides[k - 1];
  const problems = [...shared];
  const attempt = async (method: Method, page: string | null, live: boolean): Promise<HtmlSlide | null> => {
    if (!page) return null;
    const wrong = await check(browser, page, k, ref, walk.errors, live);
    if (wrong) { problems.push(`${method}: ${wrong}`); return null; }
    return { html: await fitToCanvas(browser, page, k), method, problems };
  };
  const alone = keepOnly(html, found, k);
  const moves = walk.drive && walk.drive.how !== "scroll" ? walk.drive : undefined;
  const result =
    (await attempt("live", alone && withShim(alone, { slide: k, lock: "keys", ...(ref?.steps && moves && { steps: ref.steps, drive: moves }) }), true)) ??
    (await attempt("live-full", walk.drive && ref && withShim(markAll(html, found), { slide: k, lock: "all", drive: walk.drive, steps: ref.steps, ...(walk.marks && { marks: walk.marks }) }), true)) ??
    (await attempt("snapshot", ref?.snapshot ?? null, false));
  if (result) return result;
  // Nothing matched exactly. A snapshot of the real thing still beats a live version that is known to be wrong.
  if (ref) return { html: await fitToCanvas(browser, ref.snapshot, k), method: "snapshot", problems };
  throw new Error(`this slide couldn't be taken out of the deck (${problems.slice(-2).join("; ")})`);
}

/* ---------- runs inside the page ---------- */
// Sent to Chromium as source text, so these can't use anything from outside themselves.

/**
 * Finds the slides of a deck by how decks are built: brothers of the same kind, each about as big as the screen or called a
 * slide, shown one at a time, and together holding nearly everything on the page. Marks them and returns their numbers.
 */
function markSlides(canvas: { width: number; height: number }): (number | null)[] {
  const [W, H] = [canvas.width, canvas.height];
  const classOf = (el: Element) => `${el.getAttribute("class") ?? ""} ${el.id}`.split(/\s+/).filter(Boolean);
  const isSlide = (el: Element) => el.getAttribute("aria-roledescription") === "slide" || classOf(el).some((c) => /^(.*[_-])?slide([_-]?\d+)?$/i.test(c));
  const holdsSlides = (el: Element) => /^(carousel|presentation|slideshow)$/.test(el.getAttribute("aria-roledescription") ?? "") || classOf(el).some((c) => /^(.*[_-])?(slides|deck|slideshow|presentation)$/i.test(c));
  const shown = (el: Element) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const weight = (el: Element) => {
    let n = el.querySelectorAll("img, svg, canvas, video, picture, math").length * 40;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) if (!walker.currentNode.parentElement?.closest("script, style, noscript, template")) n += (walker.currentNode.textContent ?? "").trim().length;
    return n;
  };
  const total = weight(document.body) || 1;
  const about = (xs: number[]) => Math.max(...xs) <= Math.min(...xs) * 1.05 + 2;

  const accept = (parent: Element, kids: Element[]): boolean => {
    if (kids.length < 2) return false;
    // The markup of reveal.js says what it is, also when its stylesheet is missing.
    if (parent.matches(".reveal > .slides")) return true;
    const named = kids.every(isSlide) || (holdsSlides(parent) && kids.every((k) => /^(section|article|div|li)$/.test(k.localName)));
    const rects = kids.filter(shown).map((k) => k.getBoundingClientRect());
    const boxes = rects.filter((r) => r.width > 0 && r.height > 0);
    const same = boxes.length > 0 && about(boxes.map((r) => r.width)) && about(boxes.map((r) => r.height));
    const full = boxes.length > 0 && boxes.every((r) => r.width >= W * 0.6 && r.height >= H * 0.6);
    const shaped = same && boxes.every((r) => r.width >= 480 && r.width / r.height > 1.2 && r.width / r.height < 2.4);
    const onScreen = boxes.filter((r) => {
      const w = Math.min(r.right, W) - Math.max(r.left, 0), h = Math.min(r.bottom, H) - Math.max(r.top, 0);
      return w > 0 && h > 0 && w * h > r.width * r.height * 0.25;
    });
    const stacked = boxes.length > 1 && about(boxes.map((r) => r.left + W)) && about(boxes.map((r) => r.top + H)) && same;
    const single = onScreen.length <= 1 || stacked;
    return named ? full || shaped || (single && boxes.length < kids.length) : full && same && single;
  };

  let best: { kids: Element[]; share: number } | null = null;
  for (const parent of [document.body, ...document.body.querySelectorAll("*")]) {
    if (parent instanceof SVGElement || best?.kids.some((k) => k.contains(parent))) continue;
    const groups = new Map<string, Element[]>();
    for (const c of parent.children) if (!/^(script|style|link|template|noscript|br|hr|meta)$/.test(c.localName)) groups.set(c.localName, [...(groups.get(c.localName) ?? []), c]);
    for (const all of groups.values()) {
      // Decks keep other things beside their slides, such as a bar of the same tag, so try the named ones on their own too.
      for (const kids of [all.filter(isSlide), all]) {
        if (kids.length < 2) continue;
        const share = kids.reduce((n, k) => n + weight(k), 0) / total;
        if (share < 0.6 || (best && share <= best.share) || !accept(parent, kids)) continue;
        best = { kids, share };
      }
    }
  }
  // A slide that holds nothing but sections of its own kind is a stack of slides.
  const open = (el: Element): Element[] => {
    const kids = [...el.children].filter((c) => !/^(script|style|template)$/.test(c.localName));
    return el.localName === "section" && kids.length >= 2 && kids.every((k) => k.localName === "section") && el.parentElement?.matches(".slides") ? kids : [el];
  };
  const slides = best ? best.kids.flatMap(open).filter((el) => weight(el) > 0 || el.children.length > 0) : [];
  if (slides.length < 2) return [];
  slides.forEach((el, i) => el.setAttribute("data-le-slide", String(i + 1)));
  return slides.map((el) => (el.hasAttribute("data-le-n") ? Number(el.getAttribute("data-le-n")) : null));
}

/** A selector for each marked slide, in order: from the nearest thing with an id, or from the body. */
function placesOf(): string[] {
  const slides = [...document.querySelectorAll("[data-le-slide]")].sort((a, b) => Number(a.getAttribute("data-le-slide")) - Number(b.getAttribute("data-le-slide")));
  return slides.map((slide) => {
    const steps: string[] = [];
    for (let el: Element | null = slide; el && el !== document.body; el = el.parentElement) {
      if (el !== slide && el.id && document.querySelectorAll(`#${CSS.escape(el.id)}`).length === 1) return [`#${CSS.escape(el.id)}`, ...steps].join(">");
      const { localName } = el;
      steps.unshift(`${localName}:nth-of-type(${[...el.parentElement!.children].filter((c) => c.localName === localName).indexOf(el) + 1})`);
    }
    return ["body", ...steps].join(">");
  });
}

/** The words a student can see on slide `k`. */
function slideText(k: number): string {
  const root = document.querySelector(`[data-le-slide="${k}"]`) ?? document.body;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let out = "";
  while (walker.nextNode()) {
    const el = walker.currentNode.parentElement!;
    if (!el.closest("script, style, noscript, template") && el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) out += ` ${walker.currentNode.textContent}`;
  }
  return out.replace(/\s+/g, " ").trim();
}

/** The whole document as it stands, with only slide `k` left and nothing that runs. */
function freeze(k: number): string {
  const copy = document.documentElement.cloneNode(true) as HTMLElement;
  const pair = <T extends Element>(selector: string) => [...document.querySelectorAll<T>(selector)].map((live, i) => [live, copy.querySelectorAll<T>(selector)[i]] as const);
  for (const [live, twin] of pair<HTMLStyleElement>("style")) {
    // Rules added by script aren't in the tag's text.
    const rules = live.sheet ? [...live.sheet.cssRules].map((r) => r.cssText).join("\n") : "";
    if (!live.textContent?.trim() && rules) twin.textContent = rules;
  }
  for (const [live, twin] of pair<HTMLCanvasElement>("canvas")) {
    const img = document.createElement("img");
    for (const { name, value } of live.attributes) if (!/^on/i.test(name)) img.setAttribute(name, value);
    img.alt = live.getAttribute("aria-label") ?? "";
    try { img.src = live.toDataURL(); twin.setAttribute("data-le-swap", ""); twin.after(img); } catch { /* it drew a picture from elsewhere and can't be read */ }
  }
  for (const [live, twin] of pair<HTMLInputElement>("input")) { twin.setAttribute("value", live.value); twin.toggleAttribute("checked", live.checked); }
  for (const sheet of document.adoptedStyleSheets) {
    const style = document.createElement("style");
    style.textContent = [...sheet.cssRules].map((r) => r.cssText).join("\n");
    copy.querySelector("head")?.append(style);
  }
  copy.querySelectorAll(`script, noscript, iframe, object, embed, base, link[rel~="preload"], link[rel~="modulepreload"], [data-le-chrome], [data-le-swap], [data-le-frame], [data-le-slide]:not([data-le-slide="${k}"])`).forEach((el) => el.remove());
  for (const el of copy.querySelectorAll("*")) for (const { name } of [...el.attributes]) if (/^on/i.test(name) || name === "data-le-n") el.removeAttribute(name);
  copy.removeAttribute("data-le-n");
  return `<!doctype html>\n${copy.outerHTML}`;
}

/** Share of the picture that differs, compared at a quarter of the size so that a hair's breadth doesn't count. */
async function difference([a, b]: readonly [string, string]): Promise<number> {
  const [w, h] = [480, 270];
  const read = async (png: string) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], { type: "image/png" }), { resizeWidth: w, resizeHeight: h, resizeQuality: "medium" });
    const pen = new OffscreenCanvas(w, h).getContext("2d")!;
    pen.drawImage(bitmap, 0, 0);
    return pen.getImageData(0, 0, w, h).data;
  };
  const [x, y] = [await read(a), await read(b)];
  let off = 0;
  for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) > 60) off++;
  return off / (w * h);
}

/**
 * Where the slide is. In a deck: the marked element, or the stage around it when the element is only as tall as its words.
 * For a single page: its one big box, or else all of the page.
 */
function contentBox([k, canvas]: readonly [number | null, { width: number; height: number }]) {
  const plain = (r: DOMRect) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
  const slideLike = (r: DOMRect) => r.width >= 320 && r.width / r.height > 1.2 && r.width / r.height < 2.4;
  if (k !== null) {
    for (let el = document.querySelector(`[data-le-slide="${k}"]`); el && el !== document.body; el = el.parentElement) {
      const r = el.getBoundingClientRect();
      if (slideLike(r)) return plain(r);
    }
    return { left: 0, top: 0, right: canvas.width, bottom: canvas.height };
  }
  const kids = [...document.body.children].filter((c) => !/^(script|style|link|template|noscript)$/.test(c.localName) && c.checkVisibility() && c.getBoundingClientRect().height > 0);
  if (kids.length === 1) {
    const r = kids[0].getBoundingClientRect();
    if (slideLike(r) && r.width < canvas.width * 0.97 && r.height < canvas.height * 1.5) return plain(r);
  }
  const root = document.scrollingElement ?? document.documentElement;
  const [w, h] = [Math.max(canvas.width, root.scrollWidth), Math.max(canvas.height, root.scrollHeight)];
  return { left: 0, top: 0, right: w > canvas.width + 8 ? w : canvas.width, bottom: h > canvas.height + 8 ? h : canvas.height };
}
