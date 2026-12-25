// Twelve molecules side by side, in ångströms, with their atoms where PubChem's 3D structures put them; table salt is a piece
// of its crystal. Each molecule is a node, and so is each atom in it (water_o1, water_h1), so a script can take one out,
// turn it or measure an angle. LAB_PUBCHEM is the folder with the SDF files (README.md).
import { readFileSync } from "node:fs";
import path from "node:path";
import { ball, Manifold, Model, THREE } from "./kit.mjs";

const folder = process.env.LAB_PUBCHEM;
if (!folder) throw new Error("Set LAB_PUBCHEM to the folder with the SDF files: tools/models/build/README.md");
const m = new Model("molecules");
const ATOMS = { // drawn smaller than they are in a molecule, so the bonds show
  H: ["#f3f4f6", 0.36], C: ["#3c4454", 0.52], N: ["#3a6fd8", 0.51], O: ["#dc4a3d", 0.5], Na: ["#8a63c9", 0.55], Cl: ["#4fae62", 0.86],
};
const looks = Object.fromEntries(Object.entries(ATOMS).map(([k, [c]]) => [k, m.look(c, { rough: 0.38, name: k })]));
const stick = m.look("#a9b0bf", { rough: 0.5, name: "bond" });
const read = (name) => {
  const lines = readFileSync(path.join(folder, `${name}.sdf`), "utf8").split("\n");
  const [atoms, bonds] = [Number(lines[3].slice(0, 3)), Number(lines[3].slice(3, 6))];
  return {
    atoms: lines.slice(4, 4 + atoms).map((l) => ({ kind: l.slice(31, 34).trim(), at: new THREE.Vector3(Number(l.slice(0, 10)), Number(l.slice(10, 20)), Number(l.slice(20, 30))) })),
    bonds: lines.slice(4 + atoms, 4 + atoms + bonds).map((l) => [Number(l.slice(0, 3)) - 1, Number(l.slice(3, 6)) - 1, Number(l.slice(6, 9))]),
  };
};
/** Turned so its widest side lies across and its flat side faces the student. */
function facing(atoms) {
  const mid = atoms.reduce((s, a) => s.add(a.at), new THREE.Vector3()).divideScalar(atoms.length);
  for (const a of atoms) a.at.sub(mid);
  // The way in which the atoms spread the most, by repeated multiplication; then the most of what is left.
  const spread = (without) => {
    let v = new THREE.Vector3(0.61, 0.53, 0.59);
    for (let i = 0; i < 200; i++) {
      const next = new THREE.Vector3();
      for (const a of atoms) next.addScaledVector(a.at, a.at.dot(v));
      for (const w of without) next.addScaledVector(w, -next.dot(w));
      if (next.length() < 1e-6) {
        next.set(0, 1, 0);
        for (const w of without) next.addScaledVector(w, -next.dot(w));
        if (next.length() < 1e-3) next.set(0, 0, 1);
      }
      v = next.normalize();
    }
    return v;
  };
  const x = spread([]), y = spread([x]), z = new THREE.Vector3().crossVectors(x, y);
  const back = new THREE.Matrix4().makeBasis(x, y, z).invert();
  for (const a of atoms) a.at.applyMatrix4(back);
}
const salt = () => {
  const d = 2.82; // half the crystal's repeat of 5.64
  const atoms = [], bonds = [];
  for (let i = 0; i < 27; i++) {
    const c = [i % 3, Math.floor(i / 3) % 3, Math.floor(i / 9)];
    atoms.push({ kind: (c[0] + c[1] + c[2]) % 2 ? "Na" : "Cl", at: new THREE.Vector3(...c.map((k) => (k - 1) * d)) });
    [1, 3, 9].forEach((step, k) => c[k] < 2 && bonds.push([i, i + step, 1]));
  }
  // Seen a little from above and from the side, so it's a cube and not a square.
  const tip = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.38, -0.5, 0));
  for (const a of atoms) a.at.applyMatrix4(tip);
  return { atoms, bonds };
};
const SET = [
  ["water", "Water, H₂O", "Two hydrogens on one oxygen, bent at 104.5 degrees. The bend gives it a positive and a negative side, and that's why water dissolves so much."],
  ["carbon_dioxide", "Carbon dioxide, CO₂", "One carbon between two oxygens in a straight line, with double bonds. You breathe it out, and plants build sugar from it."],
  ["oxygen", "Oxygen, O₂", "Two oxygens with a double bond. It's about a fifth of the air."],
  ["nitrogen", "Nitrogen, N₂", "Two nitrogens with a triple bond, which is very hard to break. It's about four fifths of the air."],
  ["methane", "Methane, CH₄", "One carbon with four hydrogens at the corners of a tetrahedron, 109.5 degrees apart. Natural gas is mostly methane."],
  ["ammonia", "Ammonia, NH₃", "A low pyramid: three hydrogens and a pair of electrons that takes up the room on the fourth side. Most of it goes into fertiliser."],
  ["ethene", "Ethene, C₂H₄", "Two carbons with a double bond, all six atoms in one plane. Polythene is made from it, and ripening fruit gives it off."],
  ["ethanol", "Ethanol, C₂H₅OH", "The alcohol in drinks. Its OH end mixes with water."],
  ["benzene", "Benzene, C₆H₆", "A flat ring of six carbons. Its bonds are all the same length, somewhere between single and double."],
  ["glucose", "Glucose, C₆H₁₂O₆", "The sugar cells burn for energy, here in the ring shape it mostly has in water."],
  ["caffeine", "Caffeine, C₈H₁₀N₄O₂", "The molecule in coffee and tea that keeps you awake. It blocks the receptors that would make you sleepy."],
  ["salt", "Table salt, NaCl", "Sodium and chloride ions take turns in every direction. There is no single salt molecule, only a crystal that goes on and on."],
];
const COLUMNS = 4, WIDE = 9.6, ROWS = [8.4, 3.6, -4.2]; // the small ones close together, the large ones below
SET.forEach(([name, label, about], i) => {
  const { atoms, bonds } = name === "salt" ? salt() : read(name);
  if (name !== "salt") facing(atoms);
  if (name === "water" && atoms[1].at.y > atoms[0].at.y) atoms.forEach((a) => a.at.multiply(new THREE.Vector3(-1, -1, 1)));
  const home = new THREE.Vector3(((i % COLUMNS) - (COLUMNS - 1) / 2) * WIDE, ROWS[Math.floor(i / COLUMNS)], 0);
  m.node(name, { at: home.toArray() });
  const high = home.y + Math.max(...atoms.map((a) => a.at.y + ATOMS[a.kind][1])); // the name goes above
  const count = {};
  for (const a of atoms) {
    const k = a.kind.toLowerCase();
    count[k] = (count[k] ?? 0) + 1;
    a.name = `${name}_${k}${count[k]}`;
    m.again(a.name, a.kind, () => ball(ATOMS[a.kind][1], 44), looks[a.kind], { parent: name, at: a.at.clone().add(home).toArray() });
  }
  bonds.forEach(([p, q, order], k) => {
    const [u, v] = [atoms[p].at, atoms[q].at];
    const way = v.clone().sub(u), length = way.length();
    way.normalize();
    // Second and third bonds lie beside the first, in the plane that faces the student.
    const beside = new THREE.Vector3().crossVectors(way, new THREE.Vector3(0, 0, 1)).normalize();
    const turn = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), way));
    const thin = name === "salt" ? 0.07 : order === 1 ? 0.115 : 0.085;
    for (let n = 0; n < order; n++) {
      const off = (n - (order - 1) / 2) * 0.27;
      const mid = u.clone().lerp(v, 0.5).addScaledVector(beside, off).add(home);
      m.again(`${name}_bond${k + 1}${order > 1 ? `_${n + 1}` : ""}`, `stick ${thin} ${length.toFixed(2)}`, () => Manifold.cylinder(length, thin, thin, 20, true), stick, { parent: name, at: mid.toArray(), turn: [turn.x, turn.y, turn.z].map((r) => (r * 180) / Math.PI) });
    }
  });
  m.point(name, label, [home.x, high, home.z], about, { node: name, from: [0, 0, 1] });
});
await m.save({ folder: process.env.LAB_OUT });
