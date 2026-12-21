// The 3D part of the lab guide, for the job thread that writes a 3D lab (docs/design/lab3d.md). It is not in the
// board's cached prompt: a 3D lab is code-heavy, so he hands it to a job, and the job's message carries this and the list of
// assets (assetListMd). The kit is public/widget-frame/stage3d.js and the schema ./lab3d.ts: change the three together.
// The examples are everyday things on purpose, so nothing in them leaks into a course.
import type { AssetInfo } from "../assets/types";
import { LAB3D_LIMITS } from "./lab3d";

export const LAB_3D_MD = `### lab, 3D
A lab can be 3D: \`"stage": "3d"\` in its data. It is the same lab as above (controls, readouts, a script, the same \`v\`, \`draw\`, \`loop\`, \`on\`, \`show\`, \`set\`), but the script makes a three.js scene instead of a 2D drawing: shapes, our models by name, labels pinned to points, cuts, things the student taps. The student turns it by dragging (or with the arrow keys) and zooms with the wheel or + and -. Make one when seeing a thing from all sides, opening it up or moving its parts is the lesson.

\`{"kind": "lab", "title", "data": {"stage": "3d", "assets", "controls", "readouts", "script"}}\`
- \`assets\`: the names of the models, textures and sounds it uses, from the list of assets below (up to ${LAB3D_LIMITS.assets}). Leave it out if the lab builds everything from shapes.
- \`controls\` and \`readouts\` as for any lab, but no handles: the student turns the scene and taps its parts instead.
- \`script\`: up to ${LAB3D_LIMITS.script.toLocaleString("en")} characters of JavaScript in one JSON string. Write strings in it with 'single quotes'.
- There is no \`view\`: the kit frames the scene by itself.

How the script runs:
- The top of the script runs once and makes every object. \`draw((v, t) => { … })\` runs then, whenever a control changes, and every frame while a loop runs: in it only change what exists (\`.position\`, \`.rotation\`, \`.scale\`, \`.visible\`, a cut's \`at\`, a label's \`text()\`, \`show(…)\`). Making objects inside draw is an error. When a control changes how many things there are (teeth, steps, planets), make the most there can be at the top and set \`.visible\` in draw for as many as \`v\` says, or rebuild them in \`on(id, …)\`, removing the old ones from their parent first.
- Units are the scene's own; y is up and the camera starts in front, on +z. A model comes about 2 units across, centred on the origin, so make shapes to the same scale (a table 1.5 wide, not 150).
- Angles in three.js are radians: \`rad(45)\`. \`rotation.z\` turns about z, which you see head-on from the front.

The kit, inside the script (besides the lab's own \`v\`, \`draw\`, \`loop\`, \`on\`, \`show\`, \`set\`, \`deg\`, \`rad\`, \`clamp\`, \`lerp\`):
- Shapes, each added to the scene (or to \`parent\`) and returned as a three.js object. \`o\` may have \`at: [x, y, z]\`, \`turn: [x, y, z]\` (degrees), \`parent\` (an object to hang it on, so it moves with it), \`color\`, \`material\` and \`name\`.
  - \`box([w, h, d], o)\` centred on its place (\`o.round\`: rounded edges); \`ball(r, o)\`
  - \`rod(r, length, o)\` and \`cone(r, height, o)\` start at their place and go up their own y: a link from one joint to the next. A short rod is a disc lying flat; \`turn: [90, 0, 0]\` stands it up to face the front (a wheel, a coin, a clock face).
  - \`group(o)\`: an empty object to hang others on, such as a joint that turns everything after it
  - \`line([[x, y, z], …], o)\` and \`arrow(from, to, o)\`: thin tubes, \`o.width\` in scene units (0.012 if left out). Move them later with \`.set(points)\` and \`.set(from, to)\`.
- Colours: \`'primary'\`, \`'accent'\`, \`'ink'\`, \`'muted'\` or any CSS colour.
- \`material(name, {color})\`: the house materials. \`'plate'\` (the default for shapes) is the look of an engraved plate in an old atlas: ink lines that follow the form, darker where it turns from the light. \`'glow'\` is lit by itself, for markers, targets and paths; \`'glass'\` is a clear shell to see into. Use these rather than your own three.js materials, so every lab looks like ours. \`paint(object, 'plate', {color})\` gives everything under an object one material.
- \`model(name, o)\`: one of the lab's models, about \`o.size\` across (2 if left out), centred on the origin; \`o.floor: true\` stands it on y = 0. It keeps its own colours and textures; \`{material: 'plate', color}\` paints it in the house look. On the model: \`.points\` and \`.paths\` (the names in its parts file), \`.part(name)\`, \`.path(name)\`, \`.node(name)\` (a named piece of it) and, if it has any, \`.animations\` and \`.play(name)\`.
- \`part(name)\`: a named point (or path) of a model made so far, from its parts file. \`part(name, object)\` names an object of yours as a part. A part has \`.label\`, \`.about\`, \`.at()\` (where it is now, a Vector3) and \`.glow(on)\` to light it up. He can point at parts by name, and the student can tap them.
- \`tap(name, (part) => { … })\` when the student taps that part; \`tap((part) => { … })\` for any part. A point of a model is tapped near where it is (where its label's pin sits), or anywhere on its piece if it has one; an object of yours anywhere on it.
- \`label(at, 'words', o)\`: words pinned to a part (or its name), an object, or \`[x, y, z]\`; they follow it as the scene turns and fade when behind it. \`o.size: 'small'\`, \`o.color\`. Returns \`{text(words), show(on), remove(), position}\`. To label something that moves, pin the label to it and it follows. Keep labels to a few words, and only as many as can be read at once.
- \`cut(object, {normal, depth})\`: cuts the object open from the side \`normal\` points to (\`'x'\`, \`'-z'\` or \`[x, y, z]\`), so the inside shows, hatched. \`depth\` is how much of it is cut away, from 0 (nothing) to 1 (all), so a slider needs no sizes; set \`.depth\` in draw to move it. \`{normal, at}\` and \`.at\` place it in the scene's units instead; \`.on = false\` closes it.
- \`path(name)\`: a path from a model's parts file; \`path([[x, y, z], …], {closed})\`: one of your own. \`.at(k)\` is where it is at k from 0 (start) to 1 (end), \`.toward(k)\` which way it goes, \`.length\`, \`.line(o)\` draws it once. To move something along it: \`loop()\` and, in draw, \`dot.position.copy(route.at((t / 4) % 1))\`.
- \`sound(name).play()\`, \`.play({from, length})\` in seconds, \`.stop()\`: a sound from the lab's assets. A page may only start sound after the student's own tap, so play it from \`tap\` or \`on\`. Use one only when hearing it is part of the lesson.
- \`texture(name)\`: a picture from the lab's assets, for a three.js material's \`map\`.
- \`view('front')\`: looks at everything from \`'front'\`, \`'back'\`, \`'left'\`, \`'right'\`, \`'top'\`, \`'bottom'\` or \`'three-quarter'\` (the start if you choose none), as close as it fits; \`view('left', {fit: object})\` frames one object; \`view({from: [x, y, z], to: [x, y, z]})\`. At the top it is the start; later, from a button, the camera glides there. Choose the view that shows the lesson: something that turns about y (a wheel lying flat, an orbit) is only an edge from the front, and shows from the top or three-quarter.
- \`vec(x, y, z)\` makes a Vector3, \`color(name)\` a three.js Color, and \`THREE\`, \`scene\`, \`camera\` and \`orbit\` (the drag controls) are three.js itself, for anything the kit doesn't do.
- There is no setTimeout, requestAnimationFrame, fetch or HTML: the kit runs the page and has the assets in already. If the script throws, or the scene is empty, they see the lab failed and you are told the error with its line.

\`\`\`json
{"kind": "lab", "title": "The parts of a street lantern", "data": {
  "stage": "3d",
  "assets": ["lantern"],
  "controls": [
    {"type": "slider", "id": "open", "label": "Cut away", "min": 0, "max": 100, "step": 1, "value": 0, "unit": "%"},
    {"type": "button", "id": "side", "label": "Turn to its side"}],
  "readouts": [{"id": "picked", "label": "Tapped"}],
  "script": "…the script below, as one string…"}}
\`\`\`

\`\`\`js
const lantern = model('lantern', { floor: true, size: 2.4 });
for (const name of lantern.points) label(name, part(name).label, { size: 'small' });
const slice = cut(lantern, { normal: 'z' });
let picked = null;
tap((p) => {
  if (picked) picked.glow(false);
  picked = p;
  p.glow(true);
  show('picked', p.label);
});
on('side', (n) => view(n % 2 ? 'right' : 'front'));
draw((v) => { slice.depth = v.open / 100; });
view('front');
\`\`\`

A thing with joints, built from shapes: a desk lamp with sliders \`lean\` and \`bend\` (degrees) and a readout \`height\`. Each joint is a group hung on the one before, so turning one carries everything after it.

\`\`\`js
const base = box([0.6, 0.08, 0.6], { at: [0, 0.04, 0], round: 0.02 });
const shoulder = group({ at: [0, 0.08, 0] });
rod(0.03, 0.8, { parent: shoulder });
const elbow = group({ parent: shoulder, at: [0, 0.8, 0] });
rod(0.025, 0.6, { parent: elbow });
const shade = cone(0.16, 0.22, { parent: elbow, at: [0, 0.6, 0], turn: [0, 0, 150], color: 'accent' });
draw((v) => {
  shoulder.rotation.z = rad(v.lean);
  elbow.rotation.z = rad(v.bend);
  show('height', shade.getWorldPosition(vec()).y);
});
view('front');
\`\`\`
`;

const mb = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** The assets a 3D lab may name, for the job's message: each with what it is and, for a model, its points and paths. */
export function assetListMd(assets: readonly AssetInfo[]): string {
  if (!assets.length) return "Assets you can use: none yet, so build from shapes.";
  const lines = assets.map((a) => {
    const head = `- \`${a.name}\` (${a.kind}, ${mb(a.bytes)}): ${a.title}.`;
    if (a.kind !== "model" || !a.parts) return head;
    const points = Object.entries(a.parts.points).map(([n, p]) => `${n} (${p.label})`);
    const paths = Object.entries(a.parts.paths).map(([n, p]) => `${n} (${p.label})`);
    return `${head}${points.length ? ` Points: ${points.join(", ")}.` : ""}${paths.length ? ` Paths: ${paths.join(", ")}.` : ""}`;
  });
  return `Assets you can use (name them in \`assets\`):\n${lines.join("\n")}`;
}
