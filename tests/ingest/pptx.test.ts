import { dir } from "./setup";
import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import { beforeAll, describe, expect, it } from "vitest";
import type { Shape } from "../../lib/types";
import { makePptx } from "../fixtures/make-pptx";

const { withBrowser } = await import("../../lib/ingest/browser");
const { saveAsset } = await import("../../lib/ingest/files");
const { measureSlide } = await import("../../lib/ingest/measure");
const { openDeck, readDeck } = await import("../../lib/ingest/pptx");

const inBounds = (shapes: Shape[]) => shapes.every(({ bbox: [l, t, r, b] }) => l >= 0 && t >= 0 && r <= 1 && b <= 1 && l < r && t < b);

describe("a PowerPoint file", () => {
  let out: { html: string; shapes: Shape[]; text: string; title: string }[];
  let deck: Awaited<ReturnType<typeof readDeck>>;
  beforeAll(async () => {
    const data = await makePptx([
      { items: [{ kind: "title", lines: ["How a lock raises a boat"] }, { kind: "body", lines: ["The gates close", "Water flows in"] }, { kind: "picture", at: [700, 180, 300, 200], alt: "A lock gate" }], notes: "Ask who has seen one." },
      { items: [{ kind: "title", lines: ["Hidden answers"] }], hidden: true },
      { items: [{ kind: "box", at: [700, 400, 300, 120], text: "Right box", fill: "accent2" }, { kind: "box", at: [100, 400, 300, 120], text: "Left box", fill: "accent1" }, { kind: "title", lines: ["Two boxes"] }, { kind: "power", at: [100, 600, 300, 60], base: "10", exponent: "5" }, { kind: "group", items: [{ at: [100, 200, 200, 80], text: "Step one" }, { at: [400, 200, 200, 80], text: "Step two" }] }] },
      { items: [{ kind: "title", lines: ["Numbers"] }, { kind: "table", at: [80, 180, 500, 160], rows: [["Gate", "State"], ["Lower", "Closed"]] }, { kind: "chart", at: [640, 180, 560, 400], series: "Level", categories: ["Start", "End"], values: [2, 7] }, { kind: "fraction", at: [80, 420, 300, 100], over: "depth", under: "time" }] },
    ]);
    deck = await readDeck(data);
    out = await withBrowser(async (browser) => {
      const page = await openDeck(browser, data, (bytes, type) => saveAsset("c_test00", bytes, type));
      const slides = [];
      for (const s of deck.slides) { const { html } = await page.convert(s.index); slides.push({ html, ...(await measureSlide(browser, html, { web: false, style: false })) }); }
      await page.close();
      return slides;
    });
  }, 60_000);

  it("gives one slide for each slide that isn't hidden, with its notes", () => {
    expect(deck).toEqual({ slides: [{ index: 0, notes: "Ask who has seen one." }, { index: 2, notes: "" }, { index: 3, notes: "" }], hidden: 1 });
    expect(out.map((s) => s.title)).toEqual(["How a lock raises a boat", "Two boxes", "Numbers"]);
  });

  it("keeps every box on the canvas and finds the words in it", () => {
    for (const s of out) expect(inBounds(s.shapes)).toBe(true);
    const left = out[1].shapes.find((s) => s.text === "Left box")!;
    expect(left.bbox[0]).toBeCloseTo(0.085, 1); // x = 100 of 1280, plus the text's own margin
    expect(left.bbox[1]).toBeCloseTo(0.56, 1);
  });

  it("reads the text the way a person would: title first, then across and down", () => {
    expect(out[0].text).toBe("How a lock raises a boat\n- The gates close\n- Water flows in\n[Image: A lock gate]");
    expect(out[1].text.split("\n")).toEqual(["Two boxes", "Step one", "Step two", "Left box", "10^5", "Right box"]);
  });

  it("leaves out what the layout repeats on every slide, but still draws it", () => {
    expect(out[0].text).not.toContain("Footer");
    expect(out[0].html).toContain("Footer on every slide");
  });

  it("keeps tables, charts and maths as text", () => {
    expect(out[2].text).toContain("Gate | State\nLower | Closed");
    expect(out[2].text).toContain("[Chart] Level: Start = 2, End = 7");
    expect(out[2].text).toContain("(depth)/(time)");
    const chart = /data-le-kind="chart"[\s\S]*?<\/svg>/.exec(out[2].html)![0];
    expect(chart).toMatch(/<text[^>]*>Start<\/text>/); // really drawn, as text
  });

  it("is self-contained: no scripts, and pictures only from our own route", () => {
    for (const { html } of out) {
      expect(html).not.toMatch(/<script|\son\w+=|blob:|javascript:/i);
      for (const [, url] of html.matchAll(/<img[^>]*\ssrc="([^"]*)"/g)) expect(url).toMatch(/^\/api\/assets\/c_test00\/[0-9a-f]{24}\.\w+$/);
    }
    const [, name] = /\/api\/assets\/c_test00\/([^"]+)/.exec(out[0].html)!;
    expect(fs.existsSync(path.join(dir, "courses/c_test00/assets", name))).toBe(true);
  });
});

describe("files that aren't what they say", () => {
  it.each([
    ["text", Buffer.from("not a deck at all")],
    ["an old .ppt", Buffer.from("d0cf11e0a1b11ae1", "hex")],
    ["half a zip", Buffer.concat([Buffer.from("504b0304", "hex"), Buffer.alloc(40)])],
  ])("refuses %s", async (_, data) => {
    await expect(readDeck(data)).rejects.toThrow();
  });

  it("refuses a zip without slides", async () => {
    const data = await new JSZip().file("word/document.xml", "<x/>").generateAsync({ type: "nodebuffer" });
    await expect(readDeck(data)).rejects.toThrow(/missing|no slides/);
  });

  it("refuses a zip bomb without unpacking it", async () => {
    const data = await makePptx([{ items: [{ kind: "title", lines: ["Boom"] }] }], { extra: { "ppt/media/big.bin": Buffer.alloc(170 * 1024 * 1024) } });
    expect(data.length).toBeLessThan(5 * 1024 * 1024);
    await expect(readDeck(data)).rejects.toThrow(/too large/);
  }, 30_000);
});
