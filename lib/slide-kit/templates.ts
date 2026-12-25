// The slide skeletons, as the model reads them. This goes into every prompt (about 5,500 tokens), so each line has to
// earn its place. The classes are defined in public/slide-frame/slide.css: change the two together.
// The examples come from everyday subjects on purpose, so that nothing in them leaks into a course.

import { SCENES_MD } from "./scenes";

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

**Boxes and arrows**, for parts that act on each other: steps, causes, who passes what to whom. You name the boxes and say what leads to what. The page places and draws them.

\`\`\`html
<div class="body">
<figure>
<div class="flow">
<div class="box" id="rain"><b>Rain</b></div>
<div class="group"><h3>In the cellar</h3>
<div class="box key" id="tank"><b>Tank</b><small>holds 2000 litres</small></div>
<div class="box" id="filter"><b>Filter</b></div>
</div>
<div class="box" id="tap"><b>Garden tap</b></div>
<ul class="arrows">
<li data-from="rain" data-to="tank">down the gutter</li>
<li data-from="tank" data-to="filter"></li>
<li data-from="filter" data-to="tap">pumped up</li>
<li data-from="filter" data-to="tank" class="dash">too dirty</li>
</ul>
</div>
<figcaption>A short caption, if needed.</figcaption>
</figure>
<ul class="points">
<li><h3>Dirty water goes round</h3><p>The filter sends it back until it runs clear.</p></li>
</ul>
</div>
\`\`\`

- 3 to 8 boxes, in the order a reader meets them. Each has its own \`id\`, a name of up to 4 words and, if needed, a note of up to 6.
- Each \`<li>\` is one arrow, with a label of up to 4 words or none. \`dash\` makes it dashed. Arrows may also lead back.
- \`key\` marks the one box the slide is about. \`accent\` marks boxes of a second kind.
- \`group\` draws a named frame around boxes that belong together.

${SCENES_MD}

**A picture**, only for a thing that no scene can show, such as a map, a machine or a building. The \`<figure>\` then holds:

\`\`\`html
<svg viewBox="0 0 1000 600" role="img"><title>Water stands 3 m high in the tank</title>
<rect class="fill-primary-soft" x="300" y="60" width="400" height="480" rx="12"/>
<path class="line-accent arrow" d="M760 540V180"/>
<text class="accent" x="785" y="365">3 m</text>
<text class="big mid" x="500" y="320">Tank</text>
</svg>
\`\`\`

- Always use this \`viewBox\`, fill it nearly to the edges, and start with a \`<title>\` that says what the drawing shows.
- Colour only with classes. Fills: \`fill-primary\`, \`fill-accent\`, \`fill-primary-soft\`, \`fill-accent-soft\`, \`fill-plain\`. Lines: \`line\` (grey), \`line-primary\`, \`line-accent\`, with \`dash\` or \`arrow\`.
- Text is 26 units high, \`small\` is 21 and \`big\` is 36. \`mid\` centres it on x, \`end\` ends it at x. On a strong fill add \`on-primary\` or \`on-accent\`.
- Text doesn't wrap, and 10 letters are about 160 wide. A label goes inside a shape that is wider than it, or beside the thing where nothing else is drawn. Draw labels last.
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

### Quizzes and card games
The student plays the eight templates below. The page runs them: it shuffles the cards, judges each try and counts, so they have no script. You write every card where it belongs, and that is how the page knows the answer.

- The lead says what to do, such as "Put the steps in order, from first to last." A \`pop_quiz\` has no lead.
- \`<b>\` is what a card says, 1 to 5 words. Each card says something else and fits in one place only.
- \`<p>\` is what the student reads after a wrong try: one sentence, up to 15 words, on what they missed. It doesn't name the right place.
- The title and the lead give no answer away, and there is no takeaway.

### game_order
3 to 6 cards, written from first to last. Each one needs the one before it, so no two could swap.

\`\`\`html
<div class="body">
<ol>
<li><b>Write the letter</b><p>Every other step needs something to send.</p></li>
<li><b>Put it in the envelope</b><p>The letter has to be finished, and the envelope still open.</p></li>
<li><b>Seal the envelope</b><p>What isn't inside by now stays out.</p></li>
<li><b>Drop it in the postbox</b><p>From here on you can't change anything any more.</p></li>
</ol>
</div>
\`\`\`

### game_sort
4 to 8 cards that go into 2 or 3 groups, at least 2 in each. Each \`<h3>\` names a group, and the list after it holds the group's cards.

\`\`\`html
<div class="body">
<h3>Floats</h3>
<ul>
<li><b>Cork</b><p>It is full of tiny pockets of air.</p></li>
<li><b>Ice cube</b><p>Water takes up more room once it is frozen.</p></li>
</ul>
<h3>Sinks</h3>
<ul>
<li><b>Coin</b><p>It is small, but metal is heavy for its size.</p></li>
<li><b>Glass marble</b><p>It has no air in it, and glass is heavier than water.</p></li>
</ul>
</div>
\`\`\`

### game_match
3 to 5 pairs. Each \`<li>\` is one pair: the left card, the right card and the reason.

\`\`\`html
<div class="body">
<ul>
<li><b>Thermometer</b><b>How warm it is</b><p>The liquid in it swells and climbs up the tube.</p></li>
<li><b>Kitchen scale</b><b>How heavy it is</b><p>The bowl presses a spring down.</p></li>
<li><b>Measuring jug</b><b>How much room it takes</b><p>You read off how high the milk stands.</p></li>
</ul>
</div>
\`\`\`

### game_gap
2 to 5 sentences with one gap each. The \`<b>\` is the missing word, and its \`<p>\` gives a hint without saying the word. \`.extra\` holds 1 or 2 words that fit in no gap.

\`\`\`html
<div class="body">
<ul>
<li>Yeast feeds on the <b>sugar</b> in the flour.<p>It is something sweet.</p></li>
<li>The holes in bread are made by <b>gas</b>.<p>Something has to blow them up from inside.</p></li>
</ul>
<p class="extra"><b>salt</b><b>water</b></p>
</div>
\`\`\`

### game_label
Boxes and arrows as in concept_diagram, up to 8, with 3 to 6 names for the student to put back. A box with a \`<p>\` starts without its name, and one without a \`<p>\` keeps it. The arrows, their labels and the notes in \`<small>\` have to tell which name goes where, and don't contain the names.

\`\`\`html
<div class="body">
<div class="flow">
<div class="box" id="rain"><b>Rain</b></div>
<div class="box" id="tank"><b>Tank</b><p>It is big enough to hold water for weeks.</p></div>
<div class="box" id="filter"><b>Filter</b><p>It takes the dirt out on the way to the garden.</p></div>
<div class="box" id="tap"><b>Garden tap</b><p>This is where you fill the can.</p></div>
<ul class="arrows">
<li data-from="rain" data-to="tank">down the gutter</li>
<li data-from="tank" data-to="filter">pumped up</li>
<li data-from="filter" data-to="tap">now clean</li>
</ul>
</div>
</div>
\`\`\`

### game_spot
3 to 6 lines that belong together: something worked out step by step, or claims about one thing. One line has a mistake in it, the kind students really make. \`<del>\` holds its wrong words, and \`<ins>\` right after it what belongs in their place, so that the line is true with it. Every other line is true by itself and doesn't go on with the wrong result. Each \`<p>\` says why its line holds, or what went wrong in it. The lines keep their order, and nothing in them hints at the mistake.

\`\`\`html
<div class="body">
<ol>
<li>The recipe is for 4 people. It takes 2 eggs and 300 g of flour.<p>That's what is written on the card.</p></li>
<li>For 6 people we need 6 ÷ 4 = 1.5 times as much.<p>All 4 once, and half of them again, makes 6.</p></li>
<li>So the 2 eggs become <del>4 eggs</del><ins>3 eggs</ins>.<p>Two more people don't need two more eggs. It's 2 × 1.5 = 3.</p></li>
<li>The 300 g of flour become 450 g.<p>300 × 1.5 is 450.</p></li>
</ol>
</div>
\`\`\`

### game_guess
1 to 3 questions with a number for an answer. The student puts a flag on a scale before they're told. In \`<data>\`, \`value\` is the number, \`data-min\` and \`data-max\` are the ends of the scale, and the text is that same number with its unit, as plain text. The ends are round numbers and leave open where the answer lies. Each \`<p>\` is one sentence, up to 20 words, on why it's that much.

\`\`\`html
<div class="body">
<ul>
<li><h3>How long does sunlight take to reach us?</h3><data value="8" data-min="0" data-max="60">8 minutes</data><p>Light covers 300,000 km every second, and the Sun is 150 million km away.</p></li>
<li><h3>How much of the Earth's surface is under water?</h3><data value="71" data-min="0" data-max="100">71 %</data><p>Seen from above the Pacific, you hardly find any land at all.</p></li>
</ul>
</div>
\`\`\`

### pop_quiz
3 to 5 questions, shown one at a time. \`<h3>\` is the question, up to 20 words, with 3 options of up to 8 words. Exactly one option has \`class="right"\`. Each \`<p>\` says why it's right, or where that thinking went wrong.

\`\`\`html
<div class="body">
<ol>
<li><h3>Why does a puddle disappear on a cool day?</h3>
<ul>
<li><b>The sun boils it</b><p>It never gets that hot. Water also turns to vapour far below 100 °C.</p></li>
<li class="right"><b>It slowly turns to vapour</b><p>Yes. Some water leaves the surface all the time, and the wind carries it off.</p></li>
<li><b>The air pulls it up as drops</b><p>Drops are far too heavy. Water leaves as a gas you can't see.</p></li>
</ul></li>
<!-- 2 to 4 more questions like this one -->
</ol>
</div>
\`\`\`

### A slider or a small script
Add one only when moving a value teaches something. Whatever it changes in the drawing gets an \`id\`. The slider goes at the end of \`<figure>\`, and the script goes last, just before \`</section>\`. The slide must already look right before anyone touches it.

\`\`\`html
<path id="rise" class="line-accent arrow" d="M760 540V180"/>
<text id="high" class="accent" x="785" y="365">3 m</text>
\`\`\`
\`\`\`html
<div class="controls"><label>Water height <input type="range" id="h" min="1" max="4" value="3"><output id="out"></output></label></div>
\`\`\`
\`\`\`html
<script>
const h = document.getElementById("h");
function draw() {
  document.getElementById("out").textContent = h.value + " m";
  document.getElementById("high").textContent = h.value + " m";
  document.getElementById("rise").setAttribute("d", "M760 540V" + (540 - h.value * 120));
}
h.oninput = draw;
draw();
</script>
\`\`\`

Scripts can change text, attributes and \`class\`. To make SVG elements in a script, use \`document.createElementNS("http://www.w3.org/2000/svg", "rect")\`. No network, no storage, no timers, no links.
`;
