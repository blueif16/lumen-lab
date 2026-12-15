// Turns the teacher's design tokens into the CSS variables that slide.css and generated slides are drawn from.
// Token values come from uploaded files, so nothing is passed through: colours are parsed and written back as hex,
// fonts are rebuilt from an allowlist of characters, numbers are clamped to the range the layouts are designed for.
import { DEFAULT_TOKENS, type StyleTokens } from "../types";

type RGB = [number, number, number];

/* ---------- colour parsing ---------- */

const NAMED: Record<string, string> = Object.fromEntries(
  ("aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc bisque:ffe4c4 black:000000 " +
  "blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a burlywood:deb887 cadetblue:5f9ea0 chartreuse:7fff00 " +
  "chocolate:d2691e coral:ff7f50 cornflowerblue:6495ed cornsilk:fff8dc crimson:dc143c cyan:00ffff darkblue:00008b darkcyan:008b8b " +
  "darkgoldenrod:b8860b darkgray:a9a9a9 darkgreen:006400 darkgrey:a9a9a9 darkkhaki:bdb76b darkmagenta:8b008b darkolivegreen:556b2f " +
  "darkorange:ff8c00 darkorchid:9932cc darkred:8b0000 darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b darkslategray:2f4f4f " +
  "darkslategrey:2f4f4f darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493 deepskyblue:00bfff dimgray:696969 dimgrey:696969 " +
  "dodgerblue:1e90ff firebrick:b22222 floralwhite:fffaf0 forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc ghostwhite:f8f8ff " +
  "gold:ffd700 goldenrod:daa520 gray:808080 green:008000 greenyellow:adff2f grey:808080 honeydew:f0fff0 hotpink:ff69b4 " +
  "indianred:cd5c5c indigo:4b0082 ivory:fffff0 khaki:f0e68c lavender:e6e6fa lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd " +
  "lightblue:add8e6 lightcoral:f08080 lightcyan:e0ffff lightgoldenrodyellow:fafad2 lightgray:d3d3d3 lightgreen:90ee90 lightgrey:d3d3d3 " +
  "lightpink:ffb6c1 lightsalmon:ffa07a lightseagreen:20b2aa lightskyblue:87cefa lightslategray:778899 lightslategrey:778899 " +
  "lightsteelblue:b0c4de lightyellow:ffffe0 lime:00ff00 limegreen:32cd32 linen:faf0e6 magenta:ff00ff maroon:800000 " +
  "mediumaquamarine:66cdaa mediumblue:0000cd mediumorchid:ba55d3 mediumpurple:9370db mediumseagreen:3cb371 mediumslateblue:7b68ee " +
  "mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585 midnightblue:191970 mintcream:f5fffa mistyrose:ffe4e1 " +
  "moccasin:ffe4b5 navajowhite:ffdead navy:000080 oldlace:fdf5e6 olive:808000 olivedrab:6b8e23 orange:ffa500 orangered:ff4500 " +
  "orchid:da70d6 palegoldenrod:eee8aa palegreen:98fb98 paleturquoise:afeeee palevioletred:db7093 papayawhip:ffefd5 peachpuff:ffdab9 " +
  "peru:cd853f pink:ffc0cb plum:dda0dd powderblue:b0e0e6 purple:800080 rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f " +
  "royalblue:4169e1 saddlebrown:8b4513 salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee sienna:a0522d silver:c0c0c0 " +
  "skyblue:87ceeb slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa springgreen:00ff7f steelblue:4682b4 tan:d2b48c " +
  "teal:008080 thistle:d8bfd8 tomato:ff6347 turquoise:40e0d0 violet:ee82ee wheat:f5deb3 white:ffffff whitesmoke:f5f5f5 yellow:ffff00 " +
  "yellowgreen:9acd32").split(" ").map((p) => p.split(":")),
);

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const linear = (s: number) => (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);

function oklabToRgb(L: number, a: number, b: number): RGB {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const channels = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return channels.map((c) => {
    const x = clamp(c, 0, 1);
    return (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055) * 255;
  }) as RGB;
}

function rgbToOklab(c: RGB): RGB {
  const [r, g, b] = c.map((x) => linear(x / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function hslToRgb(h: number, s: number, l: number): RGB {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255;
  };
  return [f(0), f(8), f(4)];
}

/** Hex, rgb(), hsl(), oklch(), oklab(), color(srgb …) and names. Anything else, or anything with more to it, is null. */
export function parseColor(value: unknown, over: RGB = [255, 255, 255]): RGB | null {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(v)?.[1] ?? (Object.hasOwn(NAMED, v) ? NAMED[v] : null);
  let rgb: RGB;
  let alpha = 1;
  if (hex) {
    const full = hex.length < 6 ? [...hex].map((c) => c + c).join("") : hex;
    const [r, g, b, a = 255] = full.match(/../g)!.map((p) => parseInt(p, 16));
    rgb = [r, g, b];
    alpha = a / 255;
  } else {
    const call = /^(rgba?|hsla?|oklch|oklab|color)\(([^()]{1,120})\)$/.exec(v);
    if (!call) return null;
    const parts = call[2].trim().split(/[\s,/]+/);
    if (call[1] === "color" && parts.shift() !== "srgb") return null;
    if (parts.length < 3 || parts.length > 4) return null;
    if (!parts.every((p) => /^([+-]?(\d+\.?\d*|\.\d+)(e-?\d+)?(%|deg)?|none)$/.test(p))) return null;
    // `unit` is what 100% stands for
    const num = (i: number, unit: number) => {
      const n = parts[i] === "none" ? 0 : parseFloat(parts[i]);
      return parts[i].endsWith("%") ? (n / 100) * unit : n;
    };
    const hue = (i: number) => ((num(i, 360) % 360) + 360) % 360;
    // hsl() may also give saturation and lightness as bare numbers, which count as percentages
    const pct = (i: number) => clamp((parts[i] === "none" ? 0 : parseFloat(parts[i])) / 100, 0, 1);
    if (parts.length === 4) alpha = clamp(num(3, 1), 0, 1);
    if (call[1].startsWith("rgb")) rgb = [num(0, 255), num(1, 255), num(2, 255)];
    else if (call[1].startsWith("hsl")) rgb = hslToRgb(hue(0), pct(1), pct(2));
    else if (call[1] === "color") rgb = [num(0, 1) * 255, num(1, 1) * 255, num(2, 1) * 255];
    else if (call[1] === "oklab") rgb = oklabToRgb(num(0, 1), num(1, 0.4), num(2, 0.4));
    else {
      const c = num(1, 0.4);
      const h = (hue(2) * Math.PI) / 180;
      rgb = oklabToRgb(num(0, 1), c * Math.cos(h), c * Math.sin(h));
    }
  }
  return rgb.map((c, i) => clamp(Math.round(c * alpha + over[i] * (1 - alpha)), 0, 255)) as RGB;
}

/* ---------- contrast ---------- */

const toHex = (c: RGB) => "#" + c.map((x) => Math.round(x).toString(16).padStart(2, "0")).join("");
const mix = (a: RGB, b: RGB, t: number) => a.map((x, i) => Math.round(x + (b[i] - x) * t)) as RGB;

function luminance(c: RGB): number {
  const [r, g, b] = c.map((x) => linear(x / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: RGB, b: RGB): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const WHITE: RGB = [255, 255, 255];
const BLACK: RGB = [0, 0, 0];
const farFrom = (bg: RGB): RGB => (contrast(WHITE, bg) >= contrast(BLACK, bg) ? WHITE : BLACK);

/** Moves `c` towards `target` in small steps until it reads on every background given. Keeps it as it is when it already does. */
function readable(c: RGB, on: RGB[], min: number, target: RGB): RGB {
  for (let t = 0; t <= 10; t++) {
    const m = mix(c, target, t / 10);
    if (on.every((bg) => contrast(m, bg) >= min)) return m;
  }
  return target;
}

/** The same for the deck's colours, but only the lightness moves: a darker orange is still orange, not a grey brown. */
function readableHue(c: RGB, on: RGB[], min: number, target: RGB): RGB {
  const [L, a, b] = rgbToOklab(c);
  const up = luminance(target) > luminance(on[0]);
  for (let t = 0; t <= 20; t++) {
    const m = t === 0 ? c : (oklabToRgb(L + ((up ? 1 : 0) - L) * (t / 20), a * (1 - t / 40), b * (1 - t / 40)).map(Math.round) as RGB);
    if (on.every((bg) => contrast(m, bg) >= min)) return m;
  }
  return target;
}

/* ---------- fonts and numbers ---------- */

const GENERIC = new Set([
  "serif", "sans-serif", "monospace", "cursive", "system-ui", "ui-serif", "ui-sans-serif", "ui-monospace", "ui-rounded",
]);

function fontStack(value: unknown, fallback: string): string {
  const names = (typeof value === "string" ? value.slice(0, 400) : "")
    .split(",")
    .map((f) => f.trim().replace(/^(["'])(.*)\1$/, "$2").trim())
    .filter((f) => /^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,59}$/u.test(f))
    .slice(0, 6)
    .map((f) => (GENERIC.has(f.toLowerCase()) ? f.toLowerCase() : `"${f}"`));
  if (!names.some((f) => GENERIC.has(f))) names.push(fallback);
  return names.join(", ");
}

const px = (value: unknown, lo: number, hi: number, fallback: number) =>
  Math.round(clamp(typeof value === "number" && Number.isFinite(value) ? value : fallback, lo, hi));

/* ---------- the variables ---------- */

export function tokenVars(tokens: StyleTokens): Record<string, string> {
  // The tokens were read from a file and stored as JSON, so a group can be missing whatever the type says.
  const colors: Partial<StyleTokens["colors"]> = tokens?.colors ?? {};
  const fonts: Partial<StyleTokens["fonts"]> = tokens?.fonts ?? {};
  const type: Partial<StyleTokens["type"]> = tokens?.type ?? {};
  const spacing: Partial<StyleTokens["spacing"]> = tokens?.spacing ?? {};
  const d = DEFAULT_TOKENS;

  const bg = parseColor(colors.bg) ?? parseColor(d.colors.bg)!;
  const read = (k: keyof StyleTokens["colors"]) => parseColor(colors[k], bg) ?? parseColor(d.colors[k])!;
  const text = readable(read("text"), [bg], 5.5, farFrom(bg));
  let surface = read("surface");
  if (contrast(text, surface) < 4.5) {
    const shade = luminance(text) > luminance(bg) ? BLACK : WHITE;
    surface = [mix(bg, text, 0.06), mix(bg, shade, 0.1)].find((c) => contrast(text, c) >= 4.5) ?? bg;
  }
  const paper = [bg, surface];

  // Fills stay true to the deck. They only move when they would vanish into the background.
  const primary = readable(read("primary"), [bg], 1.5, text);
  let accent = readable(read("accent"), [bg], 1.5, text);
  // Two series in one colour can't be told apart, so a deck with a single colour gets its text colour as the second.
  if (Math.hypot(...accent.map((x, i) => x - primary[i])) < 48) accent = mix(text, primary, 0.25);

  const soft = (c: RGB) => {
    for (const t of [0.16, 0.12, 0.08, 0.05]) {
      const m = mix(bg, c, t);
      if (contrast(text, m) >= 5) return m;
    }
    return surface;
  };
  const on = (fill: RGB) => [bg, text, WHITE, BLACK].find((c) => contrast(c, fill) >= 4.5) ?? farFrom(fill);
  const primarySoft = soft(primary);
  const accentSoft = soft(accent);
  const ink = (c: RGB) => readableHue(c, [...paper, primarySoft, accentSoft], 4.5, text);
  const line = (c: RGB) => readableHue(c, paper, 3, text);

  const title = px(type.title, 44, 80, d.type.title);
  const heading = px(type.heading, 30, Math.min(48, title - 8), d.type.heading);
  const body = px(type.body, 26, Math.min(34, heading - 2), d.type.body);
  const small = px(type.small, 20, Math.min(26, body - 4), d.type.small);

  return {
    "--bg": toHex(bg),
    "--surface": toHex(surface),
    "--text": toHex(text),
    "--muted": toHex(readable(read("muted"), [...paper, primarySoft], 4.5, text)),
    "--primary": toHex(primary),
    "--accent": toHex(accent),
    "--border": toHex(readable(read("border"), [bg], 1.2, text)),
    "--on-primary": toHex(on(primary)),
    "--on-accent": toHex(on(accent)),
    "--primary-ink": toHex(ink(primary)),
    "--accent-ink": toHex(ink(accent)),
    "--primary-line": toHex(line(primary)),
    "--accent-line": toHex(line(accent)),
    "--primary-soft": toHex(primarySoft),
    "--accent-soft": toHex(accentSoft),
    "--font-heading": fontStack(fonts.heading, "sans-serif"),
    "--font-body": fontStack(fonts.body, "sans-serif"),
    "--font-mono": fontStack(fonts.mono, "monospace"),
    "--fs-title": `${title}px`,
    "--fs-heading": `${heading}px`,
    "--fs-body": `${body}px`,
    "--fs-small": `${small}px`,
    "--margin": `${px(spacing.margin, 56, 130, d.spacing.margin)}px`,
    "--gap": `${px(spacing.gap, 20, 44, d.spacing.gap)}px`,
    "--radius": `${px(spacing.radius, 0, 32, d.spacing.radius)}px`,
  };
}

const MAX_FONT_CHARS = 2_000_000;

/** The teacher's embedded fonts. Anything that isn't plainly a font in a data: URL is dropped. */
function fontFaces(tokens: StyleTokens): string {
  let left = MAX_FONT_CHARS;
  return (Array.isArray(tokens?.fontFaces) ? tokens.fontFaces : []).map((f) => {
    const ok = [f?.family, f?.weight, f?.style, f?.src].every((v) => typeof v === "string") && /^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,59}$/u.test(f.family) && /^(normal|bold|[1-9]\d{0,2}|1000)( ([1-9]\d{0,2}|1000))?$/.test(f.weight) &&
      /^(normal|italic|oblique)$/.test(f.style) && /^data:(font\/[\w.+-]+|application\/[\w.+-]*(font|octet-stream)[\w.+-]*)(;charset=[\w-]+)?;base64,[A-Za-z0-9+/]+=*$/.test(f.src);
    if (!ok || (left -= f.src.length) < 0) return "";
    return `@font-face{font-family:"${f.family}";font-weight:${f.weight};font-style:${f.style};font-display:block;src:url("${f.src}")}`;
  }).join("");
}

/** The fonts and one `:root{…}` rule. Safe to put inside a <style> element whatever the uploaded file contained. */
export function tokensToCss(tokens: StyleTokens): string {
  return `${fontFaces(tokens)}:root{${Object.entries(tokenVars(tokens)).map(([k, v]) => `${k}:${v}`).join(";")}}`;
}
