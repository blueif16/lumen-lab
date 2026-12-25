// The Earth in thousands of kilometres, North America to the front. A quarter of it is a lid that comes off and shows the
// layers inside, at their true depths; only the crust is drawn thicker than it is, or it couldn't be seen.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { ball, clamp, lerp, Model, OUT, THREE, turned } from "./kit.mjs";
import { globe, webp } from "./pictures.mjs";

const m = new Model("earth");
const R = 6.371;
const FRONT = -95; // the longitude that faces the student
const [WEST, EAST] = [-160, -70]; // the lid
const LAYERS = [ // name, outer radius, inner radius, colour outside, colour inside
  ["crust", R - 0.012, 6.3, "#5f4638", "#6f5140"],
  ["upper_mantle", 6.3, 5.711, "#a63a31", "#b8442f"],
  ["lower_mantle", 5.711, 3.481, "#c9502f", "#df7131"],
  ["outer_core", 3.481, 1.221, "#ee9330", "#f7b63d"],
];
const picture = m.texture("blue_marble", await webp("world.topo.bathy.200407.3x5400x2700.jpg", 3072, 74));
const land = m.look("#ffffff", { rough: 0.85, map: picture, name: "surface" });
const plain = m.look("#ffffff", { rough: 0.8, name: "layers" });
const surface = (from, to) => globe(R, { from, to, front: FRONT, across: 160, up: 96 }).mesh;
/** A shell between two radii, for some of the way round: `from` is a longitude, `turn` how many degrees east. */
const shell = (outer, inner, from, turn) => {
  const arc = (r, up) => Array.from({ length: 49 }, (_, i) => {
    const a = (up ? 1 : -1) * lerp(-90, 90, i / 48) * (Math.PI / 180);
    return [Math.max(0, r * Math.cos(a)), r * Math.sin(a)];
  });
  // turned() starts at +x and goes towards -z, which is west to east on this globe.
  return turned([...arc(outer, true), ...arc(inner, false)], 128, turn).rotate([0, from - FRONT - 90, 0]).refineToLength(0.55);
};
const shade = ([, outer, inner, a, b]) => (p) => `#${new THREE.Color(b).lerp(new THREE.Color(a), clamp((Math.hypot(...p) - inner) / (outer - inner))).getHexString()}`;

// In two pieces, so that neither runs past the edge of the map.
m.part("surface", surface(EAST, 180), land, { shade: 0 });
m.part("surface", surface(-180, WEST), land, { shade: 0 });
for (const l of LAYERS) m.part(l[0], shell(l[1], l[2], EAST, 270), plain, { shade: 0, tint: shade(l), sharp: 30 });
m.part("inner_core", ball(1.221, 96), plain, { shade: 0, tint: () => "#ffe9a6" });
m.node("lid");
m.part("lid_surface", surface(WEST, EAST), land, { parent: "lid", shade: 0 });
for (const l of LAYERS) m.part(`lid_${l[0]}`, shell(l[1], l[2], WEST, 90), plain, { parent: "lid", shade: 0, tint: shade(l), sharp: 30 });

// A place inside, on the cut face that shows best: the one at the lid's western edge.
const { place } = globe(1, { front: FRONT });
const inside = (r, lat = 12) => place(WEST + 1.5, lat, r);
const open = place(-108, 22, 1).map((x) => Number(x.toFixed(3)));
m.point("lid", "A quarter of the Earth", place(-115, 20, R), "This quarter comes off, so you can look inside.", { node: "lid", apart: place(-115, 6, 9), from: open });
m.point("crust", "Crust", place(WEST + 1, 38, 6.335), "The thin, hard shell we live on: about 5 km thick under the oceans, 30 km on average under the continents and up to 70 km under mountains.", { node: "crust", from: open });
m.point("upper_mantle", "Upper mantle", inside(6.0, 24), "Hot rock below the crust, down to about 660 km. Its top is stiff and moves with the crust as plates.", { node: "upper_mantle", from: open });
m.point("lower_mantle", "Lower mantle", inside(4.6, 14), "Solid rock, so hot and squeezed so hard that it creeps, a few centimetres a year. It goes down to 2,890 km.", { node: "lower_mantle", from: open });
m.point("outer_core", "Outer core", inside(2.4, 10), "Liquid iron and nickel, about 2,260 km thick. Its flow makes the Earth's magnetic field.", { node: "outer_core", from: open });
m.point("inner_core", "Inner core", place(-115, 10, 1.221), "A ball of iron and nickel about 1,220 km in radius. It's as hot as the Sun's surface, but the pressure keeps it solid.", { node: "inner_core", apart: place(-115, 6, 4.2), from: open });
m.point("north_pole", "North Pole", [0, R, 0], "The northern end of the axis the Earth turns about.", { from: [0, 1, 0.35] });
m.point("south_pole", "South Pole", [0, -R, 0], "The southern end of the axis the Earth turns about.", { from: [0, -1, 0.35] });
m.point("equator", "Equator", place(-85, 0, R), "The line halfway between the poles. The Sun is high here all year, so it stays warm.");
m.point("tropic_of_cancer", "Tropic of Cancer", place(-100, 23.44, R), "At noon in late June the Sun stands straight overhead here. No place further north ever sees that.");
m.point("tropic_of_capricorn", "Tropic of Capricorn", place(-70, -23.44, R), "At noon in late December the Sun stands straight overhead here.");
m.point("arctic_circle", "Arctic Circle", place(-95, 66.56, R), "North of this line the Sun doesn't set on the June solstice and doesn't rise on the December one.", { from: [0, 1, 0.8] });
const round = (lat) => Array.from({ length: 48 }, (_, i) => place(FRONT + (i / 48) * 360, lat, R * 1.002));
m.path("equator_line", "Round the equator", round(0), "Once round the Earth is about 40,000 km.", { closed: true });
m.path("tropic_north_line", "The Tropic of Cancer", round(23.44), "23.4 degrees north, as much as the axis leans.", { closed: true });
m.path("tropic_south_line", "The Tropic of Capricorn", round(-23.44), "23.4 degrees south, as much as the axis leans.", { closed: true });
m.path("axis", "The Earth's axis", [[0, -R * 1.25, 0], [0, 0, 0], [0, R * 1.25, 0]], "The line the Earth turns about, once a day. It leans 23.4 degrees from upright to its path round the Sun.");
m.path("to_the_centre", "Down to the centre", [inside(R, 12), inside(4, 12), inside(1.3, 12), [0, 0, 0]], "6,371 km: through the crust, the mantle, the liquid outer core and the solid inner core.", { through: ["crust", "upper_mantle", "lower_mantle", "outer_core", "inner_core"] });
await m.save({ folder: process.env.LAB_OUT });
writeFileSync(path.join(process.env.LAB_OUT ?? OUT, "earth-night.webp"), await webp("night16.jpg", 2048, 80));
