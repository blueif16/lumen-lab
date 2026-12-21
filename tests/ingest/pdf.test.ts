import { dir } from "./setup";
import sharp from "sharp";
import { chromium } from "playwright";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { makePdf, TIDES } from "../fixtures/make-pdf";

const { readPdf, toParagraphs, findHeadings, dropFurniture, PDF_LIMITS } = await import("../../lib/ingest/pdf");
const { BadFile } = await import("../../lib/ingest/pptx");
void dir;

beforeEach(() => {
  for (const m of ["log", "warn"] as const) vi.spyOn(console, m).mockImplementation(() => {});
});

describe("reading a PDF", () => {
  it("keeps the text in reading order, with its title, headings and levels, and drops headers and page numbers", async () => {
    const doc = await readPdf(makePdf(TIDES));
    // The file's own title is a file name, so the largest heading on page 1 is the title.
    expect(doc).toMatchObject({ title: "How the tides work", pages: 2, read: 2, scanned: [] });
    expect(doc.blocks.map((b) => [b.page, b.kind === "heading" ? `h${b.level}` : "p", b.text.slice(0, 24)])).toEqual([
      [1, "p", "These notes explain why "],
      [1, "h1", "1 The pull of the Moon"],
      [1, "p", "The Moon pulls on the who"],
      [1, "h2", "1.1 Why the times move"],
      [1, "p", "The Moon goes round the E"],
      [2, "h1", "2 Spring and neap tides"],
      [2, "p", "The Sun pulls on the ocea"],
      [2, "p", "When the Sun and the Moon"],
      [2, "h2", "2.1 A worked case"],
      [2, "p", "Say a harbour has a range"],
    ].map(([p, k, t]) => [p, k, (t as string).slice(0, 24)]));
    // A paragraph that wraps over five lines is one block, its lines joined with single spaces.
    expect(doc.blocks[2].text).toMatch(/^The Moon pulls .* faces it\. The water there .* twenty-five minutes apart\.$/);
    expect(doc.blocks.some((b) => /Ocean notes|^\d+$/.test(b.text))).toBe(false);
  });

  it("finds the pictures, leaves out icons, places each before the text below it and takes its caption out of the text", async () => {
    const doc = await readPdf(makePdf(TIDES));
    expect(doc.pictures.map((p) => ({ page: p.page, size: [p.width, p.height], caption: p.caption, before: doc.blocks[p.before]?.text.slice(0, 22) }))).toEqual([
      { page: 1, size: [480, 320], caption: "Figure 1: The two bulges of water, one under the Moon and one on the far side.", before: "1.1 Why the times move" },
      { page: 2, size: [400, 260], caption: "", before: "2.1 A worked case" },
    ]);
    expect(doc.blocks.some((b) => b.text.startsWith("Figure 1"))).toBe(false);
    const meta = await sharp(doc.pictures[0].webp).metadata();
    expect(meta).toMatchObject({ format: "webp", width: 480, height: 320 });
  });

  it("leaves out a picture that comes back on every page, such as a logo", async () => {
    const logo = { kind: "picture" as const, px: [200, 120] as [number, number], pt: 120, tint: [90, 90, 90] as [number, number, number] };
    const page = (n: number) => [logo, { kind: "h1" as const, text: `Part ${n}` }, { kind: "p" as const, text: `What part ${n} says, in a sentence or two of plain text.` }];
    const doc = await readPdf(makePdf({ pages: [page(1), page(2), page(3)] }));
    expect(doc.pictures).toEqual([]);
    expect(doc.blocks.filter((b) => b.kind === "heading").map((b) => b.text)).toEqual(["Part 1", "Part 2", "Part 3"]);
  });

  it("reads a long document up to its limit of pages", async () => {
    const doc = await readPdf(makePdf(TIDES), { ...PDF_LIMITS, pages: 1 });
    expect(doc).toMatchObject({ pages: 2, read: 1 });
    expect(doc.blocks.every((b) => b.page === 1)).toBe(true);
  });

  it("refuses a file that isn't a PDF, or is too large", async () => {
    await expect(readPdf(Buffer.from("<html>not a pdf</html>"))).rejects.toThrow(BadFile);
    await expect(readPdf(Buffer.from("%PDF-1.7\nnothing else"))).rejects.toThrow(BadFile);
    await expect(readPdf(makePdf(TIDES), { ...PDF_LIMITS, bytes: 100 })).rejects.toThrow("too large");
  });

  it("reads a PDF a browser printed: fonts with their own names, bold headings at the size of the text, bookmarks and other scripts", async () => {
    const browser = await chromium.launch();
    let pdf: Buffer;
    try {
      const page = await browser.newPage();
      await page.setContent(`<!doctype html><html lang="en"><title>Heat engines</title><style>body{font:11pt Georgia,serif;margin:2cm}h1{font-size:22pt}h2{font-size:15pt}.bh{font-weight:bold}canvas{width:8cm;height:5cm;display:block}</style>
        <h1>Heat engines in one lesson</h1><p>A heat engine turns heat into work. It takes heat from something hot, turns part of it into motion, and gives the rest to something cold.</p>
        <h2>The cycle</h2><p>Steam pushes a piston out. The steam cools, the piston comes back, and the cycle starts again.</p>
        <p class="bh">Why some heat is always lost</p><p>No engine can give all its heat to the work. Some must flow to the cold side, or the cycle can't close.</p>
        <canvas id="c" width="600" height="380"></canvas><p><i>Figure 2. A piston engine, drawn simply.</i></p>
        <h2>Efficiency</h2><p>Efficiency is the work out divided by the heat in. 效率 is the word for it in Chinese.</p>`);
      await page.evaluate(() => {
        const c = document.getElementById("c") as HTMLCanvasElement;
        const x = c.getContext("2d")!;
        for (let i = 0; i < 60; i++) { x.fillStyle = `hsl(${i * 6},70%,50%)`; x.fillRect(i * 10, 0, 10, 380); }
      });
      pdf = await page.pdf({ format: "A4", tagged: true, outline: true });
    } finally {
      await browser.close();
    }
    const doc = await readPdf(pdf);
    expect(doc.title).toBe("Heat engines in one lesson");
    expect(doc.blocks.filter((b) => b.kind === "heading").map((b) => [b.level, b.text])).toEqual([
      [1, "The cycle"], [2, "Why some heat is always lost"], [1, "Efficiency"],
    ]);
    expect(doc.blocks.at(-1)!.text).toContain("效率 is the word for it in Chinese.");
    expect(doc.pictures).toHaveLength(1);
    expect(doc.pictures[0].caption).toBe("Figure 2. A piston engine, drawn simply.");
    expect(doc.blocks[doc.pictures[0].before].text).toBe("Efficiency");
  }, 30_000);
});

/* ---------- the steps, on lines made up here ---------- */

const line = (text: string, y: number, o: { size?: number; bold?: boolean; page?: number; x?: number } = {}) =>
  ({ text, y, x: o.x ?? 72, size: o.size ?? 11, bold: o.bold ?? false, page: o.page ?? 1, pageHeight: 842 });

describe("the steps", () => {
  it("joins a word broken at the end of a line, and starts a new paragraph at a list item or a wider gap", () => {
    const paras = toParagraphs([
      line("Plants make sugar by photo-", 700), line("synthesis in their leaves, and", 686), line("they need light for it.", 672),
      line("• Water comes up from the roots.", 658), line("• Air comes in through the leaves.", 644),
      line("A new paragraph starts after a gap.", 610),
    ]);
    expect(paras.map((p) => p.text)).toEqual([
      "Plants make sugar by photosynthesis in their leaves, and they need light for it.",
      "• Water comes up from the roots.", "• Air comes in through the leaves.",
      "A new paragraph starts after a gap.",
    ]);
  });

  it("keeps a paragraph going over a page break when its sentence isn't finished", () => {
    const paras = toParagraphs([line("The tide comes in", 100), line("twice a day.", 86), line("because the Moon pulls the water", 120, { page: 1 }), line("towards it.", 780, { page: 2 })]);
    expect(paras.map((p) => p.text)).toEqual(["The tide comes in twice a day.", "because the Moon pulls the water towards it."]);
  });

  it("takes a two-line title as one, and a bold line of the text's size as the lowest heading, but not a bold list item", () => {
    const { title, blocks } = findHeadings(toParagraphs([
      line("A very long title that needs", 780, { size: 20, bold: true }), line("two lines to fit", 755, { size: 20, bold: true }),
      line("Introduction", 700, { size: 14, bold: true }),
      line("Some text of the body that goes on for a while.", 680), line("More text in the same paragraph here.", 666),
      line("Why it matters", 640, { bold: true }),
      line("Even more text of the body, ending in a full stop.", 620),
      line("1. A bold list item", 590, { bold: true }),
    ]));
    expect(title).toBe("A very long title that needs two lines to fit");
    expect(blocks.map((b) => [b.kind, b.level, b.text])).toEqual([
      ["heading", 1, "Introduction"],
      ["text", 0, "Some text of the body that goes on for a while. More text in the same paragraph here."],
      ["heading", 2, "Why it matters"],
      ["text", 0, "Even more text of the body, ending in a full stop."],
      ["text", 0, "1. A bold list item"],
    ]);
  });

  it("drops a line that comes back at the top of many pages, and page numbers, but keeps the same words in the body", () => {
    const lines = [1, 2, 3].flatMap((p) => [line("Chapter notes", 800, { page: p }), line(`Page ${p} of 3`, 30, { page: p }), line("Chapter notes", 400, { page: p })]);
    expect(dropFurniture(lines, 3).map((l) => [l.page, l.text])).toEqual([[1, "Chapter notes"], [2, "Chapter notes"], [3, "Chapter notes"]]);
    expect(dropFurniture(lines, 3).every((l) => l.y === 400)).toBe(true);
  });
});

