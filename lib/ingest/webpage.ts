// A web page, saved or behind a link → its running text with its headings, lists and tables, without the menu, the notices
// and what else stands around it. No page says where its text is in a way we could rely on, so it's looked for: the smallest
// part of the page that holds nearly all of its prose.
import { parse, type DefaultTreeAdapterTypes } from "parse5";
import type { DocBlock, ReadDocument } from "./document";
import { mathml } from "./mathml";
import { BadFile } from "./pptx";

type El = DefaultTreeAdapterTypes.Element;
type Any = DefaultTreeAdapterTypes.ChildNode;
const isEl = (n: Any): n is El => "tagName" in n;
const kids = (e: El): Any[] => (e.tagName === "template" ? [] : e.childNodes);
const attr = (e: El, name: string) => e.attrs.find((a) => a.name === name)?.value;
const classes = (e: El) => `${attr(e, "class") ?? ""} ${attr(e, "id") ?? ""}`.toLowerCase();

/** Never text, whoever wrote the page. */
const NOT_TEXT = new Set(["script", "style", "noscript", "template", "svg", "canvas", "iframe", "object", "embed", "audio", "video", "button", "input", "select", "textarea", "form", "dialog", "nav", "footer", "aside", "link", "meta", "head", "map"]);
const NOT_TEXT_ROLE = /^(navigation|banner|contentinfo|search|complementary|menu|menubar|toolbar|dialog|alertdialog|tablist|note)$/;
/** What the tools that make pages call the things around a text. Whole words, so "header-image" or "sharecropping" isn't one. */
const AROUND = /(^|[\s_-])(nav(bar|box|igation)?|menu|breadcrumbs?|cookies?|consent|sidebar|side-bar|share|sharing|social|comments?|related|recommended|newsletter|subscribe|signup|promo|advert(isement)?|ads?|toc|jump-link|skip-link|editsection|noprint|infobox|metadata|reflist|authority-control|catlinks|sr-only|visually-hidden|screen-reader-text|hatnote|pagination|print-only)([\s_-]|$)/;
const BLOCK = new Set(["address", "article", "blockquote", "body", "center", "dd", "details", "div", "dl", "dt", "fieldset", "figcaption", "figure", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "html", "li", "main", "ol", "p", "pre", "section", "summary", "table", "tbody", "td", "tfoot", "th", "thead", "tr", "ul"]);

/** What its own style says about how it's shown. The last word counts, as in a browser. */
const shownAs = (e: El) => [...(attr(e, "style") ?? "").matchAll(/(?:^|;)\s*display\s*:\s*([\w-]+)/gi)].at(-1)?.[1].toLowerCase();
const isMath = (e: El) => e.tagName === "math" || /(^|\s)(mwe-math-element|katex|mathjax)(\s|$)/.test(classes(e));
/** Boxes that hold the page's text, whatever they are called (textBoxes). */
const HOLDS_TEXT = new WeakSet<El>();
function around(e: El): boolean {
  if (HOLDS_TEXT.has(e)) return false;
  if (NOT_TEXT.has(e.tagName)) return true;
  if (e.tagName === "body" || e.tagName === "html" || e.tagName === "main" || isMath(e)) return false;
  const role = attr(e, "role");
  if (role && NOT_TEXT_ROLE.test(role)) return true;
  if (attr(e, "hidden") !== undefined || attr(e, "aria-hidden") === "true" || shownAs(e) === "none" || /visibility\s*:\s*hidden/i.test(attr(e, "style") ?? "")) return true;
  if (e.tagName === "header") return true;
  return AROUND.test(classes(e));
}

/** What other people wrote about a page, or what it wants before it shows itself. Never its text, however long. */
const NOT_ITS_OWN = /(^|[\s_-])(cookies?|consent|comments?|related|recommended|reflist)([\s_-]|$)/;
const A_GOOD_PART = 0.4;
/**
 * A name says little about a box that has the whole text in it: many sites wrap a page in "content-sidebar-wrap" or
 * "has-sidebar", a lesson can be "social-studies", and pages made with ASP.NET stand in one form. So a box with a good part
 * of the page's running text in it is never left out for its name.
 */
function textBoxes(body: El) {
  const boxes: [El, number][] = [];
  const prose = (e: El): number => {
    const named = AROUND.test(classes(e));
    // A page that can have comments often says so on its body.
    if (e !== body && (e.tagName !== "form" && NOT_TEXT.has(e.tagName) || (named && e.tagName !== "main" && NOT_ITS_OWN.test(classes(e))))) return 0;
    let own = 0, inside = 0;
    for (const c of kids(e)) if (isEl(c)) inside += c.tagName === "a" ? 0 : /^(b|i|em|strong|span|sup|sub|code|q|mark|small|u|abbr|cite|font)$/.test(c.tagName) ? lettersOf(c) : prose(c); else if ("value" in c) own += c.value.trim().length;
    const n = inside + (own >= 40 ? own : 0);
    if (named || e.tagName === "form") boxes.push([e, n]);
    return n;
  };
  const all = prose(body);
  for (const [e, n] of boxes) if (n >= A_GOOD_PART * all && n >= 200) HOLDS_TEXT.add(e);
}
const lettersOf = (e: El): number => kids(e).reduce((n, c) => n + (isEl(c) ? lettersOf(c) : "value" in c ? c.value.trim().length : 0), 0);

/* ---------- the words of one line ---------- */

const TEX = /^(application\/x-tex|math\/tex)/i;
/** The formula a page keeps beside its picture or its boxes, between dollar signs. */
function texOf(e: El): string {
  let tex = "";
  const look = (n: Any) => { if (tex || !isEl(n)) return; if (TEX.test(attr(n, "encoding") ?? attr(n, "type") ?? "")) tex = raw(n); else kids(n).forEach(look); };
  look(e);
  tex = tex.trim().replace(/^\{\\(?:displaystyle|textstyle)\s*([\s\S]*)\}$/, "$1").replace(/\s+/g, " ").trim();
  return tex ? ` $${tex}$ ` : "";
}
const raw = (e: El): string => kids(e).map((n) => (isEl(n) ? raw(n) : "value" in n ? n.value : "")).join("");

/** Pages for school often explain a word when it's pressed. Such a button is a word of its sentence and not something to press. */
function inSentence(e: El): boolean {
  if (attr(e, "hidden") !== undefined || attr(e, "aria-hidden") === "true") return false;
  for (let p = e.parentNode; p && "tagName" in p; p = p.parentNode) {
    if (p.childNodes.some((c) => c.nodeName === "#text" && "value" in c && /\p{L}{2}|\p{Script=Han}/u.test(c.value))) return true;
    if (BLOCK.has(p.tagName)) return false;
  }
  return false;
}

function inline(n: Any): string {
  if (!isEl(n)) return n.nodeName === "#text" && "value" in n ? n.value.replace(/\s+/g, " ") : "";
  if (n.tagName === "script" && TEX.test(attr(n, "type") ?? "")) return ` $${raw(n).trim()}$ `;
  if (isMath(n)) return texOf(n) || (n.tagName === "math" ? ` ${mathml(n).replace(/\s+/g, " ").trim()} ` : kids(n).map(inline).join(""));
  if (n.tagName === "br") return "\n";
  if (n.tagName === "img") { const alt = (attr(n, "alt") ?? "").trim(); return /\\[a-z]+/i.test(alt) && alt.length < 400 ? ` $${alt.replace(/^\{\\displaystyle\s*([\s\S]*)\}$/, "$1")}$ ` : ""; }
  if (around(n) && !(n.tagName === "button" && inSentence(n))) return "";
  const text = kids(n).map(inline).join("");
  if (n.tagName === "sup" || n.tagName === "sub") {
    const t = text.trim();
    // A mark that leads to a source or a note, such as [12].
    if (!t || /reference|footnote/.test(classes(n)) || /^\[?\s*(\d{1,3}|[a-z]|note \d+|citation needed)\s*\]$/i.test(t) || (n.tagName === "sup" && isLinks(n) && /^\d{1,3}$/.test(t))) return "";
    return `${n.tagName === "sup" ? "^" : "_"}${t.length === 1 ? t : `{${t}}`}`;
  }
  return shownAs(n) === "block" ? ` ${text} ` : text;
}
const tidy = (s: string) => s.replace(/[\u200b\u2060-\u2064\ufeff]/g, "").replace(/[ \t\u00a0]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n(?=[_^])/g, "").replace(/ ([,.;:!?)])(?=\s|$)/g, "$1").trim();

const lettersIn = (e: El, inLinks: boolean, linked = false): number => kids(e).reduce((n, c) => {
  if (isEl(c)) return around(c) ? n : n + lettersIn(c, inLinks, linked || c.tagName === "a");
  return n + ("value" in c && (!inLinks || linked) ? c.value.trim().length : 0);
}, 0);
const isLinks = (e: El) => { const all = lettersIn(e, false); return all > 0 && lettersIn(e, true) / all > 0.85; };

/* ---------- where the text is ---------- */

/** Characters of running text in it: paragraphs and list items with a sentence or so, without what is only links. */
function proseIn(e: El, memo: Map<El, number>): number {
  const known = memo.get(e);
  if (known !== undefined) return known;
  let n = 0;
  if (!around(e)) {
    if (/^(p|li|dd|blockquote|pre)$/.test(e.tagName)) {
      const size = lettersIn(e, false);
      n = size >= 40 ? Math.max(0, size - lettersIn(e, true)) : 0;
    } else {
      let own = 0;
      for (const c of kids(e)) if (isEl(c)) n += proseIn(c, memo); else if ("value" in c) own += c.value.trim().length;
      if (own >= 80) n += own;
    }
  }
  memo.set(e, n);
  return n;
}

/** This many boxes with a word or two in a row aren't text. */
const MANY = 8;
const NEARLY_ALL = 0.8;
function textRoot(body: El, memo: Map<El, number>): El {
  let at = body;
  for (;;) {
    const inside = proseIn(at, memo);
    const next = kids(at).filter(isEl).find((c) => proseIn(c, memo) >= NEARLY_ALL * inside && !/^(p|li|dd|blockquote|pre|ul|ol)$/.test(c.tagName));
    if (!next || !inside) return at;
    at = next;
  }
}

/* ---------- its blocks ---------- */

function blocksIn(root: El): DocBlock[] {
  const out: DocBlock[] = [];
  /** Words that stand in a box of their own and in no paragraph. Many short ones in a row are a drawing made of boxes, or buttons. */
  const loose = new Set<DocBlock>();
  const add = (text: string, boxed = false) => {
    const parts = text.split(/\n\s*\n/);
    if (parts.length > 1) return parts.forEach((p) => add(p, boxed));
    const t = tidy(text);
    if (!t || !/[\p{L}\p{N}]/u.test(t)) return;
    const b: DocBlock = { kind: "text", level: 0, text: t, page: null };
    out.push(b);
    if (boxed && t.length < 50 && !/[.!?:。！？：]$/.test(t)) loose.add(b);
  };
  const list = (e: El, depth: number): string[] => {
    let n = Number(attr(e, "start") ?? 1);
    return kids(e).filter(isEl).filter((c) => !around(c)).flatMap((li) => {
      if (li.tagName === "ul" || li.tagName === "ol") return list(li, depth + 1);
      const inner = kids(li).filter((c): c is El => isEl(c) && (c.tagName === "ul" || c.tagName === "ol"));
      const words = tidy(kids(li).filter((c) => !inner.includes(c as El)).map((c) => (isEl(c) && BLOCK.has(c.tagName) ? ` ${inline(c)} ` : inline(c))).join("")).replace(/\n/g, " ");
      const mark = e.tagName === "ol" ? `${n++}.` : "•";
      return [...(words ? [`${mark} ${words}`] : []), ...inner.filter((c) => !around(c)).flatMap((c) => list(c, depth + 1))];
    });
  };
  const rowsOf = (t: El): El[] => kids(t).filter(isEl).flatMap((c) => (c.tagName === "tr" ? [c] : /^(thead|tbody|tfoot)$/.test(c.tagName) ? rowsOf(c) : []));
  const walk = (e: El) => {
    let line = "";
    const flush = () => { add(line, e.tagName !== "p" && e.tagName !== "dd"); line = ""; };
    for (const c of kids(e)) {
      if (!isEl(c)) { line += inline(c); continue; }
      if (around(c) && !(c.tagName === "header" && proseIn(c, new Map()) > 200)) continue;
      const heading = /^h([1-6])$/.exec(c.tagName);
      if (heading) { flush(); const t = tidy(inline(c)).replace(/\n/g, " ").replace(/\s*(\[\s*edit\s*\]|¶|#)$/i, ""); if (t) out.push({ kind: "heading", level: Number(heading[1]), text: t, page: null }); }
      else if (c.tagName === "ul" || c.tagName === "ol") {
        flush();
        const items = list(c, 0);
        // A row of links is a way to other pages, unless it is written out.
        if (!(isLinks(c) && items.every((i) => i.length < 90))) add(items.join("\n"));
      } else if (c.tagName === "table") {
        flush();
        const rows = rowsOf(c).map((r) => kids(r).filter((x): x is El => isEl(x) && (x.tagName === "td" || x.tagName === "th") && !around(x)));
        const holds = (x: El): boolean => kids(x).some((k) => isEl(k) && (/^(h[1-6]|table|article|section)$/.test(k.tagName) || holds(k)));
        if (rows.length < 2 || !rows.some((r) => r.length > 1) || rows.flat().some(holds)) { for (const x of rows.flat()) walk(x); continue; }
        const caption = kids(c).filter(isEl).find((x) => x.tagName === "caption");
        if (caption) add(inline(caption));
        add(rows.map((r) => r.map((x) => tidy(x.childNodes.map((k) => (isEl(k) && BLOCK.has(k.tagName) ? ` ${inline(k)} ` : inline(k))).join("")).replace(/\n/g, " ")).join(" | ")).filter((r) => r.replace(/[ |]/g, "")).join("\n"));
      } else if (c.tagName === "pre") { flush(); add(raw(c).replace(/\n\s*\n/g, "\n").replace(/ /g, "\u2007")); if (out.length) out.at(-1)!.text = out.at(-1)!.text.replace(/\u2007/g, " "); }
      else if (c.tagName === "figcaption") { flush(); const t = tidy(inline(c)).replace(/\n/g, " "); if (t) add(`[picture: ${t}]`); }
      else if (/^(p|dt|dd|summary|address)$/.test(c.tagName) && !kids(c).some((k) => isEl(k) && BLOCK.has(k.tagName))) { flush(); add(inline(c)); }
      else if (BLOCK.has(c.tagName)) { flush(); walk(c); }
      else if (kids(c).some((k) => isEl(k) && BLOCK.has(k.tagName)) && !isMath(c)) { flush(); walk(c); }
      else line += inline(c);
    }
    flush();
  };
  walk(root);
  const alone = new Set<DocBlock>();
  for (let i = 0; i < out.length; i++) {
    let j = i;
    while (j < out.length && loose.has(out[j])) j++;
    if (j - i >= MANY) for (const b of out.slice(i, j)) alone.add(b);
    if (j > i) i = j;
  }
  return out.filter((b) => !alone.has(b));
}

const first = (e: El, test: (e: El) => boolean): El | null => {
  for (const c of kids(e)) if (isEl(c)) { if (test(c)) return c; const inner = first(c, test); if (inner) return inner; }
  return null;
};

/** Throws BadFile for one whose boxes stand in each other by the thousands, which no page that is read has. */
export function readWebPage(html: string): ReadDocument {
  try {
    return readPage(html);
  } catch (e) {
    throw e instanceof RangeError ? new BadFile("nested too deep") : e;
  }
}

function readPage(html: string): ReadDocument {
  const page = parse(html);
  const top = page.childNodes.find((n): n is El => isEl(n) && n.tagName === "html");
  const body = top && kids(top).find((n): n is El => isEl(n) && n.tagName === "body");
  const empty: ReadDocument = { title: null, pages: null, read: null, blocks: [], pictures: [], look: [], blank: [] };
  if (!top || !body) return empty;
  textBoxes(body);
  const memo = new Map<El, number>();
  const blocks = blocksIn(textRoot(body, memo));

  const meta = first(top, (e) => e.tagName === "meta" && attr(e, "property") === "og:title");
  const named = first(top, (e) => e.tagName === "title");
  const h1 = first(body, (e) => e.tagName === "h1" && !!tidy(inline(e)));
  // A page's own title often ends with the name of the site.
  const title = (h1 && tidy(inline(h1)).replace(/\n/g, " ")) || attr(meta ?? body, "content") || (named && tidy(raw(named)).replace(/\s+[|–—·-]\s+[^|–—·-]{2,40}$/, "")) || null;
  const own = blocks.findIndex((b) => b.level && b.text === title);
  if (own >= 0) blocks.splice(own, 1);
  // Headings with nothing under them, such as "See also" over a list of links that went.
  const kept = blocks.filter((b, i) => !b.level || (blocks[i + 1] && (!blocks[i + 1].level || blocks[i + 1].level > b.level)));
  const levels = [...new Set(kept.filter((b) => b.level).map((b) => b.level))].sort((a, b) => a - b);
  for (const b of kept) if (b.level) b.level = Math.min(3, levels.indexOf(b.level) + 1);
  return { ...empty, title: title?.slice(0, 200) || null, blocks: kept };
}
