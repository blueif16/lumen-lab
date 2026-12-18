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

/** The ground, painted once per size: a radial gradient and a fine grain, like pigment on plaster. */
export function paintGround(w: number, h: number, stops: [number, string][], grain = 14, seed = 7, centre: [number, number] = [0.5, 0.45]) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(w * centre[0], h * centre[1], 0, w * centre[0], h * centre[1], Math.max(w, h) * 0.75);
  for (const [at, colour] of stops) grad.addColorStop(at, colour);
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  const img = g.getImageData(0, 0, c.width, c.height);
  const rand = seeded(seed);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = (rand() - 0.5) * grain;
    img.data[i] += v; img.data[i + 1] += v; img.data[i + 2] += v;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** Quiet behind the heading and the box: an ellipse of the ground's own colour that fades out. */
export function hush(ctx: CanvasRenderingContext2D, s: Scene, rgb: string, strength = 0.82) {
  const { x, y, rx, ry } = s.calm;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx * 1.25);
  g.addColorStop(0, `rgba(${rgb},${strength})`);
  g.addColorStop(0.55, `rgba(${rgb},${strength * 0.66})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx * 1.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
