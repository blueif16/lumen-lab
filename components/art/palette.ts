// The art's colours, as "r,g,b" for rgba(). They are the outside's tokens in app/globals.css ("@theme static"), read when
// the art starts, so a colour is changed there and nowhere else. The values below are only used before the page's CSS is
// there (and in tests); keep them the same as the tokens.
const TOKENS = {
  paper: "--color-paper",
  paperLight: "--color-paper-light",
  paperDeep: "--color-paper-deep",
  ink: "--color-navy",
  red: "--color-byrne-red",
  yellow: "--color-byrne-yellow",
  blue: "--color-byrne-blue",
} as const;

export type Colour = keyof typeof TOKENS;

export const palette: Record<Colour, string> = {
  paper: "242,241,236",
  paperLight: "246,245,241",
  paperDeep: "231,229,221",
  ink: "21,24,58",
  red: "217,65,43",
  yellow: "240,180,42",
  blue: "36,89,168",
};

/** "#rrggbb" (or "#rgb") to "r,g,b"; null for anything else. */
function rgb(hex: string): string | null {
  const h = hex.trim().replace(/^#/, "");
  const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h;
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)).join(",");
}

/** Reads the tokens from the page into `palette`. */
export function readPalette() {
  if (typeof document === "undefined") return;
  const css = getComputedStyle(document.documentElement);
  for (const [k, name] of Object.entries(TOKENS) as [Colour, string][]) {
    const v = rgb(css.getPropertyValue(name));
    if (v) palette[k] = v;
  }
}

/** The colour as a CSS colour, at an opacity. */
export const rgba = (c: Colour, a: number) => `rgba(${palette[c]},${a.toFixed(3)})`;
/** The colour, opaque: a gradient stop. */
export const solid = (c: Colour) => `rgb(${palette[c]})`;
