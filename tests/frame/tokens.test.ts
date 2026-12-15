import { describe, expect, it } from "vitest";
import { contrast, parseColor, tokensToCss, tokenVars } from "../../lib/slide-kit/tokens";
import { DEFAULT_TOKENS, type StyleTokens } from "../../lib/types";
import { DECKS } from "./harness/samples";

const withColors = (colors: Partial<StyleTokens["colors"]>): StyleTokens => ({ ...DEFAULT_TOKENS, colors: { ...DEFAULT_TOKENS.colors, ...colors } });
const ratio = (vars: Record<string, string>, a: string, b: string) => contrast(parseColor(vars[a])!, parseColor(vars[b])!);

describe("parseColor", () => {
  it.each([
    ["#fff", [255, 255, 255]], ["#1f6f54", [31, 111, 84]], ["#00000080", [127, 127, 127]], ["rgb(1, 2, 3)", [1, 2, 3]], ["rgb(1 2 3 / 100%)", [1, 2, 3]],
    ["rgba(0,0,0,0)", [255, 255, 255]], ["hsl(120, 100%, 25%)", [0, 128, 0]], ["hsl(-240deg 100% 25%)", [0, 128, 0]], ["Teal", [0, 128, 128]],
    ["color(srgb 1 0.5 0)", [255, 128, 0]], ["oklch(62.8% 0.2577 29.23)", [255, 0, 0]], ["oklab(1 0 0)", [255, 255, 255]],
  ])("reads %s", (value, rgb) => {
    parseColor(value)!.forEach((c, i) => expect(Math.abs(c - rgb[i])).toBeLessThanOrEqual(1));
  });
  it.each([
    "", "red;}", "url(https://evil.test/x)", "var(--x)", "#12345", "rgb(1,2)", "rgb(1,2,3,4,5)", "rgb(calc(1),2,3)", "rgb(1,2,3);color:red", "constructor", "__proto__",
    "</style><script>", "expression(alert(1))", "color(display-p3 1 0 0)", "currentColor", null, 7, {}, ["#fff"],
  ])("refuses %s", (value) => expect(parseColor(value)).toBe(null));
});

describe("embedded fonts", () => {
  const face = { family: "Deck Mono", weight: "700", style: "normal", src: "data:font/woff;base64,d09GRg==" };
  const css = (f: object) => tokensToCss({ ...DEFAULT_TOKENS, fontFaces: [{ ...face, ...f }] });
  it("come along into generated slides", () => expect(css({})).toMatch(/^@font-face\{font-family:"Deck Mono";font-weight:700;/));
  it.each([
    { family: 'x"}</style><script>' }, { weight: "700;}" }, { style: "normal}body{" }, { src: "https://example.com/a.woff" },
    { src: 'data:font/woff;base64,AA==");}</style>' }, { src: "data:text/html;base64,AA==" }, { family: undefined }, { src: null },
  ])("are dropped when anything looks wrong: %o", (bad) => expect(css(bad)).toMatch(/^:root\{/));
});

describe("tokensToCss", () => {
  it("lets nothing from the file through", () => {
    const evil = `x"}</style><script>parent.x=1</script><style>a{b:url(https://evil.test)`;
    const tokens = {
      colors: Object.fromEntries(Object.keys(DEFAULT_TOKENS.colors).map((k) => [k, evil])),
      fonts: { heading: evil, body: `Georgia;}body{display:none`, mono: `"a\\", url(https://evil.test/f.woff)` },
      type: { title: Infinity, heading: NaN, body: "30px;}" as unknown as number, small: -5 },
      spacing: { margin: 1e9, gap: -1, radius: evil as unknown as number },
      tone: evil,
    } as unknown as StyleTokens;
    const css = tokensToCss(tokens);
    expect(css).toMatch(/^:root\{(--[a-z-]+:(#[0-9a-f]{6}|\d+px|("[\w .-]+"|[a-z-]+)(, ("[\w .-]+"|[a-z-]+))*);?)+\}$/);
    expect(css).not.toMatch(/[<>\\]|url|evil|script|display/);
  });
  it("survives tokens with whole groups missing", () => {
    for (const broken of [{}, { colors: null }, null, undefined]) expect(tokensToCss(broken as unknown as StyleTokens)).toContain("--bg:#fbfaf5");
  });
  it("keeps real font names and always ends on a generic family", () => {
    const vars = tokenVars({ ...DEFAULT_TOKENS, fonts: { heading: "'Source Sans 3', Arial", body: "Noto Sans SC, 微软雅黑, sans-serif", mono: "" } });
    expect(vars["--font-heading"]).toBe('"Source Sans 3", "Arial", sans-serif');
    expect(vars["--font-body"]).toBe('"Noto Sans SC", "微软雅黑", sans-serif');
    expect(vars["--font-mono"]).toBe("monospace");
  });
  it("keeps a deck's own colours when they work", () => {
    const vars = tokenVars(DECKS.light);
    expect(vars).toMatchObject({ "--bg": "#ffffff", "--text": "#1b2430", "--primary": "#2457a6", "--accent": "#d9822b", "--border": "#d6dce5" });
  });

  const hard: Record<string, StyleTokens> = {
    ...DECKS,
    "everything the same grey": withColors(Object.fromEntries(Object.keys(DEFAULT_TOKENS.colors).map((k) => [k, "#808080"]))),
    "white text on white": withColors({ bg: "#fff", surface: "#fff", text: "#fff", muted: "#fff" }),
    "dark text left over on a dark ground": withColors({ bg: "#101010", text: "#222222" }),
    "pale primary on white": withColors({ bg: "#ffffff", primary: "#fff59d", accent: "#fffde7" }),
    "light surface in a dark deck": withColors({ bg: "#0b1020", surface: "#ffffff", text: "#f2f2f2" }),
    "mid red ground": withColors({ bg: "#d63b3b", text: "#ffffff", primary: "#ff5252", accent: "#b71c1c" }),
  };
  it.each(Object.entries(hard))("text stays readable: %s", (_, tokens) => {
    const v = tokenVars(tokens);
    for (const ground of ["--bg", "--surface"]) {
      for (const ink of ["--text", "--muted", "--primary-ink", "--accent-ink"]) expect(ratio(v, ink, ground), `${ink} on ${ground}`).toBeGreaterThanOrEqual(4.4);
      for (const line of ["--primary-line", "--accent-line"]) expect(ratio(v, line, ground), `${line} on ${ground}`).toBeGreaterThanOrEqual(2.9);
    }
    for (const ground of ["--primary-soft", "--accent-soft"]) expect(ratio(v, "--text", ground), `text on ${ground}`).toBeGreaterThanOrEqual(4.4);
    expect(ratio(v, "--on-primary", "--primary")).toBeGreaterThanOrEqual(4.4);
    expect(ratio(v, "--on-accent", "--accent")).toBeGreaterThanOrEqual(4.4);
    expect(ratio(v, "--primary", "--bg")).toBeGreaterThanOrEqual(1.45);
    expect(v["--primary"]).not.toBe(v["--accent"]);
  });
});
