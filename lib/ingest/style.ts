// The style guide: design tokens worked out from the teacher's first slides. Same samples in, same tokens out.
// This only reports what the slides use. lib/slide-kit/tokens.ts makes sure the result is readable when it is drawn.
import { contrast, parseColor } from "../slide-kit/tokens";
import { DEFAULT_TOKENS, type FontFace, type StyleTokens } from "../types";

/** How many slides set the style before it freezes. */
export const STYLE_SLIDES = 3;

/** What one slide looks like, measured in the browser. Colours are #rrggbb, sizes px on the 1920×1080 canvas. */
export interface StyleSample {
  background: string;
  blocks: { title: boolean; heading: boolean; size: number; color: string; font: string; chars: number; left: number }[];
  /** area: share of the canvas, 0–1 */
  fills: { color: string; area: number }[];
  radii: number[];
  /** Colours in the page's own CSS variables. */
  vars: Record<string, string>;
  /** Fonts embedded in the page as data: URLs. */
  faces?: FontFace[];
  /** PPTX only: the theme, used where the slides themselves don't say. */
  theme?: { accents: string[]; heading: string; body: string };
}

type RGB = [number, number, number];
const rgb = (hex: string): RGB => parseColor(hex) ?? [0, 0, 0];
const hex = (c: RGB) => "#" + c.map((x) => Math.round(x).toString(16).padStart(2, "0")).join("");
const mix = (a: string, b: string, t: number) => hex(rgb(a).map((x, i) => x + (rgb(b)[i] - x) * t) as RGB);
const apart = (a: string, b: string) => Math.hypot(...rgb(a).map((x, i) => x - rgb(b)[i]));
const vivid = (c: string) => Math.max(...rgb(c)) - Math.min(...rgb(c)) >= 48;

/** The entry with the most weight. Ties go to the one seen first, so the order of slides decides and nothing else. */
function heaviest<T>(items: { value: T; weight: number }[]): T | undefined {
  const sums = new Map<T, number>();
  for (const { value, weight } of items) sums.set(value, (sums.get(value) ?? 0) + weight);
  return [...sums].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** The size half the characters are at or below. */
function typicalSize(blocks: StyleSample["blocks"]): number | undefined {
  const sorted = [...blocks].sort((a, b) => a.size - b.size);
  const half = sorted.reduce((n, b) => n + b.chars, 0) / 2;
  let n = 0;
  return sorted.find((b) => (n += b.chars) >= half)?.size;
}

const GENERIC = /^(serif|sans-serif|monospace|cursive|system-ui|ui-[a-z-]+)$/i;
/** The first real name in a stack, plus a fallback of the same sort. */
function shortStack(stack: string | undefined, fallback: string): string {
  const names = (stack ?? "").split(",").map((f) => f.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
  const first = names.find((n) => !GENERIC.test(n));
  const generic = names.find((n) => GENERIC.test(n)) ?? "sans-serif";
  return first ? `"${first}", ${generic}` : names.length ? generic : fallback;
}

export function deriveTokens(samples: StyleSample[], tone: string): StyleTokens {
  const d = DEFAULT_TOKENS;
  if (!samples.length) return { ...d, tone };
  // A title page often looks unlike the rest, so on a tie the later slide wins.
  const bg = heaviest([...samples].reverse().map((s) => ({ value: s.background, weight: 1 })))!;
  const like = samples.filter((s) => s.background === bg);
  const blocks = like.flatMap((s) => s.blocks);
  const titles = blocks.filter((b) => b.title);
  const words = blocks.filter((b) => !b.title);
  const plain = words.length ? words : blocks;

  const dark = contrast(rgb("#ffffff"), rgb(bg)) > contrast(rgb("#000000"), rgb(bg));
  const text = heaviest(plain.filter((b) => contrast(rgb(b.color), rgb(bg)) >= 4.5).map((b) => ({ value: b.color, weight: b.chars }))) ?? (dark ? "#ffffff" : "#1a1a1a");

  // Colours the slides really use, then what the file calls its brand or accent, then the theme.
  const named = (re: RegExp) => like.flatMap((s) => Object.entries(s.vars).filter(([k]) => re.test(k)).map(([, v]) => v));
  const used = [
    ...blocks.map((b) => ({ value: b.color, weight: (b.chars * b.size) / 40_000 + (b.title || b.heading ? 0.05 : 0) })),
    ...like.flatMap((s) => s.fills.filter((f) => f.area < 0.6).map((f) => ({ value: f.color, weight: f.area }))),
  ].filter((c) => vivid(c.value) && apart(c.value, bg) > 60);
  const ranked: string[] = [];
  for (let rest = used; rest.length;) {
    const next = heaviest(rest)!;
    ranked.push(next);
    rest = rest.filter((c) => apart(c.value, next) > 70);
  }
  const themed = like.flatMap((s) => s.theme?.accents ?? []);
  const candidates = [...named(/primary|brand|main/i), ...ranked, ...named(/accent|secondary|highlight/i), ...themed].filter((c) => vivid(c) && apart(c, bg) > 60);
  const primary = candidates[0] ?? text;
  const accent = [...named(/accent|secondary|highlight/i), ...candidates].find((c) => vivid(c) && apart(c, primary) > 70 && apart(c, bg) > 60) ?? primary;

  const surface = heaviest(like.flatMap((s) => s.fills.filter((f) => f.area >= 0.02 && !vivid(f.color) && f.color !== bg && contrast(rgb(text), rgb(f.color)) >= 4.5).map((f) => ({ value: f.color, weight: f.area })))) ?? mix(bg, text, 0.04);
  const muted = heaviest(plain.filter((b) => b.color !== text && !vivid(b.color) && contrast(rgb(b.color), rgb(bg)) >= 4.5).map((b) => ({ value: b.color, weight: b.chars }))) ?? mix(text, bg, 0.3);

  const title = typicalSize(titles) ?? d.type.title;
  const body = typicalSize(plain.filter((b) => !b.heading)) ?? typicalSize(plain) ?? d.type.body;
  const heading = typicalSize(words.filter((b) => b.heading)) ?? Math.round((title + body) / 2);
  const small = Math.min(...plain.map((b) => b.size), body * 0.8);
  const font = (list: StyleSample["blocks"]) => heaviest(list.map((b) => ({ value: b.font, weight: b.chars })));
  const theme = like.find((s) => s.theme)?.theme;
  const lefts = [...blocks].map((b) => b.left).filter((x) => x > 0).sort((a, b) => a - b);
  const radii = like.flatMap((s) => s.radii).sort((a, b) => a - b);

  const fonts = {
    heading: shortStack(font(titles) ?? theme?.heading, d.fonts.heading),
    body: shortStack(font(plain) ?? theme?.body, d.fonts.body),
    mono: d.fonts.mono,
  };
  // Only the families the tokens name, each weight and style once.
  const faces = new Map(like.flatMap((s) => s.faces ?? []).filter((f) => `${fonts.heading},${fonts.body}`.includes(`"${f.family}"`))
    .map((f) => [`${f.family}|${f.weight}|${f.style}`, f]));

  const within = (n: number, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, n)));
  return {
    colors: { bg, surface, text, muted, primary, accent, border: mix(bg, text, 0.15) },
    fonts,
    ...(faces.size && { fontFaces: [...faces.values()] }),
    type: { title: within(title, 40, 96), heading: within(heading, 28, 60), body: within(body, 24, 44), small: within(small, 18, 30) },
    spacing: { margin: within(lefts[0] ?? d.spacing.margin, 48, 160), gap: d.spacing.gap, radius: within(radii[Math.floor(radii.length / 2)] ?? 8, 0, 32) },
    tone,
  };
}
