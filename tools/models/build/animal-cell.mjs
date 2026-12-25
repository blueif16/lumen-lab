// An animal cell cut open, in micrometres where it can be: the cell is 20 across. What is inside is drawn larger than life and
// far less crowded, or nothing could be seen; the title says so. The front is cut flat at z = 0 and the parts stand out of it.
import { all, ball, behind, clamp, DEG, fbm, lerp, Model, noise, random, rod, sd, solid, THREE, tube } from "./kit.mjs";
import { capsuleCut, golgi, mitochondrion, sprinkle } from "./organelles.mjs";

const m = new Model("animal-cell");
const L = {
  membrane: m.look("#f0a77b", { rough: 0.55 }),
  inside: m.look("#fbe3cf", { rough: 0.8 }),
  nucleus: m.look("#7d62c9", { rough: 0.55 }),
  sap: m.look("#c3b3ec", { rough: 0.7 }),
  nucleolus: m.look("#4d2f9c", { rough: 0.6 }),
  chromatin: m.look("#6a4fbd", { rough: 0.6 }),
  rough: m.look("#4e86d8", { rough: 0.5 }),
  smooth: m.look("#38a3a5", { rough: 0.5 }),
  ribosome: m.look("#2b3a67", { rough: 0.55 }),
  golgi: m.look("#e8ad2e", { rough: 0.5 }),
  shell: m.look("#dd5e48", { rough: 0.5 }),
  matrix: m.look("#f6b295", { rough: 0.65 }),
  lysosome: m.look("#58a866", { rough: 0.5 }),
  enzyme: m.look("#2f6f45", { rough: 0.6 }),
  vesicle: m.look("#f3c969", { rough: 0.45 }),
  tubule: m.look("#8fa3bf", { rough: 0.5 }),
  centriole: m.look("#c2528f", { rough: 0.5 }),
};
// The cell's outline: a ball a little out of round, a bit flatter from back to front.
const wall = (p, r) => {
  const q = [p[0], p[1] * 1.12, p[2] * 1.18];
  const d = Math.hypot(...q) || 1e-6;
  const n = q.map((x) => x / d);
  return d - (r + 0.5 * noise(n[0] * 1.6 + 5, n[1] * 1.6, n[2] * 1.6) + 0.16 * noise(n[0] * 5, n[1] * 5 + 9, n[2] * 5));
};
const BOX = [[-11.6, -10.8, -10.4], [11.6, 10.8, 0.6]];
const membrane = behind(solid((p) => Math.max(wall(p, 10), -wall(p, 9.55)), BOX, 0.36));
const cytoplasm = behind(solid((p) => wall(p, 9.56), BOX, 0.5), -0.55);
m.part("cell_membrane", membrane, L.membrane, { sharp: 45, shade: 0.4, reach: 6 });

/* The nucleus, with a quarter taken out of its front to look in. */
const NUC = [-2.6, 1.2, -0.25], NR = 3.5;
const wedge = behind(solid((p) => Math.max(NUC[0] + 0.25 - p[0], NUC[1] - 0.25 - p[1], NUC[2] + 0.1 - p[2]), [[NUC[0], NUC[1] - 0.6, NUC[2] - 0.4], [NUC[0] + 5, NUC[1] + 5, NUC[2] + 5]], 0.6, { tidy: 0.01 }), 6);
const pores = all(Array.from({ length: 90 }, (_, i) => {
  const u = 1 - (2 * (i + 0.5)) / 90, a = i * Math.PI * (3 - Math.sqrt(5)), s = Math.sqrt(1 - u * u);
  const n = [s * Math.cos(a), s * Math.sin(a), u];
  return n[2] > -0.5 ? rod(n.map((x) => x * (NR - 0.6)), n.map((x) => x * (NR + 0.3)), 0.15, 0.15, 12) : null;
}));
const outerShell = ball(NR, 64).subtract(ball(NR - 0.13, 64)).add(ball(NR - 0.24, 64).subtract(ball(NR - 0.36, 64)));
m.node("nucleus", { at: NUC });
m.part("nuclear_envelope", outerShell.subtract(pores).translate(NUC).subtract(wedge), L.nucleus, { parent: "nucleus", at: NUC, sharp: 45, shade: 0.4, reach: 2 });
m.part("nucleoplasm", ball(NR - 0.37, 64).translate(NUC).subtract(wedge.translate([-0.02, -0.02, -0.02])), L.sap, { parent: "nucleus", at: NUC, sharp: 45, shade: 0 });
const NCL = [NUC[0] + 0.5, NUC[1] + 0.35, NUC[2] + 0.35];
m.part("nucleolus", solid((p) => sd.ball(p, NCL, 1.02) + 0.09 * fbm(p[0] * 2.6, p[1] * 2.6, p[2] * 2.6), [NCL.map((x) => x - 1.4), NCL.map((x) => x + 1.4)], 0.13), L.nucleolus, { parent: "nucleus", at: NCL, shade: 0.3 });
const thread = random(11);
const strand = (from, n) => {
  const pts = [from];
  let way = new THREE.Vector3(thread() - 0.5, thread() - 0.5, 0.2).normalize();
  for (let i = 0; i < n; i++) {
    way.add(new THREE.Vector3(thread() - 0.5, thread() - 0.5, (thread() - 0.5) * 0.5).multiplyScalar(1.6)).normalize();
    const last = pts.at(-1);
    const next = new THREE.Vector3(...last).addScaledVector(way, 0.34);
    const c = next.clone().sub(new THREE.Vector3(...NUC));
    if (c.length() > NR - 0.6) c.setLength(NR - 0.6);
    c.x = Math.max(c.x, 0.32); c.y = Math.max(c.y, -0.15); c.z = clamp(c.z, 0.16, 1.4);
    pts.push(c.add(new THREE.Vector3(...NUC)).toArray());
  }
  return tube(pts, 0.075, { n: 8, steps: n * 4 });
};
m.part("chromatin", all([strand([NUC[0] + 1.6, NUC[1] + 1.4, NUC[2] + 0.3], 26), strand([NUC[0] + 0.6, NUC[1] + 2.2, NUC[2] + 0.3], 24), strand([NUC[0] + 2.3, NUC[1] + 0.5, NUC[2] + 0.4], 24)]), L.chromatin, { parent: "nucleus", at: NUC, shade: 0.3, reach: 0.8 });

/* Rough ER: sheets that wrap round the nucleus, joined at their ends, with ribosomes on them. */
const SHEETS = [4.25, 4.95, 5.65, 6.3];
const span = (i) => [148 - i * 3, 262 - i * 7]; // degrees round the nucleus, from +x
const sheet = (p) => {
  const q = [p[0] - NUC[0], p[1] - NUC[1], p[2] - NUC[2]];
  const r = Math.hypot(q[0], q[1], q[2] * 0.55), a = (Math.atan2(q[1], q[0]) / DEG + 360) % 360;
  let d = 9;
  SHEETS.forEach((s, i) => {
    const [a0, a1] = span(i);
    const off = r - s - 0.13 * Math.sin(a * 0.09 + i * 1.7) - 0.09 * noise(q[0], q[1], q[2] + i * 7);
    const past = Math.max(a0 - a, a - a1) * DEG * s;
    d = Math.min(d, past <= 0 ? Math.abs(off) - 0.17 : Math.hypot(off, past) - 0.17);
  });
  // Neighbouring sheets run into each other at their ends.
  for (let i = 0; i < SHEETS.length - 1; i++) {
    const deg = i % 2 ? span(i)[0] : span(i)[1];
    const c = (SHEETS[i] + SHEETS[i + 1]) / 2;
    const past = (i % 2 ? deg - a : a - deg) * DEG * c;
    if (past > -0.3 && past < 1.2) d = sd.melt(d, Math.abs(Math.hypot(r - c, Math.max(0, past)) - 0.35) - 0.16, 0.12);
  }
  return Math.max(d, wall(p, 9.3), p[2] - 0.05, -p[2] - 4.4);
};
const erBox = [[-10.4, -7, -4.8], [3, 6, 0.4]];
const er = solid(sheet, erBox, 0.17, { tidy: 0.016 });
m.part("rough_er", er, L.rough, { sharp: 50, shade: 0.55, reach: 1.6 });
m.part("er_ribosomes", sprinkle(er, 330, 0.08, 5, (p) => p[2] > -0.5), L.ribosome, { parent: "rough_er", shade: 0 });

/* Smooth ER: a net of tubes further out. */
const net = random(4);
const knots = Array.from({ length: 15 }, (_, i) => [-1.6 + (i % 5) * 1.15 + net() * 0.5, -6.0 - Math.floor(i / 5) * 0.95 + net() * 0.5 + (i % 5) * 0.08, -0.12 - net() * 0.45]);
const links = [];
knots.forEach((k, i) => {
  if (i % 5 < 4) links.push([k, knots[i + 1]]);
  if (i < 10) links.push([k, knots[i + 5]]);
  if (i < 10 && i % 5 < 4 && i % 2) links.push([k, knots[i + 6]]);
});
m.part("smooth_er", solid((p) => Math.max(links.reduce((d, [a, b]) => sd.melt(d, sd.capsule(p, a, b, 0.24), 0.2), 9), wall(p, 9.3)), [[-2.6, -9.4, -2], [4.2, -5, 0.4]], 0.15, { tidy: 0.012 }), L.smooth, { shade: 0.5, reach: 1 });

/* The Golgi apparatus with the vesicles that leave it. */
const G = [4.7, 2.9, -0.45];
const stack = golgi(G, { turn: 38, sacks: 5 });
m.part("golgi_apparatus", stack, L.golgi, { at: G, sharp: 50, shade: 0.55, reach: 1.4 });
const drops = [[7.0, 4.1, 0.0, 0.3], [6.5, 2.1, 0.05, 0.26], [7.5, 2.9, -0.05, 0.34], [3.6, 5.6, 0, 0.28], [7.9, 4.9, -0.2, 0.26], [8.45, 3.3, -0.2, 0.3], [5.4, 5.6, -0.05, 0.32]];
m.part("vesicles", all(drops.map(([x, y, z, r]) => ball(r, 28).translate([x, y, z]))), L.vesicle, { shade: 0 });

/* Mitochondria: one cut open to show its folds, the others whole. */
const MITO = [[4.9, -2.6, -0.1, 24, true], [0.9, 6.9, -0.35, 8, true], [7.6, -0.5, -0.5, 78, false], [-6.6, -5.4, -0.45, 128, false], [-6.0, 6.0, -0.6, 44, false]];
const lying = []; // what casts its shade on the ground
MITO.forEach(([x, y, z, turn, open], i) => {
  const at = [x, y, z], name = `mitochondrion_${i + 1}`;
  m.node(name, { at });
  const { shell, matrix, cristae } = mitochondrion(at, turn, open, i ? 1.35 : 1.75, i ? 0.62 : 0.86);
  lying.push(shell);
  m.part(name, shell, L.shell, { sharp: 45, shade: 0.4, reach: 1 });
  if (open) {
    m.part(name, matrix, L.matrix, { shade: 0 });
    m.part(`cristae_${i + 1}`, cristae, L.shell, { parent: name, at, sharp: 45, shade: 0.45, reach: 0.7 });
  }
});

/* Lysosomes, one of them open; free ribosomes; the centrosome; the tubes of the skeleton. */
const LYS = [[2.5, -4.4, -0.15, 0.66, true], [8.3, 1.35, -0.35, 0.52, false], [-3.6, -7.1, -0.35, 0.58, false], [3.4, 7.6, -0.4, 0.5, false]];
m.node("lysosomes");
const bits = random(3);
LYS.forEach(([x, y, z, r, open]) => {
  const at = [x, y, z];
  const c = capsuleCut(at, r, open);
  lying.push(c.shell);
  m.part("lysosomes", c.shell, L.lysosome, { sharp: 45, shade: 0.35 });
  if (open) m.part("lysosomes", all(Array.from({ length: 13 }, () => {
    const a = bits() * 6.283, d = bits() ** 0.5 * r * 0.62;
    return ball(0.075, 14).translate([x + d * Math.cos(a), y + d * Math.sin(a), z + 0.02 + bits() * 0.1]);
  })), L.enzyme, { shade: 0 });
});
const scatter = random(8);
const busy = [[...NUC, 6.8], [...G, 2.4], ...MITO.map(([x, y, z]) => [x, y, z, 1.7]), ...LYS.map(([x, y, z, r]) => [x, y, z, r + 0.2]), [1, -7, -0.7, 2.4]];
const free = [];
while (free.length < 150) {
  const p = [lerp(-9.4, 9.4, scatter()), lerp(-8.6, 8.6, scatter()), -0.42];
  if (wall(p, 9.1) < 0 && busy.every(([x, y, , r]) => Math.hypot(p[0] - x, p[1] - y) > r)) free.push(p);
}
m.part("ribosomes", all(free.map((p) => ball(0.1, 8).translate(p))), L.ribosome, { shade: 0 });
const CEN = [1.75, 4.35, 0.05];
const centriole = (turn, at) => all(Array.from({ length: 9 }, (_, i) => {
  const a = i * 40;
  return all([0, 1, 2].map((k) => rod([0.3 + k * 0.085, 0, -0.42], [0.3 + k * 0.085, 0, 0.42], 0.05, 0.05, 10))).translate([0, 0, 0]).rotate([0, 0, 0]).translate([-0.3, 0, 0]).rotate([0, 0, 125]).translate([0.3, 0, 0]).rotate([0, 0, a]);
})).rotate(turn).translate(at);
m.part("centrosome", all([centriole([0, 0, 0], CEN), centriole([0, 90, 25], [CEN[0] + 0.95, CEN[1] + 0.35, CEN[2] - 0.1])]), L.centriole, { sharp: 50, shade: 0.35, reach: 0.4 });
const RAYS = [[8.5, -3.4], [6.1, 6.4], [-1.4, 7.9], [9.1, 1.8], [3.0, -7.8], [2.1, 7.8], [7.6, 5.2]];
m.part("microtubules", all(RAYS.map(([x, y], i) => tube([[CEN[0] + 0.3 * Math.sign(x), CEN[1], -0.42], [lerp(CEN[0], x, 0.5) + 0.5 * Math.sin(i * 2), lerp(CEN[1], y, 0.5) + 0.5 * Math.cos(i * 3), -0.45], [x, y, -0.45]], 0.055, { n: 8, steps: 26 }))), L.tubule, { shade: 0 });

// The ground everything lies in: shaded by what lies on it, since nothing in a cell floats free of it.
m.part("cytoplasm", cytoplasm.refineToLength(0.42), L.inside, { sharp: 45, shade: 0.62, reach: 1.5, around: [er, stack, membrane, ball(NR, 64).translate(NUC), ...lying, ...drops.map(([x, y, z, r]) => ball(r, 24).translate([x, y, z]))] });

const f = [0, 0.05, 1];
m.point("cell_membrane", "Cell membrane", [9.35, -2.2, 0], "A double layer of fat molecules with proteins in it. It decides what gets in and out.", { node: "cell_membrane", apart: [0, 0, -14], from: [0.7, 0.1, 0.8] });
m.point("cytoplasm", "Cytoplasm", [6.1, -5.6, -0.5], "Everything between the membrane and the nucleus: a watery gel where much of the cell's chemistry happens.", { node: "cytoplasm", apart: [0, 0, -6], from: f });
m.point("nucleus", "Nucleus", [NUC[0] - 1.8, NUC[1] + 2.6, 1.0], "Keeps the cell's DNA and controls which proteins get made.", { node: "nucleus", apart: [0, 0, 7], from: [0.35, 0.3, 1] });
m.point("nuclear_envelope", "Nuclear envelope", [NUC[0] - 0.4, NUC[1] - 1.7, 2.2], "Two membranes around the nucleus. RNA leaves through its many pores.", { node: "nuclear_envelope", from: [0.35, 0.3, 1] });
m.point("nucleolus", "Nucleolus", [NCL[0] + 0.4, NCL[1] + 0.4, NCL[2] + 0.8], "The dark spot in the nucleus. The parts of ribosomes are made here.", { node: "nucleolus", from: [0.35, 0.3, 1] });
m.point("chromatin", "Chromatin", [NUC[0] + 1.9, NUC[1] + 1.5, NUC[2] + 0.5], "DNA wound around proteins. Before the cell divides, it packs up tightly into chromosomes.", { node: "chromatin", from: [0.35, 0.3, 1] });
m.point("rough_er", "Rough ER", [NUC[0] - 4.9, NUC[1] - 1.9, 0.1], "Folded sheets joined to the nuclear envelope. The ribosomes on them make proteins that are sent out or built into membranes.", { node: "rough_er", apart: [-3, 0, 3.5], from: f });
m.point("smooth_er", "Smooth ER", [1.2, -6.8, 0], "Tubes without ribosomes. Fats and hormones are made here, and poisons are broken down.", { node: "smooth_er", apart: [0, -2, 4], from: f });
m.point("ribosomes", "Ribosomes", free[7], "They read RNA and join amino acids into proteins. Some float free, others sit on the rough ER.", { node: "ribosomes", from: f });
m.point("golgi_apparatus", "Golgi apparatus", [G[0], G[1], 0.2], "A stack of flat sacs. It finishes the proteins from the ER, sorts them and packs them into vesicles.", { node: "golgi_apparatus", apart: [2, 1, 5], from: f });
m.point("vesicles", "Vesicles", [7.5, 2.9, 0.25], "Small bubbles of membrane that carry things around the cell or out of it.", { node: "vesicles", apart: [3, 1, 5], from: f });
m.point("mitochondrion", "Mitochondrion", [4.9, -2.6, 0.2], "Makes most of the cell's ATP, the molecule cells use for energy, from sugar and oxygen.", { node: "mitochondrion_1", apart: [2, -1.5, 5.5], from: f });
m.point("lysosome", "Lysosome", [2.5, -4.4, 0.1], "A bag of enzymes that breaks down worn-out parts and food.", { node: "lysosomes", apart: [0, 0, 4], from: f });
m.point("centrosome", "Centrosome", [CEN[0] + 0.3, CEN[1] + 0.1, 0.4], "Two centrioles at right angles. The cell's microtubules grow from here, and it helps pull the chromosomes apart when the cell divides.", { node: "centrosome", apart: [0, 1, 6], from: f });
m.point("microtubules", "Microtubules", [lerp(CEN[0], 8.9, 0.62), lerp(CEN[1], -3.6, 0.62) + 0.35, -0.5], "Stiff tubes that hold the cell in shape and serve as tracks for moving vesicles.", { node: "microtubules", from: f });
m.path("protein_route", "A protein on its way out of the cell", [[NUC[0] - 4.6, NUC[1] - 1.7, 0.4], [NUC[0] - 1.5, NUC[1] - 4.9, 0.5], [2.6, -0.6, 0.6], [G[0] - 1.1, G[1] - 1.0, 0.6], [G[0], G[1], 0.7], [G[0] + 1.2, G[1] + 0.9, 0.6], [7.5, 2.9, 0.5], [9.3, 3.2, 0.3], [11.6, 3.6, 0.3]], "Made on the rough ER, finished in the Golgi, packed into a vesicle and let out through the membrane.", { carries: "Protein", color: "#5b3fd6", through: ["rough_er", "golgi_apparatus", "vesicles", "cell_membrane"] });
m.path("message_route", "The message from the nucleus", [[NUC[0] + 1.3, NUC[1] + 1.2, 0.5], [NUC[0] + 0.9, NUC[1] + 0.1, 2.0], [NUC[0] - 0.6, NUC[1] - 2.3, 3.0], [NUC[0] - 2.7, NUC[1] - 3.0, 1.8], [NUC[0] - 3.7, NUC[1] - 2.4, 0.5]], "RNA copied from the DNA leaves through a pore and goes to a ribosome on the rough ER.", { carries: "RNA", color: "#d64533", through: ["chromatin", "nuclear_envelope", "rough_er"] });
await m.save({ folder: process.env.LAB_OUT });
