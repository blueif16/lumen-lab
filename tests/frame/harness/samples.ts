// Slides and token sets for the frame tests. Everyday subjects, unrelated to any course.
import type { StyleTokens } from "../../../lib/types";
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
