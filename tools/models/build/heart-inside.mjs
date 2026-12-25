// A real heart cut open, from the scans of BodyParts3D, in millimetres: x towards the person's left, y up, z to the front.
// The front of the walls is taken off along the plane that opens all four chambers best (found by trying); the valves, their
// cords and the vessels stay whole. Where the wall lies against a chamber it's coloured by the blood it holds.
import { anatomy, facing, together } from "./bodyparts3d.mjs";
import { dep } from "./deps.mjs";
import { all, fromMesh, largest, Manifold, Model, meshOf, rod, THREE } from "./kit.mjs";

const { MeshBVH } = await dep("three-mesh-bvh");
const MIDDLE = [15, -125, 1235];
const mesh = (id) => anatomy(id, MIDDLE);
const solidOf = (id) => {
  const m = mesh(id);
  return fromMesh(m.positions, m.index);
};
const chambers = { left_ventricle: solidOf("FJ2422"), right_ventricle: solidOf("FJ2423"), right_atrium: solidOf("FJ2424"), left_atrium: solidOf("FJ2425") };

/** The plane through the heart whose section shows the most of the smallest-looking chamber. */
function bestCut() {
  let best = { score: -1 };
  for (let tilt = -50; tilt <= 50; tilt += 10) {
    for (let turn = -60; turn <= 60; turn += 10) {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((-tilt * Math.PI) / 180, (-turn * Math.PI) / 180, 0, "XYZ"));
      // Seen from the front, more or less, as a heart is always drawn.
      if (new THREE.Vector3(0, 0, 1).applyQuaternion(q.clone().invert()).z < 0.72) continue;
      const m = [...new THREE.Matrix4().makeRotationFromQuaternion(q).elements];
      const laid = Object.values(chambers).map((c) => c.transform(m));
      for (let h = -24; h <= 24; h += 3) {
        const shares = laid.map((c) => c.slice(h).area() / c.volume() ** (2 / 3));
        const score = Math.min(...shares) + 0.15 * shares.reduce((a, b) => a + b);
        if (score > best.score) best = { score, h, q: q.clone(), tilt, turn, shares };
      }
    }
  }
  return best;
}
const cut = bestCut();
const N = new THREE.Vector3(0, 0, 1).applyQuaternion(cut.q.clone().invert());
if (process.env.LAB_TALK) console.log("cut", cut.tilt, cut.turn, cut.h, cut.shares.map((x) => x.toFixed(2)).join(" "), N.toArray().map((x) => x.toFixed(2)).join(" "));
// What's taken off: everything in front of that plane. The piece of wall the pulmonary trunk grows out of stays with the trunk,
// so the trunk has something to stand on, and both come off together to show the left atrium behind them.
const turnBack = [...new THREE.Matrix4().makeRotationFromQuaternion(cut.q.clone().invert()).elements];
const off = Manifold.cube([300, 300, 150], true).translate([0, 0, 75 + cut.h]).transform(turnBack);
const rootAt = new THREE.Vector3(12, 16, 20).applyQuaternion(cut.q);
const keep = Manifold.cylinder(rootAt.z + 15 - cut.h, 25, 21, 72).translate([rootAt.x, rootAt.y, cut.h]).transform(turnBack);

/** A tube from the scans is a closed solid: this makes it a wall `t` thick, open where it was capped flat. */
function hollow(solid, t) {
  const m = meshOf(solid, 180);
  const inner = new Float32Array(m.positions.length);
  for (let i = 0; i < inner.length; i++) inner[i] = m.positions[i] - m.normals[i] * t;
  let room = fromMesh(inner, m.index);
  const flat = new Map();
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < m.index.length; i += 3) {
    [a, b, c].forEach((v, k) => v.fromArray(m.positions, m.index[i + k] * 3));
    const at = a.clone(), n = b.sub(a).cross(c.sub(a)).clone(), area = n.length() / 2;
    n.normalize();
    const key = [n.x, n.y, n.z].map((x) => Math.round(x * 12)).join() + Math.round(n.dot(at) / 1.5);
    const f = flat.get(key) ?? { area: 0, n, at: new THREE.Vector3() };
    f.area += area;
    f.at.addScaledVector(at.add(b.fromArray(m.positions, m.index[i + 1] * 3)).add(c.fromArray(m.positions, m.index[i + 2] * 3)), area / 3);
    flat.set(key, f);
  }
  for (const { area, n, at } of flat.values()) {
    if (area < 0.03 * solid.surfaceArea()) continue;
    at.divideScalar(area);
    const from = at.clone().addScaledVector(n, -t * 2), to = at.clone().addScaledVector(n, 4), r = Math.sqrt(area / Math.PI) - t;
    room = room.add(rod(from.toArray(), to.toArray(), r, r, 40));
  }
  return solid.subtract(room);
}

const m = new Model("heart-inside", { unit: "mm" });
const L = {
  wall: m.look("#ffffff", { rough: 0.55 }), aorta: m.look("#d84a3e", { rough: 0.45 }), pulmonary: m.look("#4f77cf", { rough: 0.45 }), vein: m.look("#4a6cc0", { rough: 0.5 }), lungVein: m.look("#de6a5c", { rough: 0.5 }),
  valve: m.look("#f3e6cf", { rough: 0.4, both: true }), papillary: m.look("#d9786c", { rough: 0.55 }),
};
const near = Object.entries(chambers).map(([name, s]) => {
  const g = meshOf(s, 180);
  const geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(g.positions, 3)).setIndex(new THREE.BufferAttribute(g.index, 1));
  return { rich: name.startsWith("left"), tree: new MeshBVH(geometry) };
});
const hit = {};
const ray = new THREE.Ray();
/** Which blood a place on the wall holds: the chamber it faces. */
const lining = (p, n) => {
  ray.origin.fromArray(p);
  ray.direction.fromArray(n).normalize();
  let best = { d: 6, rich: null };
  for (const c of near) {
    const d = c.tree.closestPointToPoint(ray.origin, hit, 0, best.d)?.distance ?? Infinity;
    if (d < best.d && c.tree.raycastFirst(ray, THREE.DoubleSide)) best = { d, rich: c.rich };
  }
  return best.rich;
};
const flatCut = (p, n) => Math.abs(new THREE.Vector3(...n).dot(N)) > 0.985 && Math.abs(new THREE.Vector3(...p).dot(N) - cut.h) < 0.4;
const tint = (p, n) => {
  if (flatCut(p, n)) return "#f0b3a6";
  const rich = lining(p, n);
  return rich === null ? "#c4625a" : rich ? "#e2493c" : "#5f83dc";
};
const opened = (s) => s.subtract(off);
const wall = (name, id, options) => m.part(name, opened(solidOf(id)), L.wall, { sharp: 50, shade: 0.45, reach: 26, tint, ...options });
wall("ventricles", "FJ2428");
wall("left_atrium", "FJ2438");
wall("right_atrium", "FJ2439");
const part = (name, ids, look, options = {}) => m.part(name, together(ids.map(mesh)), look, { shade: 0.35, reach: 8, ...options });
part("mitral_valve", ["FJ2420", "FJ2432"], L.valve);
part("tricuspid_valve", ["FJ2421", "FJ2433", "FJ2436"], L.valve);
part("aortic_valve", ["FJ2426", "FJ2431", "FJ2435"], L.valve);
part("pulmonary_valve", ["FJ2417", "FJ2427", "FJ2434"], L.valve);
part("papillary_muscles", ["FJ2418", "FJ2429", "FJ2419", "FJ2430", "FJ2437"], L.papillary);
const tube = (s, t = 1.7) => hollow(s, t);
m.part("aorta", tube(all([solidOf("FJ3413"), solidOf("FJ3411").translate([0, -0.8, 0])]), 1.9), L.aorta, { sharp: 45, shade: 0.4, reach: 20 });
m.part("pulmonary_trunk", tube(solidOf("FJ2966")), L.pulmonary, { sharp: 45, shade: 0.4, reach: 20 });
m.part("right_outflow", largest(solidOf("FJ2428").intersect(keep)), L.wall, { parent: "pulmonary_trunk", sharp: 50, shade: 0.45, reach: 26, tint });
m.part("superior_vena_cava", tube(solidOf("FJ3645"), 1.4), L.vein, { sharp: 45, shade: 0.4, reach: 20 });
m.part("inferior_vena_cava", tube(solidOf("FJ3441").trimByPlane([0, 1, 0], -74), 1.4), L.vein, { sharp: 45, shade: 0.4, reach: 20 });
m.part("pulmonary_veins", all(["FJ2925", "FJ2944", "FJ3020", "FJ3040"].map((id) => tube(solidOf(id), 1.1))), L.lungVein, { sharp: 45, shade: 0.4, reach: 12 });

const mid = (id) => facing(mesh(id), [0, 0, 1]).middle;
const f = N.toArray();
const at = (s, to) => { // a place on what's left of a wall
  const g = meshOf(opened(s), 180);
  return facing(g, f, to).point;
};
m.point("right_atrium", "Right atrium", mid("FJ2424"), "Collects the blood that comes back from the body, low in oxygen.", { node: "right_atrium", apart: [-70, 20, 0], from: f });
m.point("right_ventricle", "Right ventricle", [4, -26, 14], "Pumps the blood to the lungs. They're close by, so its wall is thin.", { from: f });
m.point("left_atrium", "Left atrium", mid("FJ2425"), "Collects the blood that comes back from the lungs, full of oxygen.", { node: "left_atrium", apart: [30, 55, -60], from: f });
m.point("left_ventricle", "Left ventricle", mid("FJ2422"), "Pumps the blood through the whole body, so its wall is the thickest.", { from: f });
m.point("ventricles", "Wall of the ventricles", at(solidOf("FJ2428"), [50, -30, 0]), "Heart muscle. When it tightens, the chambers get smaller and the blood is pressed out.", { node: "ventricles", apart: [0, -75, 0], from: f });
m.point("septum", "Septum", at(solidOf("FJ2428"), [14, -28, 6]), "The wall between the two sides. It keeps the blood that's low in oxygen apart from the blood that's full of it.", { from: f });
m.point("tricuspid_valve", "Tricuspid valve", [-15, -19, 10], "Lets blood from the right atrium into the right ventricle and stops it from going back.", { node: "tricuspid_valve", apart: [-55, -45, 45], from: f });
m.point("mitral_valve", "Mitral valve", [17, -14, -15], "Lets blood from the left atrium into the left ventricle and stops it from going back. It has two flaps.", { node: "mitral_valve", apart: [75, 0, 30], from: f });
m.point("pulmonary_valve", "Pulmonary valve", [12, 17, 19], "Opens when the right ventricle pumps and closes when it relaxes.", { node: "pulmonary_valve", apart: [20, 45, 60], from: [0.2, 0.9, 0.6] });
m.point("aortic_valve", "Aortic valve", [5, 9, -6], "Opens when the left ventricle pumps and closes when it relaxes.", { node: "aortic_valve", apart: [-10, 50, 45], from: [0, 1, 0.6] });
m.point("papillary_muscles", "Papillary muscles", mid("FJ2418"), "They pull on the cords of the valves, so the flaps can't be pushed back into the atria.", { node: "papillary_muscles", apart: [0, -60, 60], from: f });
m.point("aorta", "Aorta", [-10, 34, 12], "The largest artery. Blood full of oxygen leaves for the whole body here.", { node: "aorta", apart: [0, 75, 0], from: [0, 0.2, 1] });
m.point("pulmonary_trunk", "Pulmonary trunk", [15, 42, 24], "Takes blood that's low in oxygen to the lungs. It splits into one artery for each.", { node: "pulmonary_trunk", apart: [35, 65, 35], from: [0, 0.2, 1] });
m.point("superior_vena_cava", "Superior vena cava", [-29, 60, 0], "Brings back blood from the head, the arms and the chest.", { node: "superior_vena_cava", apart: [-45, 70, 0], from: [-0.2, 0.2, 1] });
m.point("inferior_vena_cava", "Inferior vena cava", [-31, -62, 0], "Brings back blood from the belly and the legs.", { node: "inferior_vena_cava", apart: [-45, -50, 0], from: [-0.2, 0, 1] });
m.point("pulmonary_veins", "Pulmonary veins", mid("FJ2925"), "Four veins, two from each lung. They bring blood full of oxygen, which other veins don't.", { node: "pulmonary_veins", apart: [0, 20, -95], from: [0.3, 0.3, -1] });
const poor = { carries: "Blood low in oxygen", color: "#3f63c8" }, rich = { carries: "Blood full of oxygen", color: "#d63a2f" };
m.path("right_side", "Through the right side to the lungs", [[-30, 84, -10], [-30, 56, -10], [-30, 22, -5], [-28, -6, 0], [-14, -20, 10], [2, -32, 18], [12, -16, 26], [12, 4, 26], [12, 17, 19], [13, 34, 13], [13, 50, 2], [10, 56, -16]], "From the body into the right atrium, through the tricuspid valve into the right ventricle, and out through the pulmonary valve to the lungs.", { ...poor, through: ["superior_vena_cava", "right_atrium", "tricuspid_valve", "right_ventricle", "pulmonary_valve", "pulmonary_trunk"] });
m.path("from_below", "From the legs and the belly", [[-30, -84, -9], [-30, -62, -9], [-30, -36, -7], [-28, -8, 0]], "Blood from below the heart comes in through the inferior vena cava.", { ...poor, through: ["inferior_vena_cava", "right_atrium"] });
m.path("left_side", "Through the left side to the body", [[48, 34, -36], [32, 27, -34], [10, 12, -32], [14, -8, -22], [24, -24, -10], [32, -34, 0], [22, -14, 0], [10, 2, -5], [4, 10, -6], [-5, 26, -2], [-9, 44, 2], [-6, 62, -6], [4, 72, -24], [12, 66, -48], [14, 50, -62], [15, 34, -66]], "From the lungs into the left atrium, through the mitral valve into the left ventricle, and out through the aortic valve to the body.", { ...rich, through: ["pulmonary_veins", "left_atrium", "mitral_valve", "left_ventricle", "aortic_valve", "aorta"] });
await m.save({ folder: process.env.LAB_OUT });
