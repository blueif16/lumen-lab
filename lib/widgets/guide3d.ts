// The 3D part of the lab guide, for the job thread that writes a 3D lab (docs/design/lab3d.md). It is not in the
// board's cached prompt: a 3D lab is code-heavy, so he hands it to a job, and the job's message carries this and the list of
// assets (assetListMd). The kit is public/widget-frame/stage3d.js and the schema ./lab3d.ts: change the three together.
// The examples are everyday things on purpose, so nothing in them leaks into a course.
import type { AssetInfo } from "../assets/types";
import { LAB3D_LIMITS } from "./lab3d";

export const LAB_3D_MD = `### lab, 3D
A lab can be 3D: \`"stage": "3d"\` in its data. Make one when seeing a thing from all sides, opening it up, following what goes through it or moving its parts is the lesson. The student turns it by dragging (or with the arrow keys) and comes closer with the wheel or + and -.

\`{"kind": "lab", "title", "data": {"stage": "3d", "explore", "assets", "controls", "readouts", "script"}}\`

There are two ways to make one, alone or together. \`explore\` is data: name one of our models and say what there is to see, and the kit builds the lab. \`script\` is code: it makes a scene from shapes and models, with controls of your own. Take \`explore\` for getting to know a thing (its parts, what happens in it, finding them again), a script for a thing that answers to sliders, and both when the script makes the thing and they should get to know it.

What every 3D lab has already, so you write nothing for it: light, a stand with a soft shadow, a camera that keeps the object in sight, sharp drawing. With a model or \`explore\` also:
- names at the sides of the object, joined to their places by thin lines, which make room for each other;
- a tap on a part flies there; the rest steps back and a card says its name and what it does, with the next part and the way back;
- a bar with Parts (the list), X-ray (see through it), Take apart (if it is in pieces) and Cut open (a plane they pull through it by a handle, from the front, the side or the top).

#### explore
- \`model\`: one of the models below. Then the lab needs no script and no \`assets\`. Leave it out to explore what your script makes: name its things with \`part('barrel', object, {label, about})\` and use those names here.
- \`parts\`: what they go through, in that order (up to ${LAB3D_LIMITS.parts}): a name, or \`{"name", "label", "about"}\` to say it for this lesson. \`about\` is one or two sentences on the card: what it does, or how to recognise it. Our models have a label and a sentence for each part, in English, so in another language give both for every part you list, and list the parts a flow passes on its way: it stops only at those you named. Name the parts the lesson is about, not all there are.
- \`tour\`: a walk of up to ${LAB3D_LIMITS.tour} steps: \`{"title", "text"}\` and how the stage looks meanwhile, any of \`"look"\` (a part to fly to), \`"view"\`, \`"xray": true\`, \`"apart"\` (0 to 100), \`"cut"\` (0 to 100, with \`"side"\`: "front", "side" or "top"), \`"flow"\` (a path that runs in this step). Each step is set up afresh, so say all it needs. Let the steps follow what happens (where the blood goes next, what holds what), one thing each, and show in the picture what the text says.
- \`flows\`: what goes along a path, as a stream with direction and speed (up to ${LAB3D_LIMITS.flows}): a path's name, or \`{"path", "label", "color", "seconds"}\` with \`label\` saying what flows. They get play, stop, a bar to drag, slower, and a jump to the next place on its way. Here they run the whole time; in a step of the walk, only there.
- \`practice\`: up to ${LAB3D_LIMITS.practice} parts to find on the object, names hidden: a part's name, or \`{"part", "ask", "why"}\` with a question that has this one part as its answer ("What pushes the refill back?") and why it is. A wrong tap says what they did tap and what that does, and they try again. Ask for what the walk showed; asking by what a part does is worth more than by its name.
- \`view\`: the side it starts from (\`"front"\`, \`"back"\`, \`"left"\`, \`"right"\`, \`"top"\`, \`"bottom"\`, \`"three-quarter"\`). \`material\` and \`color\`: \`"plate"\` draws the model like an engraving in an old atlas; without them it keeps its own colours. \`tools\`: only these of \`"parts"\`, \`"xray"\`, \`"apart"\`, \`"cut"\`.

You can drive all of it on the board: set \`step\` (of the walk), \`xray\`, \`apart\`, \`cut\`, \`time\` and \`playing\`, call \`look_<part>\`, \`whole\` and \`find\` (starts the practice), and point at any part by its name. You read \`part\` (what they look at), \`stop\` (where the flow is), and of the practice \`asked\`, \`tries\`, \`tapped\`, \`found\` of \`of\`, \`first_try\` and \`missed\`, and hear when it is done or when they are stuck.

\`\`\`json
{"kind": "lab", "title": "How a street lantern hangs", "data": {
  "stage": "3d",
  "explore": {
    "model": "lantern",
    "parts": [
      {"name": "pole", "label": "Pole", "about": "Carries everything. Its arm holds the lamp away from the wood, so the flame can't reach it."},
      {"name": "chain", "label": "Chain", "about": "Lets the lamp swing in the wind instead of pulling at the arm."},
      {"name": "lamp", "label": "Lamp", "about": "Glass on all sides keeps the wind out and lets the light through."}],
    "tour": [
      {"title": "One thing holds the next", "text": "The lamp hangs on the chain, the chain on the arm, and the arm on the pole.", "view": "front"},
      {"title": "Only three pieces", "text": "Take it apart and you see how little there is to it.", "apart": 100},
      {"title": "Why a chain?", "text": "A stiff rod would bend the arm in every gust. The chain gives way.", "look": "chain"}],
    "practice": [
      {"part": "chain", "ask": "What keeps the wind from bending the arm?"},
      {"part": "lamp", "ask": "Where is the flame kept out of the wind?"}]}}}
\`\`\`

#### script
- \`assets\`: the names of the models, textures and sounds the script uses, from the list below (up to ${LAB3D_LIMITS.assets}). Leave it out if it builds everything from shapes.
- \`controls\` and \`readouts\` as for any lab, but no handles: the student turns the scene and taps its parts instead. Make controls for what the lesson turns on, not for looking: the bar has that.
- \`script\`: up to ${LAB3D_LIMITS.script.toLocaleString("en")} characters of JavaScript in one JSON string. Write strings in it with 'single quotes'.
- There is no \`view\` in \`data\`: the kit frames the scene by itself, and makes room when a control makes it grow.

How it runs:
- The top of the script runs once and makes every object. \`draw((v, t) => { … })\` runs then, whenever a control changes, and every frame while a loop runs: in it only change what exists (\`.position\`, \`.rotation\`, \`.scale\`, \`.visible\`, a cut's \`at\`, a label's \`text()\`, \`show(…)\`). Making objects inside draw is an error. When a control changes how many things there are (teeth, steps, planets), make the most there can be at the top and set \`.visible\` in draw for as many as \`v\` says, or rebuild them in \`on(id, …)\`, removing the old ones from their parent first.
- Units are the scene's own; y is up and the camera starts in front, on +z. A model comes about 2 units across, centred on the origin, so make shapes to the same scale (a table 1.5 wide, not 150).
- Angles in three.js are radians: \`rad(45)\`. \`rotation.z\` turns about z, which you see head-on from the front.

The kit, inside the script (besides the lab's own \`v\`, \`draw\`, \`loop\`, \`on\`, \`show\`, \`set\`, \`report\`, \`mark\`, \`action\`, \`deg\`, \`rad\`, \`clamp\`, \`lerp\`):
- Shapes, each added to the scene (or to \`parent\`) and returned as a three.js object. \`o\` may have \`at: [x, y, z]\`, \`turn: [x, y, z]\` (degrees), \`parent\` (an object to hang it on, so it moves with it), \`color\`, \`material\` and \`name\`.
  - \`box([w, h, d], o)\` centred on its place (\`o.round\`: rounded edges); \`ball(r, o)\`
  - \`rod(r, length, o)\` and \`cone(r, height, o)\` start at their place and go up their own y: a link from one joint to the next. A short rod is a disc lying flat; \`turn: [90, 0, 0]\` stands it up to face the front (a wheel, a coin, a clock face).
  - \`gear(teeth, {tooth, thick, hole})\`: a toothed wheel facing the front. \`tooth\` (0.1) is the length of one tooth and one gap, so gears with the same \`tooth\` fit each other, and more teeth make a bigger one. Put them \`a.radius + b.radius\` apart, and \`b.follow(a)\` in draw turns b as a turns it, tooth into gap. \`.teeth\` can change in draw; set the places again after it.
  - \`group(o)\`: an empty object to hang others on, such as a joint that turns everything after it
  - \`line([[x, y, z], …], o)\` and \`arrow(from, to, o)\`: thin tubes, \`o.width\` in scene units (0.012 if left out). Move them later with \`.set(points)\` and \`.set(from, to)\`.
- Colours: \`'primary'\`, \`'accent'\`, \`'ink'\`, \`'muted'\` or any CSS colour.
- \`material(name, {color, opacity})\`: what a thing is made of. \`'solid'\` (a shape's own if you say nothing) is matt, like painted wood or plastic; \`'metal'\`; \`'glass'\` is a clear shell to see into; \`'glow'\` is lit by itself, for markers, targets and paths; \`'plate'\` is the look of an engraved plate in an old atlas: ink lines that follow the form, darker where it turns from the light. Use these rather than your own three.js materials: they light up, step back and get cut with the rest. A shape takes them as \`{material: 'metal', color}\`; \`paint(object, 'plate', {color})\` gives everything under an object one material. Give things that differ colours that differ.
- \`model(name, o)\`: one of the lab's models, about \`o.size\` across (2 if left out), centred on the origin; \`o.floor: true\` stands it on y = 0. It keeps its own colours and textures; \`{material: 'plate', color}\` paints it. On the model: \`.points\` and \`.paths\` (the names in its parts file), \`.part(name)\`, \`.path(name)\`, \`.node(name)\` (a named piece of it) and, if it has any, \`.animations\` and \`.play(name)\`.
- \`part(name)\`: a named point (or path) of a model made so far, from its parts file. \`part(name, object, {label, about})\` names an object of yours as a part: do it for the things the lesson speaks of, and they can be listed, tapped, taken apart and pointed at like a model's. A part has \`.label\`, \`.about\`, \`.at()\` (where it is now, a Vector3) and \`.glow(on)\` to light it up.
- \`look('barrel')\` flies to a part as a tap does; \`look(null)\` goes back to the whole.
- \`tap(name, (part) => { … })\` when the student taps that part; \`tap((part) => { … })\` for any part. A point of a model is tapped near where it is (where its label's pin sits), or anywhere on its piece if it has one; an object of yours anywhere on it. The tap also opens the part's card, so this is for what else should happen.
- \`label(at, 'words', o)\`: words on a part (or its name), an object, or \`[x, y, z]\`; they follow it, and make room for each other. A model's part has them at the side with a line to it, the rest next to the thing. The parts in \`explore\` have theirs already. \`o.size: 'small'\`, \`o.color\`, \`o.place: 'side'\` or \`'near'\`. Returns \`{text(words), show(on), remove(), position}\`. Keep labels to a few words.
- \`cut(object, {normal, depth})\`: cuts the object open from the side \`normal\` points to (\`'x'\`, \`'-z'\` or \`[x, y, z]\`), so the inside shows, with a clean cut face in the thing's own colour (a thing that is only an outside, like the skull, shows hollow). \`depth\` is how much of it is cut away, from 0 (nothing) to 1 (all), so a slider needs no sizes; set \`.depth\` in draw to move it. \`{normal, at}\` and \`.at\` place it in the scene's units instead; \`.on = false\` closes it. For opening a thing up just to look, the bar's Cut open is enough: a cut in the script takes its place.
- \`path(name)\`: a path from a model's parts file; \`path([[x, y, z], …], {closed})\`: one of your own, drawn smoothly through its points; \`path({r, at, turn})\`: a circle, lying flat unless you turn it (an orbit). \`.at(k)\` is where it is at k from 0 (start) to 1 (end), \`.toward(k)\` which way it goes, \`.length\`, \`.line(o)\` draws it once. To move one thing of yours along it: \`loop()\` and, in draw, \`dot.position.copy(route.at((t / 4) % 1))\`.
- \`flow(path, {color, seconds, label})\`: a stream along a path (a name or a \`path(…)\`), with arrows that show its way and its speed, and play, stop, a bar to drag and slower for the student. \`label\` says what flows. Returns \`{show(on)}\`.
- \`process({seconds, stops: [{at, label, part}]}, (k) => { … })\`: something that happens over time and comes round again, such as one turn of a machine: k goes from 0 to 1, and in it you move what moves. The student plays, stops, drags and slows it, and jumps from stop to stop; \`at\` is where each stop is, from 0 to 1. Better than \`loop()\` for anything they should be able to stop and look at.
- \`sound(name).play()\`, \`.play({from, length})\` in seconds, \`.stop()\`: a sound from the lab's assets. A page may only start sound after the student's own tap, so play it from \`tap\` or \`on\`. Use one only when hearing it is part of the lesson.
- \`texture(name)\`: a picture from the lab's assets, for a three.js material's \`map\`.
- \`view('front')\`: looks at everything from \`'front'\`, \`'back'\`, \`'left'\`, \`'right'\`, \`'top'\`, \`'bottom'\` or \`'three-quarter'\` (the start if you choose none), as close as it fits; \`view('left', {fit: object})\` frames one object; \`view({from: [x, y, z], to: [x, y, z]})\`. At the top it is the start; later, from a button, the camera glides there. Choose the view that shows the lesson: something that turns about y (a wheel lying flat, an orbit) is only an edge from the front, and shows from the top or three-quarter.
- \`ground(false)\`: no stand under it, for things that hang in space (planets, molecules). A lab with a floor or table of its own gets none anyway.
- \`vec(x, y, z)\` makes a Vector3, \`color(name)\` a three.js Color, and \`THREE\`, \`scene\`, \`camera\` and \`orbit\` (the drag controls) are three.js itself, for anything the kit doesn't do.
- There is no setTimeout, requestAnimationFrame, fetch or HTML: the kit runs the page and has the assets in already. If the script throws, or the scene is empty, they see the lab failed and you are told the error with its line.

A lab with a script: a model with a slider of its own and a button.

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

/** left_ventricle: "Left ventricle". */
const inWords = (name: string) => name.charAt(0).toUpperCase() + name.slice(1).replaceAll("_", " ");

/** The assets a 3D lab may name, for the job's message: each with what it is and, for a model, its parts, its paths and whether it comes apart. */
export function assetListMd(assets: readonly AssetInfo[]): string {
  if (!assets.length) return "Assets you can use: none yet, so build from shapes.";
  // Most labels only say the name again, and he reads those off the name (tests/lab3d/assets.test.ts reads all of them back).
  const called = (name: string, label: string) => (label === inWords(name) ? "" : label);
  const lines = assets.map((a) => {
    const head = `- \`${a.name}\` (${a.kind}, ${mb(a.bytes)}): ${a.title}.`;
    if (a.kind !== "model" || !a.parts) return head;
    const { points, paths } = a.parts;
    const withWords = (n: string, ...words: string[]) => (words.some(Boolean) ? `${n} (${words.filter(Boolean).join("; ")})` : n);
    const names = Object.entries(points).map(([n, p]) => withWords(n, called(n, p.label)));
    const ways = Object.entries(paths).map(([n, p]) => withWords(n, called(n, p.label), p.carries ? `along it: ${p.carries}` : ""));
    const pieces = new Set(Object.values(points).flatMap((p) => (p.node ? [p.node] : []))).size;
    return `${head}${names.length ? ` Parts: ${names.join(", ")}.` : ""}${ways.length ? ` Paths: ${ways.join(", ")}.` : ""}${pieces > 1 ? " It comes apart." : names.length ? " It is one piece: its parts are places on it, and it doesn't come apart." : ""}`;
  });
  return `Assets you can use (a model by its name in \`explore\`, or any of them in \`assets\` for a script). A part's label is in brackets; where there is none it is the name in words: \`left_ventricle\` is "Left ventricle".\n${lines.join("\n")}`;
}
