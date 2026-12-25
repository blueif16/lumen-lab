import { describe, expect, it } from "vitest";
import { fallbackSlide } from "../../lib/agents/fallback";
import { SCENES_MD } from "../../lib/slide-kit/scenes";
import { GAME_TEMPLATES, type GameTemplate } from "../../lib/types";
import { checkSlide, escapeHtml, textBlocks } from "../../lib/validate";
import { filledGames, GAMES, GAMES_ZH } from "../frame/harness/samples";

const TITLE = "Why cells stay small";
const wrap = (inner: string, attrs = 'class="concept_bullets"') =>
  `<section data-slide ${attrs}><h1>${TITLE}</h1>${inner}</section>`;
const asked = { title: TITLE, template: "concept_bullets" } as const;
const problems = (raw: string, title: string | null = TITLE, truncated = false) =>
  checkSlide(raw, { ...asked, title, truncated }).issues.map((i) => i.message);

describe("checkSlide", () => {
  it("accepts a plain slide and reads its summary and heading", () => {
    const html = wrap("<p>Text</p>");
    const noted = html.replace("</section>", "\n<!-- summary: A cube of side 2\n has ratio 3. --></section>");
    expect(checkSlide(noted, asked)).toEqual({
      html, issues: [], summary: "A cube of side 2 has ratio 3.", heading: TITLE, template: "concept_bullets",
    });
  });

  it.each([
    ["a code fence", (h: string) => `\`\`\`html\n${h}\n\`\`\``],
    ["a lead-in and a sign-off", (h: string) => `Here is the <b>slide</b>:\n\n${h}\n\nI hope this helps.`],
    ["a whole page", (h: string) => `<!doctype html><html><head><title>x</title></head><body>${h}</body></html>`],
  ])("cuts the slide out of %s", (_name, around) => {
    const html = wrap('<div><section class="inner">x</section></div><p title="</section>">y</p>');
    expect(checkSlide(around(html), asked)).toMatchObject({ html, issues: [] });
  });

  it("adds data-slide and the template's class when the model left them out", () => {
    const rest = `<h1>${TITLE}</h1></section>`;
    const want = { html: `<section data-slide class="concept_bullets">${rest}`, issues: [] };
    expect(checkSlide(`<section class="slide">${rest}`, asked)).toMatchObject(want);
    expect(checkSlide(`<section data-slide class='TEMPLATE'>${rest}`, asked)).toMatchObject(want);
    expect(checkSlide(`<section data-slide>${rest}`, asked).html).toBe(`<section class="concept_bullets" data-slide>${rest}`);
    expect(checkSlide(`<section data-slide class="comparison">${rest}`, asked)).toMatchObject({ template: "comparison", issues: [] });
    expect(checkSlide(`<section data-slide>${rest}`, { title: TITLE, template: null }).issues[0].message).toMatch(/no template class/);
  });

  it("finds missing, unclosed, cut-off and repeated slides", () => {
    expect(problems("Sorry, no.")[0]).toMatch(/no <section data-slide>/);
    expect(problems(wrap("<p>x").replace("</section>", ""))[0]).toMatch(/cut off/);
    expect(problems(wrap("<p>x</p>"), TITLE, true)[0]).toMatch(/cut off/);
    expect(problems(wrap("") + wrap(""))[0]).toMatch(/more than one slide/);
    expect(problems(wrap("<section data-slide></section>"))[0]).toMatch(/slide inside the slide/);
  });

  it("needs the title, but not its exact punctuation, case or markup", () => {
    expect(problems(wrap(""), "Something else")[0]).toMatch(/doesn't show its title/);
    expect(problems(wrap(""), "why cells stay small?")).toEqual([]);
    expect(problems("<section data-slide><h1>P&amp;L: <em>what</em> it says</h1></section>", "P&L: what it says")).toEqual([]);
    expect(problems("<section data-slide><h1>贝叶斯公式</h1></section>", "贝叶斯公式")).toEqual([]);
    expect(problems("<section data-slide><h1>Mine</h1></section>", null)).toEqual([]);
  });

  it("has a size limit", () => {
    expect(problems(wrap(`<p>${"x".repeat(61 * 1024)}</p>`))[0]).toMatch(/limit is 60 KB/);
  });

  it.each([
    ["<iframe srcdoc='x'></iframe>"], ["<form><input></form>"], ["<base href='#'>"], ["<meta charset=utf-8>"], ["<object></object>"],
    ["<embed>"], ["<link rel=stylesheet>"],
    ['<img src="https://a.example/x.png">'], ['<img src="//a.example/x.png">'], ['<img src="cell.png">'], ['<a href="https://a.example">x</a>'],
    ['<svg><image xlink:href="https://a.example/x.svg"/></svg>'], ['<p style="background:url(https://a.example/x.png)">x</p>'],
    ['<style>@import "x.css";</style>'], ["<style>p{background:url('http://a.example/x')}</style>"],
    ["<script src='x.js'></script>"], ["<script>fetch('/x')</script>"], ["<script>new WebSocket('ws://x')</script>"],
    ["<script>navigator.sendBeacon('/x')</script>"], ["<script>import('x')</script>"], ["<script>new Image().src = 'https://a.example/'</script>"],
    ["<script>let a = ;</script>"], ["<button onclick='go('>x</button>"], ["<script type=module>let a</script>"],
  ])("refuses %s", (inner) => expect(problems(wrap(inner))).toHaveLength(1));

  it.each([
    ['<svg xmlns="http://www.w3.org/2000/svg"><title>t</title><defs><linearGradient id="g"/></defs><rect fill="url(#g)"/><use href="#g"/></svg>'],
    ['<img src="data:image/png;base64,AAAA">'], ["<p>Visit https://example.com to see HTTP. Then call fetch().</p>"],
    ["<script>document.createElementNS('http://www.w3.org/2000/svg', 'rect')</script>"],
    ["<input type=range oninput='this.nextSibling.textContent = this.value'><output></output>"],
    ["<style>.x{color:var(--primary)}</style><script type='application/json'>{not js}</script>"],
  ])("allows %s", (inner) => expect(problems(wrap(inner))).toEqual([]));
});

describe("check questions", () => {
  const quiz = (...options: [string, boolean][]) => problems(wrap(
    `<div class="options">${options.map(([t, right]) => `<details${right ? ' class="right"' : ""}><summary>${t}</summary><p>Why.</p></details>`).join("")}</div>`,
    'class="check_question"',
  ));
  it("have one right option", () => {
    expect(quiz(["A", false], ["B", true], ["C", false])).toEqual([]);
    expect(quiz(["A", false], ["B", false])[0]).toMatch(/None has it/);
    expect(quiz(["A", true], ["B", true])[0]).toMatch(/2 have it/);
  });
  it("have no two options that say the same", () => {
    expect(quiz(["It  halves", false], ["B", false], ["It halves", true])).toEqual([expect.stringMatching(/say the same: "It halves"/)]);
  });
  it("get their options shuffled, the same way every time, with nothing lost", () => {
    const at: number[] = [];
    for (let i = 0; i < 40; i++) {
      const raw = wrap(`<div class="options">\n<details><summary>w${i}</summary><p>a</p></details>\n<details class="right"><summary>r${i}</summary></details>
        <details><summary>x${i}</summary></details>\n<details><summary>y${i}</summary></details>\n</div><p>after</p>`, 'class="check_question"');
      const { html, issues } = checkSlide(raw, asked);
      expect(issues).toEqual([]);
      expect([...html].sort()).toEqual([...raw].sort());
      expect(html).toContain("<p>after</p></section>");
      expect(checkSlide(html, asked).html).toBe(html);
      at.push([...html.matchAll(/<details([^>]*)>/g)].findIndex((m) => m[1].includes("right")));
    }
    for (const place of [0, 1, 2, 3]) expect(at.filter((x) => x === place).length).toBeGreaterThan(3);
  });
  it("can be open, with one answer to reveal", () => expect(quiz(["Show the answer", false])).toEqual([]));
});

describe("quizzes and card games", () => {
  /** What the repairing model is told about a game with these contents. */
  const told = (template: GameTemplate, body: string, title = TITLE) =>
    checkSlide(`<section data-slide class="${template}"><h1>${title}</h1><div class="body">${body}</div></section>`, { title, template }).issues.map((i) => i.message);
  const li = (says: string, why = "Why.") => `<li><b>${says}</b><p>${why}</p></li>`;
  const list = (...cards: string[]) => `<ul>${cards.map((c) => li(c)).join("")}</ul>`;
  const times = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join("");

  it("are fine as the prompt shows them, when they're full, and in Chinese", () => {
    for (const set of [GAMES, filledGames(1), GAMES_ZH]) for (const name of GAME_TEMPLATES) {
      const { issues, template } = checkSlide(set[name], { title: null, template: name });
      expect({ issues, template }, name).toEqual({ issues: [], template: name });
    }
  });

  it("have no script and no handlers, because the page runs them", () => {
    const cards = `<ol>${times(3, (i) => li(`Step ${i}`))}</ol>`;
    expect(told("game_order", cards)).toEqual([]);
    expect(told("game_order", `${cards}<script>let a = 1</script>`)).toEqual([expect.stringMatching(/Take the <script> out/)]);
    expect(told("game_order", cards.replace("<b>", '<b onclick="go()">'))).toEqual([expect.stringMatching(/<b> has onclick.*Take the attribute out/)]);
    expect(checkSlide(`<section data-slide class="game_order"><h1>${TITLE}</h1>${cards}</section>`, { title: TITLE, template: "game_order" }).issues[0].message).toMatch(/no <div class="body">/);
  });

  it("game_order: 3 to 6 whole cards that all say something else", () => {
    const order = (...cards: string[]) => told("game_order", `<ol>${cards.join("")}</ol>`);
    expect(order(li("a"), li("b"))).toEqual([expect.stringMatching(/^There are 2 cards, and game_order needs 3 to 6\. Add a step/)]);
    expect(told("game_order", times(7, (i) => li(`s${i}`)))).toEqual([expect.stringMatching(/^There are 7 cards.*Take out/)]);
    expect(order(li("a"), li("b"), "<li>c<p>Why.</p></li>")).toEqual([expect.stringMatching(/^Card 3 has no <b>/)]);
    expect(order(li("a"), li("b"), "<li><b>c</b></li>")).toEqual([expect.stringMatching(/^Card 3 has no <p>/)]);
    expect(order(li("Add milk"), li("Stir"), li("add  milk."))).toEqual([expect.stringMatching(/^The card "add milk\." is there twice/)]);
    expect(order(li("x + 1"), li("x - 1"), li("x"))).toEqual([]);
    expect(order(li("H₂O"), li("H₂"), li("O₂"))).toEqual([]);
  });

  it("game_sort: 4 to 8 cards in 2 or 3 named groups, each in one only", () => {
    const sort = (...groups: [string, string[]][]) => told("game_sort", groups.map(([name, cards]) => `<h3>${name}</h3>${list(...cards)}`).join(""));
    expect(sort(["A", ["1", "2"]], ["B", ["3", "4"]])).toEqual([]);
    expect(sort(["A", ["1", "2", "3", "4"]])).toEqual([expect.stringMatching(/^There is 1 groups?, and game_sort needs 2 to 3/)]);
    expect(sort(["A", ["1"]], ["B", ["2"]], ["C", ["3"]], ["D", ["4"]])).toEqual([expect.stringMatching(/^There are 4 groups/)]);
    expect(sort(["A", ["1", "2"]], ["B", ["3"]])).toEqual([expect.stringMatching(/^There are 3 cards/)]);
    expect(sort(["A", ["1", "2", "3"]], ["B", ["4"]])).toEqual([expect.stringMatching(/^The group "B" has only one card.* only what the slide records have/)]);
    expect(sort(["A", ["1", "2", "3", "4"]], ["B", []])).toEqual([expect.stringMatching(/^The group "B" has no cards/)]);
    expect(sort(["A", ["1", "2"]], ["B", ["2", "3"]])).toEqual([expect.stringMatching(/^The card "2" is there twice\. A card goes into one group only/)]);
    expect(sort(["A", ["1", "2"]], ["B", ["A", "3"]])).toEqual([expect.stringMatching(/^The card "A" is there twice/)]);
    expect(sort(["A", ["1", "2"]], ["a", ["3", "4"]])).toContainEqual(expect.stringMatching(/^The group "a" is there twice/));
    expect(told("game_sort", `${list("0")}<h3>A</h3>${list("1", "2")}<h3>B</h3>${list("3", "4")}`)).toEqual([expect.stringMatching(/before the first <h3>/)]);
  });

  it("game_match: 3 to 5 pairs of two cards that all say something else", () => {
    const pair = (a: string, b: string) => `<li><b>${a}</b><b>${b}</b><p>Why.</p></li>`;
    const match = (...pairs: string[]) => told("game_match", `<ul>${pairs.join("")}</ul>`);
    expect(match(pair("a", "1"), pair("b", "2"), pair("c", "3"))).toEqual([]);
    expect(match(pair("a", "1"), pair("b", "2"))).toEqual([expect.stringMatching(/^There are 2 pairs/)]);
    expect(match(pair("a", "1"), pair("b", "2"), li("c"))).toEqual([expect.stringMatching(/^Pair 3 has 1 <b>, and needs two/)]);
    expect(match(pair("a", "1"), pair("b", "2"), pair("c", "1"))).toEqual([expect.stringMatching(/^The card "1" is there twice. Each card belongs to one pair only/)]);
  });

  it("game_gap: every word fits its own gap only, and no hint says it", () => {
    const extra = '<p class="extra"><b>salt</b></p>';
    const gap = (...items: string[]) => told("game_gap", `<ul>${items.map((x) => `<li>${x}</li>`).join("")}</ul>${extra}`);
    const one = "Yeast eats <b>sugar</b>.<p>It's sweet.</p>";
    const two = "Bread is full of <b>gas</b>.<p>Something blew it up.</p>";
    expect(gap(one, two)).toEqual([]);
    expect(gap(one)).toEqual([expect.stringMatching(/^There is 1 sentences?, and game_gap needs 2 to 5/)]);
    expect(told("game_gap", `<ul><li>${one}</li><li>${two}</li></ul>`)).toEqual([expect.stringMatching(/^There are no words too many.*class="extra"/)]);
    expect(gap(one, two.replace("gas", "sugar"))).toEqual([expect.stringMatching(/^The word "sugar" is there twice/)]);
    expect(gap(one, two.replace("gas", "salt"))).toEqual([expect.stringMatching(/^The word "salt" is there twice/)]);
    expect(gap(one, two.replace("Something", "Gas"))).toEqual([expect.stringMatching(/^The hint of sentence 2 says "gas"/)]);
    expect(gap(one, two.replace("Something", "Gasoline never"))).toEqual([]);
    expect(gap(one, "Yeast eats <b>flour</b>.<p>It's white.</p>")).toEqual([expect.stringMatching(/^Sentences 1 and 2 are the same without their missing word/)]);
    expect(gap(one, "Yeast <b>eats</b> and <b>grows</b>.<p>No.</p>")).toEqual([expect.stringMatching(/^Sentence 2 has 2 <b>, and needs exactly one/)]);
    expect(gap(one, "<b>Bread</b><p>No.</p>")).toEqual([expect.stringMatching(/^Sentence 2 is only a gap/)]);
    expect(told("game_gap", `<ul><li>酵母吃<b>糖</b>。<p>它是甜的。</p></li><li>面包里有<b>气</b>。<p>空气把它吹大。</p></li></ul>${extra}`)).toEqual([expect.stringMatching(/^The hint of sentence 2 says "气"/)]);
  });

  describe("game_label", () => {
    type Box = { id: string; note?: string; shown?: true };
    const draw = (boxes: Box[], arrows: [string, string, string?][]) => told("game_label", `<div class="flow">${boxes.map((b) =>
      `<div class="box" id="${b.id}"><b>The ${b.id}</b>${b.note ? `<small>${b.note}</small>` : ""}${b.shown ? "" : "<p>Why.</p>"}</div>`).join("")}<ul class="arrows">${arrows.map(([from, to, label = ""]) =>
      `<li data-from="${from}" data-to="${to}">${label}</li>`).join("")}</ul></div>`);
    const [a, b, c, d] = ["a", "b", "c", "d"].map((id) => ({ id }));
    const swap = [expect.stringMatching(/could swap places, because nothing in the drawing tells them apart/)];

    it("a chain says by itself which name goes where", () => expect(draw([a, b, c], [["a", "b"], ["b", "c"]])).toEqual([]));
    it("two arms that look the same don't", () => {
      expect(draw([a, b, c], [["a", "b"], ["a", "c"]])).toEqual(swap);
      expect(draw([a, b, c], [["a", "b", "left"], ["a", "c", "right"]])).toEqual([]);
      expect(draw([a, { ...b, note: "on the left" }, c], [["a", "b"], ["a", "c"]])).toEqual([]);
      expect(draw([a, b, c, { ...d, shown: true }], [["a", "b"], ["a", "c"], ["c", "d"]])).toEqual([]);
    });
    it("a circle needs a fixed point, and so do two arms with more than one box", () => {
      const circle: [string, string][] = [["a", "b"], ["b", "c"], ["c", "a"]];
      expect(draw([a, b, c], circle)).toEqual(swap);
      expect(draw([a, b, c, { ...d, shown: true }], [...circle, ["d", "a"]])).toEqual([]);
      expect(draw([a, b, c, d], [["a", "b"], ["c", "d"]])).toEqual(swap);
    });
    it("has 3 to 6 open boxes of 8, names of their own, and arrows that lead somewhere", () => {
      expect(draw([a, b, { ...c, shown: true }], [["a", "b"], ["b", "c"]])).toEqual([expect.stringMatching(/^There are 2 boxes with a <p>, and game_label needs 3 to 6/)]);
      expect(draw([a, b, c], [["a", "b"], ["b", "x"]])).toContainEqual(expect.stringMatching(/^An arrow leads from "b" to "x"/));
      expect(draw([a, b, c], [])).toContainEqual(expect.stringMatching(/no arrows/));
      expect(draw([a, b, c], [["a", "b"], ["b", "c", "into the C"]])).toEqual([expect.stringMatching(/^"into the C" is printed in the drawing and gives the name "The c" away/)]);
      const many = Array.from({ length: 9 }, (_, i) => ({ id: `n${i}`, ...(i > 4 && { shown: true as const }) }));
      expect(draw(many, many.slice(1).map((n, i) => [many[i].id, n.id]))).toEqual([expect.stringMatching(/^There are 9 boxes, and 8 fit/)]);
      expect(told("game_label", list("a", "b", "c"))).toEqual([expect.stringMatching(/no drawing/)]);
    });
  });

  it("game_spot: 3 to 6 lines, and exactly one with a mistake and what belongs there", () => {
    const line = (says: string, why = "Why.") => `<li>${says}${why && `<p>${why}</p>`}</li>`;
    const spot = (...lines: string[]) => told("game_spot", `<ol>${lines.join("")}</ol>`);
    const bad = line("2 + 2 = <del>5</del><ins>4</ins>.");
    expect(spot(line("a"), line("b"), bad)).toEqual([]);
    expect(spot(line("a"), bad)).toEqual([expect.stringMatching(/^There are 2 lines, and game_spot needs 3 to 6/)]);
    expect(spot(line("a"), line("b"), line("c"))).toEqual([expect.stringMatching(/^No line has a mistake marked in it/)]);
    expect(spot(line("a"), bad, line("1 + 1 = <del>3</del><ins>2</ins>."))).toEqual([expect.stringMatching(/^2 lines have a mistake/)]);
    expect(spot(line("a"), line("b"), line("2 + 2 = <del>5</del>"))).toEqual([expect.stringMatching(/needs one <del>.*and one <ins>/)]);
    expect(spot(line("a"), line("b"), line("2 + 2 = <del>4</del><ins>4.</ins>"))).toEqual([expect.stringMatching(/both say "4", so nothing is wrong/)]);
    expect(spot(line("a"), line("b", ""), bad)).toEqual([expect.stringMatching(/^Line 2 has no <p>/)]);
    expect(spot(line("a"), line("A."), bad)).toEqual([expect.stringMatching(/^The line "A\." is there twice/)]);
  });

  it("game_guess: 1 to 3 questions, each with a number on a scale that nothing else gives away", () => {
    const ask = ({ name = "How much?", value = "71", low = "0", high = "100", says = "71 %", why = "Why." } = {}) =>
      `<li><h3>${name}</h3><data value="${value}" data-min="${low}" data-max="${high}">${says}</data>${why && `<p>${why}</p>`}</li>`;
    const guess = (...asks: string[]) => told("game_guess", `<ul>${asks.join("")}</ul>`);
    expect(guess(ask())).toEqual([]);
    expect(guess()).toEqual([expect.stringMatching(/^There are no questions, and game_guess needs 1 to 3/)]);
    expect(guess(...["a", "b", "c", "d"].map((name) => ask({ name })))).toEqual([expect.stringMatching(/^There are 4 questions/)]);
    expect(guess(ask({ value: "71 %" }))).toEqual([expect.stringMatching(/three plain numbers/)]);
    expect(guess(ask({ value: "120", says: "120 %" }))).toEqual([expect.stringMatching(/^The answer to question 1 is 120, and its scale goes from 0 to 100/)]);
    expect(guess(ask({ says: "most of it" }))).toEqual([expect.stringMatching(/doesn't write its answer out/)]);
    expect(guess(ask({ why: "" }))).toEqual([expect.stringMatching(/^Question 1 has no <p>/)]);
    // The page writes every guess the way the answer is written, so it has to find the value in it.
    for (const [value, says, low = "0"] of [["1200000", "1,2 Mio. Euro"], ["15000", "1.5万"], ["0.71", "71 %"], ["2962", "2.962 m"], ["-60", "−60 °C", "-100"], ["1500", "1 500 km"], ["1914", "summer 1914"]]) {
      expect(guess(ask({ value, says, low, high: "2000000" })), says).toEqual([]);
    }
    expect(guess(ask({ value: "-300", says: "300 BC", low: "-1000", high: "0" }))).toEqual([]);
    expect(guess(ask({ value: "-300", says: "300 BC", low: "-1000", high: "500" }))).toEqual([expect.stringMatching(/is written "300 BC", and its value is -300/)]);
    expect(guess(ask({ value: "90", says: "1 h 30 min" }))).toEqual([expect.stringMatching(/is written "1 h 30 min", and its value is 90/)]);
    expect(guess(ask({ value: "25", says: "1 in 4" }))).toEqual([expect.stringMatching(/is written "1 in 4", and its value is 25/)]);
    expect(guess(ask({ value: "3", says: "$3$ m" }))).toEqual([expect.stringMatching(/is written as a formula/)]);
    expect(guess(ask({ name: "Is it 71 %?" }))).toEqual([expect.stringMatching(/already says "71 %", which is the answer to question 1/)]);
  });

  it("pop_quiz: 3 to 5 questions with one right option each, and feedback for all", () => {
    const option = (says: string, right = false, why = "Why.") => `<li${right ? ' class="right"' : ""}><b>${says}</b>${why && `<p>${why}</p>`}</li>`;
    const ask = (name: string, ...options: string[]) => `<li><h3>${name}</h3><ul>${options.length ? options.join("") : option("a") + option("b", true) + option("c")}</ul></li>`;
    const quiz = (...questions: string[]) => told("pop_quiz", `<ol>${questions.join("")}</ol>`);
    expect(quiz(ask("1?"), ask("2?"), ask("3?"))).toEqual([]);
    expect(quiz(ask("1?"), ask("2?"))).toEqual([expect.stringMatching(/^There are 2 questions, and pop_quiz needs 3 to 5/)]);
    expect(quiz(ask("1?"), ask("2?"), ask("2?"))).toEqual([expect.stringMatching(/^The question "2\?" is there twice/)]);
    expect(quiz(ask("1?"), ask("2?"), ask("3?", option("a"), option("b")))).toEqual([expect.stringMatching(/^Question 3 needs exactly one option with class="right"\. None has it/)]);
    expect(quiz(ask("1?"), ask("2?"), ask("3?", option("a", true), option("b", true)))).toEqual([expect.stringMatching(/2 have it/)]);
    expect(quiz(ask("1?"), ask("2?"), ask("3?", option("a", true)))).toEqual([expect.stringMatching(/^Question 3 has 1 option\. Give it 3/)]);
    expect(quiz(ask("1?"), ask("2?", option("a", true), option("b", false, "")), ask("3?"))).toEqual([expect.stringMatching(/^Option 2 of question 2 has no <p>/)]);
    expect(quiz(ask("1?", option("a", true), option("a")), ask("2?"), ask("3?"))).toEqual([expect.stringMatching(/^In question 1, the option "a" is there twice/)]);
  });

  it("become a plain slide that tells what goes where, when they can't be repaired", () => {
    const plain = (name: GameTemplate, brokenHtml = GAMES[name]) => fallbackSlide({ title: TITLE, text: null, parentLabel: "4", brokenHtml })!;
    for (const name of GAME_TEMPLATES) {
      const { html, template } = plain(name);
      expect(checkSlide(html, { title: TITLE, template }), name).toMatchObject({ issues: [], template });
      expect(template, name).toBe(name === "pop_quiz" ? "check_question" : "concept_bullets");
    }
    const lines = (name: GameTemplate, html?: string) => textBlocks(plain(name, html).html).slice(1, 4);
    expect(lines("game_sort")).toEqual(["Floats", "Cork · Ice cube", "Sinks"]);
    expect(lines("game_match")).toEqual(["Thermometer", "How warm it is", "Kitchen scale"]);
    expect(lines("game_gap")).toEqual(["Yeast feeds on the sugar in the flour.", "The holes in bread are made by gas.", "From slide 4"]);
    expect(lines("game_label")).toEqual(["Tank", "It is big enough to hold water for weeks.", "Filter"]);
    expect(lines("game_spot")[2]).toBe("So the 2 eggs become 3 eggs.");
    expect(lines("game_guess")).toEqual(["How long does sunlight take to reach us?", "8 minutes", "How much of the Earth's surface is under water?"]);
    // A question that has no right option is left out, and the next whole one is asked.
    expect(lines("pop_quiz", GAMES.pop_quiz.replace('class="right"', ""))[0]).toBe("Where does most of the salt in the sea come from?");
    expect(plain("pop_quiz", '<section data-slide class="pop_quiz"><h1>x</h1><div class="body"></div></section>')).toBeNull();
    expect(fallbackSlide({ title: TITLE, text: "Water moves in. The cell bursts.", parentLabel: "4", brokenHtml: '<section data-slide class="game_sort"><h1>x</h1>' })?.points).toEqual(["Water moves in.", "The cell bursts."]);
  });

  it("read as text with the two cards of a pair apart", () => {
    expect(textBlocks(GAMES.game_match)).toContain("Thermometer · How warm it is");
    expect(textBlocks(GAMES.game_spot)).toContain("So the 2 eggs become 4 eggs → 3 eggs.");
    expect(textBlocks("<p><b>a</b> and <b>b</b></p>")).toEqual(["a and b"]);
  });
});

describe("scripts", () => {
  const checked = (inner: string) => checkSlide(wrap(inner), asked).html;

  it("get their own scope, so their names can't collide with the page's", () => {
    expect(checked("<script>const top = 1; // last</script>")).toContain("<script>(() => {\nconst top = 1; // last\n})();</script>");
  });
  it("keep their functions reachable for inline handlers", () => {
    const html = checked('<button onclick="go()">x</button><script>const top = 1; function go() {}</script>');
    expect(html).toContain("<script>{\nconst top = 1; function go() {}\n}</script>");
  });
  it("are wrapped once, and left alone when they share names with each other", () => {
    const once = checked("<script>let a = 1</script>");
    expect(checkSlide(once, asked).html).toBe(once);
    const two = "<script>let a = 1</script><script>a++</script>";
    expect(checked(two)).toBe(wrap(two));
  });
  it("leaves data alone", () => {
    const data = '<script type="application/json">{"a":1}</script>';
    expect(checked(data)).toBe(wrap(data));
  });
});

describe("text", () => {
  it("reads the words block by block, without code", () => {
    expect(textBlocks('<h1>A <b>b</b></h1><ul><li>one</li><li>two</li></ul><style>x{}</style><svg><title>t</title><text>label</text></svg><script>1</script>'))
      .toEqual(["A b", "one", "two", "label"]);
  });
  const FLOW = `<div class="flow"><div class="box" id="rain"><b>Rain</b></div><div class="group" id="cellar"><h3>In the cellar</h3>
    <div class="box key" id="tank"><b>Tank</b><small>holds 2000 litres</small></div></div>
    <ul class="arrows"><li data-from="rain" data-to="tank">down the gutter</li><li data-from="tank" data-to="cellar"></li><li data-from="tank" data-to="gone">lost</li></ul></div>`;
  it("says what the arrows between boxes connect, because the page draws them", () => {
    expect(textBlocks(FLOW)).toEqual(["Rain", "In the cellar", "Tank: holds 2000 litres", "Rain → Tank: down the gutter", "Tank → In the cellar", "lost"]);
  });
  it("puts the arrows on the plain slide only when there is nothing else to read", () => {
    const made = (rest: string) => textBlocks(fallbackSlide({ title: "Rain", text: null, parentLabel: "3", brokenHtml: `<section data-slide><h1>Rain</h1>${FLOW}${rest}</section>` })!.html);
    expect(made("")).toEqual(["Rain", "Rain → Tank: down the gutter", "Tank → In the cellar", "lost", "From slide 3"]);
    expect(made("<p>First point.</p><p>Second point.</p>")).toEqual(["Rain", "First point.", "Second point.", "From slide 3"]);
  });
  it("escapes", () => expect(escapeHtml(`<a b="c">&'`)).toBe("&lt;a b=&quot;c&quot;&gt;&amp;&#39;"));
});

describe("fallbackSlide", () => {
  const base = { title: `<b>"Salt" & water</b>`, text: "Water moves **in**. The cell < swells & bursts.", parentLabel: "3.a" };

  it("uses the given text when nothing readable was written, and escapes everything", () => {
    const { html } = fallbackSlide({ ...base, brokenHtml: "<section data-slide><h1>x" })!;
    expect(html).toContain("<h1>&lt;b&gt;&quot;Salt&quot; &amp; water&lt;/b&gt;</h1>");
    expect(html).toContain("<li><p>Water moves in.</p></li><li><p>The cell &lt; swells &amp; bursts.</p></li>");
    expect(html).toContain("From slide 3.a");
    expect(checkSlide(html, { title: base.title, template: null }).issues).toEqual([]);
  });

  it("keeps the words the student would have read, without labels and code", () => {
    const broken = wrap(`<div class="body"><svg><text>label</text></svg><ul class="points"><li><h3>One</h3><p>First &lt;i&gt; point.</p></li>
      <li><h3>Two</h3><p>Second point.</p></li></ul></div><p class="source">第 3 页</p><script>let a = ;</script>`);
    const { html } = fallbackSlide({ ...base, brokenHtml: broken })!;
    expect(textBlocks(html)).toEqual([base.title, "First <i> point.", "Second point.", "第 3 页"]);
    expect(html).toContain("First &lt;i&gt; point.");
    expect(html).not.toContain("script");
  });

  it("says nothing about the drawing, which is gone: no caption, no title and names of a scene, only what its steps say", () => {
    const broken = (figure: string) => wrap(`<div class="body"><figure>${figure}<figcaption>Not to scale: the arrow shows where the water goes.</figcaption></figure>
      <ul class="points"><li><p>First point.</p></li><li><p>Second point.</p></li></ul></div><p class="source">Slide 3</p>`);
    expect(fallbackSlide({ ...base, brokenHtml: broken("<svg><text>label</text></svg>") })!.points).toEqual(["First point.", "Second point."]);
    const scene = /<script[\s\S]*?<\/script>/.exec(SCENES_MD)![0];
    expect(textBlocks(broken(scene)).join()).toContain("Air · Water"); // beside its drawing, or for a prompt, they do belong
    expect(fallbackSlide({ ...base, brokenHtml: broken(scene) })!.points).toEqual([
      "Straight down: At 0° it doesn't bend at all.", "At a slant: At 35° it bends and goes on at 26°.", "Almost flat: At 75° it bends the most, down to 47°.", "First point.", "Second point.",
    ]);
  });

  it("gives up when there is nothing a student could read", () =>
    expect(fallbackSlide({ ...base, text: null, brokenHtml: "<section data-slide><h1>x" })).toBeNull());
});
