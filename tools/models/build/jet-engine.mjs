// A turbofan like the ones under an airliner's wings, in metres: the air comes from the left. The casings and the still
// vanes are cut open at the front; the two spools that turn are whole. The spools are nodes with their pivot on the shaft's
// line (x), and the file carries them turning as an animation. Its proportions follow a CFM56-7B: a fan 1.55 m across, one
// fan stage and three booster stages on the low-pressure shaft, nine compressor stages, one high-pressure turbine stage and
// four low-pressure ones.
import { all, DEG, lerp, Model, plate, rod, smoothstep, THREE, tube, turnedX } from "./kit.mjs";

const m = new Model("jet-engine", { unit: "m" });
const front = (s) => s.trimByPlane([0, 0, -1], 0);
const L = {
  fan: m.look("#39465f", { rough: 0.34, metal: 0.45 }),
  tip: m.look("#e9ecf0", { rough: 0.35, metal: 0.3 }),
  low: m.look("#2f7fd6", { rough: 0.42, metal: 0.25 }),
  lowDark: m.look("#22589a", { rough: 0.45, metal: 0.25 }),
  high: m.look("#e9a92d", { rough: 0.42, metal: 0.25 }),
  highDark: m.look("#b97d17", { rough: 0.45, metal: 0.25 }),
  hot: m.look("#d9573f", { rough: 0.45, metal: 0.2 }),
  vane: m.look("#b9c1cc", { rough: 0.4, metal: 0.4 }),
  case: m.look("#cdd5df", { rough: 0.45, metal: 0.2 }),
  inner: m.look("#c3cad4", { rough: 0.5, metal: 0.25 }),
  burner: m.look("#c98a5a", { rough: 0.5, metal: 0.35 }),
  flame: m.look("#ff9b2f", { rough: 0.6, opacity: 0.6, glow: "#c4510a" }),
};

/** One blade standing on y: from r0 to r1, `chord` long, its angle to the shaft going from a0 at the root to a1 at the tip. */
function blade(r0, r1, chord, thick, a0, a1, { sweep = 0, wide = () => 1, steps = 5, n = 4 } = {}) {
  const line = (side) => Array.from({ length: n }, (_, i) => {
    const k = i / (n - 1);
    const t = thick * 0.5 * Math.sin(Math.PI * k ** 0.7) ** 0.8 + thick * 0.06;
    return [(k - 0.5) * chord, 0.1 * chord * Math.sin(Math.PI * k) + side * t];
  });
  // Drawn flat, raised, then twisted and swept with its height.
  return plate([...line(-1), ...line(1).reverse()], 1, steps).translate([0, 0, 0.5]).warp((p) => {
    const k = p[2], a = lerp(a0, a1, k) * DEG, w = wide(k);
    const [x, z] = [p[0] * w, p[1] * lerp(1, 0.55, k)];
    p[0] = x * Math.cos(a) - z * Math.sin(a) + sweep * k * k;
    p[2] = x * Math.sin(a) + z * Math.cos(a);
    p[1] = lerp(r0, r1, k);
  });
}
const ring = (one, count, x, turn = 0) => all(Array.from({ length: count }, (_, i) => one.rotate([(i / count) * 360 + turn, 0, 0]).translate([x, 0, 0])));
const drum = (profile, n = 96) => turnedX(profile, n);

/* The shape of the core's channel: its inner and outer radius along x. */
const spline = (points) => {
  const c = new THREE.CatmullRomCurve3(points.map(([x, r]) => new THREE.Vector3(x, r, 0)), false, "centripetal");
  const at = c.getPoints(200);
  return (x) => {
    const i = at.findIndex((p) => p.x >= x);
    if (i <= 0) return at[i === 0 ? 0 : at.length - 1].y;
    return lerp(at[i - 1].y, at[i].y, (x - at[i - 1].x) / (at[i].x - at[i - 1].x || 1));
  };
};
const hub = spline([[0.1, 0.26], [0.3, 0.33], [0.62, 0.34], [0.8, 0.24], [0.92, 0.2], [1.3, 0.262], [1.5, 0.27], [1.75, 0.25], [1.95, 0.25], [2.05, 0.27], [2.4, 0.3], [2.6, 0.26], [3.05, 0.1]]);
const shroud = spline([[0.1, 0.42], [0.3, 0.445], [0.62, 0.43], [0.8, 0.345], [0.92, 0.32], [1.3, 0.308], [1.45, 0.31], [1.55, 0.37], [1.8, 0.36], [1.95, 0.33], [2.05, 0.35], [2.42, 0.455], [2.6, 0.45], [2.85, 0.4]]);

/* Low-pressure spool: fan, booster, the long shaft and the last turbine. */
m.node("low_pressure_spool");
const low = { parent: "low_pressure_spool", at: [0, 0, 0] };
const FAN = 0.0;
m.part("fan", ring(blade(0.24, 0.768, 0.27, 0.022, 28, 62, { sweep: 0.05, wide: (k) => 0.75 + 0.45 * Math.sin(Math.PI * Math.min(1, k * 0.62)), steps: 9, n: 9 }), 24, FAN), L.fan, { ...low, sharp: 35, shade: 0.35 });
m.part("spinner", drum([[0, -0.36], ...Array.from({ length: 14 }, (_, i) => [0.25 * Math.sin(((i + 1) / 14) * 90 * DEG) ** 1.15, -0.36 + 0.3 * (1 - Math.cos(((i + 1) / 14) * 90 * DEG))]), [0.262, 0.1], [0, 0.1]], 96), L.tip, { ...low, shade: 0 });
// The painted spiral that shows people on the ground whether the engine is turning.
m.part("spinner_mark", tube(Array.from({ length: 30 }, (_, i) => {
  const k = 0.12 + (i / 29) * 0.72, a = (i / 29) * 400 * DEG;
  const r = 0.25 * Math.sin(k * 90 * DEG) ** 1.15, x = -0.36 + 0.3 * (1 - Math.cos(k * 90 * DEG));
  return [x + 0.002, r * Math.cos(a), r * Math.sin(a)];
}), (k) => 0.004 + 0.009 * k, { n: 8, steps: 90 }), L.fan, { ...low, shade: 0 });
const BOOST = [0.24, 0.37, 0.5];
m.part("low_pressure_compressor", all([
  drum([...Array.from({ length: 15 }, (_, i) => [hub(0.12 + i * 0.032) - 0.002, 0.12 + i * 0.032]), [0.24, 0.568], [0.24, 0.12]]),
  ...BOOST.map((x) => ring(blade(hub(x) - 0.01, shroud(x) - 0.006, 0.066, 0.009, 36, 50, { steps: 1 }), 36, x)),
]), L.low, { ...low, sharp: 70, shade: 0.4, reach: 0.15 });
m.part("low_pressure_shaft", all([rod([0.05, 0, 0], [2.46, 0, 0], 0.052, 0.052, 48), drum([[0.05, 0.06], [0.24, 0.13], [0.24, 0.17], [0.05, 0.11]]), drum([[0.05, 2.3], [0.2, 2.24], [0.2, 2.28], [0.05, 2.46]])]), L.lowDark, { ...low, shade: 0.2 });
const LAST = [2.09, 2.19, 2.29, 2.39];
m.part("low_pressure_turbine", all([
  drum([...Array.from({ length: 13 }, (_, i) => [hub(2.05 + i * 0.032) - 0.002, 2.05 + i * 0.032]), [0.2, 2.434], [0.2, 2.05]]),
  ...LAST.map((x) => ring(blade(hub(x) - 0.01, shroud(x) - 0.008, 0.062, 0.013, -34, -52, { steps: 1 }), 44, x)),
]), L.low, { ...low, sharp: 70, shade: 0.4, reach: 0.15 });

/* High-pressure spool: the core compressor and the turbine right behind the fire, on a hollow shaft round the other. */
m.node("high_pressure_spool");
const high = { parent: "high_pressure_spool", at: [0, 0, 0] };
const STAGES = Array.from({ length: 9 }, (_, i) => lerp(0.95, 1.33, (i / 8) ** 0.86));
m.part("high_pressure_compressor", all([
  drum([...Array.from({ length: 17 }, (_, i) => [hub(0.92 + i * 0.027) - 0.002, 0.92 + i * 0.027]), [0.17, 1.352], [0.14, 0.92]]),
  ...STAGES.map((x, i) => ring(blade(hub(x) - 0.008, shroud(x) - 0.005, lerp(0.046, 0.026, i / 8), 0.006, 38, 52, { steps: 1 }), 34 + i * 3, x)),
]), L.high, { ...high, sharp: 70, shade: 0.4, reach: 0.1 });
m.part("high_pressure_shaft", drum([[0.075, 0.9], [0.15, 0.93], [0.15, 0.96], [0.1, 1.0], [0.1, 1.85], [0.2, 1.9], [0.2, 1.93], [0.075, 1.93]]), L.highDark, { ...high, shade: 0.2 });
m.part("high_pressure_turbine", all([drum([[hub(1.88) - 0.002, 1.88], [hub(1.94) - 0.002, 1.94], [0.1, 1.95], [0.1, 1.87]]), ring(blade(0.24, shroud(1.91) - 0.004, 0.06, 0.016, -30, -46, { steps: 1 }), 60, 1.91)]), L.hot, { ...high, sharp: 70, shade: 0.4, reach: 0.12 });

/* What stands still. Vanes between the wheels turn the air back to straight. */
const vanes = (xs, chord, count, a) => all(xs.map((x) => ring(blade(hub(x) - 0.004, shroud(x) + 0.004, chord, 0.007, a, a, { steps: 1 }), count, x)));
m.part("compressor_vanes", front(all([vanes([0.305, 0.435, 0.56], 0.05, 36, -22), vanes(STAGES.slice(0, 8).map((x, i) => (x + STAGES[i + 1]) / 2), 0.017, 38, -24)])), L.vane, { sharp: 70, shade: 0 });
m.part("turbine_vanes", front(all([vanes([1.85], 0.05, 44, 38), vanes([2.03, 2.14, 2.24, 2.34], 0.036, 40, 38)])), L.vane, { sharp: 70, shade: 0 });
const skin = (f, x0, x1, t, n = 26) => {
  const at = Array.from({ length: n + 1 }, (_, i) => lerp(x0, x1, i / n));
  return drum([...at.map((x) => [f(x), x]), ...at.toReversed().map((x) => [f(x) + t(x), x])], 96);
};
m.part("core_case", front(skin(shroud, 0.13, 2.62, (x) => 0.012 + 0.03 * smoothstep(0.62, 0.9, x) * smoothstep(1.5, 1.2, x))), L.inner, { sharp: 30, shade: 0.4, reach: 0.25 });
// The cowl round the core, which the outer stream runs along.
const cowl = spline([[0.13, 0.45], [0.35, 0.49], [0.7, 0.51], [1.3, 0.545], [2, 0.555], [2.5, 0.5], [2.75, 0.44]]);
m.part("core_cowl", front(skin(cowl, 0.13, 2.62, () => 0.014).add(drum([[0.418, 0.125], [0.468, 0.16], [0.468, 0.18], [0.44, 0.18]]))), L.case, { sharp: 30, shade: 0.35, reach: 0.25 });
m.part("outlet_guide_vanes", front(ring(blade(0.475, 0.795, 0.11, 0.011, -12, -10, { steps: 1, n: 6 }), 34, 0.42)), L.vane, { sharp: 70, shade: 0 });
m.part("struts", front(all([0, 60, 120, 180, 240, 300].map((a) => rod([0.72, 0.2, 0], [0.72, 0.52, 0], 0.016, 0.016, 12).scale([1.8, 1, 1]).translate([-0.576, 0, 0]).rotate([a, 0, 0])))), L.vane, { shade: 0 });

/* The combustion chamber: a ring with a liner, fuel nozzles at its front and the fire inside. */
const linerWall = (flip) => {
  const mid = 0.315, h = flip * 0.043;
  const line = [[1.46, mid + h * 0.35], [1.48, mid + h * 0.85], [1.53, mid + h], [1.7, mid + h * 0.95], [1.78, mid + h * 0.7], [1.83, mid + h * 0.62]];
  const thick = 0.005 * flip;
  return drum([...line.map(([x, r]) => [r, x]), ...line.toReversed().map(([x, r]) => [r + thick, x])], 128);
};
const holes = all([1.56, 1.63, 1.7].flatMap((x) => Array.from({ length: 15 }, (_, i) => rod([x, 0.2, 0], [x, 0.42, 0], 0.0065, 0.0065, 10).rotate([90 + 6 + i * 12, 0, 0]))));
m.part("combustion_chamber", front(all([linerWall(1), linerWall(-1), drum([[0.298, 1.455], [0.332, 1.455], [0.332, 1.462], [0.298, 1.462]])]).subtract(holes)), L.burner, { sharp: 70, shade: 0.4, reach: 0.12 });
m.part("fuel_nozzles", front(all(Array.from({ length: 20 }, (_, i) => all([rod([1.44, 0.315, 0], [1.475, 0.315, 0], 0.013, 0.009, 16), rod([1.44, 0.315, 0], [1.41, 0.47, 0], 0.006, 0.006, 10)]).rotate([(i + 0.5) * 18, 0, 0])))), L.high, { shade: 0 });
m.part("fire", front(drum([[0.3, 1.478], [0.33, 1.478], [0.35, 1.54], [0.345, 1.68], [0.334, 1.8], [0.302, 1.8], [0.287, 1.68], [0.282, 1.54]], 96)), L.flame, { shade: 0 });

/* The nacelle, the nozzle and the cone at the back. */
const lip = [[0.79, -0.05], [0.78, -0.22], [0.785, -0.4], [0.82, -0.49], [0.86, -0.515], [0.9, -0.49], [0.955, -0.36], [1.0, -0.1], [1.01, 0.3], [0.99, 0.75], [0.93, 1.25], [0.875, 1.52], [0.862, 1.52], [0.85, 1.2], [0.83, 0.85], [0.8, 0.5], [0.785, 0.2]];
const smooth = new THREE.CatmullRomCurve3(lip.map(([r, x]) => new THREE.Vector3(r, x, 0)), true, "centripetal").getPoints(64).slice(0, -1).map((p) => [p.x, p.y]);
m.part("nacelle", front(drum(smooth, 112)), L.case, { sharp: 25, shade: 0.35, reach: 0.5 });
m.part("exhaust_nozzle", front(skin((x) => lerp(0.452, 0.36, smoothstep(2.62, 2.95, x)), 2.62, 2.95, () => 0.012, 16)), L.hot, { sharp: 30, shade: 0.4 });
m.part("exhaust_cone", drum([[0, 3.12], [0.05, 3.06], [0.17, 2.85], [0.26, 2.62], [0.27, 2.46], [0.24, 2.46], [0.2, 2.62], [0, 2.7]], 96), L.inner, { shade: 0.2 });

const spin = (turns) => (k) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -turns * 2 * Math.PI * k).toArray();
// The inner shaft of the real one turns about three times slower than the outer. Slowed down here so the eye can follow.
m.animation("spin", 6, 96, { low_pressure_spool: { rotation: spin(1) }, high_pressure_spool: { rotation: spin(3) } });

const from = [0, 0.1, 1];
m.point("fan", "Fan", [0.02, 0.56, 0.2], "Pulls in the air. Most of it goes round the outside of the engine, and that stream gives most of the push.", { node: "fan", from: [-1, 0.2, 0.7] });
m.point("low_pressure_compressor", "Low-pressure compressor", [0.37, 0.4, 0.17], "Three rings of small blades behind the fan that start squeezing the air for the core.", { node: "low_pressure_compressor", from });
m.point("high_pressure_compressor", "High-pressure compressor", [1.12, 0.22, 0.2], "Nine rings of blades, each a little shorter than the last. They squeeze the air into a small space, and that makes it hot.", { node: "high_pressure_compressor", from });
m.point("combustion_chamber", "Combustion chamber", [1.62, 0.315, 0], "Fuel is sprayed into the squeezed air here and burns all the time. The gas gets very hot and speeds away to the back.", { node: "combustion_chamber", apart: [0, 0, -1.3], from });
m.point("fuel_nozzles", "Fuel nozzles", [1.45, 0.33, 0], "They spray the fuel into the chamber as a fine mist.", { node: "fuel_nozzles", from });
m.point("high_pressure_turbine", "High-pressure turbine", [1.91, 0.22, 0.2], "The hot gas hits these blades first. They drive the high-pressure compressor.", { node: "high_pressure_turbine", from });
m.point("low_pressure_turbine", "Low-pressure turbine", [2.24, 0.3, 0.24], "Four more rings take what is left in the gas. They drive the fan through the long shaft in the middle.", { node: "low_pressure_turbine", from });
m.point("low_pressure_spool", "Low-pressure spool", [0.72, 0, 0.055], "Everything blue, with the fan: one shaft that joins the fan, the first compressor and the last turbine.", { node: "low_pressure_spool", apart: [0, 0.4, 2.6], from });
m.point("high_pressure_spool", "High-pressure spool", [1.4, 0.07, 0.08], "The yellow shaft with its compressor and turbine. It's hollow, turns around the inner shaft and is much faster.", { node: "high_pressure_spool", apart: [0, 0, 1.3], from });
m.point("bypass_duct", "Bypass duct", [0.9, 0.7, -0.05], "The gap between the core and the outer casing. In an engine like this about five times as much air goes through here as through the core.", { from });
m.point("nacelle", "Nacelle", [0.2, 0.9, 0], "The smooth outer casing. Its round lip leads the air to the fan.", { node: "nacelle", apart: [0, 0, -2.6], from: [-0.5, 0.3, 1] });
m.point("exhaust_nozzle", "Exhaust nozzle", [2.85, 0.4, 0], "It narrows, so the gas leaves faster.", { node: "exhaust_nozzle", apart: [0.7, 0, 0], from: [0.6, 0.2, 1] });
m.point("compressor_vanes", "Stator vanes", [0.435, 0.39, -0.02], "Small blades that stand still between the turning ones. They turn the air back so the next ring can push it again.", { node: "compressor_vanes", from });
const inCore = (x, k = 0.5) => [x, lerp(hub(x), shroud(x), k), 0];
m.path("core_stream", "Through the core", [[-0.9, 0.34, 0], [-0.4, 0.34, 0], [0, 0.35, 0], ...[0.2, 0.4, 0.62, 0.8, 0.95, 1.15, 1.35].map((x) => inCore(x)), [1.47, 0.315, 0], [1.65, 0.315, 0], [1.84, 0.3, 0], ...[2.0, 2.2, 2.42, 2.6].map((x) => inCore(x)), [2.95, 0.29, 0], [3.7, 0.27, 0]], "Squeezed, set on fire, through the turbines and out at the back.", { carries: "Air, then hot gas", color: "#d9573f", through: ["fan", "low_pressure_compressor", "high_pressure_compressor", "combustion_chamber", "high_pressure_turbine", "low_pressure_turbine", "exhaust_nozzle"] });
m.path("bypass_stream", "Round the core", [[-0.9, 0.66, 0], [-0.4, 0.62, 0], [0, 0.6, 0], [0.42, 0.64, 0], [0.9, 0.68, 0], [1.4, 0.71, 0], [1.9, 0.7, 0], [2.6, 0.66, 0], [3.7, 0.64, 0]], "Pushed by the fan straight to the back. It never meets the fire.", { carries: "Cold air", color: "#2f7fd6", through: ["fan", "bypass_duct"] });
await m.save({ folder: process.env.LAB_OUT });
