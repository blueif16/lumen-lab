// How close a phone goes to what he points at. A slide is made 1920 wide, so on a phone its words are 4 to 7 pixels high. All
// of this is worked out from the slide itself: how high the words of that thing are, and how much of the slide it takes up.
// Pure, so it can be tested. phone.tsx reads the page and moves the slide.
import type { FrameTarget } from "@/lib/types";
import type { Rect, Size } from "./place";

export interface Point { x: number; y: number }

/** How high letters have to be in the hand to be read without effort, as a font size in pixels. */
const READ = 12;
/** Closer than this, too little of the slide is left around the thing to see where it belongs. */
const MOST = 2.6;
/** Under this, moving the slide costs more than it shows. */
const WORTH = 1.15;
/** What they get when they ask for closer and he isn't pointing at anything. */
export const BY_HAND = 2.2;
/** The thing fills this much of the window at the most, so that its edge can be seen, and he beside it. */
const FILLS = 0.86;
/** He keeps his size, 38 pixels, however close the slide is, and mostly he hangs under the thing: with him it is this much higher. */
const HIM = 44;
/** A letter is about half as wide as it is high, and a line is 1.4 times as high. */
const PER_LETTER = 0.5 * 1.4;
/** The body text of a slide isn't larger than this share of its width. A box with a few words and much air around them would look like it. */
const BODY = 0.018;
/** Things that are read. Anything else (a figure, a box, an arrow) is looked at as a whole. */
const WORDS: FrameTarget["kind"][] = ["title", "text", "option", "card", "control", "label"];

/** About how high the letters of this thing are on a slide this wide, as a font size in pixels. */
export function letterSize({ kind, text, bbox: [x0, y0, x1, y1] }: FrameTarget, slide: Size): number {
  const size = Math.sqrt(((x1 - x0) * slide.w * (y1 - y0) * slide.h) / (PER_LETTER * Math.max(1, text.trim().length)));
  return kind === "title" ? size : Math.min(size, slide.w * BODY);
}

/**
 * How many times larger the slide is shown for this part of it (a rectangle in fractions of the slide). 1: the whole slide.
 * `on` is the thing he points at, when that is all there is to see. Its words decide then: large ones need nothing.
 */
export function closeness(part: Rect, on: FrameTarget | null, slide: Size): number {
  const fits = Math.min(FILLS / Math.max(part.w, 0.01), Math.min(FILLS, 1 - HIM / slide.h) / Math.max(part.h, 0.01));
  const wanted = on && on.text.trim() && WORDS.includes(on.kind) ? READ / letterSize(on, slide) : fits;
  const close = Math.min(MOST, wanted);
  return close < WORTH ? 1 : close;
}

/**
 * Where the window's top left corner is on the slide then, in fractions of it. What doesn't fit is shown from where it begins to
 * be read. `him`: where he is then (himAt), so that he is in it too wherever both fit.
 */
export function windowOn(part: Rect, close: number, him: Rect | null = null): Point {
  const seen = 1 / close, both = (him && around([part, him])) || part;
  const from = (start: number, long: number) => Math.max(0, Math.min(1 - seen, long <= seen ? start + long / 2 - seen / 2 : start - seen * 0.04));
  return { x: both.w <= seen ? from(both.x, both.w) : from(part.x, part.w), y: both.h <= seen ? from(both.y, both.h) : from(part.y, part.h) };
}

/** Where he is, in fractions of the slide, once it's shown this close. `body` is his box now and `tip` the end of him that touches the thing, in pixels of a slide of `size`. */
export function himAt(body: Rect, tip: Point, size: Size, close: number, view: Size): Rect {
  const w = view.w * close, h = view.h * close;
  return { x: tip.x / size.w + (body.x - tip.x) / w, y: tip.y / size.h + (body.y - tip.y) / h, w: body.w / w, h: body.h / h };
}

/** Farther from every edge than this, in pixels, his tip is on nothing we know. */
const NEAR = 30;
/**
 * The thing he points at, from where his tip is: it always stands just outside the side or the lower edge of it
 * (components/guide/place.ts). `tips` holds both places his tip can be, because his body can hang to either side.
 */
export function pointedAt(tips: Point[], targets: FrameTarget[], slide: Size): FrameTarget | null {
  let best: { far: number; area: number; t: FrameTarget } | null = null;
  for (const t of targets) {
    const [x0, y0, x1, y1] = [t.bbox[0] * slide.w, t.bbox[1] * slide.h, t.bbox[2] * slide.w, t.bbox[3] * slide.h];
    for (const { x, y } of tips) {
      const out = Math.hypot(Math.max(0, x0 - x, x - x1), Math.max(0, y0 - y, y - y1));
      // Inside it, what counts is how far its nearest edge is: a label is in a box, and he means the label he touches.
      const far = out || Math.min(x - x0, x1 - x, y1 - y), area = (x1 - x0) * (y1 - y0);
      if (far <= NEAR && (!best || far < best.far - 0.5 || (far < best.far + 0.5 && area < best.area))) best = { far, area, t };
    }
  }
  return best?.t ?? null;
}

/** One rectangle around all of them. */
export function around(parts: Rect[]): Rect | null {
  if (!parts.length) return null;
  const x = Math.min(...parts.map((r) => r.x)), y = Math.min(...parts.map((r) => r.y));
  return { x, y, w: Math.max(...parts.map((r) => r.x + r.w)) - x, h: Math.max(...parts.map((r) => r.y + r.h)) - y };
}

/** How much of the page the on-screen keyboard covers, from its bottom edge. 0: there is none. */
export function keyboardHeight(page: number, seen: { height: number; offsetTop: number; scale: number }): number {
  // Pinched in, they see less of the page as well, and there's no keyboard.
  if (seen.scale > 1.01) return 0;
  const covered = Math.round(page - seen.height - seen.offsetTop);
  // Less than this is the browser's own bar coming and going.
  return covered > 120 ? covered : 0;
}
