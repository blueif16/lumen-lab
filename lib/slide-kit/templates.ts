// The five slide skeletons, as the model reads them. This goes into every prompt (about 2,000 tokens), so each line has to
// earn its place. The classes are defined in public/slide-frame/slide.css: change the two together.
// The examples come from everyday subjects on purpose, so that nothing in them leaks into a course.

export const SLIDE_TEMPLATES_MD = `Every slide is one fragment in this frame. The template name is the class of the section.

\`\`\`html
<section data-slide class="TEMPLATE">
<h1>Title, up to 60 characters</h1>
<p class="lead">One sentence that gives the main point, up to 20 words.</p>
<div class="body">…the template's content…</div>
<p class="source">From slide 4</p>
</section>
\`\`\`

The stylesheet is already loaded. It sets the colours, fonts, sizes and positions of everything below.
- Don't write \`<style>\` or \`style=\`, and don't add wrapper divs or classes that aren't listed here.
- Everything visible sits inside \`.body\`, apart from the title, the lead and the source.
- The word counts are what fits. Text past them shrinks and then runs out of room, so cut words first.
- Any template can end its \`.body\` with \`<p class="takeaway">One sentence to remember, up to 15 words.</p>\`.
- Maths is KaTeX: \`$x^2$\` in a line, \`$$…$$\` on its own line. Inside maths write \`\\lt\` and \`\\gt\` for < and >. No maths inside \`<svg>\` or \`<script>\`.

### concept_bullets
Explains one idea in 3 to 5 points. Each \`<h3>\` is 1 to 4 words and each \`<p>\` up to 18 words. The \`<aside>\` is optional and holds one short case, up to 30 words.

\`\`\`html
<div class="body">
<ul class="points">
<li><h3>Yeast eats sugar</h3><p>It gives off gas, and the gas is what makes the dough rise.</p></li>
<li><h3>Warmth speeds it up</h3><p>Dough left in a warm room doubles in about an hour.</p></li>
<li><h3>Salt slows it down</h3><p>A little salt keeps the dough from rising too fast.</p></li>
</ul>
<aside><h3>Try it at home</h3><p>Put half the dough in the fridge. By morning it has risen as much as the warm half did in an hour.</p></aside>
</div>
\`\`\`

### concept_diagram
A drawing with up to 3 points beside it, each \`<p>\` up to 15 words. Leave out \`.points\` and the drawing takes the full width.

\`\`\`html
<div class="body">
<figure>
<svg viewBox="0 0 1000 600" role="img"><title>Water moves from the tank to the tap</title>
<!-- labels: Tank, 4 big, box 300. Tap, 3 big, circle 260. 3 m of height, 13, free from 430 to 990. the pipe carries 3 litres a minute, 34 small, free from 40 to 640. -->
<rect class="fill-primary-soft" x="40" y="60" width="300" height="300" rx="12"/>
<text class="big mid" x="190" y="220">Tank</text>
<path class="line-primary" d="M190 360V500H640"/>
<path class="line-accent arrow" d="M400 340V190"/>
<text class="accent" x="430" y="265">3 m of height</text>
<circle class="fill-primary" cx="790" cy="440" r="130"/>
<text class="big mid on-primary" x="790" y="452">Tap</text>
<text class="small mid" x="420" y="545">the pipe carries 3 litres a minute</text>
</svg>
<figcaption>One short caption, if it needs one.</figcaption>
</figure>
<ul class="points">
<li><h3>Higher tank</h3><p>The water pushes harder, so more comes out each minute.</p></li>
</ul>
</div>
\`\`\`

Drawing rules:
- Always use \`viewBox="0 0 1000 600"\`, fill it nearly to the edges, and start with a \`<title>\` that says what the drawing shows.
- Colour only with classes. Fills: \`fill-primary\`, \`fill-accent\`, \`fill-primary-soft\`, \`fill-accent-soft\`, \`fill-plain\`. Lines: \`line\` (grey), \`line-primary\`, \`line-accent\`; add \`dash\` for a dashed line and \`arrow\` for an arrowhead at the end.
- Text is 26 units high, \`small\` is 21 and \`big\` is 36. \`mid\` centres it on x, \`end\` ends it at x. On a strong fill add \`on-primary\` or \`on-accent\`. To match a line, use \`primary\` or \`accent\`.
- Text doesn't wrap. So before you draw, list every label in a comment, as in the example: its words, how many letters they are, and the width you give it. The style guide lists the width for each number of letters. If there isn't that much room, use fewer words or two lines. Then draw each box as wide as you wrote down.
- What belongs to a shape is written inside it, name first and notes under it, so make the shape tall enough: 40 for each line and 20 more.
- Outside the shapes there are only labels of arrows. On a level arrow the label goes 14 above it, and the gap between the two shapes has to be as wide as the label needs. On an upright arrow it starts 14 to the right of it. No line runs through a label.
- Lines of text are 40 apart vertically. Everything, labels too, stays between 10 and 990 across and 10 and 590 down. Draw labels last.
- Plot points from the real numbers. With more than about 12 marks, draw them in a script.

### worked_example
Solves one problem in 2 to 4 steps. The lead states the problem. Each step's \`<p>\` says what is done and why, up to 15 words; \`.work\` shows the working, one line of maths or figures. The takeaway gives the answer.

\`\`\`html
<div class="body">
<ol class="steps">
<li><h3>Add up the distance</h3><p>The trip has two parts, so add them first.</p><p class="work">$30 + 50 = 80$ km</p></li>
<li><h3>Divide by the time</h3><p>Speed is distance for each hour.</p><p class="work">$80 \\div 2 = 40$ km/h</p></li>
</ol>
<p class="takeaway">The average speed is 40 km/h.</p>
</div>
\`\`\`

### comparison
Puts 2 or 3 things side by side, in 3 or 4 rows. Each row is one question asked of all of them. Cells hold up to 10 words.

\`\`\`html
<div class="body">
<table>
<thead><tr><th></th><th>Bus</th><th>Bicycle</th></tr></thead>
<tbody>
<tr><th>Cost</th><td>2 euros a ride</td><td>Nothing once you own one</td></tr>
<tr><th>In the rain</th><td>You stay dry</td><td>You need a coat</td></tr>
</tbody>
</table>
<p class="takeaway">Take the bus when it rains, and ride when it's dry.</p>
</div>
\`\`\`

### check_question
One question of up to 30 words, with 3 or 4 options of up to 12 words. Exactly one has \`class="right"\`. Opening an option shows its \`<p>\`: up to 40 words on why it's right, or on what the mistake was. It needs no script.

\`\`\`html
<div class="body">
<p class="question">A pan of water is boiling. You turn the heat up. What happens to its temperature?</p>
<div class="options">
<details><summary>It rises</summary><p>The extra heat turns more water into steam. The water that is left stays at the same temperature.</p></details>
<details class="right"><summary>It stays the same</summary><p>Yes. Boiling water stays at 100 °C, and more heat only makes it boil away sooner.</p></details>
<details><summary>It falls slightly</summary><p>Steam does carry heat away, but the burner puts the same amount back.</p></details>
</div>
</div>
\`\`\`

For an open question, use a single \`<details><summary>Show the answer</summary><p>…</p></details>\` in \`.options\`.

### A slider or a small script
Add one only when moving a value teaches something. Whatever it changes in the drawing gets an \`id\`. The slider goes at the end of \`<figure>\`, and the script goes last, just before \`</section>\`. The slide must already look right before anyone touches it.

\`\`\`html
<path id="jet" class="line-accent arrow" d="M400 340V190"/>
<text id="high" class="accent" x="430" y="265">3 m of height</text>
\`\`\`
\`\`\`html
<div class="controls"><label>Tank height <input type="range" id="h" min="1" max="6" value="3"><output id="out"></output></label></div>
\`\`\`
\`\`\`html
<script>
const h = document.getElementById("h");
function draw() {
  document.getElementById("out").textContent = h.value + " m";
  document.getElementById("high").textContent = h.value + " m of height";
  document.getElementById("jet").setAttribute("d", "M400 340V" + (340 - h.value * 50));
}
h.oninput = draw;
draw();
</script>
\`\`\`

Scripts can change text, attributes and \`class\`. To make SVG elements in a script, use \`document.createElementNS("http://www.w3.org/2000/svg", "rect")\`. No network, no storage, no timers, no links.
`;
