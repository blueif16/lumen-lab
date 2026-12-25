// New writing appears the way a hand writes it: line by line, each line from left to right, behind the edge of a pen, at the
// pace of his voice. A mask on the element does it, so nothing about the text changes and its size is already final while
// it's revealed.
import { WRITING } from "@/lib/board/pace";

const SOFT = 20;
/** When the student goes ahead, what is still being written is there within this long. */
export const RUSH_S = 0.22;

interface Line { top: number; bottom: number; left: number; right: number }

/** The rects of what is written in `el`: its runs of text and the pieces of its maths. The blocks they stand in don't count: a
 *  paragraph's own box is as wide as its column and as tall as all of its lines. */
function rectsIn(el: HTMLElement): DOMRect[] {
  const out: DOMRect[] = [], range = document.createRange();
  const walk = (node: Node) => {
    if (node instanceof Text) {
      if (!node.data.trim()) return;
      range.selectNodeContents(node);
      out.push(...range.getClientRects());
    } else if (node instanceof Element && node.classList.contains("katex")) {
      // Each piece is as tall as what is in it, fractions and all; its MathML twin isn't seen.
      const seen = node.querySelector(".katex-html"), pieces = seen ? [...seen.children] : [];
      out.push(...(pieces.length ? pieces : [seen ?? node]).map((n) => n.getBoundingClientRect()));
    } else node.childNodes.forEach(walk);
  };
  walk(el);
  return out;
}

/** The lines the text in `el` is laid out in, in its own (unscaled) pixels. Inline maths with a fraction makes a line taller
 *  but stays on it: a box belongs to the line its middle is on. */
export function linesOf(el: HTMLElement): Line[] {
  const box = el.getBoundingClientRect();
  const scale = el.offsetWidth ? box.width / el.offsetWidth : 1;
  if (!scale || !box.width) return [];
  const rects = rectsIn(el).filter((r) => r.width > 0.5 && r.height > 0.5).sort((a, b) => a.top - b.top);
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

export interface Writing {
  /** Shows everything now. */
  stop: () => void;
  /** The student went ahead: the rest is there in a moment. */
  rush: () => void;
}

/** Starts writing `el` in, over `seconds`. */
export function writeIn(el: HTMLElement, seconds: number): Writing {
  const lines = linesOf(el);
  if (!lines.length) return { stop: () => {}, rush: () => {} };
  const width = el.offsetWidth;
  // Each line is written from its first word to its last; the pen then moves to the next line.
  const lengths = lines.map((l) => l.right - l.left + SOFT);
  const total = lengths.reduce((a, b) => a + b, 0), time = Math.max(0.05, seconds);
  const gap = Math.min(WRITING.lineGap, time / (lines.length * 4)), speed = total / (time - gap * (lines.length - 1));
  const s = el.style;
  let frame = 0, rate = 1, at = 0, last = performance.now();

  const draw = (now: number) => {
    at += (Math.max(0, now - last) / 1000) * rate;
    last = now;
    let left = at, k = 0;
    for (; k < lines.length; k++) {
      const takes = lengths[k] / speed + gap;
      if (left < takes) break;
      left -= takes;
    }
    if (k >= lines.length || at >= time) { clear(s); return; }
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
  draw(last);
  return {
    stop: () => { cancelAnimationFrame(frame); clear(s); },
    rush: () => { rate = Math.max(rate, (time - at) / RUSH_S); },
  };
}
