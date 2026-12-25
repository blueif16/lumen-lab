// Builds the document that SlideFrame puts in its iframe. Pure, so the break-out cases can be tested without a browser.
//
// The slide's HTML is untrusted. It goes in last and nothing of ours comes after it, so there is nothing for an unclosed
// comment or tag to swallow. Our part is only head elements with no closing </head>: the HTML parser then treats a full
// document (<html>, <head>, <body class>) and a bare <section> the same way, and keeps the attributes of both.
// The result is set as the srcdoc property, never written into markup, so it can't close the iframe either.
import { GAME_TEMPLATES, type SlideFrameProps, type StyleTokens } from "../types";
import { guardScripts } from "./loops";
import { tokensToCss } from "./tokens";

/** What runtime.js is told. It reads this from its own script tag and removes the tag before any slide script runs. */
export interface FrameConfig {
  /** Known only to the parent and runtime.js, so a slide can't send messages in the frame's name. */
  token: string;
  origin: string;
  source: SlideFrameProps["source"];
  interactive: boolean;
}
type Options = FrameConfig & {
  /** Games move even when the computer asks for less movement. */
  moving?: boolean;
};

const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Nothing is allowed by default, so connections, frames, forms, workers and plugins are off for both kinds.
 * 'self' means nothing in an opaque origin, so our own folder is named in full.
 */
export function framePolicy(source: SlideFrameProps["source"], origin: string): string {
  const kit = `${origin}/slide-frame/`;
  const assets = `${origin}/api/assets/`;
  const rules =
    source === "generated"
      ? [
          `script-src 'unsafe-inline' ${kit}`,
          `style-src 'unsafe-inline' ${kit}`,
          "img-src data:",
          "font-src data:",
        ]
      : [
          `script-src 'unsafe-inline' ${kit} ${assets}`,
          `style-src 'unsafe-inline' ${kit} ${assets} https: http:`,
          `img-src data: blob: ${assets} https: http:`,
          `font-src data: ${assets} https: http:`,
          `media-src data: blob: ${assets} https: http:`,
        ];
  return ["default-src 'none'", ...rules, "base-uri 'none'", "form-action 'none'"].join("; ");
}

/** KaTeX is 640 KB, so it only loads when there is something that could be maths. */
const mayHaveMaths = (html: string) => /\$|\\\(|\\\[/.test(html);
/** Boxes and arrows, which the page places itself. */
const hasFlow = (html: string) => /class\s*=\s*["']?[^"'>]*\bflow\b/.test(html);
/** Drawings the page works out from what is in them (scenes.ts). */
const hasScene = (html: string) => /<script\b[^>]*\bclass\s*=\s*["']?[^"'>]*\bscene\b/i.test(html);
/** Quizzes and card games, which the page runs itself. */
const isGame = (html: string) => new RegExp(`<section\\b[^>]*\\b(${GAME_TEMPLATES.join("|")})\\b`, "i").test(html);

export function buildSrcdoc(slide: { html: string; title: string; tokens: StyleTokens }, { moving, ...config }: Options): string {
  const { source, origin } = config;
  const generated = source === "generated";
  const kit = `${attr(origin)}/slide-frame`;
  return [
    "<!doctype html>",
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${attr(framePolicy(source, origin))}">`,
    '<meta name="referrer" content="no-referrer">',
    `<title>${attr(slide.title)}</title>`,
    generated
      ? `<link rel="stylesheet" href="${kit}/slide.css"><style>${tokensToCss(slide.tokens)}.arrow{marker-end:url(#kit-arrow)}</style>`
      : // :where() has no weight, so anything the teacher's own stylesheet says wins.
        "<style>:where(html){overflow:hidden}:where(body){margin:0}</style>",
    // Before the runtime, which takes it away before the slide's own HTML is read.
    generated && isGame(slide.html)
      ? `<link rel="stylesheet" href="${kit}/lexend.css"><link rel="stylesheet" href="${kit}/games.css"><script src="${kit}/game.js"${moving ? " data-moving" : ""}></script>`
      : "",
    // Also before the runtime, which stops the page's messages for everyone behind it. A kept slide shows a scene as a still.
    generated && hasScene(slide.html)
      ? `<link rel="stylesheet" href="${kit}/scene.css"><script src="${kit}/scene.js"${config.interactive ? " data-live" : ""}${moving ? " data-moving" : ""}></script><script src="${kit}/scene-science.js"></script><script src="${kit}/scene-maths.js"></script>`
      : "",
    // After the stylesheet: a script waits for the styles before it, and so does the slide behind it. Otherwise the runtime
    // can measure and colour a slide that has no styles yet.
    `<script src="${kit}/runtime.js" data-config="${attr(JSON.stringify(config))}"></script>`,
    mayHaveMaths(slide.html)
      ? `<link rel="stylesheet" href="${kit}/katex.css"><script defer src="${kit}/katex.js"></script>`
      : "",
    generated && hasFlow(slide.html) ? `<script defer src="${kit}/flow.js"></script>` : "",
    (generated ? guardScripts(slide.html) : slide.html).replace(/^\uFEFF/, ""),
  ].join("\n");
}
