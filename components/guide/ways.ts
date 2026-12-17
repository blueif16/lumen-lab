// "Show it another way": what else a question can turn into.
import { FORMAT_INFO, formatOf } from "../../lib/formats";
import { FORMATS, type Format, type TemplateName } from "../../lib/types";
import type { Exchange, OutputKind } from "../../lib/client/session-store";

const FAMILY = { read: "explain", see: "explain", test: "practise", play: "practise" } as const;

/** Someone who wants to see it differently still wants to see it, and someone with the wrong game wants another one. */
export function otherWays(now: Format | null, off: Format[], canShow: boolean): Format[] {
  const family = FAMILY[FORMAT_INFO[now ?? "answer"].group];
  return FORMATS.filter((f) => f !== now && !off.includes(f) && FAMILY[FORMAT_INFO[f].group] === family && (f !== "show" || canShow));
}

export const kindOf = (format: Format): OutputKind => (FORMAT_INFO[format].template ? "slide" : format === "show" ? "show" : "text");

/** A slide that had to be replaced by a plain one has no template, and then nothing is left out. */
export const formatOfSlide = (template: TemplateName | null): Format | null => (template ? formatOf(template) ?? null : null);

export interface Result { format: Format | null; /** The node or the answer that didn't suit. */ id: string | null }
/** What this question came to, when it's one thing. Several slides each have their own way out. */
export function resultOf(x: Exchange, templateOf: (nodeId: string) => TemplateName | null): Result | null {
  const slides = x.cards.filter((c) => c.status === "ready" && c.nodeId);
  if (x.answer?.status === "ready" && !slides.length) return { format: "answer", id: x.answer.id };
  if (slides.length === 1 && !x.answer) return { format: formatOfSlide(templateOf(slides[0].nodeId!)), id: slides[0].nodeId };
  return x.shown && !slides.length && !x.answer ? { format: "show", id: null } : null;
}
