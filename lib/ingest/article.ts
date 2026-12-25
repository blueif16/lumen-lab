// Whether an HTML file is something to read, such as a saved article, and not slides. It needs nothing but the text of the
// file, so the import box can ask before it sends one: an article becomes a course (lib/ingest/webpage.ts), slides are
// imported as they are (lib/ingest/html.ts).

import { withoutBetween, withoutElements } from "./between";

/** Our own kit, reveal.js, Marp, impress.js, remark and Slidev: slides, whatever is on them. */
const DECK = /\bdata-slide\b|class\s*=\s*["'][^"']*\b(reveal|marpit|remark-slide|slidev-[\w-]+)\b|\bid\s*=\s*["']impress["']/i;
/** Slides of somebody's own making, or a row of pictures at the top of an article. */
const SLIDES = /class\s*=\s*["'][^"']*(?<![\w-])(slides?|slide-\d+|swiper-slide|deck)(?![\w-])/i;
const BREAK = /<\/?(?:p|div|li|ul|ol|h[1-6]|section|article|main|table|tr|td|th|blockquote|pre|figure|figcaption|header|dl|dd|dt|body)\b[^>]*>|(?:<br\s*\/?>\s*){2,}/gi;
/** A paragraph of running text has about two lines. Slides have few of these, an article little else. */
const LINES = 120;
const ENOUGH = 2_500;
const ENOUGH_BESIDE_SLIDES = 8_000;

export function isArticle(html: string): boolean {
  const text = withoutBetween(withoutElements(html, ["script", "style", "svg", "nav", "footer", "template", "noscript", "head"]), "<!--", "-->");
  if (DECK.test(text)) return false;
  const enough = SLIDES.test(text) ? ENOUGH_BESIDE_SLIDES : ENOUGH;
  let prose = 0;
  for (const part of text.split(BREAK)) {
    const words = part.replace(/<[^<>]+>/g, "").replace(/\s+/g, " ").trim();
    // Chinese and Japanese say as much in about half the characters.
    const size = words.length + (words.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu)?.length ?? 0);
    if (size >= LINES && (prose += size) >= enough) return true;
  }
  return false;
}
