// The widget kinds, as the model reads them. This goes into the cached part of every board prompt, so each line has to earn
// its place. The schemas are in ./schemas.ts and the lab kit in public/widget-frame/lab.js: change the three together.
// The examples come from everyday subjects on purpose, so that nothing in them leaks into a course.

import { DATA_KINDS_MD } from "./kinds";
import { flashcards } from "./kinds/flashcards";
import { quiz } from "./kinds/quiz";

export const WIDGET_KIT_MD = `A widget is \`{"kind", "title", "data", "marks"}\`: the kind, a title of up to 80 characters that says what it's for, the data below, and its marks (\`[]\` for none). The page draws it, lays it out, shuffles and judges, and puts "Save to my library" and "Open alone" on it.

Every widget has a state, named values that say what's happening in it now: you read them in "On the board now".
- quiz: \`question\` (the one they're on), \`questions\`, \`answered\`, \`right\` (at the first try), \`done\`, \`answer\` and \`sure\` (what they have there now), \`q1\`, \`q2\` … (how each went: "wrong, sure: …" with their first answer), \`tries\`, \`hints\`, \`sure_misses\` (sure and wrong, the ones to talk about first), \`missed\` (each one missed, and what they said) and \`outcome\`. You can set \`question\`, \`pick\` (an option or line, counted as you wrote them) and \`value\` (on a scale or number line), and call \`check\`, \`hint\`, \`show\`, \`next\`, \`again\` and \`missed\` (redo those).
- flashcards: \`card\` (the number of the one on top) and \`side\` ("front" or "back"), \`typed\` and \`judged\` (what they wrote for it and how it fits), \`cards\`, \`known\`, \`again\` (forgotten, still to come back), \`missed\` (forgotten the first time), \`hard\`, \`see_again\` (which ones, by number, and what they wrote instead), \`grades\` (one per card in order, every try: 1 forgot, 2 hard, 3 knew it, - not seen) and \`done\`.
- lab: every slider and toggle by its id, a handle as \`id.x\` and \`id.y\`, a button by its id (how often it was pressed), every readout by its id, and what its script keeps with \`report\`. With a clock or a \`predict\` also \`run\` (call it to start), \`paused\` and \`slow\`; \`guess\`, \`guess_off\` and \`guess_said\` (what they expected and what came); with goals \`tries\`, \`reached\` and \`goal_said\`; with a curve \`reading\` (where they are reading it, which you can set to point at a place). It fires marks of its own: \`guess\`, \`goal\` (\`goal2\`, \`goal3\`) when they get there, and \`stuck\` after every third miss.

What they answer in a quiz, on cards, in steps, on a timeline or on a map comes back on a later day as a question by itself, with nothing else of the widget or the board in sight. A question that says all it needs, its numbers and what it is about, can be answered then too.

Any widget may also have \`"marks"\`, up to 8: the moments you want to hear about while they use it. \`{"id": "full", "when": {"state": "litres", "op": "reach", "value": 500}, "note": "The tank is full after {time} s."}\`. \`state\` is one of its states; \`op\` is \`above\` or \`below\` (it goes past the value that way), \`cross\` (either way) or \`reach\` (gets to it, and the only op for true, false or a text); \`note\` is the line you'll get, where \`{time}\` is the value of the state \`time\` then. \`"when": null\` is a moment a lab's script fires itself with \`mark('id')\`. A mark fires once each time it's crossed, at most once in 10 s. Quizzes and flashcards have a mark \`done\` of their own.

Text in a widget may use **bold** and KaTeX between dollars: \`$v = d/t$\`. In JSON a backslash is written twice: \`"$\\\\frac{1}{2}$"\`.

${quiz.guide}

${flashcards.guide}

### lab
A small experiment: controls, a drawing, readouts, and a script that says what to draw. Make one when moving a value and watching what follows is the lesson. Before anyone touches it, the drawing already shows the point, and each control changes one thing in it. The kit does the rest: room for every label, what a curve says under their finger, the last setting pale beside the new one, pause, slow motion, and putting everything back.

- \`view\`: the drawing's area in the lab's own units (metres, seconds, euros), with y going up: \`{"x": [0, 60], "y": [0, 30]}\`. x and y share one scale, so angles and circles come out true and the drawing is (x range) / (y range) times as wide as tall, which must be 0.5 to 4. For a graph whose axes have different units, add \`"aspect": 2\` (width over height, 0.5 to 4) and x and y scale apart.
- \`controls\`, up to 8, each with an \`id\` for the script (letters, digits and _) and a \`label\` of up to 60 characters:
  - \`{"type": "slider", "id", "label", "min", "max", "step", "value", "unit"}\` (step, value and unit may be left out), \`{"type": "toggle", "id", "label", "value": false}\`, \`{"type": "button", "id", "label"}\`
  - \`{"type": "handle", "id", "label", "x", "y", "area": {"x": [lo, hi], "y": [lo, hi]}, "snap": 1}\`: a dot they drag in the drawing, its label beside it, inside \`area\` (the whole view if left out). \`[2, 2]\` keeps it on a line; \`snap\` stops it only at multiples.
- \`readouts\`, up to 6: \`{"id", "label", "unit", "digits"}\`. A number shows three figures, or \`digits\` decimals.
- \`clock\`, for something that happens once: \`{"label": "Throw", "until": 6}\`. It waits, and their press runs it from t = 0 to \`until\` seconds or \`stop()\`.
- \`graph\`: \`{"y": [0, 5], "names": ["time (s)", "height (m)"]}\`: a second drawing beside the first, where \`track\` draws curves as things happen.
- \`predict\`: they say what will come, run it, and see both. Until they have guessed, the other controls wait and the answer stays hidden, so open the lab on the case \`ask\` is about. \`{"ask", "of": "range", "range": [0, 60], "why"}\` guesses a readout on a scale (\`"along": "x"\` in place of \`range\`: by a marker in the drawing). \`{"ask", "draw": "speed", "why"}\`: they draw the curve of that name themselves. \`why\` is what they read then, whatever they guessed: one or two sentences on why it came out so.
- \`goals\`, up to 3, one after the other: \`{"ask", "of": "range", "between": [34, 36], "hint", "low", "high", "why"}\`. The lab judges what the readout shows, when a run ends or they let go of a control. \`low\` and \`high\` say what to try when the number is below or above; \`"along": "x"\` marks the place in the drawing.
- \`script\`: JavaScript of usually 10 to 40 lines, in one JSON string, that uses only the kit. Write strings in it with 'single quotes'.

The kit, inside the script:
- \`v.speed\`: the control with id speed, now. A slider gives its number, a toggle true or false, a handle \`{x, y}\`, a button how often it was pressed.
- \`draw((v, t) => { … })\`: draws everything there is, from nothing: at the start, whenever a control changes, and every frame while it moves. Draw shapes only in here, or once at the top for what never changes. The top runs once, so work out what depends on a control inside draw, start or loop.
- \`loop((dt, t) => { … })\`: anything that moves, 60 times a second with dt = 1/60 s and t the seconds so far. Only change numbers here. \`loop()\` alone keeps t running for draw. \`start((v) => { … })\` puts everything at its beginning, before the first run and each new one; \`stop()\` ends a run.
- \`on('go', (value) => { … })\`: when that control changes, or that button is pressed. \`value\` is that control's own; read any other as \`v.other\`. \`show('time', 2.5)\` sets a readout, \`set('speed', 3)\` moves a control.
- \`report('landed', true)\` keeps a state of the script's own (a number, true or false, a short text). \`mark('id')\` fires a mark whose \`when\` is null. \`action('reset', () => { … })\` adds something you can press with \`call\`, as you can every button.
- Shapes, in the view's units. Wherever x, y go, a point \`[x, y]\` or a handle's \`v.aim\` also works.
  - \`line(x1, y1, x2, y2, o)\`, \`arrow(x1, y1, x2, y2, o)\`, \`circle(x, y, r, o)\`, \`rect(x, y, w, h, o)\` from its lower left corner, \`path([[x, y], …], o)\`, \`points([[x, y], …], o)\` and \`point(x, y, o)\` (dots that keep their size), \`coil(x1, y1, x2, y2)\` (a spring), \`gear(x, y, r, {teeth, turn})\`
  - \`vector(x, y, dx, dy, o)\`: an arrow by its two parts, drawn too with \`parts: true\` or \`parts: ['across', 'up']\`
  - \`axes({x: 'time (s)', y: 'speed (m/s)'})\`; \`plot((x) => y, o)\` from \`o.from\` to \`o.to\`; \`area(f, a, b, {strips: 8})\` between a curve and 0, which gives its size back
  - \`field((x, y) => [dx, dy])\`: small arrows all over; \`heat((x, y) => value, {max})\`: colour, one for above 0 and one for below
  - \`text(x, y, 'words', o)\`, with KaTeX inside $…$: a few words
- What happens over time: \`track('height', y)\` in loop draws y against t, on the graph if there is one; \`trail('ball', x, y)\` in draw leaves its path.
- \`random()\`, \`random(1, 6)\`, \`random(list)\` and \`normal(mean, sd)\`; \`histogram(list, {from, to, bins})\` over \`axes\`.
- \`const w = world({gravity: 9.8, floor: 0, walls: true, bounce: 0.8, drag: 0})\` at the top or in start moves and draws real bodies: \`const b = w.body(x, y, {mass: 1, r: 0.2, vx, vy, label, grab: true})\` (b.x, b.y, b.vx, b.vy are its values now), \`w.spring(a, b, {k: 40, length: 1})\`, \`w.rod(a, b)\`, \`w.rope(a, b, {length, parts: 12})\` between bodies or points \`[x, y]\`, \`w.force((b) => [fx, fy])\`, \`w.energy().total\`.
- \`grip('angle', (value) => [x, y])\` once at the top: that slider becomes a dot on the drawing that they pull along this line.
- \`o\` is optional: \`color\` ('primary', 'accent', 'ink', 'muted', 'green' or 'coral'), \`width\` (of a line, 2.5), \`dash: true\`, \`fill\` (a colour, also under a plot), \`opacity\`, \`size\` (of dots and text, 1 is normal), \`label\` (the name of a point, vector or curve, placed by the kit), \`align\`, \`dx\`, \`dy\` (to move text, in letter heights), \`on: 'graph'\`, \`answer: true\` (hidden until they have guessed), \`part: 'wheel'\` (a name you can point at).
- \`deg(radians)\`, \`rad(degrees)\`, \`clamp(x, lo, hi)\`, \`lerp(a, b, k)\`, and all of \`Math\`. There is no setTimeout, fetch or HTML. If the script throws or draws nothing, they see that the lab failed, and you are told the error.
- A lab can also be 3D, \`"stage": "3d"\`: a scene they turn, open up and tap, from shapes or our models. It is longer to write, so it is always a job, and the job is given the 3D kit. Say 3D in the brief when you want one: a lab whose brief doesn't ask for 3D is made 2D.

\`\`\`json
{"kind": "lab", "title": "Crossing a river", "data": {
  "view": {"x": [0, 60], "y": [0, 36]},
  "clock": {"label": "Set off", "until": 12},
  "controls": [
    {"type": "handle", "id": "aim", "label": "Steer", "x": 20, "y": 9, "area": {"x": [12, 28], "y": [6, 9]}},
    {"type": "slider", "id": "current", "label": "Current", "min": 0, "max": 3, "step": 0.5, "value": 2, "unit": "m/s"}],
  "readouts": [{"id": "landed", "label": "Reached the bank at", "unit": "m", "digits": 1}],
  "predict": {"ask": "The boat is steered straight across. Where does it reach the other bank?", "of": "landed", "along": "x",
    "why": "While it crosses for 5 seconds, the river carries it along at 2 m/s."},
  "goals": [{"ask": "Now reach the bank straight across, at 20 m.", "of": "landed", "between": [19, 21], "along": "x",
    "low": "You steered too far against the current.", "high": "Steer more against the current.",
    "why": "Part of the boat's speed now cancels the current, and the rest takes it across."}],
  "script": "…the script below, as one string…"},
  "marks": []}
\`\`\`

\`\`\`js
const bank = 30, speed = 6; // m, m/s
let x, y;
const steer = () => {
  const way = Math.atan2(v.aim.y, v.aim.x - 20);
  return [speed * Math.cos(way), speed * Math.sin(way)];
};
start(() => { x = 20; y = 0; });
loop((dt) => {
  const [across, up] = steer();
  x += (across + v.current) * dt;
  y = Math.min(bank, y + up * dt);
  if (y === bank) { show('landed', x); stop(); }
});
draw((v, t) => {
  axes({ x: 'along the bank (m)', y: 'across (m)' });
  const [across, up] = steer();
  line([20, 0], v.aim, { color: 'muted', dash: true });
  trail('boat', x, y);
  vector(x, y, across, up, { color: 'accent', label: 'steered' });
  if (v.current) vector(x + across, y + up, v.current, 0, { color: 'primary', label: 'current' });
  point(x, y, { size: 1.6, label: 'boat' });
});
\`\`\`
${DATA_KINDS_MD && `\n${DATA_KINDS_MD}\n`}`;
