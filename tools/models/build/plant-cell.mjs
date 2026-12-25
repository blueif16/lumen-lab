// A plant cell from a leaf, cut open, in micrometres where it can be: 34 long and 24 high. The front is cut flat at z = 0.
// What is inside is drawn larger than life and less crowded, as in the animal cell.
import { all, ball, behind, DEG, lerp, Model, noise, plate, random, rod, sd, solid, tube } from "./kit.mjs";
import { chloroplast, golgi, mitochondrion, sprinkle } from "./organelles.mjs";

const m = new Model("plant-cell");
const L = {
  wall: m.look("#9ccb6b", { rough: 0.65 }), membrane: m.look("#f0a77b", { rough: 0.55 }), inside: m.look("#eef3d6", { rough: 0.8 }),
  skin: m.look("#4a94d6", { rough: 0.45 }), sap: m.look("#b9def4", { rough: 0.5 }),
  green: m.look("#3f9b45", { rough: 0.5 }), stroma: m.look("#bfe19a", { rough: 0.65 }), grana: m.look("#1f7a38", { rough: 0.5 }), sheet: m.look("#5cb35a", { rough: 0.55 }),
  nucleus: m.look("#7d62c9", { rough: 0.55 }), nucleoplasm: m.look("#c3b3ec", { rough: 0.7 }), nucleolus: m.look("#4d2f9c", { rough: 0.6 }),
  rough: m.look("#4e86d8", { rough: 0.5 }), ribosome: m.look("#2b3a67", { rough: 0.55 }), golgi: m.look("#e8ad2e", { rough: 0.5 }),
  shell: m.look("#dd5e48", { rough: 0.5 }), matrix: m.look("#f6b295", { rough: 0.65 }), vesicle: m.look("#f3c969", { rough: 0.45 }),
};
const HALF = [17, 12, 10];
/** The cell as a box with bent sides, `k` in from its outside. */
const box = (p, k) => sd.box(p, [0, 0, 0], HALF.map((h) => h - k), Math.max(0.6, 3.4 - k)) + 0.35 * noise(p[0] * 0.16 + 4, p[1] * 0.16, p[2] * 0.16);
const ROOM = [HALF.map((h) => -h - 0.8), [HALF[0] + 0.8, HALF[1] + 0.8, 0.7]];
const CHANNELS = [[-9, 1], [0.5, 1], [9.5, 1], [-6, -1], [5, -1]];
const channels = all([...CHANNELS.map(([x, s]) => rod([x, s * 9.5, -0.0], [x, s * 13.5, -0.0], 0.3, 0.3, 16)), ...[-3.5, 4].flatMap((y) => [-1, 1].map((s) => rod([s * 14.5, y, 0], [s * 18.5, y, 0], 0.3, 0.3, 16)))]);
const [outside, lined, filled] = [0, 1.25, 1.66].map((k) => solid((p) => box(p, k), ROOM, 0.8, { tidy: 0.03 }));
const wall = behind(outside.subtract(lined).subtract(channels));
const membrane = behind(lined.subtract(filled));
const ground = behind(filled, -0.7);
m.part("cell_wall", wall, L.wall, { sharp: 45, shade: 0.4, reach: 6 });
m.part("cell_membrane", membrane, L.membrane, { sharp: 45, shade: 0.35, reach: 5 });

const VAC = [2.6, -0.4, -2.2];
const vacuole = (p, k) => sd.ellipsoid([p[0] + 0.02 * p[1] ** 2, p[1], p[2]], VAC, [9.6 - k, 6.5 - k, 6 - k]) + 0.55 * noise(p[0] * 0.3, p[1] * 0.3 + 3, p[2] * 0.3);
const VROOM = [[-8.5, -8.5, -9.4], [13.6, 8.5, 0.4]];
const full = solid((p) => vacuole(p, 0), VROOM, 0.6, { tidy: 0.02 }), sap = solid((p) => vacuole(p, 0.36), VROOM, 0.6, { tidy: 0.02 });
const bag = full.subtract(sap).trimByPlane([0, 0, -1], 0.1);
m.node("vacuole", { at: VAC });
m.part("vacuole", bag, L.skin, { sharp: 45, shade: 0.35, reach: 3 });
m.part("cell_sap", sap.trimByPlane([0, 0, -1], 0.45), L.sap, { parent: "vacuole", at: VAC, sharp: 45, shade: 0 });

const NUC = [-11.4, 4.2, -0.5], NR = 2.9;
const quarter = plate([[NUC[0] + 0.2, NUC[1] - 0.2], [NUC[0] + 5, NUC[1] - 0.2], [NUC[0] + 5, NUC[1] + 5], [NUC[0] + 0.2, NUC[1] + 5]], 8).translate([0, 0, NUC[2] + 4.1]);
const pores = all(Array.from({ length: 80 }, (_, i) => {
  const u = 1 - (2 * (i + 0.5)) / 80, a = i * Math.PI * (3 - Math.sqrt(5)), s = Math.sqrt(1 - u * u), n = [s * Math.cos(a), s * Math.sin(a), u];
  return n[2] > -0.4 ? rod(n.map((x) => x * (NR - 0.5)), n.map((x) => x * (NR + 0.3)), 0.13, 0.13, 12) : null;
}));
m.node("nucleus", { at: NUC });
const nucleus = ball(NR, 88);
m.part("nuclear_envelope", nucleus.subtract(ball(NR - 0.3, 88)).subtract(pores).translate(NUC).subtract(quarter), L.nucleus, { parent: "nucleus", at: NUC, sharp: 45, shade: 0.4, reach: 2 });
m.part("nucleoplasm", ball(NR - 0.31, 88).translate(NUC).subtract(quarter), L.nucleoplasm, { parent: "nucleus", at: NUC, sharp: 45, shade: 0 });
const NCL = [NUC[0] + 0.55, NUC[1] + 0.35, NUC[2] + 0.3];
m.part("nucleolus", ball(0.85, 44).translate(NCL), L.nucleolus, { parent: "nucleus", at: NCL, shade: 0.2 });

const lying = [bag, nucleus.translate(NUC)];
const GREEN = [[-5.4, -8.9, -0.3, 4, true, 2.7, 1.45], [3.6, 8.75, -0.35, -3, true, 2.6, 1.35], [10.4, 8.35, -0.7, -14, false, 2.2, 1.25], [14.0, 3.4, -0.7, 84, false, 2.2, 1.2], [13.6, -5.4, -0.7, 116, false, 2.3, 1.25], [4.6, -9.0, -0.6, 2, false, 2.3, 1.2], [-4.0, 9.0, -0.8, 5, false, 2.1, 1.15], [-13.7, -5.2, -0.6, 70, false, 2.2, 1.2]];
GREEN.forEach(([x, y, z, turn, open, half, r], i) => {
  const at = [x, y, z], name = `chloroplast_${i + 1}`;
  m.node(name, { at });
  const c = chloroplast(at, turn, open, half, r);
  lying.push(c.shell);
  m.part(name, c.shell, L.green, { sharp: 45, shade: 0.35, reach: 1.2 });
  if (!open) return;
  m.part(name, c.stroma, L.stroma, { shade: 0 });
  m.part(`grana_${i + 1}`, c.grana, L.grana, { parent: name, at, shade: 0.3, reach: 0.5 });
  m.part(`lamellae_${i + 1}`, c.lamellae, L.sheet, { parent: name, at, shade: 0 });
});
const MITO = [[-10.6, -8.5, -0.2, 28, true, 1.7, 0.82], [9.9, -8.8, -0.4, -12, false, 1.4, 0.62], [-8.2, 8.7, -0.4, -20, false, 1.35, 0.6]];
MITO.forEach(([x, y, z, turn, open, half, r], i) => {
  const at = [x, y, z], name = `mitochondrion_${i + 1}`;
  m.node(name, { at });
  const c = mitochondrion(at, turn, open, half, r);
  lying.push(c.shell);
  m.part(name, c.shell, L.shell, { sharp: 45, shade: 0.4, reach: 1 });
  if (!open) return;
  m.part(name, c.matrix, L.matrix, { shade: 0 });
  m.part(`cristae_${i + 1}`, c.cristae, L.shell, { parent: name, at, sharp: 45, shade: 0.45, reach: 0.7 });
});
const SHEETS = [3.55, 4.2, 4.85];
const er = solid((p) => {
  const q = [p[0] - NUC[0], p[1] - NUC[1], p[2] - NUC[2]];
  const r = Math.hypot(q[0], q[1], q[2] * 0.6), a = (Math.atan2(q[1], q[0]) / DEG + 360) % 360;
  let d = 9;
  SHEETS.forEach((s, i) => {
    const off = r - s - 0.11 * Math.sin(a * 0.1 + i * 1.9), past = Math.max(218 + i * 8 - a, a - (322 - i * 9)) * DEG * s;
    d = Math.min(d, (past <= 0 ? Math.abs(off) : Math.hypot(off, past)) - 0.16);
  });
  return Math.max(d, box(p, 1.9), p[2] - 0.1, -p[2] - 3);
}, [[NUC[0] - 5.4, NUC[1] - 5.6, -3.3], [NUC[0] + 5.4, NUC[1] + 0.5, 0.4]], 0.16, { tidy: 0.014 });
lying.push(er);
m.part("rough_er", er, L.rough, { sharp: 50, shade: 0.5, reach: 1.4 });
m.part("er_ribosomes", sprinkle(er, 190, 0.08, 5, (p) => p[2] > -0.6), L.ribosome, { parent: "rough_er", shade: 0 });
const G = [-9.6, -3.6, -0.4];
const stack = golgi(G, { turn: -40, sacks: 4, size: 0.86 });
lying.push(stack);
m.part("golgi_apparatus", stack, L.golgi, { at: G, sharp: 50, shade: 0.5, reach: 1.2 });
const drops = [[-7.4, -5.4, -0.1, 0.27], [-6.9, -4.3, -0.1, 0.24], [-8.3, -6.0, -0.15, 0.24]].map(([x, y, z, r]) => ball(r, 28).translate([x, y, z]));
lying.push(...drops);
m.part("vesicles", all(drops), L.vesicle, { shade: 0 });
const pick = random(21), free = [];
while (free.length < 120) {
  const p = [lerp(-15.4, 15.4, pick()), lerp(-10.4, 10.4, pick()), -0.58];
  const near = [[...NUC, 5.3], [...G, 2.4], ...GREEN.map(([x, y, z, , , h]) => [x, y, z, h + 0.1]), ...MITO.map(([x, y, z, , , h]) => [x, y, z, h + 0.1])];
  if (box(p, 2.1) < 0 && vacuole(p, -0.3) > 0 && near.every(([x, y, , r]) => Math.hypot(p[0] - x, p[1] - y) > r)) free.push(p);
}
m.part("ribosomes", all(free.map((p) => ball(0.11, 8).translate(p))), L.ribosome, { shade: 0 });
m.part("plasmodesmata", all([...CHANNELS.map(([x, s]) => tube([[x, s * 9.9, -0.08], [x, s * 12.6, -0.08]], 0.14, { n: 12, steps: 4, straight: true })), ...[-3.5, 4].flatMap((y) => [-1, 1].map((s) => tube([[s * 14.9, y, -0.08], [s * 17.6, y, -0.08]], 0.14, { n: 12, steps: 4, straight: true })))]), L.membrane, { shade: 0 });
m.part("cytoplasm", ground.subtract(sap).refineToLength(0.62), L.inside, { sharp: 45, shade: 0.6, reach: 1.7, around: [membrane, ...lying] });

const f = [0, 0.05, 1];
m.point("cell_wall", "Cell wall", [-16.3, -1.2, 0], "A stiff outer wall made of cellulose. It holds the cell in shape and stops it from bursting. Animal cells have none.", { node: "cell_wall", apart: [0, 0, -18], from: [0.4, 0.3, 1] });
m.point("cell_membrane", "Cell membrane", [15.55, -0.4, 0], "Lies just inside the wall and decides what gets in and out.", { node: "cell_membrane", apart: [0, 0, -9], from: [-0.4, 0.3, 1] });
m.point("vacuole", "Central vacuole", [3, 0, -0.5], "A big bag of watery sap. Full, it presses the cell firm; when it empties, the plant wilts.", { node: "vacuole", apart: [0, 0, 7], from: f });
m.point("chloroplast", "Chloroplast", [-5.4, -8.9, 0.1], "Catches sunlight and uses it to build sugar from water and carbon dioxide.", { node: "chloroplast_1", apart: [0, -4, 7], from: f });
m.point("granum", "Granum", [3.6, 8.75, 0], "A stack of thylakoids, flat sacs full of chlorophyll. This is where light is caught.", { node: "grana_2", from: f });
m.point("nucleus", "Nucleus", [NUC[0] - 1.3, NUC[1] + 1.5, 1.3], "Keeps the cell's DNA and controls which proteins get made.", { node: "nucleus", apart: [-3, 2, 8], from: [0.3, 0.3, 1] });
m.point("nucleolus", "Nucleolus", [NCL[0] + 0.3, NCL[1] + 0.3, NCL[2] + 0.7], "The parts of ribosomes are made here.", { node: "nucleolus", from: [0.3, 0.3, 1] });
m.point("rough_er", "Rough ER", [NUC[0], NUC[1] - 4.2, 0], "Folded sheets with ribosomes on them, where proteins are made.", { node: "rough_er", apart: [-2, 0, 5], from: f });
m.point("golgi_apparatus", "Golgi apparatus", [G[0], G[1], 0.2], "Finishes, sorts and packs what the cell makes, such as the material for the wall.", { node: "golgi_apparatus", apart: [-4, -1, 6], from: f });
m.point("mitochondrion", "Mitochondrion", [-10.6, -8.5, 0.1], "Releases energy from sugar. Plants need it too, day and night.", { node: "mitochondrion_1", apart: [-4, -4, 7], from: f });
m.point("ribosomes", "Ribosomes", free[4], "They join amino acids into proteins.", { node: "ribosomes", from: f });
m.point("plasmodesmata", "Plasmodesmata", [0.5, 11.3, 0], "Fine channels through the wall that join the cell to its neighbours.", { node: "plasmodesmata", from: f });
m.point("cytoplasm", "Cytoplasm", [-13.8, -9.0, -0.6], "The watery gel around everything, pressed into a thin layer by the vacuole.", { node: "cytoplasm", apart: [0, 0, -3.5], from: f });
await m.save({ folder: process.env.LAB_OUT });
