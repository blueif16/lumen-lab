// A lower molar in its socket, cut from front to back through both roots, in millimetres; the gum line lies near y = 0 and
// the front of the cut is z = 0. Sizes: a crown 11 wide and 7.5 high, roots about 14 long.
import { all, behind, clamp, fbm, lerp, Model, noise, sd, solid, tube } from "./kit.mjs";

const m = new Model("tooth", { unit: "mm" });
const L = {
  enamel: m.look("#d9e4ee", { rough: 0.2 }), dentin: m.look("#edcf8f", { rough: 0.6 }), pulp: m.look("#dd6157", { rough: 0.55 }), cementum: m.look("#c79f62", { rough: 0.65 }),
  gum: m.look("#e58f8d", { rough: 0.4 }), bone: m.look("#e6d9bd", { rough: 0.75 }), spongy: m.look("#d5bd90", { rough: 0.8 }), ligament: m.look("#a94e63", { rough: 0.6 }),
  artery: m.look("#cf3b2e", { rough: 0.5 }), vein: m.look("#3d62c4", { rough: 0.5 }), nerve: m.look("#f0c033", { rough: 0.5 }),
};
const CUSPS = [[-3.1, 2.3], [2.9, 2.2], [-3.0, -2.5], [2.8, -2.6]];
/** The chewing surface: cusps with a groove between them. */
const top = (x, z) => CUSPS.reduce((h, [a, b]) => Math.max(h, 7.4 - 0.13 * ((x - a) ** 2 + (z - b) ** 2) ** 0.92), 0) - 0.5 * Math.exp(-((x / 0.7) ** 2)) - 0.4 * Math.exp(-((z / 0.7) ** 2));
const crown = (p, k = 0) => {
  const [x, y, z] = p;
  const waist = lerp(4.3, 5.5, clamp((y + 0.5) / 4)) - 0.05 * Math.max(0, y - 4) ** 2;
  const round = Math.hypot(Math.max(Math.abs(x) - waist + 2.7 + k, 0), Math.max(Math.abs(z) - waist * 0.93 + 2.7 + k, 0)) - 2.7;
  return Math.max(round, (y - top(x, z) + k * 1.0) * 0.8, -y - 1.6);
};
const ROOT = (s) => [[s * 2.35, -0.5, 0], [s * 3.1, -6.5, 0], [s * 3.55, -13.6, 0]];
const root = (p, s, k = 0) => {
  const [a, b, c] = ROOT(s);
  const q = [p[0], p[1], p[2] * 0.62];
  return sd.melt(sd.capsule(q, a, b, 2.35 - k, 1.95 - k), sd.capsule(q, b, c, 1.95 - k, 0.75 - k * 0.55), 0.8);
};
const roots = (p, k = 0) => sd.melt(root(p, -1, k), root(p, 1, k), 0.5);
/** The dentin: the crown inside the enamel, and the roots. */
const core = (p) => sd.melt(crown(p, 1.35 * clamp((p[1] + 1.1) / 3.4)), roots(p, 0.18), 0.9);
const whole = (p) => sd.melt(Math.max(crown(p), -p[1] - 1.0), roots(p, 0), 0.7);
const canal = (p, s) => sd.capsule([p[0], p[1], p[2] * 0.7], [s * 2.1, 0.8, 0], [s * 3.15, -7, 0], 0.72, 0.42);
const canalLow = (p, s) => sd.capsule([p[0], p[1], p[2] * 0.7], [s * 3.15, -7, 0], [s * 3.6, -14.6, 0], 0.42, 0.2);
const pulp = (p) => {
  let d = sd.box(p, [0, 1.5, 0], [2.5, 1.0, 1.9], 0.95);
  for (const [x, z] of CUSPS) d = sd.melt(d, sd.capsule(p, [x * 0.62, 1.7, z * 0.5], [x * 0.84, 3.7, z * 0.62], 0.6, 0.16), 0.7);
  for (const s of [-1, 1]) d = sd.melt(sd.melt(d, canal(p, s), 0.8), canalLow(p, s), 0.2);
  return d;
};
const ROOM = [[-7, -15.6, -6.5], [7, 8.4, 0.8]];
const cut = (f, edge = 0.3, tidy = 0.012, room = ROOM) => behind(solid(f, room, edge, { tidy }));
m.node("tooth");
const inTooth = { parent: "tooth", at: [0, 0, 0] };
const body = solid(core, ROOM, 0.3, { tidy: 0.012 }), room = solid(pulp, ROOM, 0.26, { tidy: 0.01 });
m.part("enamel", behind(solid((p) => Math.max(crown(p), -p[1] - 1.0), ROOM, 0.3, { tidy: 0.012 }).subtract(body)), L.enamel, { ...inTooth, sharp: 45, shade: 0.25, reach: 2.5 });
m.part("dentin", behind(body.subtract(room)), L.dentin, { ...inTooth, sharp: 45, shade: 0.3, reach: 3 });
const rooted = solid((p) => Math.max(roots(p, -0.12), p[1] + 0.95), ROOM, 0.3, { tidy: 0.012 });
m.part("cementum", behind(rooted.subtract(body).subtract(room)), L.cementum, { ...inTooth, sharp: 45, shade: 0.2, reach: 2 });
m.part("pulp", behind(room, -0.25), L.pulp, { ...inTooth, sharp: 45, shade: 0 });
// Vessels and the nerve come up through the tip of each root and branch in the pulp.
const feed = (s, off, rise) => {
  const at = (x, y) => [x, y, -0.18];
  return [at(s * 3.7 + off * 0.5, -17.4), at(s * 3.62 + off * 0.28, -14.8), at(s * 3.42 + off * 0.45, -11), at(s * 3.12 + off * 0.85, -7), at(s * 2.55 + off * 1.1, -2.5), at(s * 2.0 + off * 1.35, 0.6), at(s * rise + off * 1.2, 2.5)];
};
const vessel = (off, rise, w) => all([-1, 1].flatMap((s) => [tube(feed(s, off, rise), (k) => lerp(w, w * 0.55, k), { n: 10, steps: 54 }), tube([[s * 2.0 + off * 1.35, 0.6, -0.18], [s * 1.2 + off, 1.6, -0.14], [s * 0.45 + off * 0.8, 2.1, -0.16]], w * 0.5, { n: 8, steps: 14 })]));
m.node("nerves_and_vessels", { parent: "tooth", at: [0, 0, 0] });
m.part("artery", vessel(-0.22, 2.3, 0.13), L.artery, { parent: "nerves_and_vessels", shade: 0 });
m.part("vein", vessel(0.22, 1.95, 0.13), L.vein, { parent: "nerves_and_vessels", shade: 0 });
m.part("nerve", vessel(0, 2.62, 0.14), L.nerve, { parent: "nerves_and_vessels", shade: 0 });

/* What holds it: the ligament round the roots, the jaw bone with its sockets, and the gum. */
const JAW = [[-11.4, -19, -7.4], [11.4, 1.6, 0.8]];
const crest = (p) => -2.9 - 0.45 * Math.cos(p[0] * 0.55) + 0.12 * noise(p[0], p[2]);
const jaw = (p, k = 0) => Math.max(sd.box(p, [0, -10.4, 0], [10.8 - k, 8.2 - k, 6.6 - k], 1.4), p[1] - crest(p) + k);
m.part("periodontal_ligament", behind(solid((p) => Math.max(roots(p, -0.5), p[1] - crest(p) - 0.5), ROOM, 0.3, { tidy: 0.012 }).subtract(rooted)), L.ligament, { sharp: 45, shade: 0.25, reach: 2 });
const socket = (p) => -roots(p, -0.51);
const tunnel = (p) => -Math.min(...[-1, 1].map((s) => sd.capsule(p, [s * 3.6, -14, -0.1], [s * 3.8, -19.5, -0.1], 0.62)));
m.part("jaw_bone", cut((p) => Math.max(jaw(p), -Math.max(jaw(p, 1.15), -roots(p, -1.25)), socket(p), tunnel(p)), 0.36, 0.015, JAW), L.bone, { sharp: 45, shade: 0.35, reach: 4 });
// Spongy bone: a net of fine beams with room between them.
m.part("spongy_bone", behind(solid((p) => {
  const q = p.map((x) => x * 1.9);
  const net = Math.abs(noise(q[0], q[1], q[2])) - 0.17;
  return Math.max(jaw(p, 1.1), -roots(p, -1.2), tunnel(p), Math.min(net * 0.45, p[2] + 0.9));
}, JAW, 0.34, { tidy: 0.035 }), -0.02), L.spongy, { sharp: 55, shade: 0.5, reach: 0.9 });
m.part("gum", cut((p) => {
  const swell = 0.75 * Math.exp(-(((Math.abs(p[0]) - 6.6) / 1.7) ** 2));
  const line = 0.35 + swell - 0.05 * p[2];
  return Math.max(sd.box(p, [0, -10.4, 0], [11.2, 12.5, 7.1], 1.6), p[1] - line, -Math.max(jaw(p, 0), -20), -whole(p) + 0.02, -p[1] - 6.2 + 0.4 * fbm(p[0], p[2]), 3.4 - Math.abs(p[0]) - 9 * clamp((p[1] + 2.2) / 0.6) - 9 * clamp((-p[2] - 3.4) / 0.6));
}, 0.32, 0.015, JAW), L.gum, { sharp: 50, shade: 0.35, reach: 2 });

const f = [0, 0.1, 1];
m.point("enamel", "Enamel", [-4.9, 4.4, 0], "The white outer layer and the hardest material in the body. It has no living cells, so it can't grow back.", { node: "enamel", apart: [0, 9, 0], from: [-0.4, 0.4, 1] });
m.point("dentin", "Dentin", [0, 4.2, 0], "The yellowish body of the tooth under the enamel, softer than enamel and a bit like bone.", { node: "dentin", from: f });
m.point("pulp", "Pulp", [0, 1.6, -0.2], "The soft, living middle of the tooth, with nerves and blood vessels. When decay gets this far, it hurts.", { node: "pulp", apart: [0, 0, 6], from: f });
m.point("root_canal", "Root canal", [3.15, -6.4, -0.2], "The narrow tunnel in the root that joins the pulp to the nerve and the blood vessels in the jaw.", { from: f });
m.point("cementum", "Cementum", [-5.4, -6.0, 0], "A thin, bone-like layer around the root. The fibres that hold the tooth are anchored in it.", { node: "cementum", apart: [0, -7, 0], from: f });
m.point("periodontal_ligament", "Periodontal ligament", [5.55, -8.4, 0], "Short fibres between root and bone. They hold the tooth and cushion each bite.", { node: "periodontal_ligament", apart: [0, -13, 0], from: f });
m.point("gum", "Gum", [8.9, -0.6, 0], "Soft tissue that covers the bone and closes tightly around the tooth, so germs stay out. Dentists call it gingiva.", { node: "gum", apart: [0, -7, 5], from: [0.4, 0.3, 1] });
m.point("jaw_bone", "Jaw bone", [-10.2, -9.5, 0], "The tooth's socket is a hollow in this bone.", { node: "jaw_bone", apart: [0, -21, 0], from: f });
m.point("spongy_bone", "Spongy bone", [0, -11.5, 0], "The inside of the jaw bone: a net of fine beams, light and strong, with marrow between them.", { node: "spongy_bone", apart: [0, -21, 0], from: f });
m.point("nerve", "Nerve", [3.72, -16.6, 0], "Tells the brain about pain, heat and cold.", { node: "nerve", from: f });
m.point("artery", "Artery", [-3.9, -16.4, 0], "Brings the living parts of the tooth oxygen and food.", { node: "artery", from: f });
m.point("vein", "Vein", [-3.55, -15.6, 0], "Takes the used blood away.", { node: "vein", from: f });
m.point("crown", "Crown", [2.9, 7.0, -2.2], "The part above the gum, covered in enamel.", { node: "tooth", apart: [0, 12, 0], from: [0.3, 0.9, 1] });
m.point("root", "Root", [-3.4, -10.5, 0], "The part in the jaw. A lower molar usually has two.", { from: f });
m.path("pain_route", "From the tooth to the brain", [[2.3, 3.0, -0.1], ...feed(1, 0, 2.62).reverse().slice(1)], "A signal starts in the pulp and leaves through the tip of the root.", { carries: "Nerve signals", color: "#7a4bd6", through: ["pulp", "root_canal", "nerve"] });
m.path("decay_route", "How decay gets in", [[0.2, 7.2, 0], [0.15, 5.6, 0], [0.1, 4.2, 0], [0, 2.8, 0], [0, 1.8, 0]], "Acid from bacteria makes a hole in the enamel first. In the softer dentin it goes faster, and then it reaches the pulp.", { carries: "Decay", color: "#5a3a24", through: ["enamel", "dentin", "pulp"] });
await m.save({ folder: process.env.LAB_OUT });
