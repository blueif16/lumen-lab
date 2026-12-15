// The plain slide used when a generated one is still broken after its repair. Made in code from the kit's classes, so it
// always renders. It keeps the words the model already wrote for the student, and uses the given text when there are too few.
import { oneLine } from "../prompts/build";
import { attr, escapeHtml, hasClass, textBlocks, textOfClass } from "../validate";

const MAX_POINTS = 5;
const MAX_POINT = 180;
const NOT_A_POINT = /^(h1|h2|h3|svg|canvas|button|output|label|thead)$/;

/** null when there is nothing to put on it. */
export function fallbackSlide(
  s: { title: string; text: string | null; brokenHtml: string; parentLabel: string },
): { html: string; points: string[] } | null {
  // Without a section the reply isn't a slide at all, but something like an apology.
  const read = (withBoxes: boolean) => !/<section[\s>]/i.test(s.brokenHtml) ? []
    : textBlocks(s.brokenHtml, (el) => NOT_A_POINT.test(el.tagName) || attr(el, "class") === "source" || hasClass(el, withBoxes ? "box" : "flow"));
  const beside = read(false);
  // Boxes and arrows are in words too: "Rain → Tank: down the gutter".
  const written = beside.length >= 2 ? beside : read(true);
  const given = (s.text?.replace(/\*\*/g, "").match(/[\s\S]+?(?:[.!?](?=\s|$)|[。！？]|$)/g) ?? []).map((t) => t.trim()).filter(Boolean);
  const points = (written.length >= 2 ? written : given).slice(0, MAX_POINTS).map((p) => oneLine(p, MAX_POINT));
  if (!points.length) return null;
  const source = textOfClass(s.brokenHtml, "source") ?? `From slide ${s.parentLabel}`; // COPY:
  const html = `<section data-slide class="concept_bullets">
<h1>${escapeHtml(s.title)}</h1>
<div class="body"><ul class="points">${points.map((p) => `<li><p>${escapeHtml(p)}</p></li>`).join("")}</ul></div>
<p class="source">${escapeHtml(source)}</p>
</section>`;
  return { html, points };
}
