// A left eye cut from top to bottom, seen from its temple side: the half towards the nose, in millimetres, its middle at the
// origin and the light coming from -x. The wall's three coats are drawn about twice as thick as they are, to be seen.
// Sizes and facts: docs/design/lab3d-assets.md, "eye".
import { all, ball, behind, clamp, DEG, fbm, lerp, Model, plate, rod, smoothstep, THREE, tube, turned } from "./kit.mjs";

const R = 11.7; // the globe's radius
const LIMBUS = 5.85; // where the cornea meets the white
const CORNEA = 7.8; // its front's radius
const limbusX = -Math.sqrt(R * R - LIMBUS * LIMBUS);
const corneaX = limbusX + Math.sqrt(CORNEA * CORNEA - LIMBUS * LIMBUS);
/** A solid turned about the line of sight: [distance from it, x]. */
const about = (profile, n = 128) => turned(profile.map(([r, x]) => [r, -x]), n).rotate([0, 0, 90]);
const arc = (r, a0, a1, n, x = 0) => Array.from({ length: n + 1 }, (_, i) => {
  const a = lerp(a0, a1, i / n) * DEG;
  return [Math.max(0, r * Math.sin(a)), x - r * Math.cos(a)];
});
const eye = new Model("eye", { unit: "mm" });

// Angles are from the front of the line of sight. Coats run from the edge of the cornea to the back.
const front = Math.asin(LIMBUS / R) / DEG;
const coat = (outer, inner, from) => about([...arc(outer, from, 180, 80), ...arc(inner, 180, from, 80)]);
const nerveAngle = 15 * DEG; // the optic nerve leaves 15 degrees to the nose's side of the back
const nerveWay = new THREE.Vector3(Math.cos(nerveAngle), 0, -Math.sin(nerveAngle));
const along = (d) => nerveWay.clone().multiplyScalar(d).toArray();
const hole = rod(along(8), along(16), 0.95, 0.95, 48);

const sclera = coat(R, R - 1, front).subtract(hole);
const choroid = coat(R - 1, R - 1.45, 47).subtract(hole);
// The retina ends at the ora serrata and dips at the fovea, 5 degrees to the temple's side: in this half it's at the cut.
const retina = coat(R - 1.45, R - 1.95, 62).warp((p) => {
  const r = Math.hypot(...p);
  if (r > R - 1.6) return;
  const off = Math.hypot(p[1], p[2]);
  if (p[0] > 0 && off < 1.3) {
    const k = 1 + 0.028 * smoothstep(1.3, 0.1, off);
    p[0] *= k; p[1] *= k; p[2] *= k;
  }
}).subtract(rod(along(8), along(16), 0.8, 0.8, 48));
const cornea = about([...arc(CORNEA, 0, Math.asin(LIMBUS / CORNEA) / DEG, 40, corneaX), ...arc(CORNEA - 0.62, Math.asin(5.45 / (CORNEA - 0.62)) / DEG, 0, 40, corneaX - 0.0)]);

// The lens: flatter in front (radius 10) than behind (radius 6), 3.9 thick and 9 across.
const lensX = -7.05; // its front
const lensProfile = () => {
  const [half, a, b] = [4.5, 10, 6];
  const front = (r) => a - Math.sqrt(a * a - r * r);
  const back = (r) => 3.9 - (b - Math.sqrt(b * b - r * r));
  const pts = [];
  for (let i = 0; i <= 40; i++) pts.push([(half - 0.35) * (i / 40), lensX + front((half - 0.35) * (i / 40)) ]);
  const x0 = lensX + front(half - 0.35), x1 = lensX + back(half - 0.35);
  for (let i = 1; i < 12; i++) pts.push([half - 0.35 + 0.35 * Math.sin((i / 12) * Math.PI), lerp(x0, x1, (1 - Math.cos((i / 12) * Math.PI)) / 2)]);
  for (let i = 40; i >= 0; i--) pts.push([(half - 0.35) * (i / 40), lensX + back((half - 0.35) * (i / 40))]);
  return pts;
};
const lens = about(lensProfile());
const lensMid = lensX + 1.95;

const iris = about([[2, -7.62], [2.35, -7.86], [4, -8.02], [5.75, -8.12], [5.85, -7.75], [4, -7.55], [2.4, -7.4], [2, -7.45]], 160).warp((p) => {
  // The muscle's folds run out from the pupil.
  const r = Math.hypot(p[1], p[2]), a = Math.atan2(p[2], p[1]);
  if (p[0] < -7.65) p[0] += 0.05 * Math.sin(a * 46) * smoothstep(2.3, 3.2, r) * smoothstep(5.7, 4.6, r);
});
const ciliary = about([[5.72, -8.3], [7.2, -8.05], [8.9, -5.5], [9.55, -3.6], [9.35, -3.5], [8.2, -5.2], [6.9, -6.3], [6.1, -6.5], [5.75, -7.4]], 216).warp((p) => {
  const r = Math.hypot(p[1], p[2]), a = Math.atan2(p[2], p[1]);
  if (r < 8.4 && p[0] > -7.6) {
    const k = 1 + 0.035 * Math.cos(a * 72) * smoothstep(8.4, 6.6, r);
    p[1] *= k; p[2] *= k;
  }
});
const fibres = all(Array.from({ length: 61 }, (_, i) => {
  const a = Math.PI / 2 + 0.03 + (i / 60) * (Math.PI - 0.06);
  const at = (r, x) => [x, r * Math.sin(a), r * Math.cos(a)];
  return [rod(at(4.3, lensMid - 0.75), at(6.35, -7.0), 0.035, 0.035, 6), rod(at(4.32, lensMid + 0.35), at(6.75, -6.55), 0.035, 0.035, 6)];
}).flat());
const vitreous = about([...arc(R - 2.02, 60, 180, 60), [0, lensX + 4.1], [2, lensX + 3.75], [3.6, lensX + 2.95], [4.6, lensX + 2.5], [6.2, -5.6], [7.6, -5.2]], 96);

const nerve = rod(along(10.6), along(18), 0.78, 1.45, 48);
const sheath = rod(along(11.1), along(17), 2.0, 2.0, 48).subtract(rod(along(10), along(19), 1.5, 1.5, 48)).add(rod(along(11), along(12.1), 2.5, 2.0, 48).subtract(rod(along(10), along(13), 1.5, 1.5, 48)));

// The eight-branched look of a retina through an ophthalmoscope: vessels fan out from the disc and curve round the macula.
const disc = new THREE.Vector3(Math.cos(nerveAngle), 0, -Math.sin(nerveAngle));
const onRetina = (up, out, r = R - 1.98) => {
  // `up` and `out` in degrees from the disc, over the inside of the retina.
  const a = Math.atan2(disc.z, disc.x) - out * DEG;
  return [r * Math.cos(up * DEG) * Math.cos(a), r * Math.sin(up * DEG), r * Math.cos(up * DEG) * Math.sin(a)];
};
const vessel = (points, w) => tube(points.map(([u, o]) => onRetina(u, o)), (k) => lerp(w, w * 0.35, k), { n: 8, steps: points.length * 6 });
const ARCADE = [
  [[3, 0.5], [14, -2], [30, -9], [44, -13.5], [58, -14]], [[3, 1.5], [13, 6], [27, 20], [38, 38], [44, 58]],
  [[8, 1], [20, 8], [34, 12], [52, 20], [66, 30]], [[2, 3], [5, 14], [10, 28], [12, 44]],
];
const tree = (flip, shift, w) => all(ARCADE.map((v, i) => vessel(v.map(([u, o], k) => [(u + (k ? shift : shift * 0.3)) * flip, o + (k ? shift * 0.6 : 0)]), w * (i === 3 ? 0.7 : 1))));
const inside = ball(R - 1.9, 96);
const clip = (m) => behind(m.intersect(inside), -0.02);

// The rectus muscles take hold about 7 mm behind the cornea's edge and run back towards the point of the orbit.
const muscle = (flip) => {
  const line = new THREE.CatmullRomCurve3([[-4.6, 10.85], [-1, 11.78], [4, 12.1], [9, 11.4], [14, 9.9], [19, 8]].map(([x, y]) => new THREE.Vector3(x, y, 0)));
  const at = Array.from({ length: 41 }, (_, i) => [line.getPointAt(i / 40), line.getTangentAt(i / 40), lerp(0.12, 1.05, smoothstep(0, 0.55, i / 40)) * lerp(1, 0.75, smoothstep(0.8, 1, i / 40))]);
  const side = (k) => at.map(([c, t, w]) => [c.x - t.y * w * k, (c.y + t.x * w * k) * flip]);
  // About 10 mm wide and rounded at its edges, so the cut shows its thickness.
  return plate([...side(1), ...side(-1).reverse()], 9.4, 24).warp((p) => {
    const k = clamp(Math.abs(p[2]) / 4.7);
    const x = clamp((p[0] + 4.6) / 23);
    const mid = line.getPointAt(x).y * flip;
    p[1] = mid + (p[1] - mid) * Math.sqrt(1 - k * k * 0.92) - flip * 0.42 * k * k * 4.7 * (1 - x);
  });
};

const L = {
  sclera: eye.look("#efe9dc", { rough: 0.5 }),
  choroid: eye.look("#7a2f2a", { rough: 0.7 }),
  retina: eye.look("#f0a35e", { rough: 0.6 }),
  cornea: eye.look("#a9d6ee", { rough: 0.08, opacity: 0.62 }), // clear, but still a thing to see and tap: the lab counts anything under 0.6 as out of sight
  iris: eye.look("#ffffff", { rough: 0.55 }),
  lens: eye.look("#f6e3a8", { rough: 0.12, opacity: 0.72 }),
  ciliary: eye.look("#b4574a", { rough: 0.6 }),
  fibres: eye.look("#efe9dc", { rough: 0.6 }),
  jelly: eye.look("#cfe6ee", { rough: 0.1, opacity: 0.16 }),
  nerve: eye.look("#f2c14b", { rough: 0.6 }),
  sheath: eye.look("#d9cdb8", { rough: 0.65 }),
  artery: eye.look("#cf3b2e", { rough: 0.5 }),
  vein: eye.look("#7a2438", { rough: 0.5 }),
  muscle: eye.look("#c4544c", { rough: 0.65 }),
};
eye.part("sclera", behind(sclera), L.sclera, { shade: 0.35, tint: (p) => (Math.hypot(...p) > R - 0.1 && fbm(p[0] * 0.5, p[1] * 0.5, p[2] * 0.5) > 0.4 ? "#f7e9e2" : "#ffffff") });
eye.part("choroid", behind(choroid), L.choroid, { shade: 0.35 });
eye.part("retina", behind(retina), L.retina, {
  shade: 0.3,
  tint: (p) => {
    const spot = Math.hypot(p[1], p[2]);
    return p[0] > 0 && Math.hypot(...p) < R - 1.7 ? `#${new THREE.Color("#d98a4e").lerp(new THREE.Color("#ffffff"), smoothstep(0.4, 3.2, spot)).getHexString()}` : "#ffffff";
  },
});
eye.part("optic_disc", behind(ball(1.02, 40).scale([0.12, 1, 1]).rotate([0, 15, 0]).translate(along(R - 1.98))), eye.look("#fbe3a6", { rough: 0.6 }), { shade: 0, parent: "retina" });
eye.part("retinal_arteries", clip(tree(1, 0, 0.17).add(tree(-1, 0, 0.17))), L.artery, { shade: 0, parent: "retina" });
eye.part("retinal_veins", clip(tree(1, 5, 0.22).add(tree(-1, 5, 0.22))), L.vein, { shade: 0, parent: "retina" });
eye.part("optic_nerve", nerve, L.nerve, { shade: 0.2 });
eye.part("nerve_sheath", sheath, L.sheath, { shade: 0.4, parent: "optic_nerve" });
eye.part("ciliary_body", behind(ciliary), L.ciliary, { shade: 0.5, reach: 2 });
eye.part("zonules", fibres, L.fibres, { shade: 0, parent: "ciliary_body" });
eye.part("lens", behind(lens), L.lens, { at: [lensMid, 0, 0], shade: 0 });
eye.part("iris", behind(iris), L.iris, {
  shade: 0.4, reach: 1.5,
  tint: (p) => {
    const r = Math.hypot(p[1], p[2]), a = Math.atan2(p[2], p[1]);
    if (p[0] > -7.62) return "#4a2c22"; // its back is dark
    const c = new THREE.Color("#8fb7cf").lerp(new THREE.Color("#3d6f96"), clamp(0.5 + 0.7 * fbm(a * 9, r * 0.8, 3)));
    return `#${c.lerp(new THREE.Color("#c79a5a"), 0.7 * smoothstep(3.1, 2.2, r)).lerp(new THREE.Color("#274a66"), smoothstep(5, 5.8, r)).getHexString()}`;
  },
});
eye.part("cornea", behind(cornea), L.cornea, { shade: 0 });
eye.part("vitreous_body", behind(vitreous), L.jelly, { shade: 0 });
eye.part("superior_rectus", behind(muscle(1)), L.muscle, { shade: 0.2 });
eye.part("inferior_rectus", behind(muscle(-1)), L.muscle, { shade: 0.2 });


const cut = [0, 0, 1];
eye.point("cornea", "Cornea", [corneaX - 7.5, 0, 0], "The clear window at the front. It bends the light more than any other part of the eye, and it does so without moving.", { node: "cornea", apart: [-13, 0, 0], from: [-0.6, 0.25, 1] });
eye.point("aqueous_humour", "Aqueous humour", [-9.4, 1.4, -1], "Watery fluid that fills the space behind the cornea. It feeds the cornea and the lens, which have no blood vessels.", { from: cut });
eye.point("iris", "Iris", [-8, 4.1, 0], "The coloured ring. Its small muscles make the pupil smaller in bright light and larger in the dark.", { node: "iris", apart: [-10, 0, 0], from: [-1, 0.2, 0.7] });
eye.point("pupil", "Pupil", [-7.7, 0, -0.4], "The opening in the middle of the iris. Light gets into the back of the eye only through here.", { from: [-1, 0.1, 0.5] });
eye.point("lens", "Lens", [lensMid, 0, 0], "Clear and elastic. It gets rounder for near things and flatter for far ones, so the picture on the retina stays sharp.", { node: "lens", apart: [-7, 0, 0], from: [-0.4, 0.2, 1] });
eye.point("ciliary_body", "Ciliary body", [-6.6, 7.6, 0], "A ring of muscle around the lens. When it tightens, the fibres that hold the lens go slack and the lens gets rounder.", { node: "ciliary_body", apart: [-3.5, 0, 0], from: cut });
eye.point("zonules", "Zonular fibres", [-6.7, 5.4, 0], "Fine threads between the ciliary body and the lens. They hold the lens in place and pull it flat.", { node: "zonules", from: cut });
eye.point("vitreous_body", "Vitreous body", [2, 0, 0], "Clear jelly that fills the eye behind the lens and keeps its round shape.", { node: "vitreous_body", apart: [1, 0, 0], from: cut });
eye.point("retina", "Retina", [3.6, 8.94, 0], "The inner coat. Its rods and cones turn light into nerve signals.", { node: "retina", apart: [11, 0, 0], from: [-0.5, 0, 1] });
eye.point("fovea", "Fovea", [R - 1.75, 0, -0.1], "A small dip in the middle of the retina, packed with cones. You see the finest detail with it, so you turn your eyes until things fall here.", { from: [-1, 0.1, 0.7] });
eye.point("choroid", "Choroid", [-1.6, -10.35, 0], "The middle coat, full of blood vessels that feed the retina.", { node: "choroid", apart: [16, 0, 0], from: cut });
eye.point("sclera", "Sclera", [-3.4, -10.66, 0], "The white of the eye: a tough outer coat that keeps its shape. The muscles that turn the eye hold on to it.", { node: "sclera", apart: [21, 0, 0], from: cut });
eye.point("optic_disc", "Optic disc", along(R - 2), "Where the nerve fibres leave the eye. There are no rods or cones here, so this is the blind spot.", { node: "optic_disc", from: [-1, 0.1, 0.7] });
eye.point("optic_nerve", "Optic nerve", along(17.8), "The cable of nerve fibres that carries the signals from the retina to the brain.", { node: "optic_nerve", apart: [26, 0, -1], from: [0.6, 0.2, 1] });
eye.point("superior_rectus", "Superior rectus", [8, 11.6, 0], "One of six muscles that turn the eye. This one turns it up.", { node: "superior_rectus", apart: [21, 5, 0], from: cut });
eye.point("inferior_rectus", "Inferior rectus", [8, -11.6, 0], "One of six muscles that turn the eye. This one turns it down.", { node: "inferior_rectus", apart: [21, -5, 0], from: cut });

// Rays as they bend: most at the cornea, a little more in the lens, and together on the retina.
const ray = (y0, y1) => [[-34, y0, 0], [-23, lerp(y0, y1, 0.02) , 0], [corneaX - Math.sqrt(CORNEA ** 2 - y1 ** 2), y1, 0], [lensX + 0.1, y1 * 0.74, 0], [lensX + 3.8, y1 * 0.58, 0]];
eye.path("light_from_afar", "Light from a far point", [...ray(0, 0), [R - 1.9, 0, 0]], "Straight in through the cornea, the pupil and the lens to the fovea.", { carries: "Light", color: "#f2b705", through: ["cornea", "aqueous_humour", "pupil", "lens", "vitreous_body", "fovea"] });
eye.path("light_from_above", "Light from the top of what you look at", [[-30, 9.6, 0], [-20, 5.9, 0], [-12.6, 2.05, 0], [-7.2, 0.3, 0], [-3.4, -0.62, 0], [3, -2.45, 0], [9.05, -4.1, 0]], "Light from above crosses over in the lens and lands low on the retina, so the picture there is upside down.", { carries: "Light", color: "#d64533", through: ["cornea", "pupil", "lens"] });
eye.path("light_from_below", "Light from the bottom of what you look at", [[-30, -9.6, 0], [-20, -5.9, 0], [-12.6, -2.05, 0], [-7.2, -0.3, 0], [-3.4, 0.62, 0], [3, 2.45, 0], [9.05, 4.1, 0]], "Light from below lands high on the retina.", { carries: "Light", color: "#2f6fd0", through: ["cornea", "pupil", "lens"] });
eye.path("signal_to_brain", "From the retina to the brain", [[R - 2, 0, -0.2], [9.65, 0, -1.4], along(R - 1.9), along(13), along(18.4)], "Signals run over the inside of the retina to the optic disc and out along the optic nerve.", { carries: "Nerve signals", color: "#7a4bd6", through: ["fovea", "optic_disc", "optic_nerve"] });

await eye.save({ folder: process.env.LAB_OUT });
