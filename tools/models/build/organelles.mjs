// The parts plant and animal cells share, as solids: what they look like is the same wherever they are.
import { all, ball, clamp, DEG, lerp, noise, random, sd, solid, THREE } from "./kit.mjs";

/** Small balls sitting on a solid's surface, evenly spread. */
export function sprinkle(on, count, r, seed, where = () => true) {
  const g = on.getMesh();
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const at = (v, i) => v.fromArray(g.vertProperties, i * g.numProp);
  const sums = [];
  let sum = 0;
  for (let t = 0; t < g.triVerts.length; t += 3) {
    at(a, g.triVerts[t]); at(b, g.triVerts[t + 1]); at(c, g.triVerts[t + 2]);
    sums.push((sum += b.sub(a).cross(c.sub(a)).length()));
  }
  const pick = random(seed), out = [];
  for (let tries = 0; out.length < count && tries < count * 60; tries++) {
    const want = pick() * sum;
    let lo = 0, hi = sums.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sums[mid] < want) lo = mid + 1;
      else hi = mid;
    }
    at(a, g.triVerts[lo * 3]); at(b, g.triVerts[lo * 3 + 1]); at(c, g.triVerts[lo * 3 + 2]);
    let [u, v] = [pick(), pick()];
    if (u + v > 1) [u, v] = [1 - u, 1 - v];
    const p = a.clone().addScaledVector(b.clone().sub(a), u).addScaledVector(c.clone().sub(a), v).toArray();
    if (where(p) && out.every((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > r * 2.4)) out.push(p);
  }
  return all(out.map((p) => ball(r, 8).translate(p)));
}

const turned = (p, at, turn) => {
  const [x, y] = [p[0] - at[0], p[1] - at[1]], [c, s] = [Math.cos(turn * DEG), Math.sin(turn * DEG)];
  return [x * c + y * s, -x * s + y * c, p[2] - at[2]];
};

/** A mitochondrion lying along `turn` degrees: `half` long from its middle, `r` thick. Open: its front is off, the folds show. */
export function mitochondrion(at, turn, open, half, r) {
  const box = [at.map((x, i) => x - (i === 2 ? r + 0.2 : half + 0.3)), at.map((x, i) => x + (i === 2 ? r + 0.2 : half + 0.3))];
  const edge = r / 7;
  const body = (p, k) => {
    const q = turned(p, at, turn);
    q[1] += 0.09 * half * Math.cos((q[0] / half) * 1.7); // a slight bend
    return sd.capsule(q, [-half + r, 0, 0], [half - r, 0, 0], r * k);
  };
  if (!open) return { shell: solid((p) => body(p, 1) + 0.03 * noise(p[0] * 2.4, p[1] * 2.4, p[2] * 2.4), box, edge) };
  const cut = at[2] + r * 0.18; // the front is taken off a little in front of its middle
  const shell = solid((p) => Math.max(body(p, 1), -body(p, 0.84)), box, edge * 0.8, { tidy: 0.004 }).trimByPlane([0, 0, -1], -cut);
  const matrix = solid((p) => body(p, 0.85), box, edge).trimByPlane([0, 0, -1], -(cut - r * 0.42));
  // The folds of the inner membrane come from both sides in turn and don't quite reach across.
  const count = Math.max(5, Math.round((half * 2) / (r * 0.42)));
  const cristae = solid((p) => {
    const q = turned(p, at, turn);
    q[1] += 0.09 * half * Math.cos((q[0] / half) * 1.7);
    let d = 9;
    for (let i = 0; i < count; i++) {
      const x = lerp(-half + r * 0.55, half - r * 0.55, i / (count - 1)), side = i % 2 ? 1 : -1;
      const wave = x + 0.09 * r * Math.sin(q[1] * 5 / r + i);
      d = Math.min(d, sd.box([q[0] - wave, q[1], q[2]], [0, side * r * 0.42, -r * 0.3], [r * 0.085, r * 0.78, r * 1.1], r * 0.08));
    }
    return Math.max(d, body(p, 0.9));
  }, box, edge * 0.62, { tidy: 0.004 }).trimByPlane([0, 0, -1], -(cut - 0.02));
  return { shell, matrix, cristae };
}

/** A chloroplast lying along `turn` degrees. Open: its front is off and shows the stacks of thylakoids, joined by thin sheets. */
export function chloroplast(at, turn, open, half, r, deep = r * 0.85) {
  const box = [at.map((x, i) => x - (i === 2 ? deep + 0.2 : half + 0.3)), at.map((x, i) => x + (i === 2 ? deep + 0.2 : half + 0.3))];
  const edge = r / 7;
  const body = (p, k) => sd.ellipsoid(turned(p, at, turn), [0, 0, 0], [half - r * (1 - k), r * k, deep * k]);
  if (!open) return { shell: solid((p) => body(p, 1), box, edge * 1.2) };
  const cut = at[2] + deep * 0.12;
  const shell = solid((p) => Math.max(body(p, 1), -body(p, 0.86)), box, edge * 0.8, { tidy: 0.004 }).trimByPlane([0, 0, -1], -cut);
  const stroma = solid((p) => body(p, 0.87), box, edge).trimByPlane([0, 0, -1], -(cut - deep * 0.4));
  // Stacks of flat discs, seen from the side, as high as the room allows.
  const discs = [], sheets = [];
  const many = Math.max(4, Math.round((half * 1.5) / (r * 0.5)));
  const tops = [];
  for (let i = 0; i < many; i++) {
    const x = lerp(-half * 0.7, half * 0.7, i / (many - 1)), room = r * 0.72 * Math.sqrt(Math.max(0, 1 - (x / half) ** 2));
    const step = r * 0.155, n = Math.max(2, Math.floor((room * 2) / step) - (i % 2));
    tops.push([x, n]);
    for (let k = 0; k < n; k++) discs.push(ball(1, 16).scale([r * 0.2, r * 0.056, deep * 0.36]).translate([x, (k - (n - 1) / 2) * step, 0]));
  }
  for (let i = 1; i < many; i++) for (const k of [-0.24, 0.1, 0.36]) sheets.push(ball(1, 12).scale([(tops[i][0] - tops[i - 1][0]) * 0.62, r * 0.026, deep * 0.2]).translate([(tops[i][0] + tops[i - 1][0]) / 2, k * r * (i % 2 ? 1 : -1), 0]));
  const put = (list) => all(list).rotate([0, 0, turn]).translate([at[0], at[1], cut - deep * 0.32]);
  return { shell, stroma, grana: put(discs), lamellae: put(sheets) };
}

/** A round bag, whole or with its front off. */
export function capsuleCut(at, r, open) {
  const whole = ball(r, 48).translate(at);
  return { shell: open ? whole.subtract(ball(r * 0.86, 48).translate(at)).trimByPlane([0, 0, -1], -(at[2] + r * 0.12)).add(ball(r * 0.9, 48).translate(at).trimByPlane([0, 0, -1], -(at[2] - r * 0.05))) : whole };
}

/** The Golgi apparatus: a stack of curved, flat sacs with swollen rims, nested like bowls and cut at the front. */
export function golgi(at, { turn = 0, sacks = 5, size = 1 } = {}) {
  const box = [at.map((x) => x - 2.7 * size), at.map((x, i) => x + (i === 2 ? 0.75 : 2.7) * size)];
  const f = (p) => {
    const q = turned(p, at, turn).map((x) => x / size);
    let d = 9;
    for (let i = 0; i < sacks; i++) {
      // Each is part of a ball about a point off to one side, the inner ones smaller.
      const R = 2.1 + i * 0.44, c = [-2.35, 0, 0];
      const v = [q[0] - c[0], q[1] - c[1], q[2] - c[2]];
      const r = Math.hypot(...v), a = Math.acos(clamp(v[0] / (r || 1), -1, 1));
      const reach = (1.72 - Math.abs(i - 1.6) * 0.2) / R;
      const off = r - R, past = Math.max(0, (a - reach) * R);
      const swell = 0.105 + 0.1 * clamp((a / reach - 0.72) / 0.28) ** 2;
      d = Math.min(d, Math.hypot(off, past) - swell);
    }
    return d * size;
  };
  return solid((p) => Math.max(f(p), p[2] - at[2] - 0.62 * size), box, 0.1 * size, { tidy: 0.006 });
}
