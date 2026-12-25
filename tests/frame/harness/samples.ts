// Slides and token sets for the frame tests. Everyday subjects, unrelated to any course.
import type { GameTemplate, StyleTokens } from "../../../lib/types";
import { SLIDE_TEMPLATES_MD } from "../../../lib/slide-kit/templates";

const spacing = { margin: 88, gap: 32, radius: 16 };
export const DECKS: Record<string, StyleTokens> = {
  light: {
    colors: { bg: "#ffffff", surface: "#f3f5f9", text: "#1b2430", muted: "#66707f", primary: "#2457a6", accent: "#d9822b", border: "#d6dce5" },
    fonts: { heading: "Georgia, serif", body: "Georgia, serif", mono: "monospace" },
    type: { title: 60, heading: 38, body: 30, small: 22 }, spacing: { ...spacing, radius: 4 }, tone: "",
  },
  dark: {
    colors: { bg: "rgb(16, 20, 34)", surface: "rgb(27, 33, 54)", text: "#e8ecf8", muted: "#8e98b8", primary: "#6ea8ff", accent: "#ffb454", border: "#333d5c" },
    fonts: { heading: "system-ui, sans-serif", body: "system-ui, sans-serif", mono: "monospace" },
    type: { title: 72, heading: 44, body: 32, small: 24 }, spacing: { margin: 110, gap: 40, radius: 24 }, tone: "",
  },
  // A deck whose own colours barely work: yellow ground, hot pink, muted text that is almost invisible on it.
  loud: {
    colors: { bg: "#ffe600", surface: "#fff27a", text: "#1a1a1a", muted: "#d4c24a", primary: "#e6007e", accent: "#00a0e3", border: "#ffe94d" },
    fonts: { heading: "Impact, 'DejaVu Sans Condensed', sans-serif", body: "Verdana, 'DejaVu Sans', sans-serif", mono: "monospace" },
    type: { title: 96, heading: 52, body: 36, small: 18 }, spacing: { margin: 60, gap: 24, radius: 0 }, tone: "",
  },
};

export const slide = (template: string, body: string, { title = "Why bread rises", lead = "Yeast turns sugar into gas, and the dough traps it.", after = "" } = {}) =>
  `<section data-slide class="${template}">\n<h1>${title}</h1>\n<p class="lead">${lead}</p>\n<div class="body">${body}</div>\n<p class="source">From slide 4</p>\n${after}</section>`;

const example = (heading: string) => {
  const part = SLIDE_TEMPLATES_MD.split(`### ${heading}\n`)[1];
  const code = /```html\n<div class="body">\n([\s\S]*?)\n<\/div>\n```/.exec(part)?.[1];
  if (!code) throw new Error(`No example for ${heading}`);
  return code;
};

/** The examples exactly as the model reads them. */
export const SHORT: Record<string, string> = {
  concept_bullets: slide("concept_bullets", example("concept_bullets")),
  concept_diagram: slide("concept_diagram", example("concept_diagram"), { title: "How rain reaches the garden", lead: "The tank holds it, and the filter cleans it on the way out." }),
  worked_example: slide("worked_example", example("worked_example"), { title: "The average speed of a bike trip", lead: "Mia rides 30 km to the lake and 50 km home the long way. The whole trip takes 2 hours. How fast is she on average?" }),
  comparison: slide("comparison", example("comparison"), { title: "Bus or bicycle?", lead: "Both get you across town, and the weather usually decides." }),
  check_question: slide("check_question", example("check_question"), { title: "Does boiling water get hotter?", lead: "Think about where the extra heat goes." }),
};

/** A quiz in the prompt shows one question and asks for more like it. */
const QUIZ_MORE = `<li><h3>Where does most of the salt in the sea come from?</h3>
<ul>
<li><b>From fish</b><p>Fish take salt in with the water, and give the same salt back.</p></li>
<li class="right"><b>From rocks on land</b><p>Yes. Rain dissolves a little of the rock, and rivers carry it down to the sea.</p></li>
<li><b>From melting ice</b><p>Ice holds almost no salt, so melting ice makes the sea less salty.</p></li>
</ul></li>
<li><h3>You open the fridge door and leave it open. What happens to the kitchen?</h3>
<ul>
<li><b>It cools down</b><p>The cold air comes out at first, but the motor at the back gives off more heat than the fridge takes in.</p></li>
<li class="right"><b>It gets warmer</b><p>Yes. The motor runs all the time, and everything it uses ends up in the room as heat.</p></li>
<li><b>Nothing changes</b><p>Moving heat from the front to the back takes electricity, and that turns into heat too.</p></li>
</ul></li>`;

/** The games exactly as the model reads them. */
export const GAMES: Record<GameTemplate, string> = {
  game_order: slide("game_order", example("game_order"), { title: "How a letter gets on its way", lead: "Put the steps in order, from first to last." }),
  game_sort: slide("game_sort", example("game_sort"), { title: "What floats and what sinks?", lead: "Put each thing where it ends up in a bowl of water." }),
  game_match: slide("game_match", example("game_match"), { title: "What do kitchen tools measure?", lead: "Join each tool to what it tells you." }),
  game_gap: slide("game_gap", example("game_gap"), { title: "What yeast does in the dough", lead: "Fill each gap with the word that fits. Two words are left over." }),
  game_label: slide("game_label", example("game_label"), { title: "From the roof to the watering can", lead: "The names have come off the drawing. Put them back." }),
  game_spot: slide("game_spot", example("game_spot"), { title: "The recipe for six", lead: "One line has a mistake in it. Find it." }),
  game_guess: slide("game_guess", example("game_guess"), { title: "How far, how much?", lead: "Put the flag where you think the answer is." }),
  pop_quiz: slide("pop_quiz", example("pop_quiz").replace(/<!-- 2 to 4 more .*? -->/, QUIZ_MORE), { title: "Water and heat at home" }).replace(/<p class="lead">.*?<\/p>\n/, ""),
};

/** The other kind of drawing: the example picture in the place of the boxes and arrows. */
export const PICTURE = (() => {
  const svg = /<svg viewBox[\s\S]*?<\/svg>/.exec(SLIDE_TEMPLATES_MD)![0];
  return SHORT.concept_diagram.replace(/<div class="flow">[\s\S]*?<\/ul>\n<\/div>/, svg);
})();

/** The slider example put into the example picture, the way the instructions describe it. */
export const SLIDER = (() => {
  const [marks, controls, script] = [...SLIDE_TEMPLATES_MD.split("### A slider")[1].matchAll(/```html\n([\s\S]*?)\n```/g)].map((m) => m[1]);
  let html = PICTURE.replace("</figure>", `${controls}\n</figure>`).replace("</section>", `${script}\n</section>`);
  for (const mark of marks.split("\n")) {
    const plain = mark.replace(/ id="\w+"/, "");
    if (!html.includes(plain)) throw new Error(`The slider example changes something the drawing doesn't have: ${plain}`);
    html = html.replace(plain, mark);
  }
  return html;
})();

const FILLER = "the dough keeps rising because yeast feeds on sugar and gives off gas which stays trapped inside the stretchy network that kneading made so the loaf grows slowly until the oven sets it".split(" ");
const words = (n: number, from = 0) => Array.from({ length: n }, (_, i) => FILLER[(i + from) % FILLER.length]).join(" ");
const sentence = (n: number, from = 0) => words(n, from).replace(/^./, (c) => c.toUpperCase()) + ".";
const repeat = (n: number, make: (i: number) => string) => Array.from({ length: n }, (_, i) => make(i)).join("");

/** Every slot of every template filled to `k` times what the instructions allow. */
export const filled = (k: number): Record<string, string> => {
  const n = (x: number) => Math.round(x * k);
  const head = { title: words(30).slice(0, n(60)), lead: sentence(n(20)) };
  const takeaway = `<p class="takeaway">${sentence(n(15))}</p>`;
  return {
    concept_bullets: slide("concept_bullets", `<ul class="points">${repeat(5, (i) => `<li><h3>${words(n(4), i * 3)}</h3><p>${sentence(n(18), i * 5)}</p></li>`)}</ul><aside><h3>${words(n(4))}</h3><p>${sentence(n(30))}</p></aside>${takeaway}`, head),
    concept_diagram: slide("concept_diagram", `<figure>${/<svg[\s\S]*<\/svg>/.exec(PICTURE)![0]}<figcaption>${sentence(n(15))}</figcaption><div class="controls"><label>Tank height <input type="range" id="h" min="1" max="10" value="4"><output id="out">4 m</output></label></div></figure><ul class="points">${repeat(3, (i) => `<li><h3>${words(n(4), i * 3)}</h3><p>${sentence(n(15), i * 5)}</p></li>`)}</ul>${takeaway}`, head),
    worked_example: slide("worked_example", `<ol class="steps">${repeat(4, (i) => `<li><h3>${words(n(4), i * 3)}</h3><p>${sentence(n(15), i * 5)}</p><p class="work">$x = \\frac{-${i} \\pm \\sqrt{${i}^2 - 4ac}}{2a} \\approx 3.14159$</p></li>`)}</ol>${takeaway}`, head),
    comparison: slide("comparison", `<table><thead><tr><th></th><th>Sourdough starter</th><th>Instant dry yeast</th><th>Baking powder</th></tr></thead><tbody>${repeat(4, (i) => `<tr><th>${words(n(3), i * 3)}</th><td>${sentence(n(10), i)}</td><td>${sentence(n(8), i + 4)}</td><td>${sentence(n(10), i + 9)}</td></tr>`)}</tbody></table>${takeaway}`, head),
    check_question: slide("check_question", `<p class="question">${sentence(n(30))}</p><div class="options">${repeat(4, (i) => `<details${i === 1 ? ' class="right"' : ""}><summary>${sentence(n(12), i * 4)}</summary><p>${sentence(n(40), i)}</p></details>`)}</div>`, head),
  };
};

/** The games with as much in them as the instructions allow, `k` times over. */
export const filledGames = (k: number): Record<GameTemplate, string> => {
  const n = (x: number) => Math.max(1, Math.round(x * k));
  const head = { title: words(30).slice(0, n(60)), lead: sentence(n(14)) };
  const why = (i: number) => `<p>${sentence(n(15), i * 7)}</p>`;
  const card = (i: number, long = 5) => `<b>${words(n(long), i * 5)}</b>`;
  const item = (i: number) => `<li>${card(i)}${why(i)}</li>`;
  // Backwards, so that no hint has the same words in a row.
  const missing = (at: number) => words(n(2), at).split(" ").reverse().join(" ");
  const boxes = ["flour mill", "water tank", "mixing bowl", "proving basket", "baking oven", "cooling rack"];
  return {
    game_order: slide("game_order", `<ol>${repeat(6, item)}</ol>`, head),
    game_sort: slide("game_sort", `<h3>${words(3)}</h3><ul>${repeat(4, item)}</ul><h3>${words(3, 5)}</h3><ul>${repeat(2, (i) => item(i + 4))}</ul><h3>${words(3, 11)}</h3><ul>${repeat(2, (i) => item(i + 6))}</ul>`, head),
    game_match: slide("game_match", `<ul>${repeat(5, (i) => `<li>${card(i)}${card(i + 7)}${why(i)}</li>`)}</ul>`, head),
    game_gap: slide("game_gap", `<ul>${repeat(5, (i) => `<li>${sentence(n(8), i * 3).slice(0, -1)} <b>${missing(i * 4)}</b> ${words(n(5), i)}.${why(i)}</li>`)}</ul><p class="extra"><b>${missing(21)}</b><b>${missing(25)}</b></p>`, head),
    game_label: slide("game_label", `<div class="flow">${repeat(8, (i) => `<div class="box" id="b${i}"><b>${boxes[i] ?? `shelf ${i}`}</b>${i < 6 ? why(i) : `<small>${words(n(4), i)}</small>`}</div>`)}<ul class="arrows">${repeat(7, (i) => `<li data-from="b${Math.max(0, i - (i % 3 === 2 ? 1 : 0))}" data-to="b${i + 1}">${words(n(3), i * 2)}</li>`)}</ul></div>`, head),
    game_spot: slide("game_spot", `<ol>${repeat(6, (i) => `<li>${sentence(n(9), i * 4).slice(0, -1)} ${i === 4 ? `<del>${missing(i)}</del><ins>${missing(i + 9)}</ins>` : words(n(2), i)} ${words(n(3), i * 2)}.${why(i)}</li>`)}</ol>`, head),
    game_guess: slide("game_guess", `<ul>${repeat(3, (i) => `<li><h3>${sentence(n(18), i * 5)}</h3><data value="${[1500000, 1914, 12400][i]}" data-min="${[0, 1700, 0][i]}" data-max="${[4000000, 2000, 20000][i]}">${["1.5 million", "1914", "12,400 kilometres"][i]}</data><p>${sentence(n(20), i * 7)}</p></li>`)}</ul>`, head),
    pop_quiz: slide("pop_quiz", `<ol>${repeat(5, (q) => `<li><h3>${sentence(n(20), q * 3)}</h3><ul>${repeat(4, (i) => `<li${i === 1 ? ' class="right"' : ""}><b>${sentence(n(8), q + i * 4)}</b><p>${sentence(n(20), q + i)}</p></li>`)}</ul></li>`)}</ol>`, head),
  };
};

const zh = (template: GameTemplate, title: string, lead: string, body: string) =>
  `<section data-slide class="${template}" lang="zh">\n<h1>${title}</h1>\n${lead && `<p class="lead">${lead}</p>\n`}<div class="body">${body}</div>\n<p class="source">来自第 4 页</p>\n</section>`;
export const GAMES_ZH: Record<GameTemplate, string> = {
  game_order: zh("game_order", "包子是怎么做出来的", "把这几步从头到尾排好。", `<ol><li><b>和面</b><p>没有面团，后面哪一步都做不了。</p></li><li><b>让面团发酵</b><p>酵母要先把面团撑大，皮才会软。</p></li><li><b>擀皮包馅</b><p>面发好了才擀得开，包好以后才能上锅。</p></li><li><b>上锅蒸十五分钟</b><p>包子要先成形，蒸完就不能再包了。</p></li></ol>`),
  game_sort: zh("game_sort", "哪些会浮在水上？", "把每样东西放到它该去的那一边。", `<h3>浮起来</h3><ul><li><b>木头勺子</b><p>木头里有很多小孔，孔里是空气。</p></li><li><b>冰块</b><p>水结冰以后体积变大，同样大小就更轻。</p></li><li><b>乒乓球</b><p>它里面几乎全是空气。</p></li></ul><h3>沉下去</h3><ul><li><b>硬币</b><p>它虽然小，可金属比同样大的水重得多。</p></li><li><b>鸡蛋</b><p>新鲜鸡蛋里的空气很少，比同样大的水重一点。</p></li></ul>`),
  game_match: zh("game_match", "这些工具是量什么的？", "把工具和它量的东西连起来。", `<ul><li><b>温度计</b><b>有多热</b><p>里面的液体遇热会膨胀，顺着管子往上升。</p></li><li><b>厨房秤</b><b>有多重</b><p>东西放上去，会把里面的弹簧压下去。</p></li><li><b>量杯</b><b>占多大地方</b><p>看液面到了哪条线就知道了。</p></li></ul>`),
  game_gap: zh("game_gap", "酵母在面团里做了什么", "把合适的词填进空格，会多出一个词。", `<ul><li>酵母吃掉面粉里的<b>糖</b>，慢慢长大。<p>它是甜的。</p></li><li>面包里的小孔是被<b>气体</b>撑开的。<p>想想什么东西能把面团从里面吹起来。</p></li><li>放进冰箱以后，酵母会<b>变慢</b>，所以面团第二天才发好。<p>天冷的时候，酵母没那么有力气。</p></li></ul><p class="extra"><b>盐</b></p>`),
  game_label: zh("game_label", "雨水怎么流到菜园", "图上的名字掉了，把它们放回去。", `<div class="flow"><div class="box" id="rain"><b>雨水</b></div><div class="box key" id="tank"><b>水箱</b><p>它装得下好几个星期的水。</p><small>能装两千升</small></div><div class="box" id="filter"><b>过滤器</b><p>它把脏东西拦下来。</p></div><div class="box" id="tap"><b>菜园水龙头</b><p>浇水壶就在这里接水。</p></div><ul class="arrows"><li data-from="rain" data-to="tank">顺着屋檐流下来</li><li data-from="tank" data-to="filter">水泵抽上去</li><li data-from="filter" data-to="tap">已经干净了</li></ul></div>`),
  game_spot: zh("game_spot", "六个人的菜谱", "有一行写错了，把它找出来。", `<ol><li>这份菜谱是四个人的，用 2 个鸡蛋和 300 克面粉。<p>菜谱上就是这么写的。</p></li><li>六个人要用 6 ÷ 4 = 1.5 倍的量。<p>四个人的份再加一半，正好是六个人的。</p></li><li>所以 2 个鸡蛋变成<del>4 个</del><ins>3 个</ins>。<p>多两个人，不等于多两个鸡蛋。2 × 1.5 = 3。</p></li><li>300 克面粉变成 450 克。<p>300 × 1.5 就是 450。</p></li></ol>`),
  game_guess: zh("game_guess", "有多远，有多少？", "先猜一猜，把旗子放到你觉得对的地方。", `<ul><li><h3>太阳光要多久才能照到地球？</h3><data value="8" data-min="0" data-max="60">8 分钟</data><p>光一秒钟走三十万公里，太阳离我们有一亿五千万公里。</p></li><li><h3>地球表面有多少被水盖着？</h3><data value="71" data-min="0" data-max="100">71 %</data><p>从太平洋上空往下看，几乎看不到陆地。</p></li></ul>`),
  pop_quiz: zh("pop_quiz", "厨房里的水和热", "", `<ol>${[
    ["水已经烧开了，再把火开大，水温会怎么变？", "继续往上升", "多出来的热都拿去把水变成水蒸气了，水温没有变。", "还是一百度", "对。火开大只会让水干得更快。", "会降一点", "水蒸气确实带走热量，可炉子又补上了同样多。"],
    ["冬天从外面进屋，眼镜为什么会起雾？", "屋里的灰尘粘上去了", "灰尘一直都在，可只有冷的镜片才会起雾。", "水汽碰到冷镜片变成小水珠", "对。屋里的空气里有水汽，碰到冷的东西就变回水。", "镜片自己出水", "玻璃里没有水，水是从空气里来的。"],
    ["冰块放进一杯水里，化完以后水面会怎样？", "会升高", "冰浮着的时候，已经占了它化成水以后要占的地方。", "不变", "对。冰化成的水正好填满它原来在水下占的地方。", "会降低", "冰确实会变小，可露在水面上的那部分也化进来了。"],
  ].map(([q, a, pa, b, pb, c, pc]) => `<li><h3>${q}</h3><ul><li><b>${a}</b><p>${pa}</p></li><li class="right"><b>${b}</b><p>${pb}</p></li><li><b>${c}</b><p>${pc}</p></li></ul></li>`).join("")}</ol>`),
};
