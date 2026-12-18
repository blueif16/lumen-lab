// Construction: after Oliver Byrne's Euclid of 1847, which drew the proofs in red, yellow and blue instead of letters
// (docs/design/explore.md). Figures construct themselves with compass and straight edge, one step at a time, fill in
// colour, rest, fade to a ghost and begin again, each on its own clock. A drag draws a circle of your own with the compass.
import type { Subject } from "@/lib/catalog";
import { copy } from "@/lib/copy";
import { palette, solid, type Colour } from "./palette";
import { clamp, ease, focusLevels, paintGround, type Look, type Piece, type Scene, type Spot } from "./types";

const INK: Colour = "ink", RED: Colour = "red", YEL: Colour = "yellow", BLUE: Colour = "blue";
const TAU = Math.PI * 2;
const CYCLE = 19;

type Pt = [number, number];
/** One step of a construction. `w` is how long it takes, relative to the others. */
type Step =
  | { k: "line"; a: Pt; b: Pt; c?: Colour; w?: number; thick?: boolean }
  | { k: "arc"; o: Pt; r: number; a0: number; a1: number; c?: Colour; w?: number }
  | { k: "fill"; pts: Pt[] | ((t: number) => Pt[]); c: Colour; w?: number }
  | { k: "disc"; o: Pt; r: number; c: Colour; w?: number }
  | { k: "text"; at: Pt; s: string; size: number; w?: number };
type Figure = { id: keyof typeof copy.art.construction; subject: Subject; steps: Step[]; after?: (ctx: CanvasRenderingContext2D, X: (p: Pt) => Pt, S: number, t: number, a: number) => void };

const sq = (a: Pt, b: Pt): Pt[] => { const dx = b[0] - a[0], dy = b[1] - a[1]; return [a, b, [b[0] - dy, b[1] + dx], [a[0] - dy, a[1] + dx]]; };
const loop = (pts: Pt[], c?: Colour): Step[] => pts.map((p, i) => ({ k: "line", a: p, b: pts[(i + 1) % pts.length], c, w: 0.5 }));

function figures(): Figure[] {
  const PHI = (1 + Math.sqrt(5)) / 2;
  // Euclid I.1: a line, a circle about each end, the triangle where they cross.
  const A: Pt = [-0.15, 0.1], B: Pt = [0.15, 0.1], C: Pt = [0, 0.1 - 0.3 * Math.sqrt(3) / 2];
  // I.47: a right triangle with a square on each side.
  const P: Pt = [-0.14, -0.04], Q: Pt = [0.16, -0.04], Rr: Pt = [-0.14 + 0.3 * 0.36, -0.04 - 0.3 * 0.48];
  // The golden rectangle, its squares and the spiral through them.
  const gw = 0.62, gh = gw / PHI, gx = -gw / 2, gy = -gh / 2;
  const s1 = gh, s2 = gw - gh, s3 = gh - s2, s4 = s2 - s3;
  return [
    { id: "euclid", subject: "maths", steps: [
      { k: "line", a: A, b: B, w: 0.7 },
      { k: "arc", o: A, r: 0.3, a0: 0, a1: TAU, w: 1.6 },
      { k: "arc", o: B, r: 0.3, a0: Math.PI, a1: Math.PI + TAU, w: 1.6 },
      { k: "fill", pts: [A, B, C], c: YEL, w: 0.8 },
      { k: "line", a: A, b: C, c: RED, thick: true, w: 0.5 },
      { k: "line", a: B, b: C, c: BLUE, thick: true, w: 0.5 },
    ] },
    { id: "pythagoras", subject: "maths", steps: [
      ...loop([P, Q, Rr]),
      // Each square on the outside of its side: the largest on the long side, below.
      { k: "fill", pts: sq(P, Q), c: RED, w: 0.7 },
      { k: "fill", pts: sq(Rr, P), c: BLUE, w: 0.7 },
      { k: "fill", pts: sq(Q, Rr), c: YEL, w: 0.7 },
      { k: "fill", pts: [P, Q, Rr], c: INK, w: 0.4 },
    ] },
    { id: "golden", subject: "maths", steps: [
      ...loop([[gx, gy], [gx + gw, gy], [gx + gw, gy + gh], [gx, gy + gh]]),
      { k: "fill", pts: [[gx, gy], [gx + s1, gy], [gx + s1, gy + gh], [gx, gy + gh]], c: RED, w: 0.5 },
      { k: "fill", pts: [[gx + s1, gy], [gx + gw, gy], [gx + gw, gy + s2], [gx + s1, gy + s2]], c: YEL, w: 0.5 },
      { k: "fill", pts: [[gx + gw - s3, gy + s2], [gx + gw, gy + s2], [gx + gw, gy + gh], [gx + gw - s3, gy + gh]], c: BLUE, w: 0.5 },
      { k: "fill", pts: [[gx + s1, gy + s2 + s3 - s4], [gx + s1 + s4, gy + s2 + s3 - s4], [gx + s1 + s4, gy + gh], [gx + s1, gy + gh]], c: YEL, w: 0.4 },
      { k: "arc", o: [gx + s1, gy + gh], r: s1, a0: Math.PI, a1: Math.PI * 1.5, w: 0.6 },
      { k: "arc", o: [gx + s1, gy + s2], r: s2, a0: Math.PI * 1.5, a1: TAU, w: 0.5 },
      { k: "arc", o: [gx + gw - s3, gy + s2], r: s3, a0: 0, a1: Math.PI / 2, w: 0.4 },
      { k: "arc", o: [gx + s1 + s4, gy + gh - s4], r: s4, a0: Math.PI / 2, a1: Math.PI, w: 0.3 },
    ] },
    { id: "kepler", subject: "science", steps: [
      { k: "arc", o: [0, 0], r: -1, a0: 0, a1: TAU, w: 1.4 },
      { k: "disc", o: [0.1766, 0], r: 0.045, c: YEL, w: 0.4 },
      // Two sectors of equal area (worked out from Kepler's equation): wide near the sun, narrow far from it.
      { k: "fill", pts: keplerSector(0.1766, -0.35, 0.35), c: RED, w: 0.7 },
      { k: "fill", pts: keplerSector(0.1766, Math.PI - 0.0876, Math.PI + 0.0876), c: BLUE, w: 0.7 },
    ], after: (ctx, X, S, t, a) => {
      // The planet, fastest near the sun: solve Kepler's equation for the angle a few times.
      const M = (t * 0.6) % TAU;
      let E = M;
      for (let i = 0; i < 8; i++) E = M + 0.609 * Math.sin(E);
      const [x, y] = X([0.29 * Math.cos(E), 0.23 * Math.sin(E)]);
      ctx.fillStyle = `rgba(${palette[INK]},${a.toFixed(3)})`;
      ctx.beginPath(); ctx.arc(x, y, S * 0.022, 0, TAU); ctx.fill();
    } },
    { id: "letter", subject: "languages", steps: [
      ...loop([[-0.24, -0.24], [0.24, -0.24], [0.24, 0.24], [-0.24, 0.24]]),
      { k: "arc", o: [0, 0], r: 0.24, a0: -Math.PI / 2, a1: Math.PI * 1.5, w: 1.1 },
      { k: "line", a: [-0.24, 0.24], b: [0, -0.24], w: 0.5 },
      { k: "line", a: [0.24, 0.24], b: [0, -0.24], w: 0.5 },
      { k: "fill", pts: [[-0.02, -0.24], [0.05, -0.24], [0.24, 0.24], [0.14, 0.24]], c: INK, w: 0.6 },
      { k: "fill", pts: [[-0.02, -0.24], [0.005, -0.24], [-0.19, 0.24], [-0.215, 0.24]], c: INK, w: 0.5 },
      { k: "fill", pts: [[-0.115, 0.06], [0.11, 0.06], [0.12, 0.085], [-0.125, 0.085]], c: INK, w: 0.4 },
      { k: "fill", pts: [[-0.26, 0.235], [-0.15, 0.235], [-0.15, 0.25], [-0.26, 0.25]], c: RED, w: 0.3 },
      { k: "fill", pts: [[0.1, 0.235], [0.27, 0.235], [0.27, 0.25], [0.1, 0.25]], c: RED, w: 0.3 },
    ] },
    { id: "llull", subject: "computing", steps: [
      { k: "arc", o: [0, 0], r: 0.3, a0: 0, a1: TAU, w: 1 },
      { k: "arc", o: [0, 0], r: 0.21, a0: 0, a1: TAU, w: 0.8 },
      { k: "arc", o: [0, 0], r: 0.12, a0: 0, a1: TAU, w: 0.6 },
      { k: "disc", o: [0, 0], r: 0.03, c: RED, w: 0.3 },
    ], after: (ctx, X, S, t, a) => {
      // Nine letters on each wheel, B to K as Llull wrote them, the wheels turning against each other.
      const L = "BCDEFGHIK";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ([[0.255, 0.05, YEL], [0.165, -0.08, BLUE]] as const).forEach(([r, speed, c], w) => {
        for (let i = 0; i < 9; i++) {
          const ang = (i / 9) * TAU + t * speed;
          const [x, y] = X([Math.cos(ang) * r, Math.sin(ang) * r]);
          ctx.fillStyle = `rgba(${palette[c]},${a.toFixed(3)})`;
          ctx.beginPath(); ctx.arc(x, y, S * 0.036, 0, TAU); ctx.fill();
          ctx.fillStyle = `rgba(${palette[INK]},${a.toFixed(3)})`;
          ctx.font = `italic 500 ${(S * 0.045).toFixed(1)}px ${serifOf()}`;
          ctx.fillText(L[(i + w * 3) % 9], x, y + S * 0.003);
        }
      });
    } },
    { id: "gears", subject: "history", steps: [
      { k: "arc", o: [-0.12, 0.02], r: 0.17, a0: 0, a1: TAU, w: 0.9 },
      { k: "arc", o: [0.17, -0.06], r: 0.11, a0: 0, a1: TAU, w: 0.7 },
    ], after: (ctx, X, S, t, a) => {
      gear(ctx, X, S, [-0.12, 0.02], 0.17, 24, t * 0.25, YEL, a);
      gear(ctx, X, S, [0.17, -0.06], 0.11, 15, -t * 0.25 * (24 / 15) + 0.1, BLUE, a);
    } },
  ];
}

function keplerSector(f: number, e0: number, e1: number): Pt[] {
  const pts: Pt[] = [[f, 0]];
  for (let i = 0; i <= 16; i++) { const e = e0 + ((e1 - e0) * i) / 16; pts.push([0.29 * Math.cos(e), 0.23 * Math.sin(e)]); }
  return pts;
}

let serifName = "Georgia, serif";
const serifOf = () => serifName;

function gear(ctx: CanvasRenderingContext2D, X: (p: Pt) => Pt, S: number, o: Pt, r: number, teeth: number, turn: number, c: Colour, a: number) {
  ctx.beginPath();
  for (let i = 0; i <= teeth * 4; i++) {
    const ang = turn + (i / (teeth * 4)) * TAU;
    const rr = i % 4 < 2 ? r : r * 0.86;
    const [x, y] = X([o[0] + Math.cos(ang) * rr, o[1] + Math.sin(ang) * rr]);
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = `rgba(${palette[c]},${(0.95 * a).toFixed(3)})`;
  ctx.fill();
  ctx.strokeStyle = `rgba(${palette[INK]},${a.toFixed(3)})`;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  const [cx, cy] = X(o);
  ctx.beginPath(); ctx.arc(cx, cy, S * r * 0.25, 0, TAU); ctx.fillStyle = `rgba(${palette.paper},${a.toFixed(3)})`; ctx.fill(); ctx.stroke();
  for (let i = 0; i < 4; i++) {
    const ang = turn + (i * TAU) / 4;
    const [x1, y1] = X([o[0] + Math.cos(ang) * r * 0.25, o[1] + Math.sin(ang) * r * 0.25]);
    const [x2, y2] = X([o[0] + Math.cos(ang) * r * 0.72, o[1] + Math.sin(ang) * r * 0.72]);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
}

/** Where the figures sit, as shares of the screen, and their size as a share of the shorter side. */
const SLOTS_DESK: [number, number, number][] = [[0.14, 0.36, 0.3], [0.86, 0.34, 0.3], [0.13, 0.76, 0.26], [0.87, 0.76, 0.28], [0.29, 0.17, 0.17], [0.71, 0.18, 0.18], [0.5, 0.9, 0.2]];
const SLOTS_PHONE: [number, number, number][] = [[0.2, 0.17, 0.32], [0.8, 0.18, 0.32], [0.2, 0.73, 0.28], [0.8, 0.72, 0.28]];

export function construction(): Look {
  const all = figures();
  const pieces: Record<string, Piece> = Object.fromEntries(all.map((f) => [f.id, { id: f.id, subject: f.subject, ...copy.art.construction[f.id] }]));
  let bg: HTMLCanvasElement | null = null;
  let plates: { fig: Figure; x: number; y: number; S: number; off: number; grow: number }[] = [];
  const levels = focusLevels();
  let spots: Spot[] = [];
  // Circles drawn by the visitor with the compass.
  const own: { o: Pt; r: number; c: Colour; t0: number }[] = [];
  let compass: { o: Pt; r: number; a: number; swept: number; last: number } | null = null;
  const colours = [RED, YEL, BLUE];

  function resize(s: Scene) {
    bg = paintGround(s.w, s.h, [[0, solid("paperLight")], [0.7, solid("paper")], [1, solid("paperDeep")]], 9, 3);
    const slots = s.phone ? SLOTS_PHONE : SLOTS_DESK;
    const order = s.phone ? ["euclid", "kepler", "llull", "gears"] : ["euclid", "kepler", "pythagoras", "gears", "letter", "golden", "llull"];
    plates = order.map((id, i) => {
      const [x, y, z] = slots[i];
      return { fig: all.find((f) => f.id === id)!, x: x * s.w, y: y * s.h, S: z * Math.min(s.w, s.h) * (s.phone ? 1.2 : 1.45), off: i * 2.7, grow: 0 };
    });
    serifName = s.serif;
  }

  function draw(ctx: CanvasRenderingContext2D, s: Scene, t: number, dt: number) {
    lastT = t;
    levels.update(s.focus, dt);
    if (bg) ctx.drawImage(bg, 0, 0, s.w, s.h);
    spots = [];
    ctx.lineCap = "round"; ctx.lineJoin = "round";

    for (const pl of plates) {
      const lit = s.hovered === pl.fig.id;
      pl.grow += ((lit ? 1 : 0) - pl.grow) * Math.min(1, dt * 6);
      const S = pl.S * (1 + pl.grow * 0.05);
      const X = ([x, y]: Pt): Pt => [pl.x + x * S, pl.y + y * S];
      const L = levels.of(pl.fig.subject);
      // Its clock: build, rest, fade to a ghost, build again over the ghost.
      const c = (t + pl.off) % CYCLE;
      const build = clamp(c / 10, 0, 1);
      const fade = c < 14 ? 1 : 1 - ease((c - 14) / 4) * 0.82;
      const alpha = clamp(Math.max(fade, 0.18 + pl.grow) * Math.min(1.2, L), 0, 1);
      // The ghost of the last time, under the new drawing.
      drawSteps(ctx, pl.fig.steps, X, S, 1, 0.16 * Math.min(1, L), null);
      const pen = drawSteps(ctx, pl.fig.steps, X, S, c < 14 || c > 18 ? build : 1, alpha, s);
      if (build >= 1) pl.fig.after?.(ctx, X, S, t, alpha * clamp((c - 10) * 2, 0, 1));
      else if (pen) drawCompass(ctx, pen.o, pen.tip, alpha);
      spots.push({ piece: pieces[pl.fig.id], x: pl.x, y: pl.y, r: S * 0.36 });
    }

    // The visitor's own circles, filling in, then fading after a while.
    for (const c of own) {
      const age = t - c.t0;
      const a = age < 14 ? 1 : 1 - clamp((age - 14) / 6, 0, 1);
      if (a <= 0) continue;
      const fill = ease(clamp(age / 0.6, 0, 1));
      ctx.fillStyle = `rgba(${palette[c.c]},${(0.9 * fill * a).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(c.o[0], c.o[1], c.r, 0, TAU); ctx.fill();
      ctx.strokeStyle = `rgba(${palette[INK]},${a.toFixed(3)})`; ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    while (own.length && t - own[0].t0 > 20) own.shift();
    if (compass) {
      ctx.strokeStyle = `rgba(${palette[INK]},0.9)`; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(compass.o[0], compass.o[1], compass.r, compass.a - compass.swept, compass.a, compass.swept < 0); ctx.stroke();
      drawCompass(ctx, compass.o, [compass.o[0] + Math.cos(compass.a) * compass.r, compass.o[1] + Math.sin(compass.a) * compass.r], 1);
    }

    // Quiet behind the heading and the box.
    const { x, y, rx, ry } = s.calm;
    ctx.save();
    ctx.translate(x, y); ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx * 1.2);
    g.addColorStop(0, `rgba(${palette.paper},0.9)`);
    g.addColorStop(0.6, `rgba(${palette.paper},0.6)`);
    g.addColorStop(1, `rgba(${palette.paper},0)`);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, rx * 1.2, 0, TAU); ctx.fill();
    ctx.restore();
  }

  /** Draws the steps up to `p` (0..1 of the whole construction). Returns where the compass is, if an arc is being drawn. */
  function drawSteps(ctx: CanvasRenderingContext2D, steps: Step[], X: (p: Pt) => Pt, S: number, p: number, alpha: number, s: Scene | null) {
    const total = steps.reduce((n, st) => n + (st.w ?? 1), 0);
    let used = 0;
    let pen: { o: Pt; tip: Pt } | null = null;
    for (const st of steps) {
      const w = st.w ?? 1;
      const q = clamp((p * total - used) / w, 0, 1);
      used += w;
      if (q <= 0) break;
      const e = ease(q);
      if (st.k === "line") {
        const [x1, y1] = X(st.a), [x2, y2] = X(st.b);
        ctx.strokeStyle = `rgba(${palette[st.c ?? INK]},${alpha.toFixed(3)})`;
        ctx.lineWidth = st.thick ? 3.2 : 1.4;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x1 + (x2 - x1) * e, y1 + (y2 - y1) * e); ctx.stroke();
      } else if (st.k === "arc") {
        const [ox, oy] = X(st.o);
        const a1 = st.a0 + (st.a1 - st.a0) * e;
        ctx.strokeStyle = `rgba(${palette[st.c ?? INK]},${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        if (st.r < 0) ctx.ellipse(ox, oy, 0.29 * S, 0.23 * S, 0, st.a0, a1);
        else ctx.arc(ox, oy, st.r * S, st.a0, a1);
        ctx.stroke();
        if (q < 1 && s && st.r > 0) pen = { o: [ox, oy], tip: [ox + Math.cos(a1) * st.r * S, oy + Math.sin(a1) * st.r * S] };
      } else if (st.k === "fill") {
        const pts = typeof st.pts === "function" ? st.pts(0) : st.pts;
        ctx.fillStyle = `rgba(${palette[st.c]},${(0.94 * alpha * e).toFixed(3)})`;
        ctx.beginPath();
        pts.forEach((pt, i) => { const [x, y] = X(pt); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
        ctx.closePath(); ctx.fill();
      } else if (st.k === "disc") {
        const [ox, oy] = X(st.o);
        ctx.fillStyle = `rgba(${palette[st.c]},${(alpha * e).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(ox, oy, st.r * S * e, 0, TAU); ctx.fill();
      }
    }
    return pen;
  }

  return {
    resize,
    draw,
    spots: () => spots,
    press(_s, x, y) { compass = { o: [x, y], r: 0, a: 0, swept: 0, last: NaN }; },
    drag(_s, x, y) {
      if (!compass) return;
      const dx = x - compass.o[0], dy = y - compass.o[1];
      const a = Math.atan2(dy, dx);
      if (Number.isFinite(compass.last)) {
        let d = a - compass.last;
        if (d > Math.PI) d -= TAU;
        if (d < -Math.PI) d += TAU;
        compass.swept = clamp(compass.swept + d, -TAU, TAU);
      }
      compass.last = a; compass.a = a; compass.r = Math.hypot(dx, dy);
    },
    release() {
      if (compass && compass.r > 18) own.push({ o: compass.o, r: compass.r, c: colours[own.length % 3], t0: lastT });
      compass = null;
    },
    tap() { compass = null; },
  };
}

/** The clock of the last frame, for a circle finished between frames. */
let lastT = 0;
/** The compass: its point on the centre, its pencil on the line, the hinge above both. */
function drawCompass(ctx: CanvasRenderingContext2D, o: Pt, tip: Pt, a: number) {
  const mx = (o[0] + tip[0]) / 2, my = (o[1] + tip[1]) / 2;
  const len = Math.hypot(tip[0] - o[0], tip[1] - o[1]);
  const hx = mx, hy = my - Math.max(30, len * 0.55);
  ctx.strokeStyle = `rgba(${palette[INK]},${(0.85 * a).toFixed(3)})`;
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(o[0], o[1]); ctx.lineTo(hx, hy); ctx.lineTo(tip[0], tip[1]); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx, hy - 12); ctx.stroke();
  ctx.fillStyle = `rgba(${palette[INK]},${(0.85 * a).toFixed(3)})`;
  ctx.beginPath(); ctx.arc(hx, hy, 3.2, 0, TAU); ctx.fill();
  ctx.fillStyle = `rgba(${palette[RED]},${a.toFixed(3)})`;
  ctx.beginPath(); ctx.arc(tip[0], tip[1], 2.6, 0, TAU); ctx.fill();
}
