// A composite volcano cut in half, in kilometres: a cone 2.6 high on old rock, with the chamber about 5 below it. In a real one
// the chamber lies deeper and the pipe is thinner than drawn here, so the file's title says it isn't to scale.
import { all, behind, clamp, fbm, lerp, Manifold, Model, noise, random, sd, smoothstep, solid, tube } from "./kit.mjs";

const m = new Model("volcano");
const L = {
  land: m.look("#ffffff", { rough: 0.9 }), rock: m.look("#ffffff", { rough: 0.85 }), ash: m.look("#cbbca6", { rough: 0.9 }), lava: m.look("#6b5d5b", { rough: 0.8 }),
  magma: m.look("#f2622b", { rough: 0.5, glow: "#a32a06" }), hot: m.look("#ff8a2a", { rough: 0.45, glow: "#c23c00" }), cloud: m.look("#a9adb6", { rough: 1 }), bomb: m.look("#4a3f40", { rough: 0.8 }),
};
const HALF = 6.4, FLOOR = -6.2, TOP = 2.6;
const CRATER = 0.42, SIDE = [2.75, 0.72]; // the second vent: where it comes out
/** How high the ground is, `age` 0 (before the volcano) to 1 (now). */
const height = (x, z, age = 1) => {
  const r = Math.hypot(x, z), turn = Math.atan2(z, x);
  const gully = 0.055 * Math.sin(turn * 11 + 3 * noise(x, z)) * smoothstep(0.5, 1.8, r) * smoothstep(4.6, 2.4, r);
  const cone = TOP * age * Math.exp(-((r / 1.55) ** 1.15)) * 1.42;
  const bowl = age > 0.1 ? 0.55 * age * Math.exp(-((r / CRATER) ** 4)) : 0;
  const side = age > 0.75 ? 0.42 * ((age - 0.75) / 0.25) * Math.exp(-((Math.hypot(x - SIDE[0], z) / 0.42) ** 1.5)) - 0.16 * ((age - 0.75) / 0.25) * Math.exp(-((Math.hypot(x - SIDE[0], z) / 0.13) ** 4)) : 0;
  return Math.min(cone, TOP * age * 0.93 + 0.05 * noise(x * 4, z * 4)) - bowl + side + (gully + 0.07 * fbm(x * 0.9, z * 0.9 + 3) * smoothstep(4, 2.4, r)) * age + 0.05 * fbm(x * 0.6 + 9, z * 0.6);
};
const ROOM = (y0, y1) => [[-HALF - 0.3, y0, -HALF - 0.3], [HALF + 0.3, y1, 0.3]];
const block = (p) => Math.max(Math.abs(p[0]) - HALF, -p[2] - HALF);
const under = (age, y0, edge = 0.13) => solid((p) => Math.max((p[1] - height(p[0], p[2], age)) * 0.62, block(p), y0 - p[1]), ROOM(y0 - 0.2, TOP + 0.5), edge, { tidy: 0.006 });

/* The pipe, the chamber and the cracks beside them. */
const sway = (y) => 0.1 * Math.sin(y * 1.1) + 0.06 * Math.sin(y * 2.7);
const pipe = (p, k = 0) => {
  const y = clamp(p[1], -4.6, 2.05), w = lerp(0.26, 0.13, clamp((y + 4.6) / 4.6)) + 0.12 * smoothstep(1.6, 2.1, y);
  return Math.hypot(p[0] - sway(y), p[1] - y, p[2]) - w - k + 0.03 * noise(p[0] * 3, p[1] * 2, p[2] * 3);
};
const branch = (p, k = 0) => Math.min(sd.capsule(p, [sway(-1.6), -1.6, 0], [1.75, 0.0, 0], 0.13 + k, 0.1 + k), sd.capsule(p, [1.75, 0.0, 0], [SIDE[0], SIDE[1] + 0.12, 0], 0.1 + k, 0.09 + k));
const sill = (p, k = 0) => sd.ellipsoid(p, [-1.75, -2.55, 0], [1.75 + k, 0.13 + k, 1.3 + k]);
const chamber = (p, k = 0) => sd.ellipsoid(p, [0.1, -5.0, 0], [2.3 + k, 0.85 + k, 2.0 + k]) + 0.2 * noise(p[0] * 0.9, p[1] * 1.2, p[2] * 0.9);
const melt = (p, k = 0) => sd.melt(sd.melt(Math.min(pipe(p, k), branch(p, k)), sill(p, k), 0.12), chamber(p, k), 0.35);
const inner = solid((p) => Math.max(melt(p), block(p)), ROOM(-6.4, TOP + 0.4), 0.105, { tidy: 0.005 });

/* The cone: layer on layer, each the ground of its time. */
const AGES = [0.02, 0.17, 0.24, 0.42, 0.5, 0.68, 0.76, 0.93, 1];
const grounds = AGES.map((a) => under(a, -0.55));
// Far out a layer gets too thin to draw, so it ends where it's still 40 m thick.
const reach = (i) => 1.55 * Math.log((TOP * 1.42 * (AGES[i + 1] - AGES[i])) / 0.04) ** (1 / 1.15);
const layers = grounds.slice(1).map((g, i) => g.subtract(grounds[i]).intersect(Manifold.cylinder(12, reach(i), reach(i), 120, true).rotate([90, 0, 0])));
const soil = { low: "#7fae5e", mid: "#a89a7c", high: "#8b7f7a", top: "#6d6266" };
const mix = (a, b, k) => "#" + [1, 3, 5].map((i) => Math.round(lerp(parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16), clamp(k))).toString(16).padStart(2, "0")).join("");
const inTheCut = (p) => p[2] > -0.004;
const land = (p) => {
  const h = p[1] + 0.25 * noise(p[0] * 1.6, p[2] * 1.6);
  return h < 0.75 ? mix(soil.low, soil.mid, (h - 0.25) / 0.5) : h < 1.7 ? mix(soil.mid, soil.high, (h - 0.75) / 0.8) : mix(soil.high, soil.top, (h - 1.7) / 0.6);
};
const paint = (inside) => (p, n) => (inTheCut(p) || n[1] < 0.02 ? inside : land(p));
const ashes = all(layers.filter((_, i) => i % 2 === 0)), flows = all(layers.filter((_, i) => i % 2 === 1));
const FLOW = [[0.36, 0.0], [0.72, -0.28], [1.15, -0.42], [1.65, -0.85], [2.05, -1.55], [2.5, -2.1], [3.1, -2.45]];
const ribbon = tube(FLOW.map(([x, z]) => [x, height(x, z) + 0.015, z]), (k) => lerp(0.12, 0.24, k ** 0.7), { n: 14, steps: 60 }).warp((p) => { p[1] = height(p[0], p[2]) + (p[1] - height(p[0], p[2])) * 0.36; });
m.node("cone", { at: [0, 0, 0] });
m.part("ash_layers", behind(ashes.subtract(inner)), L.land, { parent: "cone", sharp: 50, shade: 0.35, reach: 2, tint: paint("#dccbb0") });
m.part("lava_layers", behind(flows.subtract(inner)), L.land, { parent: "cone", sharp: 50, shade: 0.35, reach: 2, tint: paint("#7d6a68") });

/* What it stands on: old rock in bands, bent a little. */
const BANDS = [["#c9a27c", -0.5], ["#b58a68", -1.55], ["#a99a92", -2.75], ["#8f8a92", -4.0], ["#77747f", FLOOR]];
const bed = (x, z, y) => y + 0.16 * Math.sin(x * 0.55 + y) + 0.08 * noise(x * 0.5, z * 0.5, y);
const base = (y) => solid((p) => Math.max((p[1] - (y === 0 ? height(p[0], p[2], 0.02) : bed(p[0], p[2], y))) * 0.8, FLOOR - 0.2 - p[1]), ROOM(FLOOR - 0.3, 0.6), 0.24, { tidy: 0.01 });
const square = (s) => s.trimByPlane([1, 0, 0], -HALF).trimByPlane([-1, 0, 0], -HALF).trimByPlane([0, 0, 1], -HALF).trimByPlane([0, 1, 0], FLOOR);
const steps = [0, ...BANDS.slice(0, -1).map(([, y]) => y)].map(base);
steps.forEach((s, i) => m.part("bedrock", behind(square((i + 1 < steps.length ? s.subtract(steps[i + 1]) : s).subtract(inner))), L.rock, { sharp: 50, shade: 0.25, reach: 2, tint: (p, n) => (i === 0 && n[1] > 0.3 && !inTheCut(p) ? land(p) : BANDS[i][0]) }));

const halves = behind(inner, -0.03);
const low = halves.trimByPlane([0, -1, 0], 4.12), high = halves.trimByPlane([0, 1, 0], -4.12);
const sideBox = solid((p) => Math.max(branch(p, 0.06), 0.24 - (p[0] - sway(p[1]))), ROOM(-2.4, 1.8), 0.1), sillBox = solid((p) => Math.max(sill(p, 0.1), p[0] - sway(p[1]) + 0.22), ROOM(-3.2, -2), 0.1);
m.part("magma_chamber", low, L.magma, { shade: 0 });
m.part("main_pipe", high.subtract(sideBox).subtract(sillBox), L.hot, { shade: 0 });
m.part("side_pipe", high.intersect(sideBox), L.hot, { shade: 0 });
m.part("sill", high.intersect(sillBox), L.magma, { shade: 0 });
m.part("lava_flow", behind(ribbon), L.hot, { sharp: 50, shade: 0 });

/* The cloud of ash and the rocks it throws. */
const puffs = random(12), balls = [];
for (let i = 0; i < 44; i++) {
  const k = i / 43, a = puffs() * 6.283, spread = 0.12 + 1.15 * k ** 1.7;
  balls.push([0.05 + 0.9 * k ** 2 + Math.cos(a) * spread * puffs() ** 0.5, 2.55 + 3.1 * k ** 0.85 + (puffs() - 0.5) * 0.25, Math.sin(a) * spread * 0.8 * puffs() ** 0.5 - 0.02, 0.17 + 0.5 * k ** 0.8 * (0.7 + 0.5 * puffs())]);
}
m.part("ash_cloud", solid((p) => balls.reduce((d, [x, y, z, r]) => sd.melt(d, Math.hypot(p[0] - x, p[1] - y, p[2] - z) - r, 0.16), 9) + 0.07 * fbm(p[0] * 2.6, p[1] * 2.6, p[2] * 2.6), [[-2.2, 2, -2.2], [3.2, 6.8, 2.2]], 0.13, { tidy: 0.008 }), L.cloud, { shade: 0.55, reach: 0.9 });
m.part("bombs", all(Array.from({ length: 11 }, (_, i) => {
  const a = lerp(0.35, 2.8, i / 10) + (puffs() - 0.5) * 0.2, d = 0.75 + puffs() * 0.55, at = [Math.cos(a) * d * 1.15, 2.25 + Math.sin(a) * d * 0.62, -0.1 - puffs() * 0.6], r = 0.035 + puffs() * 0.035;
  return solid((p) => sd.ball(p, at, r) + 0.2 * r * noise(p[0] * 22, p[1] * 22, p[2] * 22), [at.map((x) => x - r * 1.6), at.map((x) => x + r * 1.6)], r / 2.6);
})), L.bomb, { shade: 0 });

const f = [0, 0.12, 1];
m.point("magma_chamber", "Magma chamber", [0.1, -5.0, 0], "A pool of molten rock and hot gas under the volcano. When the pressure in it gets too high, it erupts.", { node: "magma_chamber", apart: [0, -2.6, 0], from: f });
m.point("conduit", "Conduit", [sway(-1), -0.9, 0], "The pipe the magma climbs through to the top.", { node: "main_pipe", apart: [0, 0, 4], from: f });
m.point("crater", "Crater", [-0.3, 2.42, -0.2], "The bowl at the top, around the opening of the conduit.", { from: [0.1, 0.8, 1] });
m.point("vent", "Main vent", [sway(2.05), 2.12, 0], "The opening where lava, ash and gas come out.", { from: [0.1, 0.5, 1] });
m.point("side_vent", "Side vent", [SIDE[0], height(SIDE[0], 0) + 0.02, 0], "Magma that found another way out. It can build a small cone of its own.", { node: "side_pipe", from: f });
m.point("sill", "Sill", [-2.4, -2.55, 0], "Magma that pushed in between two layers of rock and hardens there.", { node: "sill", apart: [-3, 0, 2.5], from: f });
m.point("lava_flow", "Lava flow", [2.05, height(2.05, -1.55) + 0.08, -1.55], "Magma is called lava once it's out. It runs downhill until it's cold enough to be rock.", { node: "lava_flow", apart: [0.5, 1.5, 0.5], from: [0.5, 0.6, 1] });
m.point("ash_layers", "Layers of ash", [-1.3, 0.72, 0], "Ash and cinders from eruptions that threw them into the air.", { node: "ash_layers", apart: [0, 2.6, 0], from: f });
m.point("lava_layers", "Layers of lava", [-0.62, 1.3, 0], "Old lava flows, now hard rock. They hold the loose ash together, so the cone can get steep.", { node: "lava_layers", apart: [0, 5, 0], from: f });
m.point("bedrock", "Bedrock", [-4.4, -3.4, 0], "Older rock that was here before the volcano.", { node: "bedrock", from: f });
m.point("ash_cloud", "Ash cloud", [0.7, 5.2, 1.0], "Hot gas full of tiny bits of rock and glass. The wind can carry it for thousands of kilometres.", { node: "ash_cloud", apart: [0, 3.4, 0], from: f });
m.point("bombs", "Volcanic bombs", [0.95, 2.62, -0.2], "Lumps of lava thrown out while still soft. They harden in the air.", { node: "bombs", from: f });
const up = Array.from({ length: 9 }, (_, i) => lerp(-4.6, 2.1, i / 8)).map((y) => [sway(y), y, 0.06]);
m.path("magma_rise", "Magma rises", [[-1.2, -5.1, 0.06], [-0.3, -4.95, 0.06], ...up], "It's lighter than the rock around it and full of gas, so it pushes up through the conduit.", { carries: "Magma", color: "#d6400c", through: ["magma_chamber", "conduit", "vent"] });
m.path("ash_rise", "Ash and gas go up", [[sway(1.6), 1.6, 0.1], [sway(2.1), 2.2, 0.15], [0.05, 2.9, 0.5], [0.2, 3.8, 0.9], [0.6, 4.8, 1.3], [1.4, 5.7, 1.5], [2.6, 6.2, 1.4]], "Gas bubbles tear the magma into ash and shoot it high into the air.", { carries: "Ash and gas", color: "#6b7280", through: ["vent", "ash_cloud"] });
m.path("lava_run", "Lava runs down", [[sway(2), 2.1, 0.03], ...FLOW.map(([x, z]) => [x, height(x, z) + 0.13, z])], "Over the edge of the crater and down the side.", { carries: "Lava", color: "#ff7a1a", through: ["vent", "lava_flow"] });
m.path("side_rise", "Out at the side", [[sway(-1.6), -1.6, 0.05], [1.75, 0, 0.06], [SIDE[0], SIDE[1] + 0.2, 0.06], [SIDE[0] + 0.1, height(SIDE[0], 0) + 0.7, 0.1]], "Some of the magma takes the way to the side vent.", { carries: "Magma", color: "#d6400c", through: ["conduit", "side_vent"] });
await m.save({ folder: process.env.LAB_OUT });
