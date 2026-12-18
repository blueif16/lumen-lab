// Firmament: after Giotto's ceiling in Padua and Cellarius's star atlas (docs/design/explore.md).
// A tilted orrery turns around the search box: planets on their orbits at Kepler's speeds, a ring of the world's letters,
// a ring of years, Euclid's figures lying in the plane. Behind it, the sky: stars that breathe and constellations that are
// networks with signals running along them. Drag turns it; a click on the sky lights a new star.
import type { Subject } from "@/lib/catalog";
import { copy } from "@/lib/copy";
import { palette, solid, type Colour } from "./palette";
import { clamp, focusLevels, seeded, star, type Look, type Piece, type Scene, type Spot } from "./types";

// In Construction's colourway (app/globals.css): ink for lines and words, blue for what's lit; the planets in Byrne's three.
const LINE: Colour = "ink", LIT: Colour = "blue", WORD: Colour = "ink";
const TAU = Math.PI * 2;

/** A constellation: where it sits (a share of the screen), how big (a share of the shorter side), its stars and lines. */
type Net = { piece: Piece; nodes: [number, number][]; edges: [number, number, number?][]; at: [number, number]; size: number };

export function firmament(): Look {
  const f = copy.art.firmament;
  const mk = (id: string, subject: Subject, p: { title: string; note: string; topic: string }): Piece => ({ id, subject, title: p.title, note: p.note, topic: p.topic });

  // Orbits, as a share of U (half the larger side of the screen). Planets keep Kepler's third law: speed falls as r^-1.5.
  const R = { inner: 0.42, mars: 0.6, letters: 0.8, years: 1.02, jupiter: 1.25 };
  const planets = [
    { piece: mk("planet-kepler", "science", f.planets[0]), r: R.inner, a0: 0.9, size: 6, color: "blue" as Colour },
    { piece: mk("planet-mars", "science", f.planets[1]), r: R.mars, a0: 3.7, size: 8, color: "red" as Colour },
    { piece: mk("planet-jupiter", "science", f.planets[2]), r: R.jupiter, a0: 1.9, size: 15, color: "yellow" as Colour },
  ];
  const letters = f.letters.map((l, i) => ({ piece: mk(`letter-${i}`, "languages", l), glyph: l.glyph, a0: (i / f.letters.length) * TAU }));
  const years = f.years.map((y, i) => ({ piece: mk(`year-${i}`, "history", y), label: y.label, a0: (i / f.years.length) * TAU + 0.4 }));
  const figures = [
    { piece: mk("fig-euclid", "maths", f.figures[0]), r: 0.6, a0: 2.2, size: 0.085, kind: "vesica" as const },
    { piece: mk("fig-pentagram", "maths", f.figures[1]), r: 0.92, a0: 5.0, size: 0.075, kind: "pentagram" as const },
  ];
  // Constellations stay in the sky, behind the orrery. Positions are shares of the screen.
  const nets: Net[] = [
    { piece: mk("net-neural", "computing", f.networks[0]), at: [0.11, 0.25], size: 0.2,
      nodes: [[0, 0.15], [0, 0.5], [0, 0.85], [0.5, 0], [0.5, 0.33], [0.5, 0.66], [0.5, 1], [1, 0.3], [1, 0.7]],
      edges: [[0, 3], [0, 4], [0, 5], [1, 4], [1, 5], [1, 6], [2, 5], [2, 6], [2, 3], [3, 7], [4, 7], [4, 8], [5, 8], [6, 8], [5, 7]] },
    { piece: mk("net-konigsberg", "maths", f.networks[1]), at: [0.89, 0.24], size: 0.15,
      nodes: [[0.5, 0], [0, 0.5], [0.5, 1], [1, 0.5]],
      edges: [[0, 1, 0.25], [0, 1, -0.25], [2, 1, 0.25], [2, 1, -0.25], [0, 3], [1, 3], [2, 3]] },
    { piece: mk("net-tree", "computing", f.networks[2]), at: [0.9, 0.68], size: 0.14,
      nodes: [[0.5, 0], [0.22, 0.45], [0.78, 0.45], [0.08, 1], [0.36, 1], [0.64, 1], [0.92, 1]],
      edges: [[0, 1], [0, 2], [1, 3], [1, 4], [2, 5], [2, 6]] },
  ];

  let bg: HTMLCanvasElement | null = null;
  let sky: { x: number; y: number; r: number; ph: number; sp: number; d: number }[] = [];
  let U = 700, k = 0.36, roll = 0, cx = 0, cy = 0, spin = 0, spinV = 0;
  let parX = 0, parY = 0;
  const born: { x: number; y: number; t0: number }[] = [];
  const levels = focusLevels();
  let spots: Spot[] = [];

  function resize(s: Scene) {
    const rand = seeded(1305);
    U = s.phone ? s.h * 0.44 : Math.max(s.w, s.h * 1.45) / 2;
    const n = Math.round((s.w * s.h) / (s.phone ? 7000 : 8500));
    sky = Array.from({ length: n }, () => ({ x: rand(), y: rand(), r: 0.5 + Math.pow(rand(), 3) * 4.2, ph: rand() * TAU, sp: 0.4 + rand() * 1.1, d: 0.3 + rand() * 0.7 }));
    // The ground, drawn once: paper that lightens towards the middle, and a fine grain like pigment on plaster.
    bg = document.createElement("canvas");
    bg.width = Math.max(1, Math.ceil(s.w));
    bg.height = Math.max(1, Math.ceil(s.h));
    const g = bg.getContext("2d")!;
    const grad = g.createRadialGradient(s.w / 2, s.h * 0.45, 0, s.w / 2, s.h * 0.45, Math.max(s.w, s.h) * 0.75);
    grad.addColorStop(0, solid("paperLight"));
    grad.addColorStop(0.5, solid("paper"));
    grad.addColorStop(1, solid("paperDeep"));
    g.fillStyle = grad;
    g.fillRect(0, 0, s.w, s.h);
    const img = g.getImageData(0, 0, bg.width, bg.height);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = (rand() - 0.5) * 9;
      img.data[i] += v; img.data[i + 1] += v; img.data[i + 2] += v;
    }
    g.putImageData(img, 0, 0);
  }

  /** A point on the orrery's plane (radius in U, angle) on screen, and how near the viewer it is (0 back, 1 front). */
  const at = (r: number, a: number): [number, number, number] => {
    const x0 = r * U * Math.cos(a), y0 = r * U * Math.sin(a) * k;
    return [cx + x0 * Math.cos(roll) - y0 * Math.sin(roll), cy + x0 * Math.sin(roll) + y0 * Math.cos(roll), (Math.sin(a) + 1) / 2];
  };
  /** A point given in the plane's own x, y (in U). */
  const atXY = (x: number, y: number): [number, number] => {
    const x0 = x * U, y0 = y * U * k;
    return [cx + x0 * Math.cos(roll) - y0 * Math.sin(roll), cy + x0 * Math.sin(roll) + y0 * Math.cos(roll)];
  };
  const turn = (r: number, t: number) => t * 0.05 * Math.pow(R.inner / r, 1.5) + spin;

  function draw(ctx: CanvasRenderingContext2D, s: Scene, t: number, dt: number) {
    levels.update(s.focus, dt);
    spin += spinV * dt;
    spinV *= Math.exp(-dt * 1.1);
    const has = Number.isFinite(s.px);
    const goalRoll = has ? (s.px / s.w - 0.5) * 0.14 : 0;
    const goalK = (s.phone ? 0.5 : 0.36) + (has ? (s.py / s.h - 0.5) * 0.08 : 0);
    roll += (goalRoll - roll) * Math.min(1, dt * 1.6);
    k += (goalK - k) * Math.min(1, dt * 1.6);
    parX += ((has ? (s.w / 2 - s.px) : 0) * 0.02 - parX) * Math.min(1, dt * 2);
    parY += ((has ? (s.h / 2 - s.py) : 0) * 0.02 - parY) * Math.min(1, dt * 2);
    cx = s.calm.x;
    cy = s.calm.y + s.calm.ry * 0.25;
    spots = [];
    const hov = s.hovered;

    if (bg) ctx.drawImage(bg, 0, 0, s.w, s.h);

    // The sky: stars that breathe, each at its own pace, nearer ones moving more with the pointer.
    for (const st of sky) {
      const x = st.x * s.w + parX * st.d, y = st.y * s.h + parY * st.d;
      const a = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * st.sp + st.ph));
      ctx.fillStyle = `rgba(${palette[st.r > 2.6 ? "yellow" : "ink"]},${(a * (st.r > 2.6 ? 0.95 : 0.3)).toFixed(3)})`;
      if (st.r > 2.2) { star(ctx, x, y, st.r * (0.85 + 0.15 * a)); ctx.fill(); }
      else { ctx.beginPath(); ctx.arc(x, y, st.r * 0.6, 0, TAU); ctx.fill(); }
    }

    // Constellations that are networks, with a signal running along each edge in turn.
    for (const net of nets) {
      if (s.phone && net.piece.id === "net-tree") continue;
      const L = levels.of(net.piece.subject);
      const size = net.size * Math.min(s.w, s.h) * (s.phone ? 1.3 : 1);
      const ax = net.at[0] * s.w + parX * 1.4, ay = net.at[1] * s.h + parY * 1.4;
      const pts = net.nodes.map(([nx, ny]) => [ax + (nx - 0.5) * size, ay + (ny - 0.5) * size * 0.8] as const);
      const lit = hov === net.piece.id;
      ctx.lineWidth = lit ? 1.4 : 1;
      net.edges.forEach(([a, b, bend = 0], i) => {
        const [x1, y1] = pts[a], [x2, y2] = pts[b];
        const mx = (x1 + x2) / 2 - (y2 - y1) * bend, my = (y1 + y2) / 2 + (x2 - x1) * bend;
        ctx.strokeStyle = `rgba(${palette[LINE]},${(0.32 * L * (lit ? 2 : 1)).toFixed(3)})`;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(mx, my, x2, y2); ctx.stroke();
        const p = (t * 0.45 + i * 0.37) % 1.6;
        if (p < 1) {
          const q = 1 - p;
          const sx = q * q * x1 + 2 * q * p * mx + p * p * x2, sy = q * q * y1 + 2 * q * p * my + p * p * y2;
          ctx.fillStyle = `rgba(${palette[LIT]},${(0.9 * Math.sin(p * Math.PI) * L).toFixed(3)})`;
          ctx.beginPath(); ctx.arc(sx, sy, 1.8, 0, TAU); ctx.fill();
        }
      });
      for (const [x, y] of pts) {
        ctx.fillStyle = `rgba(${palette[LIT]},${Math.min(1, 0.85 * L).toFixed(3)})`;
        star(ctx, x, y, lit ? 5.5 : 4); ctx.fill();
      }
      const c = pts.reduce((m, [x, y]) => [m[0] + x / pts.length, m[1] + y / pts.length], [0, 0]);
      spots.push({ piece: net.piece, x: c[0], y: c[1], r: size * 0.55 });
    }

    // The orbits.
    const ring = (r: number, alpha: number, dash: number[] = []) => {
      ctx.setLineDash(dash);
      ctx.strokeStyle = `rgba(${palette[LINE]},${alpha.toFixed(3)})`;
      ctx.beginPath(); ctx.ellipse(cx, cy, r * U, r * U * k, roll, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
    };
    ctx.lineWidth = 1;
    ring(R.inner, 0.28 * levels.of("science"));
    ring(R.mars, 0.3 * levels.of("science"));
    ring(R.letters, 0.4 * levels.of("languages"));
    ring(R.letters + 0.025, 0.16 * levels.of("languages"));
    ring(R.years, 0.3 * levels.of("history"));
    ring(R.jupiter, 0.26 * levels.of("science"), [2, 7]);

    // The ring of years: a tick every two degrees, a longer one every ten.
    const yRot = -t * 0.008 + spin * 0.8;
    const Ly = levels.of("history");
    ctx.strokeStyle = `rgba(${palette[LINE]},${(0.42 * Ly).toFixed(3)})`;
    ctx.beginPath();
    for (let i = 0; i < 180; i++) {
      const a = (i / 180) * TAU + yRot;
      const long = i % 5 === 0 ? 0.03 : 0.012;
      const [x1, y1] = at(R.years, a), [x2, y2] = at(R.years + long, a);
      ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    }
    ctx.stroke();

    // Everything that sits on the plane, back to front.
    type Thing = { depth: number; draw: () => void };
    const things: Thing[] = [];

    for (const y of years) {
      const [x, yy, d] = at(R.years + 0.06, y.a0 + yRot);
      things.push({ depth: d, draw: () => {
        const lit = hov === y.piece.id;
        const size = (s.phone ? 12 : 14) * (0.8 + d * 0.45) * (lit ? 1.15 : 1);
        ctx.font = `500 ${size.toFixed(1)}px ${s.serif}`;
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillStyle = `rgba(${palette[lit ? LIT : LINE]},${clamp((0.35 + d * 0.65) * Ly * (lit ? 1.4 : 1), 0, 1).toFixed(3)})`;
        ctx.fillText(y.label, x, yy);
        const [tx, ty] = at(R.years, y.a0 + yRot);
        ctx.beginPath(); ctx.arc(tx, ty, 2.2, 0, TAU); ctx.fill();
        spots.push({ piece: y.piece, x, y: yy, r: 26 });
      } });
    }

    const lRot = t * 0.012 + spin;
    const Ll = levels.of("languages");
    for (const l of letters) {
      const [x, y, d] = at(R.letters, l.a0 + lRot);
      things.push({ depth: d, draw: () => {
        const lit = hov === l.piece.id;
        const size = (s.phone ? 22 : 30) * (0.7 + d * 0.6) * (lit ? 1.2 : 1);
        ctx.font = `500 ${size.toFixed(1)}px ${s.serif}`;
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        const a = clamp((0.4 + d * 0.6) * Ll * (lit ? 1.4 : 1), 0, 1);
        // A disc of paper under each letter, so the ring seems to pass behind it.
        ctx.fillStyle = `rgba(${palette.paper},${(0.85 * a).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(x, y, size * 0.62, 0, TAU); ctx.fill();
        ctx.fillStyle = `rgba(${palette[lit ? LIT : WORD]},${a.toFixed(3)})`;
        ctx.fillText(l.glyph, x, y + size * 0.04);
        spots.push({ piece: l.piece, x, y, r: size * 0.7 });
      } });
    }

    for (const p of planets) {
      const a = p.a0 + turn(p.r, t);
      const [x, y, d] = at(p.r, a);
      things.push({ depth: d, draw: () => {
        const lit = hov === p.piece.id;
        const L = levels.of("science");
        const r = p.size * (0.75 + d * 0.5) * (s.phone ? 0.8 : 1) * (lit ? 1.25 : 1);
        const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 3.2);
        glow.addColorStop(0, `rgba(${palette[p.color]},${(0.35 * L).toFixed(3)})`);
        glow.addColorStop(1, `rgba(${palette[p.color]},0)`);
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(x, y, r * 3.2, 0, TAU); ctx.fill();
        ctx.fillStyle = `rgba(${palette[p.color]},${clamp(0.95 * L, 0, 1).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
        // The lit side faces the middle, where the sun would be.
        ctx.fillStyle = `rgba(${palette.ink},0.22)`;
        const away = Math.atan2(y - cy, x - cx);
        ctx.beginPath(); ctx.arc(x, y, r, away - Math.PI / 2, away + Math.PI / 2); ctx.fill();
        if (p.piece.id === "planet-jupiter") {
          // Galileo's four moons, in a line, each at its own pace.
          [1.9, 2.7, 3.6, 5.1].forEach((m, i) => {
            const ox = Math.cos(t * (1.6 / (i + 1)) + i * 2) * r * m;
            ctx.fillStyle = `rgba(${palette[WORD]},${(0.8 * L).toFixed(3)})`;
            ctx.beginPath(); ctx.arc(x + ox * Math.cos(roll), y + ox * Math.sin(roll), 1.6, 0, TAU); ctx.fill();
          });
        }
        if (lit) { ctx.strokeStyle = `rgba(${palette[LIT]},0.9)`; ctx.beginPath(); ctx.arc(x, y, r + 7, 0, TAU); ctx.stroke(); }
        spots.push({ piece: p.piece, x, y, r: r + 12 });
      } });
    }

    for (const fig of figures) {
      const a = fig.a0 + turn(fig.r, t) * 0.4;
      const fx = fig.r * Math.cos(a), fy = fig.r * Math.sin(a);
      const d = (Math.sin(a) + 1) / 2;
      things.push({ depth: d, draw: () => {
        const lit = hov === fig.piece.id;
        const L = levels.of("maths");
        const z = fig.size;
        // Each figure draws itself, holds, and draws again: the construction is the point.
        const cyc = (t * 0.11 + fig.a0) % 1;
        const prog = clamp(cyc / 0.55, 0, 1);
        ctx.strokeStyle = `rgba(${palette[lit ? LIT : LINE]},${clamp((0.35 + d * 0.5) * L * (lit ? 1.6 : 1), 0, 1).toFixed(3)})`;
        ctx.lineWidth = lit ? 1.6 : 1.15;
        const path = (pts: [number, number][], upto: number) => {
          ctx.beginPath();
          const n = Math.max(2, Math.floor(pts.length * upto));
          pts.slice(0, n).forEach(([px, py], i) => { const [sx, sy] = atXY(fx + px * z, fy + py * z); if (i) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy); });
          ctx.stroke();
        };
        const circle = (ox: number, oy: number, r: number, from = 0): [number, number][] => Array.from({ length: 65 }, (_, i) => [ox + Math.cos(from + (i / 64) * TAU) * r, oy + Math.sin(from + (i / 64) * TAU) * r]);
        if (fig.kind === "vesica") {
          path([[-0.5, 0], [0.5, 0]], 1);
          path(circle(-0.5, 0, 1), clamp(prog * 2, 0, 1));
          path(circle(0.5, 0, 1, Math.PI), clamp(prog * 2 - 0.5, 0, 1));
          if (prog > 0.8) path([[-0.5, 0], [0, -Math.sqrt(3) / 2], [0.5, 0]], clamp((prog - 0.8) * 5, 0, 1));
        } else {
          path(circle(0, 0, 1), clamp(prog * 1.6, 0, 1));
          const p5 = [0, 2, 4, 1, 3, 0].map((i) => [Math.cos(-Math.PI / 2 + (i * TAU) / 5), Math.sin(-Math.PI / 2 + (i * TAU) / 5)] as [number, number]);
          if (prog > 0.4) path(p5, clamp((prog - 0.4) / 0.6, 0, 1));
        }
        const [sx, sy] = atXY(fx, fy);
        spots.push({ piece: fig.piece, x: sx, y: sy, r: z * U * 0.9 });
      } });
    }

    things.sort((a, b) => a.depth - b.depth);
    for (const th of things) th.draw();

    // A comet now and then: the one moment that crosses the whole sky.
    const period = 23, ct = (t + 9) % period;
    if (ct < 3.4) {
      const p = ct / 3.4;
      const hx = -0.08 * s.w + p * 1.2 * s.w, hy = s.h * (0.1 + p * 0.22 + Math.sin(p * Math.PI) * 0.03);
      const tail = ctx.createLinearGradient(hx, hy, hx - 220, hy - 52);
      tail.addColorStop(0, `rgba(${palette[LIT]},${(0.85 * Math.sin(p * Math.PI)).toFixed(3)})`);
      tail.addColorStop(1, `rgba(${palette[LIT]},0)`);
      ctx.strokeStyle = tail; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx - 220, hy - 52); ctx.stroke();
      ctx.fillStyle = `rgba(${palette[LIT]},${Math.sin(p * Math.PI).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(hx, hy, 2.2, 0, TAU); ctx.fill();
    }

    // Stars the visitor lit, joined to the one before, so a constellation of their own grows.
    for (let i = 0; i < born.length; i++) {
      const b = born[i], age = t - b.t0;
      if (i > 0) {
        const p = born[i - 1];
        const reach = clamp(age / 0.8, 0, 1);
        ctx.strokeStyle = `rgba(${palette[LINE]},0.35)`; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + (b.x - p.x) * reach, p.y + (b.y - p.y) * reach); ctx.stroke();
      }
      if (age < 1.6) {
        for (const lag of [0, 0.25]) {
          const q = clamp((age - lag) / 1.3, 0, 1);
          if (q <= 0 || q >= 1) continue;
          ctx.strokeStyle = `rgba(${palette[LIT]},${(0.7 * (1 - q)).toFixed(3)})`;
          ctx.beginPath(); ctx.arc(b.x, b.y, 6 + q * 70, 0, TAU); ctx.stroke();
        }
      }
      const tw = 0.75 + 0.25 * Math.sin(t * 1.3 + i);
      ctx.fillStyle = `rgba(${palette[LIT]},${tw.toFixed(3)})`;
      star(ctx, b.x, b.y, 6 * clamp(age * 3, 0, 1) * tw); ctx.fill();
    }

    // Quiet behind the heading and the box, and a little light, as if the box were the sun of the orrery.
    const { x: qx, y: qy, rx, ry } = s.calm;
    ctx.save();
    ctx.translate(qx, qy); ctx.scale(1, ry / rx);
    const hush = ctx.createRadialGradient(0, 0, 0, 0, 0, rx * 1.25);
    hush.addColorStop(0, `rgba(${palette.paper},0.82)`);
    hush.addColorStop(0.55, `rgba(${palette.paper},0.55)`);
    hush.addColorStop(1, `rgba(${palette.paper},0)`);
    ctx.fillStyle = hush;
    ctx.beginPath(); ctx.arc(0, 0, rx * 1.25, 0, TAU); ctx.fill();
    const breathe = 1 + Math.sin(t * 0.5) * 0.04;
    const sun = ctx.createRadialGradient(0, rx * 0.12, 0, 0, rx * 0.12, rx * 0.95 * breathe);
    sun.addColorStop(0, `rgba(${palette.yellow},0.22)`);
    sun.addColorStop(1, `rgba(${palette.yellow},0)`);
    ctx.fillStyle = sun;
    ctx.beginPath(); ctx.arc(0, rx * 0.12, rx * 0.95 * breathe, 0, TAU); ctx.fill();
    ctx.restore();
  }

  return {
    resize,
    draw,
    spots: () => spots,
    drag(_s, _x, _y, dx) { spin += dx * 0.0022; spinV = 0; },
    release(_s, _x, _y, vx) { spinV = clamp(vx * 0.0022, -1.2, 1.2); },
    tap(_s, x, y, t) { born.push({ x, y, t0: t }); if (born.length > 18) born.shift(); },
  };
}
