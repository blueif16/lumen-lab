// A step longer than the bubble is cut into pages where its sentences end, so the bubble keeps its size and never scrolls.
// Going on or back turns the pages first (Guide.tsx, and setPager in the session store).

/** Where each sentence of a step begins and ends. Together they cover the whole text, in order. */
export function sentencesOf(text: string): [number, number][] {
  const out: [number, number][] = [];
  let start = 0;
  for (const m of text.matchAll(/[.!?…]+["'”’)\]]*(?=\s)|[。！？]+["'”’」』）)]*/g)) {
    const end = m.index + m[0].length;
    if (text.slice(start, end).trim()) out.push([start, end]);
    start = end;
  }
  if (text.slice(start).trim()) out.push([start, text.length]);
  return out;
}

/**
 * Where each page of a step ends, counted in sentences: as many as fit at the bubble's own height, and on the last one also
 * what the step does. Tried on a hidden copy, because only the browser knows how the lines break. A sentence that is too
 * long by itself gets a page of its own, and only then does the bubble get higher.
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
  const ends: number[] = [];
  for (let from = 0; from < parts.length;) {
    let to = parts.length;
    while (to > from + 1 && !fits(from, to)) to--;
    ends.push(to);
    from = to;
  }
  copy.remove();
  return ends;
}
