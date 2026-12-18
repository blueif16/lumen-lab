// Conversation: lines people wrote, in their own languages and notations, flowing past in bands at different depths like
// a river (after "The Great Conversation", docs/design/explore.md). The pointer is a stone in the river: the words part
// around it. A drag pushes the current; a click on the water sends a ripple through it.
import type { Subject } from "@/lib/catalog";
import { copy } from "@/lib/copy";
import { palette, solid } from "./palette";
import { clamp, focusLevels, hush, paintGround, seeded, type Look, type Piece, type Scene, type Spot } from "./types";

const FORMULA: Subject[] = ["maths", "science"];

type Token = { text: string; line: number; w: number; at: number } | { gap: true; w: number; at: number };
type Row = { y: number; z: number; size: number; speed: number; boost: number; off: number; tokens: Token[]; width: number; measured: string };

export function conversation(): Look {
  const lines = copy.art.conversation;
  const pieces: Piece[] = lines.map((l, i) => ({ id: `line-${i}`, subject: l.subject, title: l.title, note: l.note, topic: l.topic }));
  let rows: Row[] = [];
  let bg: HTMLCanvasElement | null = null;
  const ripples: { x: number; y: number; t0: number }[] = [];
  const levels = focusLevels();
  let spots: Spot[] = [];
  const stone = { x: NaN, y: NaN, r: 0 };

  function resize(s: Scene) {
    bg = paintGround(s.w, s.h, [[0, solid("paperLight")], [0.55, solid("paper")], [1, solid("paperDeep")]], 9, 11, [0.5, 0.5]);
    const rand = seeded(1952);
    const n = Math.max(8, Math.round(s.h / (s.phone ? 64 : 76)));
    rows = Array.from({ length: n }, (_, i) => {
      // Mostly far rows, a few near ones: depth gives the river its distance.
      const z = clamp(Math.pow(rand(), 2.1) * 1.05, 0.1, 1);
      const size = (s.phone ? 12 : 15) + z * (s.phone ? 22 : 34);
      const order = [...lines.keys()].sort(() => rand() - 0.5);
      const tokens: Token[] = [];
      for (const li of order) {
        for (const word of lines[li].text.split(" ")) tokens.push({ text: word, line: li, w: 0, at: 0 });
        tokens.push({ gap: true, w: 0, at: 0 });
      }
      return { y: ((i + 0.5) / n) * s.h + (rand() - 0.5) * 18, z, size, speed: 9 + z * 26, boost: 0, off: rand() * 4000, tokens, width: 1, measured: "" };
    });
    rows.sort((a, b) => a.z - b.z);
  }

  /** Words are measured once per font, and again once the fonts have arrived. */
  function measure(ctx: CanvasRenderingContext2D, r: Row, serif: string) {
    const key = `${r.size}|${serif}|${document.fonts?.status}`;
    if (r.measured === key) return;
    ctx.font = `400 ${r.size}px ${serif}`;
    const space = ctx.measureText(" ").width;
    let x = 0;
    for (const t of r.tokens) {
      t.at = x;
      t.w = "gap" in t ? r.size * 2.2 : widthOf(ctx, t.text, r.size, serif) + space;
      x += t.w;
    }
    r.width = x;
    r.measured = key;
  }

  function draw(ctx: CanvasRenderingContext2D, s: Scene, t: number, dt: number) {
    levels.update(s.focus, dt);
    if (bg) ctx.drawImage(bg, 0, 0, s.w, s.h);
    spots = [];
    const has = Number.isFinite(s.px);
    // The stone follows the pointer, a little behind it, and grows in when it arrives.
    stone.r += ((has ? 1 : 0) - stone.r) * Math.min(1, dt * 3);
    if (has) {
      stone.x = Number.isFinite(stone.x) ? stone.x + (s.px - stone.x) * Math.min(1, dt * 7) : s.px;
      stone.y = Number.isFinite(stone.y) ? stone.y + (s.py - stone.y) * Math.min(1, dt * 7) : s.py;
    }
    const hovLine = s.hovered ? Number(s.hovered.slice(5)) : -1;
    while (ripples.length && t - ripples[0].t0 > 3) ripples.shift();

    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    for (const r of rows) {
      measure(ctx, r, s.serif);
      r.boost *= Math.exp(-dt * 0.9);
      r.off += (r.speed + r.boost) * dt;
      const R = 120 + r.z * 70;
      const amp = 5 + r.z * 9;
      const shift = ((r.off % r.width) + r.width) % r.width;
      ctx.font = `400 ${r.size}px ${s.serif}`;
      // Every token from just off the left edge to just off the right one.
      for (let k = 0; k < 3; k++) {
        const base = -shift + k * r.width;
        if (base > s.w + 50) break;
        for (const tk of r.tokens) {
          const x0 = base + tk.at;
          if (x0 > s.w + 40 || x0 + tk.w < -40) continue;
          const cx = x0 + tk.w / 2;
          // The river's own swell, then the stone, then any ripple passing through.
          const phase = cx * 0.0032 + t * 0.33 + r.y * 0.01;
          let y = r.y + Math.sin(phase) * amp;
          const slope = Math.cos(phase) * amp * 0.0032;
          let lift = 0;
          if (stone.r > 0.01 && Number.isFinite(stone.x)) {
            const dx = cx - stone.x, dy = y - stone.y;
            const fall = Math.exp(-(dx * dx) / (2 * R * R)) * Math.exp(-(dy * dy) / (2 * (R * 0.75) ** 2));
            lift = Math.sign(dy || 1) * fall * (46 + r.z * 40) * stone.r;
          }
          for (const rp of ripples) {
            const d = Math.hypot(cx - rp.x, y - rp.y), front = (t - rp.t0) * 380;
            const near = 1 - Math.abs(d - front) / 70;
            if (near > 0) lift += Math.sin(near * Math.PI) * 16 * (1 - (t - rp.t0) / 3) * Math.sign(y - rp.y || 1);
          }
          y += lift;
          // The box and its heading are an island: the stream goes under it and comes out the other side.
          const ex = (cx - s.calm.x) / (s.calm.rx * 1.12), ey = (y - s.calm.y) / (s.calm.ry * 1.22);
          const under = clamp((ex * ex + ey * ey - 0.62) / 0.55, 0, 1);
          if (under <= 0) continue;
          if ("gap" in tk) {
            ctx.fillStyle = `rgba(${palette.red},${((0.22 + r.z * 0.45) * under).toFixed(3)})`;
            diamond(ctx, cx, y, r.size * 0.13);
            continue;
          }
          const line = lines[tk.line];
          const lit = tk.line === hovLine;
          const L = levels.of(line.subject);
          const formula = FORMULA.includes(line.subject) && /[=²→∇]/.test(line.text);
          const a = clamp((0.1 + r.z * 0.62) * L * (lit ? 2.4 : 1), 0, 1) * under;
          ctx.fillStyle = `rgba(${palette[lit ? "red" : formula ? "blue" : "ink"]},${a.toFixed(3)})`;
          ctx.save();
          ctx.translate(x0, y);
          ctx.rotate(Math.atan(slope) * 0.8);
          drawWord(ctx, tk.text, r.size, s.serif);
          ctx.restore();
          spots.push({ piece: pieces[tk.line], x: cx, y, r: Math.max(r.size * 0.75, Math.min(tk.w / 2, r.size * 2.2)) });
        }
      }
    }
    hush(ctx, s, palette.paper, 0.5);
  }

  return {
    resize,
    draw,
    spots: () => spots,
    drag(_s, _x, y, dx) {
      for (const r of rows) {
        const near = Math.exp(-((r.y - y) ** 2) / (2 * 140 * 140));
        r.boost = clamp(r.boost - dx * 9 * near, -260, 420);
      }
    },
    tap(_s, x, y, t) { ripples.push({ x, y, t0: t }); if (ripples.length > 5) ripples.shift(); },
  };
}

function diamond(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y);
  ctx.closePath();
  ctx.fill();
}

/** A word in parts: between ^ marks raised and smaller (e^iπ^), between _ marks lowered and smaller (H_2_O). */
const parts = (text: string) => text.split(/(\^[^^]*\^|_[^_]*_)/).filter(Boolean).map((p) => (p[0] === "^" ? { p: p.slice(1, -1), dy: -0.36 } : p[0] === "_" && p.length > 2 ? { p: p.slice(1, -1), dy: 0.22 } : { p, dy: 0 }));

function drawWord(ctx: CanvasRenderingContext2D, text: string, size: number, serif: string) {
  if (!/[\^_]/.test(text)) { ctx.fillText(text, 0, 0); return; }
  const font = ctx.font;
  let x = 0;
  for (const { p, dy } of parts(text)) {
    ctx.font = dy ? `400 ${size * 0.62}px ${serif}` : font;
    ctx.fillText(p, x, dy * size);
    x += ctx.measureText(p).width;
  }
  ctx.font = font;
}

function widthOf(ctx: CanvasRenderingContext2D, text: string, size: number, serif: string) {
  if (!/[\^_]/.test(text)) return ctx.measureText(text).width;
  const font = ctx.font;
  let w = 0;
  for (const { p, dy } of parts(text)) {
    ctx.font = dy ? `400 ${size * 0.62}px ${serif}` : font;
    w += ctx.measureText(p).width;
  }
  ctx.font = font;
  return w;
}
