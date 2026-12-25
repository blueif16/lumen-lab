// Scenes: drawings where the model says what is there and how it relates, and code works out where everything goes. The code
// that draws them is public/slide-frame/scene.js with scene-science.js and scene-maths.js. It runs here as well, so a scene is
// checked by drawing it: every state is laid out, and what can't be true or doesn't fit comes back as a sentence that says what
// to change. What each kind takes stands here twice, for the check (KINDS) and for the model (SCENES_MD): change them together.
import "../../public/slide-frame/scene.js";
import "../../public/slide-frame/scene-science.js";
import "../../public/slide-frame/scene-maths.js";

type Scene = Record<string, unknown> & { draw: string };
/** What a drawing is made of. tests/frame/scenes.test.ts measures these. */
export interface SceneShape { part: string | null; cls: string; points?: number[][]; c?: number[]; r?: number; arrow?: boolean; closed?: boolean; ghost?: boolean; hole?: number }
export interface SceneLabel { part: string | null; text: string; cls: string; x: number; y: number; w: number; h: number; free: boolean; /** A thin line from the thing to its name. */ lead: number[][] | null }
export interface SceneDrawing { w: number; h: number; shapes: SceneShape[]; labels: SceneLabel[]; parts: Map<string, { id: string; kind: string }>; facts: Record<string, Record<string, string>>; wrongs: string[] }
interface Engine {
  kinds: Record<string, unknown>;
  parse(text: string): unknown;
  statesOf(scene: Scene): Scene[];
  between(a: unknown, b: unknown, t: number): Scene;
  drawAll(scene: Scene, size: { w: number; h: number }, measure?: undefined, lang?: string): SceneDrawing[];
  placeLabels(drawing: SceneDrawing): SceneLabel[];
  drawState(state: Scene, all: Scene[], size: { w: number; h: number }, measure: Engine["guess"], lang?: string): SceneDrawing;
  check(scene: Scene, size?: { w: number; h: number }, lang?: string): string[];
  words(scene: Scene, lang?: string, holds?: boolean): string[];
  guess(text: string, cls: string, wide: number): { w: number; h: number };
  formula(text: string): (known: Record<string, number>) => number;
  boxOf(shape: SceneShape): { x: number; y: number; w: number; h: number };
}
export const sceneEngine = (globalThis as unknown as { slideScene: Engine }).slideScene;

/* ---------- what each kind takes ---------- */

const N = "a number", W = "a whole number", T = "a text", F = "true or false", ANY = "anything";
type Kind = typeof N | typeof W | typeof T | typeof F | typeof ANY;
interface Fields { [name: string]: What }
/** One of several texts, a list of things, one of several forms, or an object with these fields. */
type What = Kind | { oneOf: string[] } | { list: What } | { either: What[] } | { fields: Fields; more?: What };
const of = (fields: Fields): What => ({ fields });
const list = (what: What): What => ({ list: what });
const either = (...what: What[]): What => ({ either: what });
const oneOf = (...texts: string[]): What => ({ oneOf: texts });

const COLOUR = oneOf("main", "accent", "ink", "quiet");
const AXIS = of({ from: N, to: N, every: N, name: T });
const NAMED = of({ name: T });
const PART: What = either(N, T, of({ size: either(N, T), name: T }));

const KINDS: Record<string, Fields> = {
  light: {
    body: of({ shape: oneOf("pool", "slab", "prism", "drop", "mirror", "fibre"), n: N, name: T, apex: N }), around: of({ n: N, name: T }), normal: T, angles: F, turn: F, spread: of({ times: N, note: T }),
    rays: list(of({ angle: N, height: N, from: oneOf("body"), bounces: W, colour: oneOf("main", "accent", "ink", "white", "red", "orange", "yellow", "green", "blue", "indigo", "violet"), in: T, inside: T, back: T, out: T, reflected: either(T, F) })),
  },
  lens: { f: N, unit: T, name: T, object: of({ at: N, height: N, name: T }), image: NAMED, rays: of({ names: list(T) }) },
  orbit: { light: oneOf("left", "right"), sun: NAMED, centre: of({ name: T, shines: F }), body: of({ name: T, at: either(N, T), tilt: N }), marks: list(of({ at: either(N, T), name: T })), seen: either(T, F, of({ name: T, from: oneOf("north", "south") })) },
  forces: {
    surface: either(oneOf("ground", "rope", "nothing"), of({ slope: N, name: T })), block: of({ name: T, mass: N }), still: F, unit: T, g: N, net: either(T, NAMED), split: either(T, of({ of: T, along: T, into: T })),
    forces: list(of({ is: oneOf("weight", "normal", "friction", "tension"), size: N, mu: N, toward: oneOf("up", "down", "left", "right", "uphill", "downhill"), angle: N, name: T })),
  },
  pulley: { ropes: W, lift: N, unit: T, lengthUnit: T, load: of({ size: N, name: T }), pull: of({ size: N, name: T }), wheels: NAMED, rope: NAMED },
  path: { speed: N, angle: N, from: N, g: N, time: N, every: N, unit: T, name: T, velocity: either(T, of({ name: T, across: T, up: T })), top: either(T, NAMED), lands: either(T, NAMED), ball: NAMED },
  atom: { of: T, ion: W, neutrons: W, name: T, nucleus: either(T, NAMED), outer: either(T, NAMED), shells: list(T) },
  molecule: { of: T, formula: T, name: T, hydrogens: F, angle: either(F, of({})), charges: either(F, of({})), pairs: either(F, NAMED) },
  reaction: { from: list(of({ n: W, of: T, name: T })), to: list(of({ n: W, of: T, name: T })) },
  circuit: { battery: of({ volts: N, name: T }), loop: list({ fields: {} }) },
  layers: { shape: oneOf("ball", "stack"), unit: T, zero: oneOf("top", "bottom"), values: F, layers: list(of({ size: N, name: T })), marks: list(of({ at: N, name: T })) },
  inside: { body: of({ name: T, shape: oneOf("round", "box"), wall: T }), parts: list(of({ name: T, shape: oneOf("round", "oval", "bean", "stack", "folds"), size: oneOf("large", "medium", "small", "tiny"), many: W, where: oneOf("middle", "edge"), in: T })) },
  cycle: { middle: T, start: F, stages: list(of({ name: T, note: T, next: T })) },
  plot: {
    x: AXIS, y: AXIS, let: { fields: {}, more: N }, grid: F, curves: list(of({ y: T, name: T, from: N, to: N, dash: F, colour: COLOUR })),
    points: list(of({ on: T, x: N, y: N, cross: list(T), near: N, top: T, bottom: T, name: T, guides: F })), lines: list(of({ tangent: T, x: N, at: T, through: list(T), name: T, rise: either(F, of({ across: T, up: T })) })),
    areas: list(of({ under: T, above: T, from: N, to: N, blocks: W, name: T })), data: list(of({ points: list(list(N)), name: T, join: F, fit: either(F, T, NAMED), colour: COLOUR })),
  },
  bars: { unit: T, bars: list(of({ name: T, value: N, key: F })) },
  geometry: {
    unit: T, letters: F, values: F, points: { fields: {}, more: list(N) }, triangle: { fields: {}, more: N }, parallelogram: { fields: { corners: T }, more: N }, polygon: of({ corners: T, sides: W, side: N }), circle: of({ centre: T, r: N, name: T, points: { fields: {}, more: N } }),
    parallels: of({ angle: N, names: F }), also: list(of({ point: T, middle: T, foot: T, on: T, cross: list(T), balance: T, along: T, part: either(N, T) })),
    lines: list(either(T, of({ line: T, name: T, dash: F }))), circles: list(of({ centre: T, r: N, through: T, around: T, within: T, point: T, name: T })),
    angles: list(either(T, of({ at: T, name: T, value: F }))), lengths: list(either(T, of({ of: T, name: T, value: F }))), squares: list(either(T, of({ on: T, name: T }))),
  },
  numberline: { from: either(N, T), to: either(N, T), every: either(N, T), unit: T, points: list(of({ at: either(N, T), name: T })), jumps: list(of({ from: either(N, T), by: either(N, T), name: T })), spans: list(of({ from: either(N, T), to: either(N, T), name: T })) },
  fractions: { shape: oneOf("bar", "circle"), bars: list(of({ cut: W, take: N, name: T })) },
  area: { across: list(PART), down: list(PART), unit: T, grid: F, cells: ANY },
};
/** The parts of a circuit stand in one another, so they are written as a function of themselves. */
const PIECE = of({ is: oneOf("lamp", "resistor", "switch", "ammeter", "voltmeter"), ohms: N, closed: F, name: T, beside: ANY });
KINDS.circuit.loop = list(PIECE);
const ON_ALL = ["id", "hidden"];

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const quote = (x: unknown) => { const s = JSON.stringify(x) ?? String(x); return s.length > 60 ? `${s.slice(0, 57)}…` : s; };
const say = (what: What): string =>
  typeof what === "string" ? what
    : "oneOf" in what ? `one of ${what.oneOf.map((t) => `"${t}"`).join(", ")}`
      : "list" in what ? "a list in […]"
        : "either" in what ? what.either.map(say).join(", or ")
          : `an object${Object.keys(what.fields).length ? ` with ${Object.keys(what.fields).join(", ")}` : ""}`;

/** Compares what is written with what the kind takes. A field nobody reads would silently draw nothing. */
function look(value: unknown, what: What, path: string, add: (m: string) => void): void {
  const no = () => add(`${path} is ${quote(value)}. It has to be ${say(what)}.`);
  if (value === null || what === ANY) return;
  if (what === N) { if (typeof value !== "number" || !Number.isFinite(value)) no(); return; }
  if (what === W) { if (!Number.isInteger(value)) no(); return; }
  if (what === T) { if (typeof value !== "string" && typeof value !== "number") no(); return; }
  if (what === F) { if (typeof value !== "boolean") no(); return; }
  if ("oneOf" in what) { if (typeof value !== "string" || !what.oneOf.includes(value)) no(); return; }
  if ("list" in what) {
    // One thing without its brackets is read as a list of one.
    (Array.isArray(value) ? value : [value]).forEach((v, i) => look(v, what.list, Array.isArray(value) ? `${path}[${i}]` : path, add));
    return;
  }
  if ("either" in what) {
    const tries = what.either.map((w) => { const own: string[] = []; look(value, w, path, (m) => own.push(m)); return { w, own }; });
    if (tries.some((t) => !t.own.length)) return;
    const near = isObject(value) && tries.find((t) => typeof t.w === "object" && "fields" in t.w);
    return near ? near.own.forEach(add) : no();
  }
  if (!isObject(value)) return no();
  for (const [key, v] of Object.entries(value)) {
    if (Object.hasOwn(what.fields, key)) look(v, what.fields[key], `${path}.${key}`, add);
    else if (ON_ALL.includes(key)) continue;
    else if (what.more) look(v, what.more, `${path}.${key}`, add);
    else add(`${path} has "${key}", and nothing is drawn for that. It takes ${Object.keys(what.fields).join(", ") || "only id and hidden"}.`);
  }
}

function idsIn(node: unknown, out: string[] = []): string[] {
  if (Array.isArray(node)) for (const x of node) idsIn(x, out);
  else if (isObject(node)) {
    if (typeof node.id === "string") out.push(node.id);
    for (const [k, x] of Object.entries(node)) if (k !== "steps") idsIn(x, out);
  }
  return out;
}

function read(text: string): Scene | string {
  let scene: unknown;
  try {
    scene = sceneEngine.parse(text);
  } catch (e) {
    return `The scene isn't valid JSON: ${(e as Error).message}. Write names and texts in double quotes, and no comments and no comma after the last item.`;
  }
  if (!isObject(scene)) return "The scene has to be one JSON object in {…}.";
  if (typeof scene.draw !== "string" || !Object.hasOwn(KINDS, scene.draw)) return `"draw" is ${quote(scene.draw)}. It can be: ${Object.keys(KINDS).join(", ")}.`;
  return scene as Scene;
}

/** What is wrong with a scene, in sentences that say what to change. Empty: every state of it can be drawn, with all its names. */
export function checkScene(text: string, lang = "en"): string[] {
  const scene = read(text);
  if (typeof scene === "string") return [scene];
  // Whatever a model writes comes to an answer here, and never to an error that would take the whole slide with it.
  try {
    return problemsOf(scene, lang);
  } catch (e) {
    return [`This ${scene.draw} scene can't be drawn as it is written: ${(e as Error).message}. Compare it with the instructions for ${scene.draw}.`];
  }
}

function problemsOf(scene: Scene, lang: string): string[] {
  const misread = misreadIn(scene);
  return misread.length ? misread : sceneEngine.check(scene, undefined, lang);
}

/** What stands in it that isn't as its kind takes it. Nothing is drawn to find this out. */
function misreadIn(scene: Scene): string[] {
  const out = new Set<string>();
  const { draw, title, steps, ...parts } = scene;
  const field = (at: Record<string, unknown>, where: string) => {
    for (const [key, value] of Object.entries(at)) {
      if (Object.hasOwn(KINDS[draw], key)) look(value, KINDS[draw][key], `${where}${key}`, (m) => out.add(m));
      else out.add(`${where}"${key}" isn't something a ${draw} scene draws. It takes ${Object.keys(KINDS[draw]).join(", ")}.`);
    }
  };
  if (typeof title !== "string" || !title.trim()) out.add('The scene has no "title": one sentence that says what the drawing shows.');
  field(parts, "");
  const ids = idsIn(parts);
  for (const id of new Set(ids.filter((id, i) => ids.indexOf(id) !== i))) out.add(`The id "${id}" is given twice. Each part needs one of its own.`);

  const all = Array.isArray(steps) ? steps : [];
  if (all.length < 3 || all.length > 6) out.add(`The scene has ${all.length} "steps". Give it 3 to 6.`);
  let known = parts as Record<string, unknown>;
  all.forEach((s: unknown, i) => {
    const where = `Step ${i + 1}`;
    if (!isObject(s)) return out.add(`${where} has to be an object with name and line.`);
    for (const key of ["name", "line"]) if (typeof s[key] !== "string" || !s[key].trim()) out.add(`${where} has no "${key}".`);
    for (const key of Object.keys(s)) if (!["name", "line", "on", "set"].includes(key)) out.add(`${where} has "${key}". A step takes name, line, on and set.`);
    if (s.set === undefined) return;
    if (!isObject(s.set)) return out.add(`${where}: "set" has to be an object, such as {"${ids[0] ?? "ray"}": {…}}.`);
    const here = idsIn(known);
    for (const [name, value] of Object.entries(s.set)) if (!here.includes(name)) {
      if (Object.hasOwn(KINDS[draw], name)) look(value, KINDS[draw][name], `${where}: set.${name}`, (m) => out.add(m));
      else out.add(`${where} sets "${name}", and no part has that id. The ids are: ${here.join(", ") || "none"}. The fields are: ${Object.keys(KINDS[draw]).join(", ")}.`);
    }
    known = { known, set: s.set };
  });
  if (out.size) return [...out];

  // A part that a step changed is looked at again, whole.
  sceneEngine.statesOf(scene).slice(1).forEach((state, i) => {
    field(Object.fromEntries(Object.entries(state).filter(([key]) => key !== "draw" && key !== "title")), `Step ${i + 1}: `);
  });
  return [...out];
}

/**
 * What a scene says, for the prompts that see a slide only as text: its title, its names, and each step with its numbers.
 * Of one that can't be drawn, or isn't shown with them (`alone`): the steps that can be read without the drawing.
 */
export function sceneWords(text: string, lang = "en", alone = false): string[] {
  const scene = read(text);
  if (typeof scene === "string") return [];
  try {
    return sceneEngine.words(scene, lang, !alone && !misreadIn(scene).length).map((t) => t.replace(/\s+/g, " "));
  } catch {
    return (Array.isArray(scene.steps) ? scene.steps : []).flatMap((s) => (isObject(s) && typeof s.line === "string" && !/\{[^}]*\}/.test(s.line) ? [`${s.name}: ${s.line}`] : []));
  }
}
export type { Scene };

/* ---------- for the model ---------- */

export const SCENES_MD = `**A scene**, for anything with a true shape, place, angle or amount. You say what is there and how it relates, and the page works out every position and number and draws it. So a scene can't be wrong where a drawing by hand easily is. The \`<figure>\` then holds:

\`\`\`html
<script type="application/json" class="scene">
{"draw": "light", "title": "A ray of light goes from air into water",
"body": {"shape": "pool", "n": 1.33, "name": "Water"}, "around": {"name": "Air"},
"rays": [{"id": "ray", "angle": 55, "in": "Incoming ray", "inside": "Refracted ray"}],
"steps": [
{"name": "Straight down", "line": "At {ray.in} it doesn't bend at all.", "set": {"ray": {"angle": 0}}},
{"name": "At a slant", "line": "At {ray.in} it bends and goes on at {ray.inside}.", "set": {"ray": {"angle": 35}}},
{"name": "Almost flat", "line": "At {ray.in} it bends the most, down to {ray.inside}.", "on": ["ray"], "set": {"ray": {"angle": 75}}}]}
</script>
\`\`\`

- 3 to 6 \`steps\`, up to 4 words and one short sentence each. They stand beside the drawing in place of \`.points\`, and the page moves the drawing from one to the next. \`set\` changes parts by id or fields by name, and later steps keep it. \`on\` lists the ids a step is about, and the rest steps back. Change one thing at a time.
- Every part takes \`id\`, a \`name\` of up to 3 words, and \`"hidden": true\` until a step sets it to false.
- Numbers the page works out go into names and lines as \`{id.key}\`, with the keys given below in braces. Don't work them out yourself.
- If sizes or distances aren't true to scale, as in an orbit or a cell, say so in the \`<figcaption>\`.
- The colours come from the deck, so don't call a thing in the drawing by its colour.

What \`draw\` can be, with its fields:
- \`light\`: body {shape: pool, slab, prism, drop, mirror or fibre; n}, around {n}, normal (its name), turn: true (the angle it is turned by), rays [{angle from the normal, or height from -1 to 1 on a drop; from: "body" if it starts inside; colour, also white; the names of its stretches: in, inside, back, out, reflected}], spread {times, note} for wider colours. {ray.in, inside, out, reflected, turn, critical}
- \`lens\`: f (negative spreads light), unit, object {at, height}, image {name}, rays {}. {object.at} {image.at, height, times}
- \`orbit\`, seen from above the north pole: centre {name, shines: true for a sun}, or light: left or right with sun {name}; body {at: degrees from the light, a moon phase or june, september, december, march; tilt}, marks [{at, name}], seen: the name of the view from the centre. {body.lit, overhead}
- \`forces\`: surface {slope} or "rope" or "nothing", block {name, mass}, forces [{is: weight, normal, friction or tension; or toward: up, down, left, right, uphill, downhill; or angle; size; mu}], still: true or false, split {of, along, into}, net {name}, unit ("N" with a mass in kg). Leave out what follows: the size of a force that balances the others, and which way friction acts. {id.size, along, into} {net.size, speedsUp}
- \`pulley\`: ropes 1 to 6 that hold the load, load {size}, pull {name}, lift, unit, lengthUnit. {pull.size, way}
- \`path\` of a throw: speed, angle, from (height), time, unit, velocity {name, across, up}, top, lands. {top.high, time} {lands.range, time} {ball.high} {velocity.size}
- \`atom\`: of "Na", ion, nucleus, outer (names). {atom.protons, neutrons, electrons, outer, charge}
- \`molecule\`: of a formula such as "H2O", or SMILES; angle (only where all atoms lie flat, as in H2O or CO2), charges, pairs {name}. {molecule.formula, angle, mass}
- \`reaction\`: from and to [{n, of, name}], with atoms and charges balanced and up to 20 molecules. Each is called by its formula. {H.count}
- \`circuit\`: battery {volts}, loop [parts in order from the plus: {is: lamp, resistor, switch, ammeter or voltmeter; ohms, 10 if left out; closed}, or {"beside": [[…], […]]} for branches]. {id.amps, volts, watts} {battery.amps}
- \`layers\`: shape: ball (from the inside out) or stack (from the top), layers [{size}], unit, zero: top or bottom, marks on a stack [{at, name}]. {id.size, from, to} {id.share: of the thickness}
- \`inside\`: body {name, wall}, parts [{shape: round, oval, bean, stack or folds; size: large, medium, small or tiny; many, up to 24; where: middle or edge; in: an id}]
- \`cycle\`: stages [{name, note, next: what the arrow to the next one says}], middle.
- \`plot\`: x and y {from, to, name}, let {a: 2}, curves [{y: "a x^2 + 1"}], points [{on, x}, {cross: ["f", "g"]}, {top: "f"} or {x, y}; guides: true], lines [{tangent: "f", x} or {through: ["P", "Q"], rise: true}], areas [{under, above, from, to, blocks}], data [{points: [[1, 2]], join, fit}]. {P.x, y} {line.slope} {area.value, sum}
- \`bars\`: bars [{value, key: true for the one that matters}], unit. {id.value, share}
- \`geometry\`: triangle {"AB": 5, "AC": 4, "A": 60} (what is given; the rest follows), parallelogram, polygon {corners: "ABCDE" or sides: 8, side}, circle {centre, r, points {"A": 30}}, parallels {angle}, points {"A": [0, 0]}, also [{point: "M", middle: "AB"}, {point, foot: "C", on: "AB"} or {point, cross: ["AC", "BD"]}], lines ["CM"], angles ["ABC"], lengths ["AB"], squares ["AB"], circles [{around: "ABC"} or {within}], unit. An angle, a length or a square with a name is {id, at, of or on, name}; "value": false hides its number, for a length where no size is known. {ABC.angle, area} {AB.length}
- \`numberline\`: from, to, every (also "1/4"), points [{at}], jumps [{from, by}], spans [{from, to}], unit. Also for times. {jump.to}
- \`fractions\`: shape: bar or circle, bars [{cut, take, name: "3/4"}]. {id.percent}
- \`area\` for products: across [20, 3], down [10, 4], or with a letter across [{size: 5, name: "x"}, 3] and cells [["x²", "3x"], …], what stands in each. The cells are r1c1, r1c2 and so on. {r1c1.value} {whole.value}`;
