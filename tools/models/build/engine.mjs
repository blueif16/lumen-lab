// One cylinder of a four-stroke petrol engine with two camshafts, cut open at the front. Millimetres; the crankshaft turns
// about z at the origin, clockwise as the student sees it. Everything that moves is a node with its pivot where it turns or
// slides, and the file carries the whole cycle as an animation: two turns of the crankshaft.
import { all, DEG, largest, lerp, Manifold, Model, plate, rod, THREE, tube, turned } from "./kit.mjs";

const BORE = 80, THROW = 40, ROD = 135; // stroke 80
const PIN = 32; // from the gudgeon pin to the piston's crown
const TDC = THROW + ROD + PIN; // the crown at the top
const DECK = TDC + 1; // the head's flat underside
const VALVE = 20 * DEG; // each valve leans out by this
const LIFT = 9;
const m = new Model("engine", { unit: "mm" });
const disc = (r, depth, n = 96) => Manifold.cylinder(depth, r, r, n, true); // about z
const bar = (r, depth, x, y, z = 0, n = 64) => disc(r, depth, n).translate([x, y, z]);
const block = (w, h, d, x, y, z = 0, r = 4) => {
  const q = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  const outline = q.flatMap(([a, b], i) => Array.from({ length: 7 }, (_, k) => {
    const t = (180 + i * 90 + k * 15) * DEG;
    return [a - Math.sign(a) * r + r * Math.cos(t), b - Math.sign(b) * r + r * Math.sin(t)];
  }));
  return plate(outline, d).translate([x, y, z]);
};

const L = {
  iron: m.look("#7d8794", { rough: 0.55, metal: 0.25 }),
  alloy: m.look("#c3cad3", { rough: 0.42, metal: 0.35 }),
  steel: m.look("#dfe3e8", { rough: 0.3, metal: 0.55 }),
  liner: m.look("#eceff2", { rough: 0.28, metal: 0.45 }),
  rod: m.look("#4a78b8", { rough: 0.45, metal: 0.2 }),
  crank: m.look("#33415c", { rough: 0.42, metal: 0.35 }),
  intake: m.look("#2f7fd6", { rough: 0.45, metal: 0.15 }),
  exhaust: m.look("#dc5a43", { rough: 0.45, metal: 0.15 }),
  water: m.look("#8fc7e8", { rough: 0.25, opacity: 0.55 }),
  porcelain: m.look("#f6f4ee", { rough: 0.3 }),
  brass: m.look("#d9a441", { rough: 0.35, metal: 0.5 }),
  spring: m.look("#9aa3ae", { rough: 0.35, metal: 0.5 }),
};

/* The block: a cast body with a bore, a water jacket round it and the crankcase below. The front is cut away at z = 0. */
const front = (s, at = 0) => s.trimByPlane([0, 0, -1], -at);
const bore = (r) => rod([0, -20, 0], [0, 260, 0], r, r, 128);
const outer = all([block(132, 150, 118, 0, DECK - 75, 0, 6), block(150, 26, 118, 0, 62, 0, 6), disc(74, 118).translate([0, 0, 0])]).trimByPlane([0, 1, 0], -6);
const jacket = rod([0, 88, 0], [0, DECK - 14, 0], BORE / 2 + 17, BORE / 2 + 17, 96).subtract(rod([0, 80, 0], [0, DECK, 0], BORE / 2 + 8, BORE / 2 + 8, 96));
const cavity = disc(62, 96);
const blockSolid = front(outer.subtract(bore(BORE / 2 + 3)).subtract(jacket).subtract(cavity).subtract(bar(17, 200, 0, 0)));
m.part("cylinder_block", blockSolid, L.iron, { sharp: 30, shade: 0.5 });
m.part("cooling_water", front(jacket.scale([0.999, 1, 0.999])), L.water, { shade: 0 });
m.part("cylinder", front(rod([0, 58, 0], [0, DECK, 0], BORE / 2 + 3, BORE / 2 + 3, 128).subtract(bore(BORE / 2))), L.liner, { shade: 0.3 });
const sump = all([block(150, 78, 118, 0, -45, 0, 10)]).subtract(block(136, 90, 104, 0, -32, 0, 8)).trimByPlane([0, -1, 0], 6);
m.part("oil_pan", front(sump), m.look("#59636f", { rough: 0.5, metal: 0.25 }), { sharp: 30, shade: 0.45 });
m.part("oil", front(block(135.6, 26, 103.6, 0, -64, 0, 8)), m.look("#c98a1f", { rough: 0.2, opacity: 0.8 }), { shade: 0 });

/* The head: a pent roof over the bore, a port to each valve, and the camshafts' bed. */
const seat = (side) => [side * 19.5, DECK + 11.5, 0]; // the middle of each valve's face, closed
const way = (side) => [Math.sin(VALVE) * side, Math.cos(VALVE), 0];
const up = (side, d) => seat(side).map((x, i) => x + way(side)[i] * d);
const roof = plate([[-BORE / 2, DECK - 1], [BORE / 2, DECK - 1], [BORE / 2, DECK + 0.5], [0, DECK + 19], [-BORE / 2, DECK + 0.5]], 90).intersect(bore(BORE / 2));
const port = (side) => all([
  rod(up(side, 0), up(side, 9), 15.4, 13.2, 48),
  tube([up(side, 6), up(side, 20), [side * 45, DECK + 40, 0], [side * 68, DECK + 45, 0], [side * 80, DECK + 45, 0]], 13, { n: 40, steps: 40 }),
]);
const headBody = all([
  block(132, 66, 118, 0, DECK + 33, 0, 5),
  ...[-1, 1].map((s) => rod(up(s, 40), up(s, 62), 17, 17, 48)),
]);
const guides = all([-1, 1].map((s) => rod(up(s, 10), up(s, 80), 3.4, 3.4, 24)));
const wells = all([-1, 1].map((s) => rod(up(s, 44), up(s, 92), 13.4, 13.4, 48)));
const plugHole = rod([0, DECK + 5, 0], [0, DECK + 80, 0], 7.2, 7.2, 40).add(rod([0, DECK + 38, 0], [0, DECK + 90, 0], 11, 11, 40));
const passages = all([block(17, 14, 92, -52, DECK + 14, 0, 5), block(17, 14, 92, 52, DECK + 14, 0, 5)]);
m.part("cylinder_head", front(headBody.subtract(roof).subtract(port(-1)).subtract(port(1)).subtract(guides).subtract(wells).subtract(plugHole).subtract(passages)), L.alloy, { sharp: 30, shade: 0.5 });
const pipe = (side) => largest(front(tube([[side * 66, DECK + 45, 0], [side * 92, DECK + 46, 0], [side * 128, DECK + (side < 0 ? 62 : 30), 0]], 16.5, { n: 48, steps: 24 }).subtract(tube([[side * 60, DECK + 45, 0], [side * 92, DECK + 46, 0], [side * 134, DECK + (side < 0 ? 64.5 : 27.5), 0]], 13, { n: 48, steps: 24 })).subtract(block(12, 60, 60, side * 60, DECK + 45)).subtract(block(12, 70, 60, side * 133, DECK + 45))));
m.part("intake_port", pipe(-1), L.intake, { shade: 0.5 });
m.part("exhaust_port", pipe(1), L.exhaust, { shade: 0.5 });

/* The piston and the rod. At rest the piston is at the top: 0 degrees. */
const crown = (y) => TDC - y;
const pinY = TDC - PIN;
const skirt = turned([[0, crown(0)], [BORE / 2 - 0.6, crown(0)], ...[7, 13, 19].flatMap((d) => [[BORE / 2 - 0.6, crown(d)], [BORE / 2 - 3.6, crown(d)], [BORE / 2 - 3.6, crown(d + 2.4)], [BORE / 2 - 0.6, crown(d + 2.4)]]), [BORE / 2 - 0.6, crown(62)], [BORE / 2 - 5, crown(62)], [BORE / 2 - 5, crown(26)], [BORE / 2 - 10, crown(9)], [0, crown(8)]], 128);
const bosses = all([-1, 1].map((s) => rod([0, pinY, s * 13], [0, pinY, s * 35], 14, 14, 48))).intersect(rod([0, 0, 0], [0, 400, 0], BORE / 2 - 3, BORE / 2 - 3, 96));
const piston = all([skirt, bosses]).subtract(bar(10, 90, 0, pinY));
// Its front quarter is taken away, so the pin and the rod can be seen in it.
m.part("piston", piston.subtract(block(100, 120, 60, 0, crown(60), 38, 1).intersect(block(100, 90, 100, 0, crown(26 + 45), 38, 1))), L.alloy, { at: [0, pinY, 0], sharp: 30, shade: 0.5 });
m.part("piston_rings", all([7, 13, 19].map((d) => rod([0, crown(d + 2.2), 0], [0, crown(d + 0.2), 0], BORE / 2 - 0.05, BORE / 2 - 0.05, 128).subtract(rod([0, crown(d + 4), 0], [0, crown(d - 2), 0], BORE / 2 - 3.4, BORE / 2 - 3.4, 96)))), m.look("#3c4654", { rough: 0.35, metal: 0.5 }), { parent: "piston", at: [0, pinY, 0], shade: 0 });
m.part("gudgeon_pin", bar(9.9, 66, 0, pinY).subtract(bar(5.5, 90, 0, pinY)), L.steel, { parent: "piston", at: [0, pinY, 0] });
const beam = plate([[-8.5, pinY - 8], [-13, THROW + 14], [13, THROW + 14], [8.5, pinY - 8]], 15).subtract(all([-1, 1].map((s) => plate([[-4, pinY - 19], [-7.4, THROW + 32], [7.4, THROW + 32], [4, pinY - 19]], 10).translate([0, 0, s * 9.4]))));
const conrod = all([beam, bar(15.5, 20, 0, pinY), bar(27, 21, 0, THROW), block(66, 17, 21, 0, THROW, 0, 3)]).subtract(bar(10.1, 40, 0, pinY)).subtract(bar(20.2, 40, 0, THROW)).subtract(block(90, 0.7, 40, 0, THROW, 0, 0.2));
m.part("connecting_rod", conrod, L.rod, { at: [0, pinY, 0], sharp: 30, shade: 0.45 });
m.part("rod_bolts", all([-1, 1].flatMap((s) => [rod([s * 27.5, THROW - 13, 0], [s * 27.5, THROW - 8, 0], 5.6, 5.6, 6), rod([s * 27.5, THROW - 9, 0], [s * 27.5, THROW + 12, 0], 3.4, 3.4, 20)])), L.steel, { parent: "connecting_rod", at: [0, pinY, 0], shade: 0 });

/* The crankshaft: two webs with their balance weights, the crank pin between them and the main journals. */
const fan = (r, a0, a1, n = 40) => Array.from({ length: n + 1 }, (_, i) => [r * Math.cos(lerp(a0, a1, i / n) * DEG), r * Math.sin(lerp(a0, a1, i / n) * DEG)]);
const web = (z) => Manifold.hull([bar(25, 13, 0, THROW), bar(27, 13, 0, 0)]).add(plate([[-20, 6], ...fan(60, 205, 335), [20, 6]], 13)).translate([0, 0, z]);
const crank = all([web(-20), web(20), bar(20, 40, 0, THROW), bar(16.8, 64, 0, 0, -56), bar(16.8, 30, 0, 0, 40)]).subtract(bar(9, 60, 0, THROW));
m.part("crankshaft", crank, L.crank, { at: [0, 0, 0], sharp: 30, shade: 0.4 });

/* The valves, their springs and the camshafts. A cam turns at half the crankshaft's speed. */
const BASE = 15; // the cam's base circle
const camAt = (side) => up(side, 82 + BASE);
const valve = (side) => turned([[0, 0], [15, 0], [15, 1.6], [11, 5], [4.4, 11], [2.9, 18], [2.9, 80], [0, 80]], 64).rotate([0, 0, side * -20]).translate(seat(side));
const spring = (side) => {
  const n = 5.5;
  const p = Array.from({ length: 90 }, (_, i) => [9.6 * Math.cos((i / 89) * n * 2 * Math.PI), lerp(46.5, 74, i / 89), 9.6 * Math.sin((i / 89) * n * 2 * Math.PI)]);
  return tube(p, 1.45, { n: 10, steps: 220 }).rotate([0, 0, side * -20]).translate(seat(side));
};
const bucket = (side) => rod([0, 74, 0], [0, 82, 0], 12.8, 12.8, 48).rotate([0, 0, side * -20]).translate(seat(side));
/** How far the cam lifts its valve, by the cam's own angle from its peak: open for about 230 degrees of the crankshaft. */
export const HALF = 58; // degrees of the cam on each side of its peak
const lift = (a) => (Math.abs(a) >= HALF ? 0 : LIFT * Math.cos((a / HALF) * Math.PI / 2) ** 2);
/** The outline of a flat-topped follower's cam that gives that lift. */
const lobe = Array.from({ length: 180 }, (_, i) => {
  const a = i * 2 - 180, h = BASE + lift(a), slope = (lift(a + 0.5) - lift(a - 0.5)) / DEG;
  const t = (a + 90) * DEG;
  return [h * Math.cos(t) - slope * Math.sin(t), h * Math.sin(t) + slope * Math.cos(t)];
});
// Each valve is widest open in the middle of its stroke, give or take: intake at 105 degrees after the top, exhaust 110 before it.
const PEAK = { intake: 465, exhaust: 250 }; // in degrees of the crankshaft, with firing at 0
for (const [name, side] of [["intake", -1], ["exhaust", 1]]) {
  const look = L[name], at = seat(side);
  m.node(`${name}_valve`, { at });
  m.part(`${name}_valve`, valve(side), look, { sharp: 35, shade: 0.25 });
  m.part(`${name}_bucket`, bucket(side), L.steel, { parent: `${name}_valve`, at, shade: 0.2 });
  m.part(`${name}_spring`, spring(side), L.spring, { at: up(side, 46.5), turn: [0, 0, side * -20], shade: 0.2 });
  const c = camAt(side);
  // The lobe points straight at the valve when the crankshaft is at its peak; at rest it is turned back by half of that.
  const rest = 180 + side * -20 + PEAK[name] / 2;
  m.node(`${name}_camshaft`, { at: c });
  m.part(`${name}_camshaft`, all([plate(lobe, 13).rotate([0, 0, rest]), disc(9.5, 118).translate([0, 0, -6])]).subtract(disc(4, 200)).translate(c), look, { sharp: 35, shade: 0.3 });
}

/* The cover over the camshafts, a thin shell cut open like the rest. */
const hood = (d) => plate([[-66 + d, DECK + 66], [-66 + d, DECK + 96], ...fan(27 - d, 160, 70, 14).map(([x, y]) => [x + camAt(-1)[0], y + camAt(-1)[1]]), ...fan(27 - d, 110, 20, 14).map(([x, y]) => [x + camAt(1)[0], y + camAt(1)[1]]), [66 - d, DECK + 96], [66 - d, DECK + 66]], 118 - 2 * d);
m.part("camshaft_cover", front(hood(0).subtract(hood(4).add(block(124, 12, 110, 0, DECK + 64, 0, 1))).subtract(rod([0, DECK + 60, 0], [0, DECK + 160, 0], 11, 11, 40))), L.iron, { sharp: 30, shade: 0.45 });

/* The spark plug. */
m.node("spark_plug", { at: [0, DECK + 19, 0] });
const py = DECK + 13;
m.part("spark_plug", all([rod([0, py + 1, 0], [0, py + 27, 0], 6.8, 6.8, 32), rod([0, py + 26, 0], [0, py + 34, 0], 10.4, 10.4, 6)]).subtract(rod([0, py - 5, 0], [0, py + 12, 0], 4.6, 4.6, 32)).add(tube([[5.6, py + 2, 0], [5.6, py - 3, 0], [3.4, py - 4.6, 0], [0, py - 4.7, 0]], 1, { n: 10, steps: 20 })), L.steel, { sharp: 30, shade: 0.35 });
m.part("spark_plug_insulator", all([rod([0, py + 1, 0], [0, py + 34, 0], 2.6, 4.2, 32), rod([0, py + 33, 0], [0, py + 58, 0], 6, 4.6, 40)]), L.porcelain, { parent: "spark_plug", at: [0, DECK + 19, 0], shade: 0.2 });
m.part("spark_plug_terminal", all([rod([0, py + 57, 0], [0, py + 66, 0], 3, 3, 24), rod([0, py - 2.2, 0], [0, py + 4, 0], 1.1, 1.1, 16)]), L.brass, { parent: "spark_plug", at: [0, DECK + 19, 0], shade: 0 });

/* The whole cycle: 720 degrees, firing at 0 and 720. The crankshaft turns clockwise as seen from the front. */
const turn = (degrees) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), degrees * DEG).toArray();
export const pinHeight = (deg) => THROW * Math.cos(deg * DEG) + Math.sqrt(ROD * ROD - (THROW * Math.sin(deg * DEG)) ** 2);
const between = (d) => ((((d + 360) % 720) + 720) % 720) - 360;
const opening = (name, deg) => lift(between(deg - PEAK[name]) / 2);
const tracks = {
  crankshaft: { rotation: (k) => turn(-720 * k) },
  piston: { translation: (k) => [0, pinHeight(720 * k), 0] },
  connecting_rod: { translation: (k) => [0, pinHeight(720 * k), 0], rotation: (k) => turn(-Math.asin((THROW * Math.sin(720 * k * DEG)) / ROD) / DEG) },
};
for (const [name, side] of [["intake", -1], ["exhaust", 1]]) {
  tracks[`${name}_valve`] = { translation: (k) => up(side, -opening(name, 720 * k)) };
  tracks[`${name}_spring`] = { scale: (k) => [1, (27.5 - opening(name, 720 * k)) / 27.5, 1] };
  tracks[`${name}_camshaft`] = { rotation: (k) => turn(-360 * k) };
}
m.animation("cycle", 4, 180, tracks);

const from = [0, 0, 1];
m.point("piston", "Piston", [0, TDC - 4, 20], "It slides up and down in the cylinder. The burning gas pushes it down; on the other three strokes the crankshaft moves it.", { node: "piston", apart: [0, 40, 130], from: [-0.4, 0.15, 1] });
m.point("connecting_rod", "Connecting rod", [0, 105, 8], "It joins the piston to the crankshaft and turns the up and down into round and round.", { node: "connecting_rod", apart: [0, -10, 200], from });
m.point("crankshaft", "Crankshaft", [0, -20, 27], "It turns twice in one cycle. Its heavy weights keep it running smoothly through the strokes that make no power.", { node: "crankshaft", apart: [0, -110, 110], from: [-0.5, 0.2, 1] });
m.point("cylinder", "Cylinder", [-BORE / 2 - 1.5, 140, 0], "The smooth tube the piston runs in.", { node: "cylinder", apart: [-150, 0, 60], from });
m.point("combustion_chamber", "Combustion chamber", [0, DECK + 6, -2], "The space between the piston and the head. The fuel burns here.", { from });
m.point("intake_valve", "Intake valve", up(-1, 4), "Opens to let fresh air and fuel in, and stays shut for the other strokes.", { node: "intake_valve", apart: [-70, 95, 60], from });
m.point("exhaust_valve", "Exhaust valve", up(1, 4), "Opens to let the burnt gas out.", { node: "exhaust_valve", apart: [70, 95, 60], from });
m.point("intake_camshaft", "Intake camshaft", camAt(-1), "Its egg-shaped cam pushes the intake valve open. It turns once for every two turns of the crankshaft.", { node: "intake_camshaft", apart: [-70, 130, 60], from: [-0.3, 0.5, 1] });
m.point("exhaust_camshaft", "Exhaust camshaft", camAt(1), "Its cam pushes the exhaust valve open, once in every two turns of the crankshaft.", { node: "exhaust_camshaft", apart: [70, 130, 60], from: [0.3, 0.5, 1] });
m.point("spark_plug", "Spark plug", [0, py + 46, 0], "Makes the spark that lights the squeezed mixture, just before the piston reaches the top.", { node: "spark_plug", apart: [0, 170, 0], from });
m.point("intake_port", "Intake port", [-112, DECK + 54, 0], "The way in for air and fuel.", { node: "intake_port", apart: [-110, 40, 0], from });
m.point("exhaust_port", "Exhaust port", [112, DECK + 38, 0], "The way out for the burnt gas.", { node: "exhaust_port", apart: [110, 40, 0], from });
m.point("cylinder_head", "Cylinder head", [0, DECK + 30, 0], "Closes the top of the cylinder and holds the valves, their ports and the spark plug.", { node: "cylinder_head", apart: [0, 60, -40], from });
m.point("camshaft_cover", "Camshaft cover", [-62, DECK + 84, 0], "Keeps the oil in and the dirt out where the camshafts turn.", { node: "camshaft_cover", apart: [0, 190, -40], from });
m.point("cooling_water", "Cooling water", [-BORE / 2 - 12.5, 120, 0], "Water flows through channels round the cylinder and carries heat away.", { node: "cooling_water", from });
m.point("cylinder_block", "Cylinder block", [-60, 90, 0], "The solid body that holds the cylinder and the crankshaft.", { node: "cylinder_block", from });
m.point("oil_pan", "Oil pan", [0, -80, 0], "Holds the oil that keeps the moving parts from rubbing on each other.", { node: "oil_pan", apart: [0, -150, 0], from });
m.path("intake_flow", "Air and fuel on their way in", [[-150, DECK + 66, 0], [-92, DECK + 46, 0], [-60, DECK + 45, 0], up(-1, 20), up(-1, 2), [-14, DECK - 10, 0], [-6, DECK - 60, 0]], "Through the intake port, past the open valve and down behind the falling piston.", { carries: "Air and fuel", color: "#2f7fd6", through: ["intake_port", "intake_valve", "combustion_chamber"] });
m.path("exhaust_flow", "Burnt gas on its way out", [[6, DECK - 60, 0], [14, DECK - 10, 0], up(1, 2), up(1, 20), [60, DECK + 45, 0], [92, DECK + 46, 0], [150, DECK + 24, 0]], "The rising piston pushes it past the open valve and out through the exhaust port.", { carries: "Burnt gas", color: "#8a5a4a", through: ["combustion_chamber", "exhaust_valve", "exhaust_port"] });
await m.save({ folder: process.env.LAB_OUT });
