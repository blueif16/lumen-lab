// A block cut out of a leaf, in micrometres: 300 wide, about 200 thick, with the light from above. The front is cut flat at
// z = 0, so the row of cells there is open. Real leaves pack in more chloroplasts than are drawn here.
import { all, ball, behind, clamp, DEG, lerp, Model, noise, plate, random, rod, sd, solid, tube } from "./kit.mjs";

const m = new Model("leaf");
const L = {
  cuticle: m.look("#f0df8a", { rough: 0.25 }), skin: m.look("#d5e6a4", { rough: 0.6 }), skinIn: m.look("#f1f6da", { rough: 0.8 }),
  palisade: m.look("#7dc157", { rough: 0.55 }), spongy: m.look("#9bcf74", { rough: 0.55 }), sap: m.look("#e4f2c4", { rough: 0.8 }), chloro: m.look("#23803a", { rough: 0.5 }),
  guard: m.look("#4fa04a", { rough: 0.5 }), sheath: m.look("#c9dba0", { rough: 0.6 }), xylem: m.look("#4a94d6", { rough: 0.5 }), phloem: m.look("#e8973a", { rough: 0.55 }),
};
const W = 150, DEEP = -104; // half the width, and how far back the block goes
const T = { skin: [14, -14], palisade: [106, 172], top: 190, low: 0 };
const inBlock = (s) => s.trimByPlane([1, 0, 0], -W).trimByPlane([-1, 0, 0], -W).trimByPlane([0, 0, 1], DEEP);
const cutOpen = (s) => behind(inBlock(s));
const VEIN = [-88, 78], RING = 33;
const STOMA = 62; // where the pore at the cut is

/** Cells of the skin: flat tiles whose edges lock into each other. */
function skin(y0, y1, seed, gaps = []) {
  const r = random(seed), tiles = [], insides = [];
  const [cols, rows] = [7, 4];
  const grid = Array.from({ length: rows + 1 }, (_, j) => Array.from({ length: cols + 1 }, (_, i) => [lerp(-W - 24, W + 24, i / cols) + (r() - 0.5) * 16 + (j % 2) * 12, lerp(DEEP - 14, 22, j / rows) + (r() - 0.5) * 9]));
  const edge = (a, b, flip) => Array.from({ length: 8 }, (_, k) => {
    const t = k / 8, w = 2.2 * Math.sin(t * Math.PI * 3) * (flip ? -1 : 1), [dx, dz] = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(dx, dz);
    return [lerp(a[0], b[0], t) - (dz / l) * w, lerp(a[1], b[1], t) + (dx / l) * w];
  });
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const [a, b, c, d] = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]];
    const line = [...edge(a, b), ...edge(b, c), ...edge(c, d, true), ...edge(d, a, true)];
    const mid = line.reduce((s, p) => [s[0] + p[0] / line.length, s[1] + p[1] / line.length], [0, 0]);
    const shrink = (k) => line.map(([x, z]) => {
      const l = Math.hypot(x - mid[0], z - mid[1]);
      return [mid[0] + ((x - mid[0]) * (l - k)) / l, -(mid[1] + ((z - mid[1]) * (l - k)) / l)];
    });
    const slab = (k, h0, h1) => plate(shrink(k), h1 - h0).rotate([-90, 0, 0]).translate([0, (h0 + h1) / 2, 0]);
    const outer = all([slab(0.9, y0 + 2, y1 - 2), slab(3, y0, y1)]);
    tiles.push(outer.subtract(slab(3.4, y0 + 2.6, y1 - 2.6)));
    insides.push(slab(3.3, y0 + 2.5, y1 - 2.5));
  }
  const clear = gaps.length ? all(gaps) : null;
  const take = (list) => (clear ? all(list).subtract(clear) : all(list));
  return { walls: take(tiles), insides: take(insides) };
}

/* Skin and wax. The lower one leaves room for the guard cells. */
const PORES = [[STOMA, 0, 0], [-32, -62, 25], [112, -70, -20]];
const roomFor = ([x, z, turn]) => ball(1, 40).scale([22, 30, 31]).rotate([0, turn, 0]).translate([x, 0, z]);
const upper = skin(T.palisade[1] + 1.5, T.top, 5), lower = skin(T.low, 16, 9, PORES.map(roomFor));
m.part("upper_epidermis", cutOpen(upper.walls), L.skin, { sharp: 40, shade: 0.35, reach: 16 });
m.part("upper_epidermis", behind(inBlock(upper.insides), -1.2), L.skinIn, { shade: 0 });
m.part("lower_epidermis", cutOpen(lower.walls), L.skin, { sharp: 40, shade: 0.35, reach: 16 });
m.part("lower_epidermis", behind(inBlock(lower.insides), -1.2), L.skinIn, { shade: 0 });
const film = (y0, y1) => plate([[-W, y0], [W, y0], [W, y1], [-W, y1]], -DEEP).translate([0, 0, DEEP / 2]);
m.part("cuticle", film(T.top + 0.2, T.top + 5), L.cuticle, { shade: 0 });

/** Green discs lying against the inside of a wall. `spots` are [place, outward direction]. */
const discs = (spots, s = 1) => all(spots.map(([p, n]) => {
  const [a, b] = [Math.atan2(n[1], n[0]) / DEG, Math.asin(clamp(n[2], -1, 1)) / DEG];
  return ball(1, 10).scale([2.1 * s, 4.1 * s, 3.4 * s]).rotate([0, -b, a]).translate(p);
}));
/* Palisade: columns side by side, packed like a honeycomb. Those at the cut are open. */
const [P0, P1] = T.palisade, R = 12.4, STEP = 26;
const column = (x, z, r, k = 0) => solid((p) => sd.capsule(p, [x, P0 + r, z], [x, P1 - r, z], r - k), [[x - r - 1, P0 - 1, z - r - 1], [x + r + 1, P1 + 1, z + r + 1]], 4, { tidy: 0.25 });
const whole = [], open = [], sap = [], green = [], greenBelow = [];
const pr = random(31);
for (let row = 0; row < 5; row++) for (let i = -7; i <= 7; i++) {
  const x = i * STEP + (row % 2 ? STEP / 2 : 0), z = -row * STEP * 0.866;
  if (Math.abs(x) > W + R) continue;
  if (row) whole.push(column(x, z, R));
  else {
    open.push(column(x, z, R).subtract(column(x, z, R, 1.5)));
    sap.push(column(x, z, R, 1.45));
    for (const s of [-1, 1]) for (let k = 0; k < 6; k++) green.push([[x + s * 8.4, P0 + 12 + k * 8.4 + pr() * 3, -1.4 - pr()], [s, 0, 0]]);
    green.push([[x - 2 + pr() * 4, P0 + 4.6, -2], [0, -1, 0]], [[x - 2 + pr() * 4, P1 - 4.6, -2], [0, 1, 0]]);
  }
}
m.part("palisade_mesophyll", inBlock(all(whole)), L.palisade, { sharp: 50, shade: 0.55, reach: 14 });
m.part("palisade_mesophyll", cutOpen(all(open)), L.palisade, { sharp: 40, shade: 0.2, reach: 14 });
m.part("palisade_mesophyll", behind(inBlock(all(sap)), -3), L.sap, { shade: 0 });

/* The vein, running to the back: a ring of cells, water pipes on top, sugar pipes below. */
m.node("vein", { at: [VEIN[0], VEIN[1], 0] });
const along = (x, y, r, wall, z0 = DEEP) => {
  const o = rod([x, y, z0], [x, y, 0], r, r, 22);
  return wall ? o.subtract(rod([x, y, z0 - 1], [x, y, 1], r - wall, r - wall, 22)) : o;
};
const ring = Array.from({ length: 13 }, (_, i) => [VEIN[0] + (RING - 6) * Math.cos((i / 13) * 6.283), VEIN[1] + (RING - 6) * Math.sin((i / 13) * 6.283)]);
m.part("bundle_sheath", inBlock(all(ring.map(([x, y]) => along(x, y, 6.4, 1.1)))), L.sheath, { parent: "vein", sharp: 40, shade: 0.35, reach: 10 });
const PIPES = [[-9, 5, 6.2], [4, 6.5, 7], [-3, 15, 4.6], [13.5, 9.5, 4.4], [-14.5, 13, 3.6], [7.5, 16.5, 3.6], [-1, -3.4, 3.2]];
const SIEVES = [[-10, -10, 4.4], [-1.5, -11.5, 4.6], [8, -8.5, 4.6], [3.4, -17.2, 3.2], [-6.4, -17.4, 3], [14.6, -4, 2.8], [-15.4, -4.5, 2.6]];
m.part("xylem", all(PIPES.map(([x, y, r]) => along(VEIN[0] + x, VEIN[1] + y, r, 1.3))), L.xylem, { parent: "vein", sharp: 40, shade: 0.5, reach: 10 });
m.part("phloem", all(SIEVES.map(([x, y, r]) => along(VEIN[0] + x, VEIN[1] + y, r, 0.9))), L.phloem, { parent: "vein", sharp: 40, shade: 0.45, reach: 8 });

/* Spongy cells: round and uneven, touching here and there, with air between them. */
const sr = random(17), blobs = [];
const airAbove = (x, y, z, r) => PORES.every(([px, pz]) => Math.hypot(x - px, (y - 14) * 0.8, z - pz) > r + 18);
for (let tries = 0; tries < 9000 && blobs.length < 74; tries++) {
  const r = lerp(10.5, 15.5, sr());
  const atCut = blobs.length < 13;
  const [x, y, z] = [lerp(-W + 4, W - 4, sr()), lerp(18 + r, P0 - r + 5, sr()), atCut ? -sr() * 4 : lerp(DEEP + 6, -14, sr())];
  if (Math.hypot(x - VEIN[0], y - VEIN[1]) < RING + r + 1 || !airAbove(x, y, z, r)) continue;
  if (blobs.every((b) => Math.hypot(x - b[0], y - b[1], z - b[2]) > (r + b[3]) * 0.93)) blobs.push([x, y, z, r]);
}
const blob = ([x, y, z, r], k = 0) => solid((p) => sd.ball(p, [x, y, z], r - k) + 1.5 * noise(p[0] * 0.09, p[1] * 0.09 + r, p[2] * 0.09), [[x - r - 3, y - r - 3, z - r - 3], [x + r + 3, y + r + 3, z + r + 3]], 3.6, { tidy: 0.2 });
const isCut = (b) => b[2] + b[3] > 2;
const cutBlobs = blobs.filter(isCut), backBlobs = blobs.filter((b) => !isCut(b));
for (const [x, y, z, r] of cutBlobs) for (let k = 0; k < 7; k++) {
  const a = (k / 7) * 6.283 + r, q = Math.sqrt(Math.max(1, r * r - z * z)) - 4;
  greenBelow.push([[x + q * Math.cos(a), y + q * Math.sin(a), -1.6 - (k % 2)], [Math.cos(a), Math.sin(a), 0]]);
}
m.part("spongy_mesophyll", inBlock(all(backBlobs.map((b) => blob(b)))), L.spongy, { sharp: 50, shade: 0.55, reach: 26 });
m.part("spongy_mesophyll", cutOpen(all(cutBlobs.map((b) => blob(b).subtract(blob(b, 1.5))))), L.spongy, { sharp: 40, shade: 0.2, reach: 14 });
m.part("spongy_mesophyll", behind(inBlock(all(cutBlobs.map((b) => blob(b, 1.45)))), -3), L.sap, { shade: 0 });
// The green of the cells that aren't cut shows on them as bumps.
for (const [x, y, z, r] of backBlobs.filter((b) => b[2] > -46)) for (let k = 0; k < 6; k++) {
  const a = k * 2.4 + x, u = 0.15 + 0.7 * ((k + 0.5) / 6), s = Math.sqrt(1 - u * u), n = [s * Math.cos(a), s * Math.sin(a), u];
  greenBelow.push([[x + n[0] * (r - 0.4), y + n[1] * (r - 0.4), z + n[2] * (r - 0.4)], n]);
}
const inside = ([p]) => Math.abs(p[0]) < W - 3;
m.part("palisade_chloroplasts", inBlock(discs(green.filter(inside))), L.chloro, { parent: "palisade_mesophyll", shade: 0 });
m.part("spongy_chloroplasts", inBlock(discs(greenBelow.filter(inside))), L.chloro, { parent: "spongy_mesophyll", shade: 0 });

/* The pores: two bent cells round each, thicker towards the gap. */
const guards = ([x, z, turn], k = 0, sides = [-1, 1]) => all(sides.map((s) => tube([[0, 8, -25], [s * 7, 8, -20], [s * 11.6, 8, -9], [s * 12.6, 8, 0], [s * 11.6, 8, 9], [s * 7, 8, 20], [0, 8, 25]], (t) => 7.2 - 0.9 * Math.cos(t * 6.283) - k, { n: 18, steps: 34 }))).rotate([0, turn, 0]).translate([x, 0, z]);
m.node("stoma", { at: [STOMA, 8, 0] });
m.node("guard_cells", { parent: "stoma", at: [STOMA, 8, 0] });
for (const [side, s] of [["left", -1], ["right", 1]]) {
  const name = `guard_cell_${side}`;
  m.part(name, cutOpen(guards(PORES[0], 0, [s]).subtract(guards(PORES[0], 1.6, [s]))), L.guard, { parent: "guard_cells", sharp: 40, shade: 0.3, reach: 14 });
  m.part(name, behind(guards(PORES[0], 1.55, [s]), -2.5), L.sap, { shade: 0 });
  m.part(name, discs([[14.6, 11.4], [14.8, 4.6], [9.2, 9.2]].map(([dx, y]) => [[STOMA + s * dx, y, -1.8], [s, 0, 0]]), 0.62), L.chloro, { shade: 0 });
}
m.part("more_stomata", inBlock(all(PORES.slice(1).map((p) => guards(p)))), L.guard, { parent: "lower_epidermis", sharp: 40, shade: 0.35, reach: 14 });

const f = [0, 0.05, 1];
m.point("cuticle", "Cuticle", [-20, T.top + 5, -30], "A thin layer of wax. It lets the light through and keeps the water in.", { node: "cuticle", apart: [0, 95, 0], from: [0.2, 0.5, 1] });
m.point("upper_epidermis", "Upper epidermis", [100, 182, 0], "The leaf's skin: one layer of clear cells that light passes through.", { node: "upper_epidermis", apart: [0, 60, 0], from: [0.2, 0.3, 1] });
m.point("palisade_mesophyll", "Palisade mesophyll", [26, 140, 0], "Columns packed close to the light and full of chloroplasts. Most of the sugar is made here.", { node: "palisade_mesophyll", apart: [0, 26, 0], from: f });
m.point("chloroplasts", "Chloroplasts", [STEP * 3 + 8.4, 135, 0], "They catch the light and use it to make sugar from carbon dioxide and water.", { node: "palisade_chloroplasts", from: f });
m.point("spongy_mesophyll", "Spongy mesophyll", [cutBlobs[1][0], cutBlobs[1][1], 0], "Loose, round cells. The gaps between them let gases move around inside the leaf.", { node: "spongy_mesophyll", from: f });
m.point("air_space", "Air space", [STOMA, 34, -4], "The room above the pore, where gases go in and out of the cells.", { from: f });
m.point("lower_epidermis", "Lower epidermis", [118, 8, 0], "The skin on the underside, with most of the pores.", { node: "lower_epidermis", apart: [0, -48, 0], from: [0.2, -0.3, 1] });
m.point("stoma", "Stoma", [STOMA, 7, 0], "A pore. Carbon dioxide comes in through it, oxygen and water vapour go out.", { node: "stoma", apart: [0, -48, 0], from: [0, -0.3, 1] });
m.point("guard_cells", "Guard cells", [STOMA + 13, 13, 0], "Two cells that open the pore by swelling up and close it when the leaf is short of water.", { node: "guard_cells", from: [0, -0.3, 1] });
m.point("vein", "Vein", [VEIN[0], VEIN[1] + RING, 0], "A bundle of pipes that joins the leaf to the stem and the roots.", { node: "vein", apart: [0, 0, 110], from: f });
m.point("xylem", "Xylem", [VEIN[0] + 4, VEIN[1] + 6.5, 0], "Pipes that bring water and minerals up from the roots.", { node: "xylem", from: f });
m.point("phloem", "Phloem", [VEIN[0] - 1.5, VEIN[1] - 11.5, 0], "Pipes that take the sugar from the leaf to the rest of the plant.", { node: "phloem", from: f });
m.point("bundle_sheath", "Bundle sheath", [ring[0][0], ring[0][1], 0], "A tightly packed layer of cells that wraps the vein and protects it.", { node: "bundle_sheath", from: f });
const near = STEP * 2, X = VEIN[0], Y = VEIN[1];
m.path("light", "Sunlight", [[near + 40, 262, 10], [near + 14, 198, 6], [near + 3, 152, 3]], "Goes through the clear skin to the chloroplasts.", { carries: "Light", color: "#e8a800", through: ["cuticle", "upper_epidermis", "palisade_mesophyll"] });
m.path("carbon_dioxide", "Carbon dioxide comes in", [[STOMA - 6, -52, 6], [STOMA - 1, -14, 5], [STOMA, 8, 4], [STOMA - 2, 34, 5], [STOMA - 12, 62, 6], [STOMA - 8, 92, 6], [near + 4, 118, 4]], "From the air, through the pore and the gaps between the cells, into a cell.", { carries: "Carbon dioxide", color: "#5a6478", through: ["stoma", "air_space", "spongy_mesophyll", "palisade_mesophyll"] });
m.path("oxygen", "Oxygen goes out", [[near - 6, 124, 5], [STOMA - 2, 94, 8], [STOMA + 4, 64, 8], [STOMA + 4, 34, 7], [STOMA + 2, 8, 6], [STOMA + 6, -16, 7], [STOMA + 16, -52, 8]], "It's left over when water is split, and leaves the way the carbon dioxide came.", { carries: "Oxygen", color: "#d64533", through: ["palisade_mesophyll", "air_space", "stoma"] });
m.path("water", "Water arrives", [[X + 4, Y + 6.5, -100], [X + 4, Y + 6.5, 3], [X + 26, Y + 22, 7], [X + 52, Y + 34, 7], [X + 62, Y + 48, 4]], "Up from the roots through the xylem and on to the green cells.", { carries: "Water", color: "#2f7fd6", through: ["xylem", "bundle_sheath", "palisade_mesophyll"] });
m.path("vapour", "Water vapour goes out", [[STOMA + 22, 44, 7], [STOMA + 10, 30, 8], [STOMA + 1, 8, 7], [STOMA - 2, -18, 8], [STOMA - 14, -50, 10]], "Water dries off the cells into the air space and out of the pore. That pulls more water up from the roots.", { carries: "Water vapour", color: "#6fb3e8", through: ["air_space", "stoma"] });
m.path("sugar", "Sugar leaves", [[-STEP * 2, 118, 4], [X + 38, Y + 14, 7], [X + 20, Y - 6, 6], [X - 1.5, Y - 11.5, 3], [X - 1.5, Y - 11.5, -100]], "Made in the green cells, it goes out through the phloem to where it's needed.", { carries: "Sugar", color: "#e8973a", through: ["palisade_mesophyll", "bundle_sheath", "phloem"] });
await m.save({ folder: process.env.LAB_OUT });
