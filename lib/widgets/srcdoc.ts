// Builds the document that WidgetFrame puts in its iframe. Pure, so the policy and the break-out cases are tested without a
// browser (tests/widgets/srcdoc.test.ts).
//
// Unlike a slide, nothing the model wrote is ever read as HTML: the widget goes in as JSON inside a data block, with every <
// written as \u003c, so no text in it can end the block. The lab's script runs from there: lab.js puts it into a script
// element of its own once the kit is ready, which the policy allows as an inline script.
import type { WidgetSpec } from "../board/types";
import { guardLoops } from "../slide-kit/loops";
import { tokensToCss } from "../slide-kit/tokens";
import type { StyleTokens } from "../types";
import { HOUSE_TOKENS } from "./house";

/** What runtime.js is told. It reads this from its own script tag and removes the tag before anything else runs. */
export interface WidgetFrameConfig {
  /** Known only to the page and runtime.js, so nothing else in the frame can send messages in its name. */
  token: string;
  origin: string;
  interactive: boolean;
}

const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The kit's own files, and the two of KaTeX's that the slides already have. */
const KATEX = ["slide-frame/katex.js", "slide-frame/katex.css"] as const;
/** Lexend, the app's typeface, as data: URLs. */
const LEXEND = "slide-frame/lexend.css";

/**
 * Nothing is allowed by default: no connections, frames, forms, workers, media or plugins. Scripts and styles come only from
 * our own folder, plus inline ones (ours, and a lab's script). Pictures and fonts only as data: URLs. 'self' means nothing
 * in an opaque origin, so our folder is named in full.
 *
 * A 3D lab (`deep`) also needs, and gets nothing more than: WebAssembly for the meshopt decoder that unpacks compressed models
 * ('wasm-unsafe-eval', which runs no text as code), and pictures from blob: URLs, which is how the model loader shows the
 * textures inside a model it was handed. Still no network: its models and sounds come as bytes from the page, and its sound
 * plays through Web Audio, which needs no media-src.
 */
export function widgetPolicy(origin: string, { deep = false }: { deep?: boolean } = {}): string {
  const kit = `${origin}/widget-frame/`;
  return [
    "default-src 'none'",
    `script-src 'unsafe-inline'${deep ? " 'wasm-unsafe-eval'" : ""} ${kit} ${origin}/${KATEX[0]}`,
    `style-src 'unsafe-inline' ${kit} ${origin}/${KATEX[1]} ${origin}/${LEXEND}`,
    deep ? "img-src data: blob:" : "img-src data:",
    "font-src data:",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}

/** A lab on the 3D stage: it loads three.js and the stage before lab.js (docs/design/widgets.md, "The insides"). */
export const isDeep = (spec: WidgetSpec) => spec.kind === "lab" && (spec.data as { stage?: unknown }).stage === "3d";
const DEEP_SCRIPTS = ["vendor/three.js", "stage3d.js"] as const;

/** The kinds that run in a frame, each with a script and a stylesheet of this name. A picture runs no script and never gets one
 *  (WidgetFrame shows ImageWidget). */
const KIND_FILE: Record<Exclude<WidgetSpec["kind"], "image">, string> = {
  lab: "lab", quiz: "quiz", flashcards: "cards", steps: "steps", graph: "graph", timeline: "timeline", concepts: "concepts",
};

/** KaTeX is 640 KB, so it only loads when some text could be maths. */
const mayHaveMaths = (spec: WidgetSpec) => {
  const { script, ...rest } = spec.data as { script?: unknown };
  // A lab's script may draw maths from a string of its own, so its text counts too; a $ in code is rare enough, once the
  // ${…} of template strings are left out (3D scripts are full of them).
  const code = typeof script === "string" ? script.replace(/\$\{[^}]*\}/g, "") : "";
  return /\$[^$]+\$/.test(JSON.stringify(rest)) || /\$/.test(code) || /\$[^$]+\$/.test(spec.title);
};

/** JSON that is safe inside a <script> element: nothing in it can close the element or open a comment. */
export const scriptJson = (value: unknown) =>
  JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

/** A widget has our own look in every course (./house.ts); `tokens` is only for a caller that must have another. */
export function buildWidgetDoc(spec: WidgetSpec, config: WidgetFrameConfig, tokens: StyleTokens = HOUSE_TOKENS): string {
  const base = attr(config.origin);
  const kit = `${base}/widget-frame`;
  if (spec.kind === "image") throw new Error("A picture has no frame document: WidgetFrame shows it as ImageWidget.");
  // Loops in a lab's script ask runtime.js before each turn (lib/slide-kit/loops.ts), so an endless one stops by itself.
  const data = spec.kind === "lab" && typeof spec.data.script === "string" ? { ...spec.data, script: guardLoops(spec.data.script) } : spec.data;
  const maths = mayHaveMaths(spec);
  const deep = isDeep(spec);
  return [
    "<!doctype html>",
    "<html>",
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${attr(widgetPolicy(config.origin, { deep }))}">`,
    '<meta name="referrer" content="no-referrer">',
    `<title>${attr(spec.title)}</title>`,
    // Styles first: a script waits for the stylesheets before it, so everything is measured with its styles on.
    `<link rel="stylesheet" href="${kit}/widget.css">`,
    maths ? `<link rel="stylesheet" href="${base}/${KATEX[1]}">` : "",
    `<link rel="stylesheet" href="${base}/${LEXEND}">`,
    `<style>${tokensToCss(tokens)}</style>`,
    `<link rel="stylesheet" href="${kit}/house.css">`,
    `<link rel="stylesheet" href="${kit}/${KIND_FILE[spec.kind]}.css">`,
    deep ? `<link rel="stylesheet" href="${kit}/stage3d.css">` : "",
    `<script src="${kit}/pure.js"></script>`,
    `<script src="${kit}/runtime.js" data-config="${attr(JSON.stringify(config))}"></script>`,
    ...(deep ? DEEP_SCRIPTS.map((file) => `<script src="${kit}/${file}"></script>`) : []),
    `<script src="${kit}/${KIND_FILE[spec.kind]}.js"></script>`,
    maths ? `<script defer src="${base}/${KATEX[0]}"></script>` : "",
    `<body><script type="application/json" id="widget">${scriptJson({ kind: spec.kind, title: spec.title, data, ...(spec.marks?.length && { marks: spec.marks }) })}</script></body>`,
    "</html>",
  ].filter(Boolean).join("\n");
}
