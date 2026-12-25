// Two turns of B-DNA in nanometres: 21 base pairs, upright. The bases are flat plates with the true outlines of their rings
// (the standard reference frame of Olson et al. 2001), the phosphates sit where fibre diffraction puts them, and so the two
// grooves come out as they are. Every nucleotide is a node of its own, so a script can open the helix pair by pair.
// The letters are the start of the gene for the beta chain of human haemoglobin (NCBI NM_000518.5).
import { all, ball, CrossSection, DEG, Model, plate, rod, THREE, tube } from "./kit.mjs";

const m = new Model("dna");
const LETTERS = "ATGGTGCATCTGACTCCTGAG";
const N = LETTERS.length, RISE = 0.332, TWIST = 360 / 10.5;
const PARTNER = { A: "T", T: "A", G: "C", C: "G" };
// In a pair's own frame, in ångströms: x towards the major groove, y towards the first strand, z along it, 5' to 3'.
const BASES = {
  A: { C1: [-2.479, 5.346], N9: [-1.291, 4.498], C8: [0.024, 4.897], N7: [0.877, 3.902], C5: [0.071, 2.771], C6: [0.369, 1.398], N6: [1.611, 0.909], N1: [-0.668, 0.532], C2: [-1.912, 1.023], N3: [-2.32, 2.29], C4: [-1.267, 3.124] },
  G: { C1: [-2.477, 5.399], N9: [-1.289, 4.551], C8: [0.023, 4.962], N7: [0.87, 3.969], C5: [0.071, 2.833], C6: [0.424, 1.46], O6: [1.554, 0.955], N1: [-0.7, 0.641], C2: [-1.999, 1.087], N2: [-2.949, 0.139], N3: [-2.342, 2.364], C4: [-1.265, 3.177] },
  C: { C1: [-2.477, 5.402], N1: [-1.285, 4.542], C2: [-1.472, 3.158], O2: [-2.628, 2.709], N3: [-0.391, 2.344], C4: [0.837, 2.868], N4: [1.875, 2.027], C5: [1.056, 4.275], C6: [-0.023, 5.068] },
  T: { C1: [-2.481, 5.354], N1: [-1.284, 4.5], C2: [-1.462, 3.135], O2: [-2.562, 2.608], N3: [-0.298, 2.407], C4: [0.994, 2.897], O4: [1.944, 2.119], C5: [1.106, 4.338], C7: [2.466, 4.961], C6: [-0.024, 5.057] },
};
const RINGS = { A: [["N9", "C8", "N7", "C5", "C4"], ["C4", "C5", "C6", "N1", "C2", "N3"]], G: [["N9", "C8", "N7", "C5", "C4"], ["C4", "C5", "C6", "N1", "C2", "N3"]], C: [["N1", "C2", "N3", "C4", "C5", "C6"]], T: [["N1", "C2", "N3", "C4", "C5", "C6"]] };
const ARMS = { A: [["C6", "N6"]], G: [["C6", "O6"], ["C2", "N2"]], C: [["C4", "N4"], ["C2", "O2"]], T: [["C4", "O4"], ["C2", "O2"], ["C5", "C7"]] };
const BONDS = { AT: [["N6", "O4"], ["N1", "N3"]], GC: [["O6", "N4"], ["N1", "N3"], ["N2", "O2"]] };
const P = [8.91 * Math.cos(85 * DEG), 8.91 * Math.sin(85 * DEG), -2.08]; // the phosphate on the 5' side of its sugar

/** A place in pair i's frame (ångströms) in the model: y up, nanometres. `other` is the second strand, turned over. */
const frame = (i) => new THREE.Matrix4().makeRotationZ(i * TWIST * DEG).setPosition(0, 0, (i - (N - 1) / 2) * RISE * 10);
const UPRIGHT = new THREE.Matrix4().makeRotationX(-90 * DEG).scale(new THREE.Vector3(0.1, 0.1, 0.1));
const at = (i, [x, y, z = 0], other = false) => new THREE.Vector3(x, other ? -y : y, other ? -z : z).applyMatrix4(frame(i)).applyMatrix4(UPRIGHT).toArray();

const L = {
  A: m.look("#3f9f63", { rough: 0.5, name: "adenine" }), T: m.look("#e0604a", { rough: 0.5, name: "thymine" }), G: m.look("#f0b429", { rough: 0.5, name: "guanine" }), C: m.look("#3b78d8", { rough: 0.5, name: "cytosine" }),
  one: m.look("#3a4766", { rough: 0.45, name: "backbone_1" }), two: m.look("#8b98b5", { rough: 0.45, name: "backbone_2" }), sugar: m.look("#d8dbe3", { rough: 0.5, name: "sugar" }), bond: m.look("#8b93a7", { rough: 0.6, name: "bond" }),
};
/** A base as a plate, lying in its pair's plane. */
const baseShape = (letter) => {
  const a = BASES[letter];
  const ring = (names) => CrossSection.evenOdd([names.map((n) => a[n])]);
  const flat = CrossSection.union(RINGS[letter].map(ring)).offset(0.32, "Round", 2, 24);
  const arms = ARMS[letter].map(([from, to]) => CrossSection.hull([CrossSection.circle(0.3, 16).translate(a[from]), CrossSection.circle(0.36, 20).translate(a[to])]));
  const foot = RINGS[letter][0][0];
  const link = CrossSection.hull([CrossSection.circle(0.26, 16).translate(a[foot]), CrossSection.circle(0.26, 16).translate(a.C1)]);
  return plate(CrossSection.union([flat, ...arms, link]), 1.15);
};
const shapes = Object.fromEntries(Object.keys(BASES).map((l) => [l, baseShape(l)]));
const stand = (solid, i, other) => {
  const t = UPRIGHT.clone().multiply(frame(i));
  if (other) t.multiply(new THREE.Matrix4().makeRotationX(Math.PI)); // y and z both turn over
  return solid.transform(t.elements);
};
const no = (i) => String(i + 1).padStart(2, "0");
m.node("strand_1");
m.node("strand_2");
for (let i = 0; i < N; i++) {
  for (const other of [false, true]) {
    const letter = other ? PARTNER[LETTERS[i]] : LETTERS[i];
    const strand = other ? 2 : 1, step = other ? -1 : 1;
    const name = `strand_${strand}_${no(i)}`;
    const c1 = at(i, [...BASES[letter].C1], other);
    m.node(name, { parent: `strand_${strand}`, at: at(i, [0, 5.4, 0], other) });
    m.part(name, stand(shapes[letter], i, other), L[letter], { sharp: 40, shade: 0 });
    // The backbone from this phosphate to the next: the last one of a strand stops at its sugar.
    const here = at(i, P, other), next = at(i + step, P, other);
    const last = other ? i === 0 : i === N - 1;
    const mid = at(i + step * 0.5, [P[0], P[1], P[2]], other);
    const middle = new THREE.Vector3(...mid);
    const rope = last ? [here, at(i + step * 0.25, P, other), middle.toArray()] : [here, at(i + step * 0.25, P, other), middle.toArray(), at(i + step * 0.75, P, other), next];
    m.part(name, tube(rope, 0.085, { n: 12, steps: 10 }), strand === 1 ? L.one : L.two, { sharp: 60, shade: 0 });
    m.part(name, ball(0.155, 20).translate(here), strand === 1 ? L.one : L.two, { shade: 0 });
    // The sugar, a five-sided plate between the backbone and the base.
    const sugar = new THREE.Vector3(...c1).lerp(middle, 0.42);
    const pentagon = plate(CrossSection.evenOdd([Array.from({ length: 5 }, (_, k) => [0.125 * Math.cos(k * 72 * DEG), 0.125 * Math.sin(k * 72 * DEG)])]).offset(0.03, "Round", 2, 16), 0.075);
    const out = middle.clone().sub(new THREE.Vector3(...c1)).normalize();
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(out, new THREE.Vector3().crossVectors(new THREE.Vector3().crossVectors(out, new THREE.Vector3(0, 1, 0)).normalize(), out).normalize(), new THREE.Vector3().crossVectors(out, new THREE.Vector3(0, 1, 0)).normalize()));
    m.part(name, all([pentagon.transform(new THREE.Matrix4().compose(sugar, q, new THREE.Vector3(1, 1, 1)).elements), rod(c1, sugar.toArray(), 0.034, 0.034, 10), rod(sugar.toArray(), middle.toArray(), 0.034, 0.034, 10)]), L.sugar, { sharp: 35, shade: 0 });
  }
  const pair = "AG".includes(LETTERS[i]) ? LETTERS[i] + PARTNER[LETTERS[i]] : PARTNER[LETTERS[i]] + LETTERS[i];
  const dashes = BONDS[pair].flatMap(([from, to]) => {
    const purineFirst = pair[0] === LETTERS[i];
    const [a, b] = [at(i, BASES[pair[0]][from], !purineFirst), at(i, BASES[pair[1]][to], purineFirst)].map((v) => new THREE.Vector3(...v));
    return [0.3, 0.44, 0.58].map((k) => rod(a.clone().lerp(b, k).toArray(), a.clone().lerp(b, k + 0.09).toArray(), 0.02, 0.02, 8));
  });
  m.part(`bonds_${no(i)}`, all(dashes), L.bond, { shade: 0, at: at(i, [0, 0, 0]) });
}

const find = (letter, from) => LETTERS.indexOf(letter, from);
const middleOf = (letter, i, other = false) => {
  const ring = RINGS[letter].flat().map((n) => BASES[letter][n]);
  return at(i, [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length, 0], other);
};
const side = [0.3, 0.1, 1];
const [a, g, t, c] = [find("A", 8) === -1 ? 0 : 12, 11, 10, 9];
const base = (name, label, letter, i, about) => m.point(name, label, middleOf(letter, i), about, { node: `strand_1_${no(i)}`, from: side });
base("adenine", "Adenine (A)", LETTERS[a], a, "One of the four bases. It always pairs with thymine.");
base("thymine", "Thymine (T)", LETTERS[t], t, "One of the four bases. It always pairs with adenine.");
base("guanine", "Guanine (G)", LETTERS[g], g, "One of the four bases. It always pairs with cytosine.");
base("cytosine", "Cytosine (C)", LETTERS[c], c, "One of the four bases. It always pairs with guanine.");
m.point("base_pair", "Base pair", at(15, [0, 0, 0]), "Two bases joined across the middle: A with T, or G with C. One side tells you the other, and that's how DNA can be copied.", { node: `bonds_${no(15)}` });
m.point("hydrogen_bonds", "Hydrogen bonds", at(17, [0, 0, 0]), "The weak bonds between two bases: two between A and T, three between G and C. Together they hold the strands, yet they let go when DNA is copied or read.", { node: `bonds_${no(17)}` });
m.point("phosphate", "Phosphate", at(13, P), "It links one sugar to the next. Phosphates and sugars take turns along the outside and make the backbone.");
m.point("sugar", "Sugar", new THREE.Vector3(...at(7, [...BASES[LETTERS[7]].C1])).lerp(new THREE.Vector3(...at(7.5, P)), 0.42).toArray(), "Deoxyribose, a ring of five atoms. It carries a base on one side and joins the backbone on the other. It's the D in DNA.");
const strandAt = (i) => at(i, P);
m.point("first_strand", "First strand", strandAt(18), "The dark backbone. Its direction, 5' to 3', goes up.", { node: "strand_1", apart: [0, 0, 1.6] });
m.point("second_strand", "Second strand", at(3, P, true), "The light backbone. It runs the other way, from the top down.", { node: "strand_2", apart: [0, 0, -1.6] });
/** Between the two backbones on the groove's side: where the gap is widest, at the front. */
const groove = (x, near) => {
  let best = null;
  for (let i = 2; i < N - 2; i += 0.1) {
    const p = at(i, [x, 0, 0]);
    if (Math.abs(p[1] - near) < 1.8 && (!best || p[2] > best[2])) best = p;
  }
  return best;
};
m.point("major_groove", "Major groove", groove(9, 0.9), "The wider gap, about 2.2 nm. The edges of the bases show here, and many proteins read the letters through it.");
m.point("minor_groove", "Minor groove", groove(-9, -0.9), "The narrower gap, about 1.2 nm.");
m.path("up_the_first_strand", "Along the first strand, 5' to 3'", Array.from({ length: N * 2 }, (_, i) => at(i / 2, P)), "The way a strand is read and the way a new one grows.", { color: "#5b3fd6" });
m.path("down_the_second_strand", "Along the second strand, 5' to 3'", Array.from({ length: N * 2 }, (_, i) => at(N - 1 - i / 2, P, true)), "The second strand runs the opposite way.", { color: "#5b3fd6" });
m.path("axis", "Through the middle", [at(-1.5, [0, 0, 0]), at(N / 2, [0, 0, 0]), at(N + 0.5, [0, 0, 0])], "The line the two strands wind around. One full turn is 10.5 pairs and about 3.5 nm.");
await m.save({ folder: process.env.LAB_OUT });
