import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { renderStyle } from "../../lib/ingest/pack";
import { letterWidth, measure } from "../../lib/prompts/letter-width";
import { DEFAULT_TOKENS, type StyleTokens } from "../../lib/types";

const font = (name: string) => fs.readFileSync(path.join(process.cwd(), "node_modules/katex/dist/fonts", name));
const withFont = (name: string): StyleTokens => ({
  ...DEFAULT_TOKENS,
  fonts: { ...DEFAULT_TOKENS.fonts, body: '"Course", sans-serif' },
  fontFaces: [{ family: "Course", weight: "400", style: "normal", src: `data:font/woff2;base64,${font(name).toString("base64")}` }],
});

describe("how wide a course's letters are", () => {
  it("is read from the font, the same in every file format", () => {
    const [ttf, woff, woff2] = ["ttf", "woff", "woff2"].map((e) => measure(font(`KaTeX_Typewriter-Regular.${e}`)));
    expect(ttf).toBeCloseTo(0.525, 3); // every letter of this font is 525 of 1000 units wide
    expect(woff).toBe(ttf);
    expect(woff2).toBe(ttf);
  });

  it("falls back to a usual width when there is no font to read", () => {
    expect(measure(Buffer.from("not a font"))).toBeNull();
    expect(letterWidth(DEFAULT_TOKENS)).toBe(0.53);
    expect(letterWidth({ ...DEFAULT_TOKENS, fonts: { ...DEFAULT_TOKENS.fonts, body: "ui-monospace, monospace" } })).toBe(0.602);
  });

  it("goes into the style guide, the same bytes every time", () => {
    const wide = withFont("KaTeX_Typewriter-Regular.woff2"), narrow = withFont("KaTeX_Main-Regular.woff2");
    const row = (s: StyleTokens) => Number(/; 20 letters (\d+) \//.exec(renderStyle(s))?.[1]);
    expect(row(wide)).toBeGreaterThan(row(narrow));
    expect(row(wide)).toBeGreaterThanOrEqual(20 * 0.525 * 26 + 20);
    expect(renderStyle(wide)).toBe(renderStyle(structuredClone(wide)));
  });
});
