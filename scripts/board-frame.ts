// Runs widgets in a real browser frame, the way components/widget/WidgetFrame.tsx does, and says whether each one works:
// the document from buildWidgetDoc in an iframe with sandbox="allow-scripts", its files from public/ (served by a small static
// server of its own on a free local port, so no dev server is needed), and the frame's own `ready` or `failed`. For the real runs of the board
// (scripts/board-jobs.ts): a widget that fails here is one the page would show as failed, and its error is what the page
// would send a job to repair it.
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { COLUMN_PX, ROW_PX, type WidgetSpec } from "../lib/board/types";
import type { StyleTokens } from "../lib/types";
import { buildWidgetDoc } from "../lib/widgets/srcdoc";

const PUBLIC = path.join(import.meta.dirname, "..", "public");
/** As WidgetFrame: a frame that hasn't said ready by then has failed. */
const READY_MS = 4_000;
/** After ready, how long it runs (and is touched, if it's a lab) before we call it working: most scripts fail in a frame. */
const WATCH_MS = 1_500;
const TYPES: Record<string, string> = { ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".ttf": "font/ttf" };

export interface FrameResult {
  state: "ready" | "failed";
  /** The frame's own words, as the page would pass them on to a repair. */
  error: string | null;
  /** From the frame being put on the page to its ready or failed. */
  ms: number;
  /** Where its picture was saved. */
  shot: string | null;
  /** What was done to it last before it failed ("its button "Run" was pressed"), or null: it failed by itself. */
  after: string | null;
}

export interface Frames {
  run(id: string, spec: WidgetSpec, size: { w: number; h: number | null }): Promise<FrameResult>;
  close(): Promise<void>;
}

export async function openFrames(tokens: StyleTokens, shots: string | null): Promise<Frames> {
  // Not Playwright's routing: a sandboxed frame runs in a process of its own, and its first requests leave before the routing
  // reaches it.
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname === "/") return res.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><html><body style='margin:0'></body></html>");
    const file = path.join(PUBLIC, path.normalize(decodeURIComponent(url.pathname)));
    if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" }).end(fs.readFileSync(file));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const ORIGIN = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // Desktop Chrome gives every sandboxed frame its own process; Playwright's headless build only does with this switch.
  const browser: Browser = await chromium.launch({ args: ["--site-per-process"] });
  const context: BrowserContext = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  if (shots) fs.mkdirSync(shots, { recursive: true });
  let n = 0;

  async function run(id: string, spec: WidgetSpec, size: { w: number; h: number | null }): Promise<FrameResult> {
    const page: Page = await context.newPage();
    const token = `t${Date.now()}${n++}`;
    const said: { type: string; error?: string; at: number }[] = [];
    await page.exposeFunction("__said", (m: { type: string; error?: string }) => said.push({ ...m, at: Date.now() }));
    await page.goto(`${ORIGIN}/`);
    const width = Math.round(size.w * COLUMN_PX);
    const height = Math.round((size.h ?? 8) * ROW_PX);
    const t0 = Date.now();
    await page.evaluate(({ doc, token, width, height }) => {
      const frame = document.createElement("iframe");
      frame.setAttribute("sandbox", "allow-scripts");
      frame.setAttribute("referrerpolicy", "no-referrer");
      frame.style.cssText = `width:${width}px;height:${height}px;border:0;display:block`;
      window.addEventListener("message", (e) => {
        const m = e.data as { type?: string; token?: string; error?: string };
        if (e.source !== frame.contentWindow || m?.token !== token) return;
        if (m.type === "ready" || m.type === "failed") (window as unknown as { __said: (m: object) => void }).__said({ type: m.type, error: m.error });
      });
      frame.srcdoc = doc;
      document.body.append(frame);
    }, { doc: buildWidgetDoc(spec, { token, origin: ORIGIN, interactive: true }, tokens), token, width, height });

    const first = () => said.find((m) => m.type === "failed") ?? said[0];
    while (!first() && Date.now() - t0 < READY_MS) await page.waitForTimeout(50);
    let result: FrameResult;
    const done: { at: number; what: string }[] = [];
    if (!first()) result = { state: "failed", error: "It didn't get ready in time. A script may be stuck, or too slow.", ms: READY_MS, shot: null, after: null };
    else {
      // A lab: move its first slider and press its first button, as a student would, and keep watching.
      if (spec.kind === "lab" && first()!.type === "ready") {
        const frame = page.frames().find((f) => f !== page.mainFrame());
        await page.waitForTimeout(WATCH_MS / 2);
        const slider = frame?.locator('input[type="range"]').first();
        if (slider && (await slider.count())) {
          const label = await slider.getAttribute("aria-label").catch(() => null);
          done.push({ at: Date.now(), what: `the slider${label ? ` "${label}"` : ""} was moved` });
          await slider.focus().catch(() => {});
          for (let i = 0; i < 5; i++) await slider.press("ArrowRight").catch(() => {});
        }
        const button = frame?.locator("aside.panel button").first();
        if (button && (await button.count())) {
          done.push({ at: Date.now(), what: `the button "${(await button.textContent().catch(() => ""))?.trim()}" was pressed` });
          await button.click({ timeout: 1_000 }).catch(() => {});
        }
        await page.waitForTimeout(WATCH_MS / 2);
      } else await page.waitForTimeout(WATCH_MS);
      const failed = said.find((m) => m.type === "failed");
      result = failed
        ? { state: "failed", error: failed.error ?? "failed", ms: failed.at - t0, shot: null, after: done.filter((d) => d.at <= failed.at).at(-1)?.what ?? null }
        : { state: "ready", error: null, ms: said[0].at - t0, shot: null, after: null };
    }
    if (shots) {
      result.shot = path.join(shots, `${id}-${n}.png`);
      await page.screenshot({ path: result.shot, clip: { x: 0, y: 0, width, height } }).catch(() => { result.shot = null; });
    }
    await page.close();
    return result;
  }

  return { run, close: async () => { await browser.close(); server.close(); } };
}
