// New writing appears the way a hand writes it: line by line, each line from left to right, behind a soft pen edge.
// A mask on the element does it, so nothing about the text changes and its size is already final while it's revealed.

/** Board pixels a second: a full 12-column line takes about a second. */
const SPEED = 1900;
const SOFT = 36;
const PAUSE = 70;
const LONGEST = 2400;

interface Line { top: number; bottom: number; left: number; right: number }

/** The lines the text in `el` is laid out in, in its own (unscaled) pixels. Inline maths with a fraction makes a line taller
 *  but stays on it: a box belongs to the line its middle is on. */
export function linesOf(el: HTMLElement): Line[] {
  const box = el.getBoundingClientRect();
  const scale = el.offsetWidth ? box.width / el.offsetWidth : 1;
  if (!scale || !box.width) return [];
  const range = document.createRange();
  range.selectNodeContents(el);
  const rects = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5).sort((a, b) => a.top - b.top);
  const lines: Line[] = [];
  for (const r of rects) {
    const top = (r.top - box.top) / scale, bottom = (r.bottom - box.top) / scale;
    const left = (r.left - box.left) / scale, right = (r.right - box.left) / scale;
    const middle = (top + bottom) / 2;
    const line = lines.find((l) => middle >= l.top && middle <= l.bottom);
    if (line) Object.assign(line, { top: Math.min(line.top, top), bottom: Math.max(line.bottom, bottom), left: Math.min(line.left, left), right: Math.max(line.right, right) });
    else lines.push({ top, bottom, left, right });
  }
  return lines.sort((a, b) => a.top - b.top);
}

const clear = (s: CSSStyleDeclaration) => {
  for (const p of ["mask-image", "mask-size", "mask-position", "mask-repeat", "-webkit-mask-image", "-webkit-mask-size", "-webkit-mask-position", "-webkit-mask-repeat"]) s.removeProperty(p);
};

/** Starts writing `el` in. Returns a function that stops it and shows everything. */
export function writeIn(el: HTMLElement): () => void {
  const lines = linesOf(el);
  if (!lines.length) return () => {};
  const width = el.offsetWidth;
  // Each line is written from its first word to its last; the pen then moves to the next line.
  const lengths = lines.map((l) => l.right - l.left + SOFT);
  const total = lengths.reduce((a, b) => a + b, 0);
  const speed = Math.max(SPEED, total / ((LONGEST - PAUSE * lines.length) / 1000)) / 1000;
  const s = el.style;
  let frame = 0;
  const start = performance.now();

  const draw = (now: number) => {
    let left = Math.max(0, now - start);
    let k = 0;
    for (; k < lines.length; k++) {
      const time = lengths[k] / speed + PAUSE;
      if (left < time) break;
      left -= time;
    }
    if (k >= lines.length) { clear(s); return; }
    const line = lines[k];
    const done = k ? lines[k - 1].bottom : 0;
    const x = line.left + Math.min(left * speed, lengths[k]);
    const image = `linear-gradient(#000 0 0), linear-gradient(90deg, #000 ${x - SOFT}px, transparent ${x}px)`;
    const size = `${width}px ${Math.max(0, Math.min(done, line.top + 1))}px, ${width}px ${line.bottom - line.top + 2}px`;
    const position = `0 0, 0 ${line.top - 1}px`;
    s.setProperty("mask-image", image); s.setProperty("-webkit-mask-image", image);
    s.setProperty("mask-size", size); s.setProperty("-webkit-mask-size", size);
    s.setProperty("mask-position", position); s.setProperty("-webkit-mask-position", position);
    s.setProperty("mask-repeat", "no-repeat"); s.setProperty("-webkit-mask-repeat", "no-repeat");
    frame = requestAnimationFrame(draw);
  };
  draw(start);
  return () => { cancelAnimationFrame(frame); clear(s); };
}
