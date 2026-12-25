// A real brain in its parts, from the scans of BodyParts3D, in millimetres: x towards the person's left, y up, z to the front.
// Every fold is a node of its own inside its lobe, so a lobe comes off as one and a single fold can be lit up. The two halves
// have the same names with _left and _right.
import { anatomy, facing, together } from "./bodyparts3d.mjs";
import { Model } from "./kit.mjs";

const MIDDLE = [0, -80, 1555];
const m = new Model("brain", { unit: "mm" });
const look = (c) => m.look(c, { rough: 0.6 });
const LOBES = {
  frontal_lobe: ["#5b8fdc", { superior_frontal_gyrus: [1833, 1834, "#5b8fdc"], middle_frontal_gyrus: [1787, 1788, "#74a4e8"], inferior_frontal_gyrus: [1744, 1745, "#4a7dcb"], precentral_gyrus: [1800, 1801, "#2f5fb4"] }],
  parietal_lobe: ["#edbb45", { postcentral_gyrus: [1797, 1798, "#dc9a1f"], superior_parietal_lobule: [1835, 1836, "#f0c65a"], supramarginal_gyrus: [1841, 1842, "#eab83f"], angular_gyrus: [1732, 1733, "#f3d27c"] }],
  temporal_lobe: ["#58b06c", { superior_temporal_gyrus: [[1837, 1839], [1838, 1840], "#3f9a56"], middle_temporal_gyrus: [1789, 1790, "#62ba76"], inferior_temporal_gyrus: [1746, 1747, "#4fa766"], fusiform_gyrus: [1783, 1784, "#79c78a"], parahippocampal_gyrus: [1785, 1786, "#3f9a56"] }],
  occipital_lobe: ["#e2735f", { occipital_gyri: [1791, 1792, "#e2735f"] }],
};
const DEEP = {
  insula: [1748, 1749, "#a9b7cc"], cingulate_gyrus: [1739, 1740, "#c08fd0"], hippocampus: [1759, 1807, "#e0559a"], amygdala: [1753, 1829, "#a63b7c"], thalamus: [1782, 1827, "#f08a3c"], hypothalamus: [[1760, 1780], [1808, 1828], "#c9493b"],
  caudate_nucleus: [1754, 1802, "#39a9b8"], putamen: [1776, 1823, "#2b8a99"], globus_pallidus: [1757, 1805, "#7accd6"], fornix: [1756, 1804, "#f1e3a4"], lateral_ventricle: [1767, 1814, "#8fd0f2"], optic_nerve: [1772, 1819, "#f2d23c"],
};
const list = (x) => (Array.isArray(x) ? x : [x]);
const DENSE = { optic_nerve: 0.5, hippocampus: 0.7, amygdala: 1, thalamus: 0.8, caudate_nucleus: 0.7, hypothalamus: 1 };
const read = (ids, keep = 0.37) => together(list(ids).map((id) => anatomy(`FJ${id}`, MIDDLE, { keep, error: 0.012 })));
const meshes = {};
const put = (name, ids, color, parent, keep, options) => {
  meshes[name] = read(ids, keep);
  const { middle } = facing(meshes[name], [0, 1, 0]);
  m.part(name, meshes[name], look(color), { parent, at: middle, shade: 0.55, reach: 22, ...options });
};
for (const [i, side] of ["left", "right"].entries()) {
  for (const [lobe, [, gyri]] of Object.entries(LOBES)) {
    const group = `${lobe}_${side}`;
    const all = Object.values(gyri).flatMap((g) => list(g[i]));
    m.node(group, { at: facing(read(all, 0.1), [0, 1, 0]).middle });
    for (const [name, g] of Object.entries(gyri)) put(`${name}_${side}`, g[i], g[2], group);
  }
  for (const [name, d] of Object.entries(DEEP)) put(`${name}_${side}`, d[i], d[2], null, DENSE[name] ?? 0.35);
  put(`white_matter_${side}`, [1758, 1806][i], "#efe6d6", null, 0.18);
}
put("corpus_callosum", 1742, "#f6f0dd", null, 0.14);
put("optic_chiasm", [1771, 1818], "#e3bd1f", null, 1);
put("pituitary_gland", 1796, "#8a5bd1", null, 1);
put("pineal_gland", 1795, "#7d4a2c", null, 1);
m.node("cerebellum", { at: [0, -35, -45] });
put("cerebellum_left", 1781, "#9a7bd0", "cerebellum", 0.4);
put("cerebellum_right", 1830, "#9a7bd0", "cerebellum", 0.4);
m.node("brain_stem", { at: [0, -30, -5] });
put("midbrain", [1770, 1817, 1762, 1810, 1779, 1826], "#4bb5a4", "brain_stem", 0.35);
put("pons", [1775, 1822], "#2f9486", "brain_stem", 0.35);
put("medulla", [1769, 1831], "#7fcfc1", "brain_stem", 0.35);
put("inner_ventricles", [1730, 1731, 1738], "#8fd0f2", null, 0.7);

/* Names are on the person's left side, which is where the picture opens. */
const on = (name, dir, to) => facing(meshes[name], dir, to).point;
const mid = (name) => facing(meshes[name], [0, 1, 0]).middle;
const LEFT = [1, 0.15, 0.1], INNER = [-1, 0.1, 0.1];
const lobe = (name, title, gyrus, about, apart, dir = LEFT) => m.point(name, title, on(`${gyrus}_left`, dir), about, { node: `${name}_left`, apart, from: dir });
lobe("frontal_lobe", "Frontal lobe", "middle_frontal_gyrus", "Plans, decides and starts movements.", [38, 14, 50]);
lobe("parietal_lobe", "Parietal lobe", "supramarginal_gyrus", "Handles what you feel: touch, pressure, pain and where your body is.", [42, 52, -14]);
lobe("temporal_lobe", "Temporal lobe", "middle_temporal_gyrus", "Handles hearing, and has a big part in memory.", [72, -22, 4]);
lobe("occipital_lobe", "Occipital lobe", "occipital_gyri", "Handles what you see. It's at the back, far from the eyes.", [30, 0, -62], [0.8, 0.2, -0.6]);
const gyrus = (name, title, about, dir = LEFT, to) => m.point(name, title, on(`${name}_left`, dir, to), about, { node: `${name}_left`, from: dir });
gyrus("precentral_gyrus", "Precentral gyrus", "The motor cortex. Cells here tell the muscles to move, each stretch of it another part of the body.");
gyrus("postcentral_gyrus", "Postcentral gyrus", "The touch cortex. Each stretch of it feels another part of the body.");
gyrus("inferior_frontal_gyrus", "Inferior frontal gyrus", "Part of it is Broca's area, on the left side in most people. It helps to produce speech.");
gyrus("superior_temporal_gyrus", "Superior temporal gyrus", "Sound is worked out here. Its back part on the left helps to understand speech: Wernicke's area.");
gyrus("superior_frontal_gyrus", "Superior frontal gyrus", "The long fold along the top of the frontal lobe.", [0.5, 1, 0.4]);
gyrus("superior_parietal_lobule", "Superior parietal lobule", "The upper back part of the parietal lobe, behind the touch cortex.", [0.6, 1, -0.3]);
gyrus("cingulate_gyrus", "Cingulate gyrus", "A fold that arches over the corpus callosum, on the inner side of each half.", INNER);
m.point("cerebellum", "Cerebellum", on("cerebellum_left", [0.8, -0.1, -0.6]), "Compares the movement you wanted with the one you're making and corrects it. It keeps you in balance.", { node: "cerebellum", apart: [0, -42, -50], from: [0.8, -0.1, -0.6] });
m.point("brain_stem", "Brain stem", on("pons", [0.7, 0, 0.7]), "Joins the brain to the spinal cord. It has three parts: midbrain, pons and medulla.", { node: "brain_stem", apart: [0, -62, 10], from: [0.8, -0.1, 0.5] });
const deep = (name, title, about, apart, { node = `${name}_left`, at = mid(node), from = LEFT } = {}) => m.point(name, title, at, about, { node, ...(apart ? { apart } : {}), from });
deep("midbrain", "Midbrain", "Brings together what you see, hear and feel around you.", null, { node: "midbrain" });
deep("pons", "Pons", "The bridge between the cerebrum and the cerebellum.", null, { node: "pons", at: on("pons", [0.2, 0, 1]), from: [0.3, 0, 1] });
deep("medulla", "Medulla", "Keeps breathing, heartbeat and blood pressure going.", null, { node: "medulla" });
deep("corpus_callosum", "Corpus callosum", "A thick band of nerve fibres that joins the two halves.", [0, 78, 0], { node: "corpus_callosum", at: on("corpus_callosum", [0, 1, 0]), from: [0.7, 0.6, 0.3] });
deep("thalamus", "Thalamus", "Passes what the senses report on to the cortex. Only smell takes another way.", [22, 0, 0]);
deep("hypothalamus", "Hypothalamus", "Keeps the body in balance: temperature, hunger, thirst and hormones.", [14, -26, 18]);
deep("pituitary_gland", "Pituitary gland", "Hangs under the hypothalamus and sends out hormones that control other glands.", [0, -36, 24], { node: "pituitary_gland" });
deep("pineal_gland", "Pineal gland", "Makes melatonin, which tells the body that it's night.", null, { node: "pineal_gland" });
deep("hippocampus", "Hippocampus", "Turns what just happened into long-term memories.", [48, -24, 0]);
deep("amygdala", "Amygdala", "Gives what you live through its feeling, above all fear.", [48, -24, 14]);
deep("caudate_nucleus", "Caudate nucleus", "Part of the basal nuclei, which help to start and hold back movements.", [30, 26, 6]);
deep("putamen", "Putamen", "Part of the basal nuclei too. It gets its input from the cortex.", [48, 6, 6]);
deep("globus_pallidus", "Globus pallidus", "Where the basal nuclei send their signals out from, towards the thalamus.", [36, 0, 0]);
deep("insula", "Insula", "A part of the cortex hidden under the folds of the other lobes.", [58, 4, 10], { at: on("insula_left", LEFT) });
deep("lateral_ventricle", "Lateral ventricle", "A space filled with cerebrospinal fluid, one in each half.", [0, 40, 0]);
deep("optic_chiasm", "Optic chiasm", "Half of the fibres from each eye cross to the other side here.", null, { node: "optic_chiasm", from: [0.2, -1, 0.4] });
deep("optic_nerve", "Optic nerve", "Brings the signals from one eye.", null, { at: on("optic_nerve_left", [0.4, 0, 1]), from: [0.5, -0.5, 1] });
m.point("white_matter", "White matter", on("white_matter_left", [0.4, 1, 0.2]), "The wiring: nerve fibres that link the folds with each other and with the rest of the brain.", { node: "white_matter_left", from: [0.6, 0.8, 0.3] });

const back = on("occipital_gyri_left", [-0.2, 0, -1]);
const hand = on("precentral_gyrus_left", LEFT), touch = on("postcentral_gyrus_left", LEFT);
const inside = (p, k = 0.86) => [p[0] * k, p[1], p[2]];
m.path("seeing", "From the eye to the back of the brain", [on("optic_nerve_left", [0.4, 0, 1]), mid("optic_nerve_left"), mid("optic_chiasm"), [15, -5, 4], mid("thalamus_left").map((x, i) => x + [9, -3, -9][i]), [27, 0, -45], back.map((x, i) => x + [0, 0, 7][i])], "The signals go through the thalamus to the occipital lobe.", { carries: "What you see", color: "#d99a00", through: ["optic_nerve", "optic_chiasm", "thalamus", "occipital_lobe"] });
m.path("moving", "From the motor cortex to the muscles", [inside(hand), [27, 26, 4], [19, 8, 2], mid("midbrain").map((x, i) => x + [7, 0, 4][i]), mid("pons").map((x, i) => x + [4, 0, 4][i]), mid("medulla").map((x, i) => x + [2, 4, 2][i]), mid("medulla").map((x, i) => x + [-4, -14, 0][i])], "The fibres cross to the other side in the medulla, so the left half moves the right hand.", { carries: "The order to move", color: "#2f5fb4", through: ["precentral_gyrus", "midbrain", "pons", "medulla"] });
m.path("feeling", "From the skin to the touch cortex", [mid("medulla").map((x, i) => x + [-4, -14, -4][i]), mid("medulla").map((x, i) => x + [3, 2, -4][i]), mid("pons").map((x, i) => x + [6, 0, -10][i]), mid("midbrain").map((x, i) => x + [8, 0, -3][i]), mid("thalamus_left"), [28, 24, -14], inside(touch)], "What the skin feels stops at the thalamus and goes on to the parietal lobe.", { carries: "What you feel", color: "#c67f0a", through: ["medulla", "thalamus", "postcentral_gyrus"] });
await m.save({ folder: process.env.LAB_OUT });
