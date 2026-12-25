// The plain slide used when a generated one is still broken after its repair. Made in code from the kit's classes, so it
// always renders. It keeps the words the model already wrote for the student, and uses the given text when there are too few.
import { oneLine } from "../prompts/build";
import type { TemplateName } from "../types";
import { attr, escapeHtml, hasClass, readGame, textBlocks, textOfClass } from "../validate";

const MAX_POINTS = 5;
const MAX_POINT = 180;
/** Names of things, what can be pressed, and what is said about a drawing, which isn't on a plain slide. */
const NOT_A_POINT = /^(h1|h2|h3|svg|canvas|button|output|label|thead|figcaption)$/;

export interface PlainSlide {
  html: string;
  points: string[];
  /** What it is now. A broken game is no longer one, so nothing may wait for it to be played. */
  template: TemplateName;
}

/** null when there is nothing to put on it. */
export function fallbackSlide(s: { title: string; text: string | null; brokenHtml: string; parentLabel: string }): PlainSlide | null {
  const source = textOfClass(s.brokenHtml, "source") ?? `From slide ${s.parentLabel}`; // COPY:
  const slide = (template: TemplateName, body: string) => `<section data-slide class="${template}">
<h1>${escapeHtml(s.title)}</h1>
<div class="body">${body}</div>
<p class="source">${escapeHtml(source)}</p>
</section>`;
  const list = (points: string[]) => `<ul class="points">${points.join("")}</ul>`;

  const game = readGame(s.brokenHtml);
  // One question with nothing wrong in it is still worth asking.
  if (game?.question) {
    const { name, cards } = game.question;
    const options = cards.map((c) => `<details${c.right ? ' class="right"' : ""}><summary>${escapeHtml(c.words[0])}</summary><p>${escapeHtml(c.why)}</p></details>`);
    return { html: slide("check_question", `<p class="question">${escapeHtml(name)}</p><div class="options">${options.join("")}</div>`), points: [name], template: "check_question" };
  }
  // Every other game says what goes where, so it's told instead of played.
  if (game && game.told.length >= 2) {
    const told = game.told.map(([name, text]) => [oneLine(name, 80), oneLine(text, MAX_POINT)]);
    const points = told.map(([name, text]) => [name, text].filter(Boolean).join(": "));
    return { html: slide("concept_bullets", list(told.map(([name, text]) => `<li>${name ? `<h3>${escapeHtml(name)}</h3>` : ""}<p>${escapeHtml(text)}</p></li>`))), points, template: "concept_bullets" };
  }

  // Without a section the reply isn't a slide at all, but something like an apology. A game's words are cards, and read one
  // after the other they would say wrong things too.
  const read = (withBoxes: boolean) => game || !/<section[\s>]/i.test(s.brokenHtml) ? []
    : textBlocks(s.brokenHtml, (el) => NOT_A_POINT.test(el.tagName) || attr(el, "class") === "source" || hasClass(el, withBoxes ? "box" : "flow"), true);
  const beside = read(false);
  // Boxes and arrows are in words too: "Rain → Tank: down the gutter".
  const written = beside.length >= 2 ? beside : read(true);
  const given = (s.text?.replace(/\*\*/g, "").match(/[\s\S]+?(?:[.!?](?=\s|$)|[。！？]|$)/g) ?? []).map((t) => t.trim()).filter(Boolean);
  const points = (written.length >= 2 ? written : given).slice(0, MAX_POINTS).map((p) => oneLine(p, MAX_POINT));
  if (!points.length) return null;
  return { html: slide("concept_bullets", list(points.map((p) => `<li><p>${escapeHtml(p)}</p></li>`))), points, template: "concept_bullets" };
}
