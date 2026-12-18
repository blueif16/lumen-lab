// A picture of what the student is looking at, with the spot they marked drawn on it. The models get it when the words
// under a spot can't say what it is: something drawn with the pen, a figure, or a part of a figure.
//
// The student's slide may have moved on since it loaded (steps opened, a slider pulled), so the browser sends the slide's
// document as it stands and this renders that, with scripts off and under the same network rules as an upload.
import fs from "node:fs";
import path from "node:path";
import type { Browser } from "playwright";
import sharp from "sharp";
import { DATA_DIR } from "./db";
import { newId } from "./ids";
import { FAKE_ORIGIN, launchBrowser, openPage, within } from "./ingest/browser";
import { inkPath } from "./ink";
import { framePolicy } from "./slide-kit/srcdoc";
import { CANVAS, type BBox, type Stroke } from "./types";

/** A colour slides hardly ever use, so the student's marks can't be mistaken for the slide's own. The prompt names it. */
const INK = "#ff00c8";
const RENDER_LIMIT_MS = 8_000;
const IDLE_MS = 10 * 60_000;

// Survives hot reloads, so a dev server doesn't collect browsers.
interface State { browser: Promise<Browser> | null; idle?: NodeJS.Timeout; unused: Map<string, Promise<Buffer | null>> }
const state: State = ((globalThis as unknown as { __learneasePictures?: State }).__learneasePictures ??= { browser: null, unused: new Map() });

/** One browser stays open between questions, because starting it takes longer than the picture does. */
export async function warmBrowser(): Promise<Browser> {
  clearTimeout(state.idle);
  state.idle = setTimeout(() => {
    const old = state.browser;
    state.browser = null;
    void old?.then((b) => b.close()).catch(() => {});
  }, IDLE_MS);
  state.idle.unref();
  const ready = await state.browser?.catch(() => null);
  if (ready?.isConnected()) return ready;
  state.browser = launchBrowser();
  return state.browser;
}

/* ---------- drawing the marks ---------- */

const px = (n: number, size: number) => Math.round(n * size * 10) / 10;

export function marksSvg(bbox: BBox, strokes: Stroke[]): string {
  const { width: w, height: h } = CANVAS;
  const [x0, y0, x1, y1] = bbox;
  const shape = strokes.length
    ? `<path d="${inkPath(strokes)}"/>`
    : `<rect x="${px(x0, w) - 8}" y="${px(y0, h) - 8}" width="${px(x1 - x0, w) + 16}" height="${px(y1 - y0, h) + 16}" rx="10"/>`;
  // White underneath, so the line also shows on a slide that is pink.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" fill="none" stroke-linecap="round" stroke-linejoin="round">`
    + `<g stroke="#fff" stroke-width="11">${shape}</g><g stroke="${INK}" stroke-width="6">${shape}</g></svg>`;
}

/* ---------- making and reading pictures ---------- */

const ID = /^pic_[0-9a-z]{6,40}$/;
const fileOf = (id: string) => path.join(DATA_DIR, "pictures", `${id}.webp`);

/** Runs inside the page. Scrolling isn't part of a document's HTML, so the snapshot writes it down. */
function restoreScrolling() {
  for (const el of document.querySelectorAll("[data-le-scroll]")) {
    const [left, top] = el.getAttribute("data-le-scroll")!.split(",").map(Number);
    (el === document.documentElement ? document.scrollingElement ?? el : el).scrollTo({ left, top, behavior: "instant" });
  }
}

// WebP, because the picture is uploaded with every call and its size is most of what it costs in time. Measured Dec 15 at
// 1920 px, read equally well: JPEG at 209 KB added 0.6 s to the first word, this at 75 KB added 0.2 s.
export async function renderPicture(opts: { html: string; source: "upload" | "generated"; bbox: BBox; strokes: Stroke[] }): Promise<Buffer> {
  const { page, context } = await openPage(await warmBrowser(), {
    web: opts.source === "upload", scripts: false,
    served: { "/": { body: opts.html, contentType: "text/html; charset=utf-8", policy: framePolicy(opts.source, FAKE_ORIGIN) } },
  });
  try {
    const shot = await within((async () => {
      // A picture on the web that never arrives must not cost us the rest.
      await page.goto(FAKE_ORIGIN, { waitUntil: "load", timeout: 4_000 }).catch(() => {});
      await page.evaluate(restoreScrolling);
      return page.screenshot({ animations: "disabled", timeout: 5_000 });
    })(), RENDER_LIMIT_MS, "Picturing the slide");
    return await sharp(shot).composite([{ input: Buffer.from(marksSvg(opts.bbox, opts.strokes)) }]).webp({ quality: 80 }).toBuffer();
  } finally {
    void context.close().catch(() => {});
  }
}

/** Pictures no question has used yet. Most taps on a figure never become one, so only those that do are written to disk. */
const MAX_UNUSED = 40;

/** Starts making the picture and returns its id at once: the student is still typing, so it's there before it's needed. */
export function startPicture(opts: Parameters<typeof renderPicture>[0]): string {
  const id = newId("pic");
  state.unused.set(id, renderPicture(opts).catch((e) => {
    console.error(`picture ${id} failed:`, (e as Error).message);
    return null;
  }));
  if (state.unused.size > MAX_UNUSED) state.unused.delete(state.unused.keys().next().value!);
  return id;
}

/** As a data: URL, or null when there isn't one. The question then goes ahead with the words alone. */
export async function readPicture(id: string | undefined): Promise<string | null> {
  if (!id || !ID.test(id)) return null;
  const saved = fileOf(id);
  const fresh = await state.unused.get(id);
  if (fresh) {
    fs.mkdirSync(path.dirname(saved), { recursive: true });
    fs.writeFileSync(saved, fresh); // for a second try, also after a restart
    state.unused.delete(id);
  }
  const file = fresh ?? (fs.existsSync(saved) ? fs.readFileSync(saved) : null);
  if (!file) console.warn(`picture ${id} is gone, so the question goes ahead without it`);
  return file && `data:image/webp;base64,${file.toString("base64")}`;
}
