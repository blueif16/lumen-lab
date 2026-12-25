// A step longer than the bubble is cut into pages where its sentences end, so the bubble keeps its size and never scrolls.
// Going on or back turns the pages first (Guide.tsx, and setPager in the session store).
import { sentencesOf } from "@/lib/lesson/timing";

export { sentencesOf };

/**
 * Where each page ends, with as many of the `count` sentences on it as fit, and one at least. `gap`: the sentence with a gap ("The
 * ___ pumps the blood"), when there are answers to put into it (-1: none). They come on the last page, so it isn't cut in between.
 */
export function cutsOf(count: number, fits: (from: number, to: number) => boolean, gap = -1): number[] {
  const ends: number[] = [];
  for (let from = 0; from < count;) {
    let to = count;
    while (to > from + 1 && !fits(from, to)) to--;
    if (from <= gap && gap < to && to < count) to = from === gap ? count : gap;
    ends.push(to);
    from = to;
  }
  return ends;
}

/**
 * Where each page of a step ends, counted in sentences: as many as fit at the bubble's own height, and on the last one also
 * what the step does. Tried on a hidden copy, because only the browser knows how the lines break. Only a page that can't be
 * cut makes the bubble higher.
 */
export function pagesOf(card: HTMLElement, region: HTMLElement, say: string, parts: [number, number][], height: number): number[] {
  const others = [...card.children].reduce((sum, c) => sum + (c === region ? 0 : (c as HTMLElement).offsetHeight), 0);
  const copy = region.cloneNode(true) as HTMLElement;
  Object.assign(copy.style, { position: "absolute", visibility: "hidden", left: "0", top: "0", width: `${region.clientWidth}px`, height: `${height - (card.offsetHeight - card.clientHeight) - others}px` });
  card.append(copy);
  const text = copy.querySelector("[data-say] p") ?? copy.querySelector("[data-say]");
  const act = copy.querySelector<HTMLElement>("[data-act]");
  copy.querySelectorAll("[data-say] p").forEach((p, i) => { if (i) p.remove(); });
  const fits = (from: number, to: number) => {
    if (act) act.hidden = to < parts.length;
    text!.textContent = say.slice(parts[from][0], parts[to - 1][1]).trim();
    return copy.scrollHeight <= copy.clientHeight + 1;
  };
  const gap = act?.childElementCount ? parts.findIndex(([from, to]) => /_{3,}/.test(say.slice(from, to))) : -1;
  const ends = cutsOf(parts.length, fits, gap);
  copy.remove();
  return ends;
}
