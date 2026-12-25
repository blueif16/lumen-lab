// Takes a slide out of whatever the model replied and checks it without running it.
// Layout and runtime errors are found later, in the browser's hidden render check.
import { createHash } from "node:crypto";
import vm from "node:vm";
import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import { checkScene, sceneWords } from "./slide-kit/scenes";
import { GAME_TEMPLATES, TEMPLATES, type FrameIssue, type GameTemplate, type TemplateName } from "./types";

type Element = DefaultTreeAdapterTypes.Element;
type ChildNode = DefaultTreeAdapterTypes.ChildNode;
type ParentNode = DefaultTreeAdapterTypes.ParentNode;

const ALL_TEMPLATES: readonly TemplateName[] = [...TEMPLATES, ...GAME_TEMPLATES];
const MAX_BYTES = 60 * 1024;
const FORBIDDEN_TAGS = new Set(["iframe", "frame", "frameset", "object", "embed", "form", "base", "meta", "link"]);
/** Attributes the browser loads or goes to. */
const URL_ATTRS = new Set(["src", "href", "srcset", "poster", "data", "action", "formaction", "background", "ping"]);
const NETWORK_CALLS: [RegExp, string][] = [
  [/\bfetch\s*\(/, "fetch"],
  [/\bXMLHttpRequest\b/, "XMLHttpRequest"],
  [/\bWebSocket\b/, "WebSocket"],
  [/\bEventSource\b/, "EventSource"],
  [/\bWebTransport\b/, "WebTransport"],
  [/\bRTCPeerConnection\b/, "RTCPeerConnection"],
  [/\bsendBeacon\b/, "sendBeacon"],
  [/\bimportScripts\b/, "importScripts"],
  [/\bimport\s*\(|^\s*import\s/m, "import"],
  [/\bserviceWorker\b/, "serviceWorker"],
  [/\bnew\s+(Shared)?Worker\b/, "Worker"],
  [/\bwindow\s*\.\s*open\s*\(/, "window.open"],
  [/\.\s*(src|href)\s*=\s*["'`]\s*(https?:)?\/\//, "an external URL"],
];

const isElement = (n: ChildNode): n is Element => "tagName" in n;
export const attr = (el: Element, name: string) => el.attrs.find((a) => a.name === name)?.value;

function* walk(node: ParentNode): Generator<Element> {
  for (const child of node.childNodes) {
    if (!isElement(child)) continue;
    yield child;
    yield* walk("content" in child ? (child as DefaultTreeAdapterTypes.Template).content : child);
  }
}

function rawText(node: ParentNode): string {
  return node.childNodes.map((c) => ("value" in c ? c.value : isElement(c) ? rawText(c) : "")).join("");
}

/* ---------- reading a slide ---------- */

const SKIP_TEXT = new Set(["script", "style", "template", "noscript"]);
const BLOCKS = new Set([
  "address", "article", "aside", "blockquote", "button", "dd", "details", "div", "dl", "dt", "figcaption", "figure", "footer", "h1", "h2", "h3",
  "h4", "h5", "h6", "header", "label", "li", "main", "ol", "p", "pre", "section", "summary", "table", "td", "text", "th", "tr", "ul",
]);

export const hasClass = (el: Element, name: string) => (attr(el, "class") ?? "").split(/\s+/).includes(name);

/**
 * The words on a slide, one entry per block, in document order. `skip` leaves parts out, with everything in them.
 * `alone`: they are read without the drawings.
 * In boxes and arrows, a box reads "Tank: holds 2000 litres" and an arrow "Tank → Filter: overflow".
 */
export function textBlocks(html: string, skip: (el: Element) => boolean = () => false, alone = false): string[] {
  const out: string[] = [];
  const page = parseFragment(html);
  const names = new Map<string, string>();
  const langs = new Map<Element, string>();
  for (const el of walk(page)) {
    const name = (hasClass(el, "box") || hasClass(el, "group")) && [...walk(el)].find((c) => c.tagName === "b" || c.tagName === "h3");
    if (name) names.set(attr(el, "id") ?? "", rawText(name).trim());
    const lang = el.tagName === "section" && attr(el, "lang");
    if (lang) for (const c of walk(el)) langs.set(c, lang);
  }
  let line = "";
  const flush = () => {
    const t = line.replace(/\s+/g, " ").trim();
    if (t) out.push(t);
    line = "";
  };
  const visit = (node: ParentNode, inSvg: boolean) => {
    let before: Element | null = null;
    for (const c of node.childNodes) {
      if ("value" in c) {
        line += c.value;
        if (c.value.trim()) before = null;
      } else if (isElement(c)) {
        // A drawing the page works out: its names, and what each step says.
        if (c.tagName === "script" && hasClass(c, "scene") && !skip(c)) { flush(); out.push(...sceneWords(rawText(c), langs.get(c), alone)); continue; }
        if (SKIP_TEXT.has(c.tagName) || (inSvg && (c.tagName === "title" || c.tagName === "desc")) || skip(c)) continue;
        if (c.tagName === "br") { line += " "; continue; }
        const block = BLOCKS.has(c.tagName);
        if (block) flush();
        if (c.tagName === "small" && line.trim()) line += ": ";
        if (c.tagName === "b" && before?.tagName === "b") line += " · "; // two cards, side by side
        if (c.tagName === "ins" && before?.tagName === "del") line += " → "; // a mistake and what belongs there
        const [from, to] = ["data-from", "data-to"].map((a) => names.get(attr(c, a) ?? ""));
        if (from && to) line = `${from} → ${to}${rawText(c).trim() && ": "}`;
        visit(c, inSvg || c.tagName === "svg");
        before = c;
        if (block) flush();
      }
    }
  };
  visit(page, false);
  flush();
  return out;
}

export function textOfClass(html: string, className: string): string | null {
  for (const el of walk(parseFragment(html))) {
    if ((attr(el, "class") ?? "").split(/\s+/).includes(className)) return rawText(el).replace(/\s+/g, " ").trim() || null;
  }
  return null;
}

export function headingOf(html: string): string | null {
  const found = [...walk(parseFragment(html))];
  for (const tag of ["h1", "h2"]) {
    for (const el of found) if (el.tagName === tag && rawText(el).trim()) return rawText(el).replace(/\s+/g, " ").trim();
  }
  return null;
}

/* ---------- checking ---------- */

export interface CheckedSlide {
  /** The section on its own, or everything we could find of it. */
  html: string;
  issues: FrameIssue[];
  summary: string | null;
  heading: string | null;
  template: TemplateName | null;
}

export interface Expected {
  /** null: the model wrote its own. */
  title: string | null;
  /** null: the model chose one. */
  template: TemplateName | null;
  /** The reply hit the length limit. */
  truncated?: boolean;
}

const letters = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const issue = (message: string): FrameIssue => ({ kind: "error", message });

/** Cuts code fences, lead-in sentences and page wrappers away from around the section. */
function findSection(raw: string): { html: string; section: Element | null; closed: boolean } {
  const start = raw.search(/<section\b[^>]*\sdata-slide(?=[\s=>/])/i);
  const from = start >= 0 ? start : raw.search(/<section[\s>]/i);
  if (from < 0) return { html: "", section: null, closed: false };
  const rest = raw.slice(from);
  const section = parseFragment(rest, { sourceCodeLocationInfo: true }).childNodes.find(isElement) ?? null;
  const end = section?.sourceCodeLocation?.endTag?.endOffset;
  let html = rest.slice(0, end ?? rest.length).replace(end ? "" : /\s*```\s*$/, "");
  if (start < 0) html = html.replace(/^<section/i, "<section data-slide");
  return { html, section, closed: end !== undefined };
}

/** The model sums the slide up in a comment at its end, after the work is done. It's for later prompts, not for the page. */
const SUMMARY = /\s*<!--\s*summary:([\s\S]*?)-->/i;

const loads = (value: string) => !/^\s*(#|data:|$)/i.test(value);

function checkCss(css: string, add: (m: string) => void) {
  if (/@import\b/i.test(css)) add("The CSS uses @import. The slide can't load other files.");
  for (const [, url] of css.matchAll(/url\(\s*["']?([^"')]*)/gi)) {
    if (loads(url)) add(`The CSS loads ${url.slice(0, 80)}. The slide can't load other files.`);
  }
}

function checkScript(code: string, where: string, add: (m: string) => void) {
  for (const [pattern, name] of NETWORK_CALLS) {
    if (pattern.test(code)) add(`${where} uses ${name}. The slide has no network.`);
  }
  try {
    new vm.Script(code); // compiles only, never runs
  } catch (e) {
    add(`${where} has a syntax error: ${(e as Error).message}`);
  }
}

/** The layout hangs on the template's class. If the model left it off, we know which one it was asked for. */
function withTemplate(html: string, section: Element, asked: TemplateName | null): { html: string; template: TemplateName | null } {
  const classes = (attr(section, "class") ?? "").split(/\s+/);
  const used = ALL_TEMPLATES.find((t) => classes.includes(t)) ?? null;
  if (used || !asked) return { html, template: used };
  const open = html.slice(0, html.indexOf(">") + 1);
  const fixed = attr(section, "class") === undefined
    ? open.replace(/^<section/i, `<section class="${asked}"`)
    : open.replace(/\sclass\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i, ` class="${asked}"`);
  return { html: fixed + html.slice(open.length), template: asked };
}

const isClassic = (el: Element) => {
  const type = (attr(el, "type") ?? "").trim().toLowerCase();
  return !type || type.includes("javascript");
};

/**
 * Gives the slide's script its own scope. A plain script shares the page's global scope, where `const top` or `let location`
 * is a syntax error because window already has those names. With inline handlers a block is used instead of a function, so
 * that the functions they call stay reachable.
 */
function isolateScript(html: string): string {
  const all = [...walk(parseFragment(html, { sourceCodeLocationInfo: true }))];
  const scripts = all.filter((el) => el.tagName === "script" && isClassic(el));
  const code = scripts[0]?.childNodes[0]?.sourceCodeLocation;
  if (scripts.length !== 1 || !code) return html;
  const handlers = all.some((el) => el.attrs.some((a) => a.name.startsWith("on")));
  const [open, close] = handlers ? ["{\n", "\n}"] : ["(() => {\n", "\n})();"];
  const text = html.slice(code.startOffset, code.endOffset);
  if (text.trimStart().startsWith(open.trim())) return html;
  return html.slice(0, code.startOffset) + open + text + close + html.slice(code.endOffset);
}

/** A question with options needs one right answer, and options a student can tell apart. A single one is an open question. */
function checkOptions(section: Element, add: (m: string) => void) {
  const options = [...walk(section)].filter((el) => el.tagName === "details");
  if (options.length < 2) return;
  const right = options.filter((el) => (attr(el, "class") ?? "").split(/\s+/).includes("right")).length;
  if (right !== 1) add(`Exactly one option must have class="right". ${right ? `${right} have it` : "None has it"}.`);
  const seen = new Set<string>();
  for (const el of options) {
    const summary = el.childNodes.find((c) => isElement(c) && c.tagName === "summary");
    const text = summary && isElement(summary) ? rawText(summary).replace(/\s+/g, " ").trim() : "";
    if (seen.has(text)) add(`Two options say the same: "${text}". Replace one of them with a different mistake, or take it out.`);
    seen.add(text);
  }
}

/**
 * Models put the right option second nearly every time, and forget to mark it when it comes first. So they are asked to
 * write it second, and the order students see is made here. It follows from the question, so the same slide stays the same.
 */
function shuffleOptions(html: string): string {
  const section = parseFragment(html, { sourceCodeLocationInfo: true });
  const options = [...walk(section)].filter((el) => el.tagName === "details");
  const places = options.map((el) => el.sourceCodeLocation!);
  if (options.length < 2 || options.some((el) => el.parentNode !== options[0].parentNode || !el.sourceCodeLocation?.endTag)) return html;
  const texts = places.map((p) => html.slice(p.startOffset, p.endOffset));
  const rank = (text: string) => createHash("sha256").update(text).digest("hex");
  const order = [...texts].sort((a, b) => (rank(a) < rank(b) ? -1 : 1));
  return places.reduceRight((out, p, i) => out.slice(0, p.startOffset) + order[i] + out.slice(p.endOffset), html);
}

/* ---------- quizzes and card games ---------- */
// public/slide-frame/game.js reads the same HTML in the same way, in the browser. Change the two together.

interface GameCard {
  /** One entry, or two for a pair. */
  words: string[];
  /** What a wrong try gets. */
  why: string;
  right: boolean;
  /** The text around the card's words: the sentence of a gap, with "___" for the gap. */
  around: string;
}
/** A tray with its cards, a question with its options, or all the cards there are. */
interface GameGroup { name: string | null; cards: GameCard[] }

/** Where there is too little, nothing may be made up. A game that stays too small becomes a plain slide. */
const ONLY_REAL = "Use only what the slide records have, and if there is nothing more, leave it as it is.";

const isGameTemplate = (t: TemplateName | null): t is GameTemplate => (GAME_TEMPLATES as readonly (string | null)[]).includes(t);

const plain = (s: string) => s.replace(/\s+/g, " ").trim();
const textOf = (el: Element | undefined) => (el ? plain(rawText(el)) : "");
const inside = (root: ParentNode, tag: string) => [...walk(root)].filter((el) => el.tagName === tag);

/** The last <p> of an item is its reason. Every <b> outside it is a card. */
function readCard(li: Element): GameCard {
  const why = inside(li, "p").at(-1);
  const out = (node: ParentNode): string => node.childNodes.map((c) =>
    "value" in c ? c.value : !isElement(c) || c === why ? "" : c.tagName === "b" ? "___" : out(c)).join("");
  const hidden = new Set(why ? walk(why) : []);
  return { words: inside(li, "b").filter((b) => !hidden.has(b)).map(textOf), why: textOf(why), right: hasClass(li, "right"), around: plain(out(li)) };
}

/** The items of a game. A <h3> starts a group, and every item after it belongs to it. */
function readGroups(root: ParentNode): GameGroup[] {
  const groups: GameGroup[] = [];
  for (const el of walk(root)) {
    if (el.tagName === "h3") groups.push({ name: textOf(el), cards: [] });
    else if (el.tagName === "li" && !inside(el, "h3").length) {
      if (!groups.length) groups.push({ name: null, cards: [] });
      groups.at(-1)!.cards.push(readCard(el));
    }
  }
  return groups;
}

/** Letter by letter, because "x + 1" and "x - 1" are two cards. Only case, spaces and a full stop don't count. */
const sameText = (s: string) => plain(s.normalize("NFKC")).toLowerCase().replace(/[.,;:!?。，、；：！？]+$/, "");
/** Is this word in the text as a word of its own? Scripts without spaces have no edges to look for. */
function says(text: string, word: string): boolean {
  const [t, w] = [sameText(text), sameText(word)];
  if (!w) return false;
  const edge = (c: string) => (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(c) ? "" : "(?![\\p{L}\\p{N}])");
  const escaped = w.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  return new RegExp(`${edge(w[0]).replace("?!", "?<!")}${escaped}${edge(w.at(-1)!)}`, "u").test(t);
}

function checkGame(section: Element, template: GameTemplate, add: (m: string) => void) {
  const body = [...walk(section)].find((el) => hasClass(el, "body"));
  if (!body) return add('The game has no <div class="body">. Put everything but the title, the lead and the source into it.');
  for (const el of walk(section)) {
    if (el.tagName === "script") add("The slide has a script, but the page runs this game by itself. Take the <script> out and keep the cards.");
    for (const a of el.attrs) if (a.name.startsWith("on")) add(`<${el.tagName}> has ${a.name}, but the page runs this game by itself. Take the attribute out.`);
  }

  const count = (n: number, from: number, to: number, things: string, few: string) => {
    if (n < from) add(`There ${n === 1 ? "is" : "are"} ${n || "no"} ${things}, and ${template} needs ${from} to ${to}. ${few}`);
    if (n > to) add(`There are ${n} ${things}, and ${template} takes ${from} to ${to}. Take out the ones that matter least.`);
  };
  const whole = (c: GameCard, where: string, cards = 1) => {
    if (c.words.length !== cards || c.words.some((w) => !w)) {
      add(`${where} has ${c.words.filter(Boolean).length || "no"} <b>, and needs ${cards === 1 ? "one with what the card says" : "two: the left card and the right card"}.`);
    }
    if (!c.why) add(`${where} has no <p>. After the <b>, write one sentence for a student who got it wrong.`);
  };
  /** Two cards that say the same could swap places, and then a right move would count as wrong. */
  const distinct = (words: string[], what: string, remedy: string) => {
    const seen = new Set<string>();
    for (const w of words.filter(Boolean)) {
      if (seen.has(sameText(w))) add(`${what} "${w}" is there twice. ${remedy}`);
      seen.add(sameText(w));
    }
  };

  const groups = readGroups(body);
  const cards = groups.flatMap((g) => g.cards);
  switch (template) {
    case "game_order":
      count(cards.length, 3, 6, "cards", `Add a step as another <li> with <b> and <p>. ${ONLY_REAL}`);
      cards.forEach((c, i) => whole(c, `Card ${i + 1}`));
      return distinct(cards.flatMap((c) => c.words), "The card", "Take one out, or say in each what is different about it.");

    case "game_sort": {
      const trays = groups.filter((g) => g.name !== null);
      if (groups.some((g) => g.name === null)) add("There are cards before the first <h3>, so they are in no group. Put each list under the <h3> of its group.");
      count(trays.length, 2, 3, "groups", "Write a <h3> for each group, with the list of its cards under it.");
      count(cards.length, 4, 8, "cards", `Add more, as <li> with <b> and <p>. ${ONLY_REAL}`);
      for (const t of trays) if (!t.cards.length) add(`The group "${t.name}" has no cards. Put its cards in the list under it, or take the group out.`);
      // A lone card is told apart from the rest without knowing anything about it.
      if (trays.length <= 3 && cards.length >= 4) {
        for (const t of trays) if (t.cards.length === 1) add(`The group "${t.name}" has only one card, and needs at least 2. Add another to it, or take the group out if two are left. ${ONLY_REAL}`);
      }
      cards.forEach((c) => whole(c, `The card "${c.words[0] ?? c.around.slice(0, 40)}"`));
      distinct(trays.map((t) => t.name!), "The group", "Give each group its own name.");
      return distinct([...trays.map((t) => t.name!), ...cards.flatMap((c) => c.words)], "The card", "A card goes into one group only, and doesn't repeat a group's name. Take it out, or write another one.");
    }

    case "game_match":
      count(cards.length, 3, 5, "pairs", `Add another <li> with two <b> and a <p>. ${ONLY_REAL}`);
      cards.forEach((c, i) => whole(c, `Pair ${i + 1}`, 2));
      return distinct(cards.flatMap((c) => c.words), "The card", "Each card belongs to one pair only, so reword one of the two, or take its pair out.");

    case "game_gap": {
      const extra = [...walk(body)].find((el) => hasClass(el, "extra"));
      const spare = extra ? inside(extra, "b").map(textOf).filter(Boolean) : [];
      const aside = new Set(extra ? inside(extra, "li") : []);
      const sentences = inside(body, "li").filter((li) => !aside.has(li)).map(readCard);
      count(sentences.length, 2, 5, "sentences", "Add another <li> with a sentence, its missing word in <b>, and a <p>.");
      count(spare.length, 1, 2, "words too many", 'End the body with <p class="extra"><b>…</b></p>: a word that fits in no gap.');
      sentences.forEach((s, i) => {
        const where = `Sentence ${i + 1}`;
        if (s.words.length !== 1 || !s.words[0]) add(`${where} has ${s.words.length || "no"} <b>, and needs exactly one, around the word that is missing.`);
        if (!s.why) add(`${where} has no <p>. After the sentence, write a hint for a student who got it wrong.`);
        if (!/[\p{L}\p{N}]/u.test(s.around)) add(`${where} is only a gap. Write the sentence around its <b>.`);
        for (const w of s.words) if (says(s.why, w)) add(`The hint of sentence ${i + 1} says "${w}", which is the answer. Describe it without that word.`);
        const twin = sentences.findIndex((t) => sameText(t.around) === sameText(s.around));
        if (twin < i && s.words.length === 1) add(`Sentences ${twin + 1} and ${i + 1} are the same without their missing word, so either word fits in both. Say something in each that is true of its own word only.`);
      });
      return distinct([...sentences.flatMap((s) => s.words), ...spare], "The word", "It would fit in two places. Use another word, or leave one of them out.");
    }

    case "game_label": return checkLabelGame(body, { add, count, distinct });

    case "game_spot": {
      const lines = readLines(body);
      count(lines.length, 3, 6, "lines", `Add a line that is true, as another <li> with a <p>. ${ONLY_REAL}`);
      lines.forEach((l, i) => {
        if (!l.wrote) add(`Line ${i + 1} says nothing. Write the line in the <li>, before its <p>.`);
        if (!l.why) add(`Line ${i + 1} has no <p>. After the line, write why it holds, or what went wrong in it.`);
      });
      const wrong = lines.filter((l) => l.wrong.length || l.fixed.length);
      if (wrong.length !== 1) return add(`${wrong.length ? `${wrong.length} lines have` : "No line has"} a mistake marked in it, and game_spot needs exactly one. Put its wrong words in <del>, and the right ones in <ins> directly after it.`);
      const [{ wrong: [bad], fixed: [good] }] = wrong;
      if (wrong[0].wrong.length !== 1 || wrong[0].fixed.length !== 1 || !bad || !good) add("The line with the mistake needs one <del> with the wrong words, and one <ins> after it with what belongs in their place.");
      else if (sameText(bad) === sameText(good)) add(`<del> and <ins> both say "${bad}", so nothing is wrong. Put the mistake in <del> and the right words in <ins>.`);
      return distinct(lines.map((l) => l.wrote), "The line", "Take one out, or say something else in it.");
    }

    case "game_guess": {
      const asks = readGuesses(body);
      count(asks.length, 1, 3, "questions", 'Write each as <li> with a <h3>, a <data> and a <p>.');
      const said = [...walk(section)].filter((el) => el.tagName === "h1" || el.tagName === "h3" || hasClass(el, "lead")).map(textOf);
      asks.forEach(({ name, answer, value, low, high, why }, i) => {
        const where = `Question ${i + 1}`;
        if (!name) add(`${where} has no <h3> with the question.`);
        if (!why) add(`${where} has no <p>. After the <data>, write why it's that much.`);
        if (![value, low, high].every(Number.isFinite)) return add(`${where} needs <data value="…" data-min="…" data-max="…"> with three plain numbers, such as value="71" data-min="0" data-max="100".`);
        if (!(low < value && value < high)) add(`The answer to question ${i + 1} is ${value}, and its scale goes from ${low} to ${high}. Choose round ends with the answer between them.`);
        if (!/\d/.test(answer)) add(`${where} doesn't write its answer out in digits. Put the number with its unit into the <data>, such as "71 %".`);
        else if (/[$\\]/.test(answer)) add(`The answer to question ${i + 1} is written as a formula. Write it as plain text, such as "71 %", because the page writes every guess the same way.`);
        else if (!writes(answer, value, high <= 0)) add(`The answer to question ${i + 1} is written "${answer}", and its value is ${value}. Write that same number with its unit, as one number, because the page writes every guess the same way.`);
        const spoilt = answer && said.find((t) => says(t, answer));
        if (spoilt) add(`"${spoilt}" already says "${answer}", which is the answer to question ${i + 1}. Say it without the number.`);
      });
      return distinct(asks.map((a) => a.name), "The question", "Ask something else, or take it out.");
    }

    case "pop_quiz":
      if (groups.some((g) => g.name === null)) add("There are options before the first question. Start each question with a <h3>, and put its options in the list after it.");
      count(groups.length, 3, 5, "questions", "Add another <li> with a <h3> and a list of options.");
      groups.forEach(({ cards: options }, i) => {
        const where = `Question ${i + 1}`;
        if (options.length < 2 || options.length > 4) add(`${where} has ${options.length || "no"} option${options.length === 1 ? "" : "s"}. Give it 3.`);
        const right = options.filter((o) => o.right).length;
        if (options.length && right !== 1) add(`${where} needs exactly one option with class="right". ${right ? `${right} have it` : "None has it"}.`);
        options.forEach((o, j) => whole(o, `Option ${j + 1} of question ${i + 1}`));
        distinct(options.flatMap((o) => o.words), `In question ${i + 1}, the option`, "Replace one of them with a different mistake, or take it out.");
      });
      return distinct(groups.map((g) => g.name ?? ""), "The question", "Ask something else, or take it out.");
  }
}

/** The lines of game_spot. `wrote`: as the student first sees it. */
const readLines = (root: ParentNode) => inside(root, "li").map((li) => {
  const why = inside(li, "p").at(-1);
  const read = (skip: string) => {
    const out = (node: ParentNode): string => node.childNodes.map((c) => ("value" in c ? c.value : !isElement(c) || c === why || c.tagName === skip ? "" : out(c))).join("");
    return plain(out(li));
  };
  return { wrote: read("ins"), repaired: read("del"), wrong: inside(li, "del").map(textOf), fixed: inside(li, "ins").map(textOf), why: textOf(why) };
});
/**
 * Does this text write the value as one number, as it is or in thousands, percent, millions, 万 and so on? game.js reads it in
 * the same way (likeThis), to write every guess and both ends of the scale like it. `below`: the scale is all below zero, so
 * the minus can be a word, as in "300 BC".
 */
const writes = (text: string, value: number, below: boolean) =>
  [...text.matchAll(/(?:(?<![\p{L}\p{N}])[-−])?\d(?:[\d.,'’\u00a0\u202f ]*\d)?/gu)].some(([token]) =>
    [".", ",", null].some((decimal) => {
      const read = Number(token.replace("−", "-").replace(/[.,'’\s]/g, (c) => (c === decimal ? "." : "")));
      if (!read || !value) return read === value;
      const power = Math.log10(Math.abs(value / read));
      return Math.abs(power - Math.round(power)) < 1e-6 && (read * value > 0 || below);
    }));
/** The questions of game_guess. */
const readGuesses = (root: ParentNode) => inside(root, "li").map((li) => {
  const data = inside(li, "data")[0];
  const [value, low, high] = ["value", "data-min", "data-max"].map((name) => (data && attr(data, name)?.trim() ? Number(attr(data, name)) : NaN));
  return { name: textOf(inside(li, "h3")[0]), answer: textOf(data), value, low, high, why: textOf(inside(li, "p").at(-1)) };
});

/** What the student guesses on this slide, with the answers; null when it's anything but a `game_guess`. */
export function guessesOf(html: string): { name: string; answer: string; low: number; high: number }[] | null {
  const section = inside(parseFragment(html), "section")[0];
  return section && hasClass(section, "game_guess") ? readGuesses(section) : null;
}

interface LabelBox { id: string; name: string; note: string; why: string; group: string }
function readBoxes(root: ParentNode): LabelBox[] {
  const groups = [...walk(root)].filter((el) => hasClass(el, "group"));
  return [...walk(root)].filter((el) => hasClass(el, "box")).map((el) => {
    const group = groups.find((g) => [...walk(g)].includes(el));
    return {
      id: (attr(el, "id") ?? "").trim(), name: textOf(inside(el, "b")[0]), note: textOf(inside(el, "small")[0]), why: textOf(inside(el, "p").at(-1)),
      group: group ? `${attr(group, "id") ?? ""} ${textOf(inside(group, "h3")[0])}` : "",
    };
  });
}

function checkLabelGame(body: Element, { add, count, distinct }: {
  add: (m: string) => void;
  count: (n: number, from: number, to: number, things: string, few: string) => void;
  distinct: (words: string[], what: string, remedy: string) => void;
}) {
  const flow = [...walk(body)].find((el) => hasClass(el, "flow"));
  if (!flow) return add('There is no drawing. Write <div class="flow"> with the boxes and arrows, as in the template.');
  const boxes = readBoxes(flow);
  const open = boxes.filter((b) => b.why);
  if (boxes.length > 8) add(`There are ${boxes.length} boxes, and 8 fit. Take out the ones that matter least, with their arrows.`);
  count(open.length, 3, 6, "boxes with a <p>", "Only those start without their name. Write a <p> in more boxes: what a student missed who put the name elsewhere.");
  boxes.forEach((b, i) => { if (!b.name) add(`Box ${i + 1} has no <b> with its name.`); });
  distinct(boxes.map((b) => b.name), "The name", "Each box needs a name of its own.");

  // As runtime.js reads them: an arrow may use a box's name in place of its id.
  const groups = [...walk(flow)].filter((el) => hasClass(el, "group")).map((el) => ({ id: (attr(el, "id") ?? "").trim(), name: textOf(inside(el, "h3")[0]) }));
  const ends = [...boxes, ...groups];
  const find = (end: string | undefined) => {
    const id = (end ?? "").trim();
    const i = ends.findIndex((b) => b.id === id);
    return i >= 0 || !id ? i : ends.findIndex((b) => b.name.toLowerCase() === id.toLowerCase());
  };
  const arrows = [...walk(flow)].filter((el) => attr(el, "data-from") !== undefined).map((el) => {
    const [from, to] = [attr(el, "data-from"), attr(el, "data-to")];
    if (find(from) < 0 || find(to) < 0) add(`An arrow leads from "${from}" to "${to ?? ""}", but there is no box with that id.`);
    return { from: find(from), to: find(to), label: textOf(el) };
  });
  if (!arrows.length) add("The drawing has no arrows, so nothing tells which name goes where. Add them as <li data-from data-to> in .arrows.");

  const printed = [...boxes.map((b) => b.note), ...arrows.map((a) => a.label), ...groups.map((g) => g.name)];
  for (const b of open) {
    const shown = printed.find((t) => says(t, b.name));
    if (shown) add(`"${shown}" is printed in the drawing and gives the name "${b.name}" away. Say it without that name.`);
  }

  const pair = swappable(boxes, arrows);
  if (pair) add(`"${pair[0]}" and "${pair[1]}" could swap places, because nothing in the drawing tells them apart. Give one of them a note in <small>, or put a label on its arrow.`);
}

/**
 * Two open boxes the drawing can't tell apart: the names can be moved around, and every arrow and note still fits. A colour
 * doesn't help, because it says that two boxes differ and not which name is whose.
 */
function swappable(boxes: LabelBox[], arrows: { from: number; to: number; label: string }[]): [string, string] | null {
  const kinds = boxes.map((b, i) => (b.why ? `${b.note}|${b.group}` : `fixed ${i}`));
  const between = (a: number, b: number) => arrows.filter((e) => e.from === a && e.to === b).map((e) => `[${e.label}]`).sort().join("");
  // Groups can be ends of arrows too, and stay where they are.
  const fixed = [...new Set(arrows.flatMap((e) => [e.from, e.to]))].filter((i) => i >= boxes.length);
  const image: number[] = [];
  const fits = (i: number, to: number) => kinds[i] === kinds[to] && !image.includes(to) &&
    [...image, to].every((t, j) => between(i, j) === between(to, t) && between(j, i) === between(t, to)) &&
    fixed.every((f) => between(i, f) === between(to, f) && between(f, i) === between(f, to));
  const search = (i: number): boolean => {
    if (i === boxes.length) return image.some((to, j) => to !== j);
    for (let to = 0; to < boxes.length; to++) {
      if (!fits(i, to)) continue;
      image.push(to);
      if (search(i + 1)) return true;
      image.pop();
    }
    return false;
  };
  // More than 8 boxes is an issue of its own, and trying out every arrangement of them would take too long.
  if (boxes.length > 8 || !search(0)) return null;
  const moved = image.findIndex((to, i) => to !== i);
  return [boxes[moved].name, boxes[image[moved]].name];
}

/** For the plain slide: what is still good in a broken game. null if it isn't one. */
export function readGame(html: string): {
  /** The first question of a quiz that has everything it needs. */
  question: { name: string; cards: GameCard[] } | null;
  /** What goes where, in words. The first of each two can be empty. */
  told: [string, string][];
} | null {
  const page = parseFragment(html);
  const section = [...walk(page)].find((el) => el.tagName === "section");
  const template = section && GAME_TEMPLATES.find((t) => hasClass(section, t));
  if (!template) return null;
  const groups = readGroups(section);
  const cards = groups.flatMap((g) => g.cards).filter((c) => c.words[0]);
  const told = (pairs: [string, string][]) => ({ question: null, told: pairs.filter(([, text]) => text).slice(0, 6) });
  switch (template) {
    case "pop_quiz": {
      const whole = groups.find((g) => {
        const words = g.cards.map((c) => sameText(c.words[0] ?? ""));
        return g.name && words.length > 1 && words.every(Boolean) && new Set(words).size === words.length && g.cards.every((c) => c.why) && g.cards.filter((c) => c.right).length === 1;
      });
      const answers = groups.map((g): [string, string] => [g.name ?? "", g.cards.filter((c) => c.right).length === 1 ? g.cards.find((c) => c.right)!.words[0] ?? "" : ""]);
      return { ...told(answers), question: whole ? { name: whole.name!, cards: whole.cards } : null };
    }
    case "game_order": return told(cards.map((c) => (c.why ? [c.words[0], c.why] : ["", c.words[0]])));
    case "game_sort": return told(groups.map((g) => [g.name ?? "", g.cards.map((c) => c.words[0]).filter(Boolean).join(" · ")]));
    case "game_match": return told(cards.map((c) => [c.words[0], c.words[1] ?? ""]));
    case "game_gap": return told(cards.filter((c) => c.around !== "___").map((c) => ["", c.words.reduce((text, w) => text.replace("___", w), c.around)]));
    case "game_label": return told(readBoxes(section).map((b) => [b.name, b.why || b.note]));
    case "game_spot": return told(readLines(section).map((l) => ["", l.repaired]));
    case "game_guess": return told(readGuesses(section).map((a) => [a.name, a.answer]));
  }
}

export function checkSlide(raw: string, { title, template: asked, truncated = false }: Expected): CheckedSlide {
  const issues: FrameIssue[] = [];
  const seen = new Set<string>();
  const add = (m: string) => {
    if (!seen.has(m)) { seen.add(m); issues.push(issue(m)); }
  };

  const summary = raw.match(SUMMARY)?.[1].replace(/\s+/g, " ").trim() || null;
  const found = findSection(raw.replace(SUMMARY, ""));
  const { section, closed } = found;
  if (!section) {
    add(truncated ? "The reply was cut off before the slide began." : "There is no <section data-slide> in the reply.");
    return { html: found.html, issues, summary: null, heading: null, template: null };
  }
  const { html: framed, template } = withTemplate(found.html, section, asked);
  const scoped = closed ? isolateScript(framed) : framed;
  const html = closed && template === "check_question" ? shuffleOptions(scoped) : scoped;
  if (!template) add(`The section has no template class. Use one of: ${ALL_TEMPLATES.join(", ")}.`);
  if (truncated || !closed) add("The slide was cut off before its end, because it was too long.");
  if (Buffer.byteLength(html) > MAX_BYTES) add(`The slide is ${Math.round(Buffer.byteLength(html) / 1024)} KB. The limit is 60 KB.`);
  if (closed && /<section\b[^>]*\sdata-slide(?=[\s=>/])/i.test(raw.slice(raw.indexOf(found.html) + found.html.length))) {
    add("There is more than one slide in the reply. Send one <section data-slide>.");
  }

  for (const el of walk(section)) {
    const tag = el.tagName;
    if (FORBIDDEN_TAGS.has(tag)) add(`The slide contains <${tag}>, which isn't allowed.`);
    if (tag === "section" && attr(el, "data-slide") !== undefined) add("There is a slide inside the slide. Send one <section data-slide>.");
    for (const a of el.attrs) {
      if (URL_ATTRS.has(a.name) && loads(a.value)) {
        add(`<${tag} ${a.name}="${a.value.slice(0, 80)}"> points outside the slide. The slide can't load or open anything.`);
      }
      if (a.name === "style") checkCss(a.value, add);
      if (a.name.startsWith("on") && a.value.trim()) checkScript(`(function(event){${a.value}\n})`, `The ${a.name} handler on <${tag}>`, add);
    }
    if (tag === "style") checkCss(rawText(el), add);
    if (tag === "script" && hasClass(el, "scene")) {
      if (attr(el, "type")?.trim().toLowerCase() !== "application/json") add('The scene\'s <script> needs type="application/json".');
      checkScene(rawText(el), attr(section, "lang")).slice(0, 8).forEach((m) => add(`In the scene: ${m}`));
    } else if (tag === "script") {
      if (attr(el, "type")?.trim().toLowerCase() === "module") add("The script is a module. Use a plain inline script.");
      else if (isClassic(el)) checkScript(rawText(el), "The script", add);
    }
  }
  if (template === "check_question") checkOptions(section, add);
  if (isGameTemplate(template)) checkGame(section, template, add);
  const style = attr(section, "style");
  if (style) checkCss(style, add);

  const heading = headingOf(html);
  if (title === null && !heading) add("The slide has no heading. Write its title in an <h1>.");
  if (title !== null && !letters(textBlocks(html).join(" ")).includes(letters(title))) {
    add(`The slide doesn't show its title, "${title}".`);
  }
  return { html, issues, summary, heading, template };
}

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/* ---------- what a slide asks and claims, for the checks (lib/agents/look.ts) ---------- */

/** Something on a slide with one right answer. `right`: places in `options`, from 0. */
export interface SlideQuestion { ask: string; options: string[]; right: number[]; /** They stand on the slide in this order, and it matters. */ how?: "tap" }

/**
 * The questions a quiz or a game puts to the student, with their answers: each card of a game is one ("Which group does it
 * belong in?"). null for a slide that asks nothing with a key. A label game is told by its drawing instead.
 */
export function questionsOf(html: string): SlideQuestion[] | null {
  const section = inside(parseFragment(html), "section")[0];
  const template = section && ALL_TEMPLATES.find((t) => hasClass(section, t));
  if (!section || !template) return null;
  if (template === "check_question") {
    const options = inside(section, "details");
    if (options.length < 2) return null;
    const ask = [...walk(section)].find((el) => hasClass(el, "question"));
    return [{ ask: textOf(ask) || (headingOf(html) ?? ""), options: options.map((o) => textOf(inside(o, "summary")[0])), right: options.flatMap((o, i) => (hasClass(o, "right") ? [i] : [])) }];
  }
  const groups = readGroups(section);
  const cards = groups.flatMap((g) => g.cards).filter((c) => c.words[0]);
  const words = cards.map((c) => c.words[0]);
  switch (template) {
    case "pop_quiz":
      return groups.map((g) => ({ ask: g.name ?? "", options: g.cards.map((c) => c.words[0] ?? ""), right: g.cards.flatMap((c, i) => (c.right ? [i] : [])) }));
    case "game_order":
      return [
        { ask: "In the right order, which of these comes first?", options: words, right: [0] },
        ...words.slice(1).map((_, i) => {
          const others = words.filter((_, k) => k !== i);
          return { ask: `In the right order, which of these comes directly after "${words[i]}", with nothing left out in between?`, options: others, right: [others.indexOf(words[i + 1])] };
        }),
      ];
    case "game_sort":
      return groups.flatMap((g, i) => g.cards.map((c) => ({ ask: `Which group does "${c.words[0] ?? ""}" belong in?`, options: groups.map((x) => x.name ?? ""), right: [i] })));
    case "game_match": {
      const partners = cards.map((c) => c.words[1] ?? "");
      return cards.map((c, i) => ({ ask: `What goes with "${c.words[0]}"?`, options: partners, right: [i] }));
    }
    case "game_gap": {
      const spare = [...walk(section)].filter((el) => hasClass(el, "extra")).flatMap((el) => inside(el, "b").map(textOf)).filter(Boolean);
      const all = [...words.filter((w) => !spare.includes(w)), ...spare];
      return cards.filter((c) => c.around.includes("___") && !spare.includes(c.words[0])).map((c) => ({ ask: `Which word is missing here? ${c.around}`, options: all, right: [all.indexOf(c.words[0])] }));
    }
    case "game_spot": {
      const lines = readLines(section);
      return [{ ask: "Exactly one of these lines has a mistake in it. Which one?", how: "tap", options: lines.map((l) => l.wrote), right: lines.flatMap((l, i) => (l.wrong.length ? [i] : [])) }];
    }
    default: return null;
  }
}

/** What a slide is drawn with: by hand (or by a script), as a scene the page works out, or as boxes and arrows it places. null: words only. */
export function drawingIn(html: string): "free" | "scene" | "flow" | null {
  const all = [...walk(parseFragment(html))];
  if (all.some((el) => hasClass(el, "flow"))) return "flow";
  if (all.some((el) => el.tagName === "script" && hasClass(el, "scene"))) return "scene";
  return all.some((el) => el.tagName === "svg" || el.tagName === "canvas") ? "free" : null;
}

/** Everything a slide states in words, with what its drawing says it shows. */
export function claimsOf(html: string): string[] {
  const drawings = inside(parseFragment(html), "svg").map((svg) => textOf(inside(svg, "title")[0])).filter(Boolean);
  return [...textBlocks(html), ...drawings.map((t) => `(the drawing's own description) ${t}`)];
}
