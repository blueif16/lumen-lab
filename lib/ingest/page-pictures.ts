// Pages of a PDF as pictures, for the model to look at where a page's text doesn't say what is on it (lib/passages/look.ts).
// The same PDF.js that reads the text (unpdf) draws them, in the headless browser the app has already for slides.
import { existsSync } from "node:fs";
import path from "node:path";
import { FAKE_ORIGIN, openPage, withBrowser, within } from "./browser";
import { readOriginal } from "./files";

/** The longer side in pixels: about 130 to the inch on a printed page, where small print can still be read. */
const SIDE = 1_500;
const OPEN_MS = 40_000;
const DRAW_MS = 25_000;

const unpdf = path.join(process.cwd(), "node_modules", "unpdf", "dist");
/** next.config.ts has them carried to Vercel. */
export const FILES = ["pdfjs", "pdfjs-decoders", "pdfjs-loader", "pdfjs-rolldown-runtime", "pdfjs-jbig2", "pdfjs-jbig2_nowasm_fallback", "pdfjs-openjpeg", "pdfjs-openjpeg_nowasm_fallback"];
// Scans are often in the formats of fax machines and of JPEG 2000, whose decoders come as files of their own.
const SHELL = `<!doctype html><meta charset="utf-8"><body><script type="module">
import * as pdf from "/pdfjs.mjs";
import { loadDecoder } from "/pdfjs-decoders.mjs";
globalThis[Symbol.for("unpdf.loadImageDecoder")] = loadDecoder;
globalThis.pdfLib = pdf;</script>`;

interface Doc { getPage(n: number): Promise<{ getViewport(o: { scale: number }): { width: number; height: number }; render(o: object): { promise: Promise<void> }; cleanup(): void }> }
interface InPage { pdfLib: { getDocument(o: object): { promise: Promise<Doc> } }; pdfDoc: Doc }

/**
 * Draws `pages` of a file kept with saveOriginal, and gives each to `each` as a data: URL as soon as it is there, or null for
 * one that can't be drawn. `stop` is asked before each page: true and the rest is left.
 */
export async function drawPages(file: string, pages: number[], each: (page: number, picture: string | null) => void, stop: () => boolean = () => false): Promise<void> {
  if (!pages.length) return;
  // On Vercel a function holds only the files its trace lists. Without them the browser would wait half a minute for nothing.
  if (!existsSync(path.join(unpdf, "pdfjs.mjs"))) return console.error("[pages] PDF.js isn't among the files of this server, so no page can be looked at: next.config.ts, PDF_JS");
  const body = await readOriginal(file);
  if (!body) return console.warn(`[pages] ${file} is gone, so its pages can't be looked at`);
  await withBrowser(async (browser) => {
    const { page: tab, context } = await openPage(browser, {
      served: {
        "/": { body: SHELL, contentType: "text/html; charset=utf-8" },
        "/document.pdf": { body, contentType: "application/pdf" },
        ...Object.fromEntries(FILES.map((f) => [`/${f}.mjs`, { path: path.join(unpdf, `${f}.mjs`), contentType: "text/javascript" }])),
      },
    });
    try {
      await tab.goto(FAKE_ORIGIN);
      await tab.waitForFunction("globalThis.pdfLib");
      await within(tab.evaluate(async () => {
        const g = globalThis as unknown as InPage;
        const data = new Uint8Array(await (await fetch("/document.pdf")).arrayBuffer());
        g.pdfDoc = await g.pdfLib.getDocument({ data, isEvalSupported: false, verbosity: 0 }).promise;
      }), OPEN_MS, "Opening the document");
      for (const n of pages) {
        if (stop()) return;
        const picture = await within(tab.evaluate(async ({ n, side }) => {
          const page = await (globalThis as unknown as InPage).pdfDoc.getPage(n);
          const whole = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: Math.min(4, side / Math.max(whole.width, whole.height)) });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const context = canvas.getContext("2d")!;
          context.fillStyle = "#fff";
          context.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvas, canvasContext: context, viewport }).promise;
          page.cleanup();
          return canvas.toDataURL("image/jpeg", 0.82);
        }, { n, side: SIDE }), DRAW_MS, `Drawing page ${n}`).catch((e: Error) => { console.warn(`[pages] page ${n} of ${file} couldn't be drawn:`, e.message); return null; });
        each(n, picture);
      }
    } finally {
      await context.close().catch(() => {});
    }
  });
}
