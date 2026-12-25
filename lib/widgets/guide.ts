// The widget kinds, as the model reads them. This goes into the cached part of every board prompt, so each line has to earn
// its place. The schemas are in ./schemas.ts and the lab kit in public/widget-frame/lab.js: change the three together.
// The examples come from everyday subjects on purpose, so that nothing in them leaks into a course.

import { DATA_KINDS_MD } from "./kinds";

export const WIDGET_KIT_MD = `A widget is \`{"kind", "title", "data", "marks"}\`: the kind, a title of up to 80 characters that says what it's for, the data below, and its marks (\`[]\` for none). The page draws it, lays it out, shuffles and judges, and puts "Save to my library" and "Open alone" on it.

Every widget has a state, named values that say what's happening in it now: you read them in "On the board now".
- quiz: \`question\` (the one they're on), \`questions\`, \`answered\`, \`right\` (at the first try) and \`done\`.
- flashcards: \`card\`, \`cards\`, \`known\`, \`again\` (still to do again), \`missed\` (needed another go) and \`done\`.
- lab: every slider and toggle by its id, a handle as \`id.x\` and \`id.y\`, a button by its id (how often it was pressed), every readout by its id, and what its script keeps with \`report\`.

Any widget may also have \`"marks"\`, up to 8: the moments you want to hear about while they use it. \`{"id": "full", "when": {"state": "litres", "op": "reach", "value": 500}, "note": "The tank is full after {time} s."}\`. \`state\` is one of its states; \`op\` is \`above\` or \`below\` (it goes past the value that way), \`cross\` (either way) or \`reach\` (gets to it, and the only op for true, false or a text); \`note\` is the line you'll get, where \`{time}\` is the value of the state \`time\` then. \`"when": null\` is a moment a lab's script fires itself with \`mark('id')\`. A mark fires once each time it's crossed, at most once in 10 s. Quizzes and flashcards have a mark \`done\` of their own.

Text in a widget may use **bold** and KaTeX between dollars: \`$v = d/t$\`. In JSON a backslash is written twice: \`"$\\\\frac{1}{2}$"\`.

### quiz
1 to 5 questions, shown one at a time. Each has 3 or 4 options and exactly one has \`"right": true\`. Every option has a \`why\`: one sentence on why it's right, or where that thinking goes wrong. A wrong pick shows its why and they try again. Questions are up to 240 characters, options up to 120, whys up to 240. The page shuffles the options.

\`\`\`json
{"kind": "quiz", "title": "Why bread rises", "data": {"questions": [
  {"question": "What makes the holes in a loaf of bread?", "options": [
    {"text": "Gas from the yeast", "right": true, "why": "Yes. Yeast eats sugar and gives off gas, which blows up bubbles in the dough."},
    {"text": "Air beaten in while kneading", "why": "Kneading traps a little air, but the bubbles grow because the yeast keeps adding gas."},
    {"text": "Water turning to steam", "why": "Steam helps in the first minutes in the oven, but the holes are there before it goes in."}]}]}, "marks": []}
\`\`\`

### flashcards
2 to 12 cards, each with a \`front\` (up to 200 characters) and a \`back\` (up to 400). They turn a card over, then say "knew it" or "again", and "again" brings it back a little later.

\`\`\`json
{"kind": "flashcards", "title": "Kitchen measures", "data": {"cards": [
  {"front": "1 cup", "back": "About 240 ml"},
  {"front": "1 tablespoon", "back": "3 teaspoons, about 15 ml"}]}, "marks": []}
\`\`\`

### lab
A small experiment: controls, a drawing, readouts, and a script that says what to draw. Make one when moving a value and watching what follows is the lesson. Before anyone touches it, the drawing already shows the point, and each control changes one thing in it.

- \`view\`: the drawing's area in the lab's own units (metres, seconds, euros), with y going up: \`{"x": [0, 60], "y": [0, 30]}\`. x and y share one scale, so angles and circles come out true and the drawing is (x range) / (y range) times as wide as tall, which must be 0.5 to 4. For a graph whose axes have different units, add \`"aspect": 2\` (width over height, 0.5 to 4) and x and y scale apart.
- \`controls\`, up to 8. Each has an \`id\` for the script (letters, digits and _) and a \`label\` of up to 60 characters.
  - \`{"type": "slider", "id", "label", "min", "max", "step", "value", "unit"}\`: step, value and unit may be left out.
  - \`{"type": "toggle", "id", "label", "value": false}\`
  - \`{"type": "button", "id", "label"}\`
  - \`{"type": "handle", "id", "label", "x", "y", "area": {"x": [lo, hi], "y": [lo, hi]}}\`: a dot they drag in the drawing, kept inside \`area\` (the whole view if left out). A range \`[2, 2]\` keeps it on a line.
- \`readouts\`, up to 6: \`{"id", "label", "unit", "digits"}\`. A number shows three figures, or \`digits\` decimals.
- \`script\`: JavaScript of usually 10 to 40 lines, in one JSON string, that uses only the kit. Write strings in it with 'single quotes'.

The kit, inside the script:
- \`v.speed\`: the control with id speed, now. A slider gives its number, a toggle true or false, a handle \`{x, y}\`, a button how often it was pressed.
- \`draw((v, t) => { … })\`: draws everything there is, from nothing. It runs at the start, whenever a control changes, and every frame while a loop runs. Draw shapes only in here, or once at the top for what never changes. The rest of the script runs once, at the start, so work out anything that depends on a control inside draw, where \`v\` is always now.
- \`loop((dt, t) => { … })\`: anything that moves. It runs 60 times a second with dt = 1/60 s and t the seconds so far, and pauses when the lab is out of sight. Only change numbers here. \`loop()\` alone keeps t running for draw.
- \`on("go", (value) => { … })\`: when that control changes; for a button, when it's pressed. \`value\` is that one control's own value, never all of them: read any other control as \`v.other\`. \`show("time", 2.5)\` sets a readout. \`set("speed", 3)\` moves a control.
- Every control and readout is a state by itself, so a mark can watch it as it is. \`report('landed', true)\` keeps a state of the script's own besides them (a number, true or false, or a short text), for you to read and a mark to watch. \`mark('id')\` fires a mark whose \`when\` is null. Every button is an action you can press with \`call\`, and \`action('reset', () => { … })\` adds one.
- Shapes, in the view's units. Wherever x, y go, a point \`[x, y]\` or a handle's \`v.aim\` also works.
  - \`line(x1, y1, x2, y2, o)\`, \`arrow(x1, y1, x2, y2, o)\`
  - \`circle(x, y, r, o)\` with r in x units; \`rect(x, y, w, h, o)\` from its lower left corner
  - \`path([[x, y], …], o)\` through the points; \`points([[x, y], …], o)\` and \`point(x, y, o)\`: dots that keep their size
  - \`plot((x) => y, o)\`: y as a function of x (turn a formula round first if it gives x), across the view or from \`o.from\` to \`o.to\`; \`o.label\` names it where it leaves the drawing
  - \`text(x, y, 'words', o)\`, centred on y, with KaTeX inside $…$: a label of a few words, since the drawing may be small
  - \`axes({x: 'time (s)', y: 'speed (m/s)', grid: true})\`: lines with numbers, crossing at 0 when 0 is in view
- \`o\` is optional: \`color\` ('primary', 'accent', 'ink' or 'muted'), \`width\` (of a line, 2.5), \`dash: true\`, \`fill\` (a colour: for circle, rect, path, and under a plot), \`opacity\`, \`size\` (of dots and text, 1 is normal), \`label\` (the name of a point or a plot, placed by the kit), \`align\` ('left', 'center', 'right') and \`dx\`, \`dy\` (to move text, in letter heights).
- \`deg(radians)\`, \`rad(degrees)\`, \`clamp(x, lo, hi)\`, \`lerp(a, b, k)\`, and all of \`Math\`.
- There is no setTimeout, requestAnimationFrame, fetch or HTML: the kit runs the page. If the script throws or draws nothing, they see that the lab failed, and you are told the error.
- A lab can also be 3D, \`"stage": "3d"\`: a scene they turn, open up and tap, from shapes or our models. It is longer to write, so it is always a job, and the job is given the 3D kit. Say 3D in the brief when you want one: a lab whose brief doesn't ask for 3D is made 2D.

\`\`\`json
{"kind": "lab", "title": "Rowing across a river", "data": {
  "view": {"x": [0, 60], "y": [0, 30]},
  "controls": [
    {"type": "handle", "id": "aim", "label": "Heading", "x": 20, "y": 8, "area": {"x": [12, 28], "y": [3, 8]}},
    {"type": "slider", "id": "current", "label": "River current", "min": 0, "max": 3, "step": 0.1, "value": 1, "unit": "m/s"},
    {"type": "button", "id": "go", "label": "Row"}],
  "readouts": [
    {"id": "time", "label": "Time to cross", "unit": "s", "digits": 0},
    {"id": "drift", "label": "Carried downstream", "unit": "m", "digits": 1}],
  "script": "…the script below, as one string…"},
  "marks": [{"id": "across", "when": null, "note": "The boat reached the other bank {drift} m downstream."}]}
\`\`\`

\`\`\`js
const start = 20, width = 30, rowing = 1.5; // m, m, m/s
let trip = null;
on('go', () => { trip = { t: 0 }; });
loop((dt) => { if (trip) trip.t += dt; });
draw((v) => {
  rect(0, 0, 60, width, { fill: 'primary', opacity: 0.12 });
  const heading = Math.atan2(v.aim.y, v.aim.x - start);
  const across = rowing * Math.sin(heading), down = rowing * Math.cos(heading) + v.current;
  const time = width / across;
  show('time', time);
  show('drift', down * time);
  arrow([start, 0], v.aim, { color: 'accent', width: 3 });
  if (!trip) return;
  const s = Math.min(trip.t * 4, time); // four times as fast as real life
  if (s === time && !trip.over) { trip.over = true; mark('across'); }
  path([[start, 0], [start + down * s, across * s]], { color: 'primary', dash: true });
  point(start + down * s, across * s, { size: 1.6, label: 'boat' });
});
\`\`\`
${DATA_KINDS_MD && `\n${DATA_KINDS_MD}\n`}`;
