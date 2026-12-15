// Takes a slide out of whatever the model replied and checks it without running it.
// Layout and runtime errors are found later, in the browser's hidden render check.
import { createHash } from "node:crypto";
import vm from "node:vm";
import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import { TEMPLATES, type FrameIssue, type TemplateName } from "./types";

type Element = DefaultTreeAdapterTypes.Element;
type ChildNode = DefaultTreeAdapterTypes.ChildNode;
type ParentNode = DefaultTreeAdapterTypes.ParentNode;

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
 * In boxes and arrows, a box reads "Tank: holds 2000 litres" and an arrow "Tank → Filter: overflow".
 */
export function textBlocks(html: string, skip: (el: Element) => boolean = () => false): string[] {
  const out: string[] = [];
  const page = parseFragment(html);
  const names = new Map<string, string>();
  for (const el of walk(page)) {
    const name = (hasClass(el, "box") || hasClass(el, "group")) && [...walk(el)].find((c) => c.tagName === "b" || c.tagName === "h3");
    if (name) names.set(attr(el, "id") ?? "", rawText(name).trim());
  }
  let line = "";
  const flush = () => {
    const t = line.replace(/\s+/g, " ").trim();
    if (t) out.push(t);
    line = "";
  };
  const visit = (node: ParentNode, inSvg: boolean) => {
    for (const c of node.childNodes) {
      if ("value" in c) line += c.value;
      else if (isElement(c)) {
        if (SKIP_TEXT.has(c.tagName) || (inSvg && (c.tagName === "title" || c.tagName === "desc")) || skip(c)) continue;
        if (c.tagName === "br") { line += " "; continue; }
        const block = BLOCKS.has(c.tagName);
        if (block) flush();
        if (c.tagName === "small" && line.trim()) line += ": ";
        const [from, to] = ["data-from", "data-to"].map((a) => names.get(attr(c, a) ?? ""));
        if (from && to) line = `${from} → ${to}${rawText(c).trim() && ": "}`;
        visit(c, inSvg || c.tagName === "svg");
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
  const used = TEMPLATES.find((t) => classes.includes(t)) ?? null;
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
  if (!template) add(`The section has no template class. Use one of: ${TEMPLATES.join(", ")}.`);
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
    if (tag === "script") {
      if (attr(el, "type")?.trim().toLowerCase() === "module") add("The script is a module. Use a plain inline script.");
      else if (isClassic(el)) checkScript(rawText(el), "The script", add);
    }
  }
  if (template === "check_question") checkOptions(section, add);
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
