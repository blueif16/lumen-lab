// What the art behind the search page is made of, and what each look must do (docs/design/explore.md, "The three looks").
import type { Subject } from "@/lib/catalog";

export const LOOKS = ["firmament", "conversation", "construction"] as const;
export type LookName = (typeof LOOKS)[number];

/** One thing people found or wrote, somewhere in the art. Clicking it puts its topic in the search box. */
export interface Piece { id: string; subject: Subject; title: string; note: string; topic: string }

/** Where a piece was drawn in the last frame, in CSS pixels, and how far from it a pointer still counts. */
export interface Spot { piece: Piece; x: number; y: number; r: number }

export interface Scene {
  w: number;
  h: number;
  /** The pointer, smoothed. NaN when it's off the art. */
  px: number;
  py: number;
  /** A subject word under the box is pointed at: its pieces come forward. */
  focus: Subject | null;
  /** The piece under the pointer. */
  hovered: string | null;
  /** The box and its heading: the art stays quiet there so they can be read. */
  calm: { x: number; y: number; rx: number; ry: number };
  phone: boolean;
  /** The face for words in the art, as a CSS font-family list. */
  serif: string;
}

export interface Look {
  /** Light or dark ground: the page's words take the other. */
  ground: "dark" | "light";
  resize(s: Scene): void;
  /** t counts up in seconds and stops while the art is hidden, so nothing jumps when it comes back. */
  draw(ctx: CanvasRenderingContext2D, s: Scene, t: number, dt: number): void;
  spots(): Spot[];
  drag?(s: Scene, x: number, y: number, dx: number, dy: number): void;
  release?(s: Scene, x: number, y: number, vx: number, vy: number): void;
  /** A click on nothing. */
  tap?(s: Scene, x: number, y: number, t: number): void;
  /** A press that may become a drag. */
  press?(s: Scene, x: number, y: number): void;
}

/** Each subject comes forward when its word is pointed at, and the others step back. Eased, so it never snaps. */
export function focusLevels() {
  const level: Record<Subject, number> = { maths: 1, science: 1, computing: 1, languages: 1, history: 1 };
  return {
    update(focus: Subject | null, dt: number) {
      for (const k of Object.keys(level) as Subject[]) {
        const goal = focus ? (k === focus ? 1.35 : 0.22) : 1;
        level[k] += (goal - level[k]) * Math.min(1, dt * 5);
      }
    },
    of: (s: Subject) => level[s],
  };
}

/** A seeded random, so the art is laid out the same way on every visit. */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Giotto's eight-pointed star, centred on x, y. */
export function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const rr = i % 2 ? r * 0.42 : r;
    const a = (i * Math.PI) / 8 - Math.PI / 2;
    if (i) ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    else ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
}

export const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
