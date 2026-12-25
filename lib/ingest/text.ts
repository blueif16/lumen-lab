// Pasted text, a .txt or a .md → its paragraphs and headings. Markdown says which lines are headings. Plain text doesn't:
// there a heading is a short line that stands alone, isn't a sentence, and has text of its own below it.
import { withoutBetween } from "./between";
import type { DocBlock, ReadDocument } from "./document";

const FENCE = /^\s*(```|~~~)/;
const LIST_ITEM = /^\s*([-*+•‣▪–]|\(?\d{1,3}[.)]|\(?[a-z][.)])\s+/i;
const MARKDOWN = [/^#{1,6} \S/m, /^\s*\|.*\|\s*$/m, /^\s*(```|~~~)/m, /\*\*\S[^*\n]*\*\*/, /\[[^[\]\n]{1,300}\]\([^)\s]{1,2000}\)/, /^(=|-){3,}\s*$/m];

/** Line breaks made plain, control characters and runs of blank lines taken out. */
export function cleanText(text: string): string {
  return text.toWellFormed().replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b\ufeff]/g, "").replace(/\u00a0/g, " ")
    // Line by line: one pattern for the spaces at every line's end takes minutes on a text with a long run of them inside.
    .split("\n").map((l) => l.trimEnd()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Bytes to text: by their byte order mark, else UTF-8, else, when that isn't what they are, Windows' Western letters. */
export function decodeText(data: Uint8Array): string {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder("utf-16le").decode(data);
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder("utf-16be").decode(data);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(data); } catch { /* not UTF-8 */ }
  for (const name of ["gb18030", "shift_jis", "windows-1252"]) {
    try {
      const text = new TextDecoder(name, { fatal: true }).decode(data);
      // Bytes of one encoding often make letters in another, but not many of the kind people write.
      if (name === "windows-1252" || (text.match(name === "gb18030" ? /[\u4e00-\u9fff，。]/g : /[\u3040-\u30ff]/g)?.length ?? 0) > 0.2 * text.length) return text;
    } catch { /* the next one */ }
  }
  return new TextDecoder().decode(data);
}

/** Looking for the end of a mark takes the longer the longer a line is, so one of a book's length is gone through in pieces of about this size. */
const LONG_LINE = 5_000;
const unmarked = (s: string): string => s.split(/(\$\$?[^$\n]+\$\$?|`[^`\n]+`)/).map((part, i) => (i % 2 ? part.replace(/^`|`$/g, "") : part
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, alt: string) => (alt.trim() ? `[picture: ${alt.trim()}]` : ""))
    .replace(/\[([^\]]+)\]\([^)\s]*(?:\s+"[^"]*")?\)/g, "$1").replace(/\[\^[^\]]+\]/g, "")
    .replace(/(\*\*|__)(?=\S)([^\n]*?\S)\1/g, "$2").replace(/(?<![\w*])\*(?=[^\s*])([^*\n]*[^\s*])\*(?![\w*])/g, "$1").replace(/(?<!\w)_(?=[^\s_])([^_\n]*[^\s_])_(?!\w)/g, "$1")
    .replace(/<\/?[a-z][^<>\n]*>/gi, "").replace(/\\([\\`*_{}[\]()#+.!|-])/g, "$1"))).join("");
/** Markdown's marks inside a line, down to the words. A formula between dollar signs stays as it is. */
export function plainLine(s: string): string {
  let out = "", from = 0;
  while (s.length - from > LONG_LINE) {
    const space = s.lastIndexOf(" ", from + LONG_LINE);
    const to = space > from ? space : from + LONG_LINE;
    out += unmarked(s.slice(from, to));
    from = to;
  }
  return (out + unmarked(s.slice(from))).trim();
}

const cellsOf = (line: string) => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => plainLine(c));

/** Whether a line that stands alone names what comes below it: no sentence, no list item, and something to name. */
function names(line: string, next: string | undefined): boolean {
  const t = line.trim();
  if (!next || t.length > 80 || t.includes("\n") || !/\p{L}{2}|\p{Script=Han}/u.test(t) || /[.!?:;,。！？：；，]["”’)」]?$/.test(t) && !/^\d+(\.\d+)*\.?\s/.test(t)) return false;
  if (LIST_ITEM.test(t) && !/^\d{1,2}[.)]?\s+\p{Lu}/u.test(t)) return false;
  // Verses and addresses are short lines too: what a heading names is longer than the heading.
  return next.length > Math.max(60, 1.5 * t.length) && !/^\p{Ll}/u.test(t);
}

/** What was written as Markdown, with its headings at the levels it gives them: a page the model wrote out (lib/passages/look.ts). */
export const readPage = (source: string): DocBlock[] => blocksOf(cleanText(source), true);

export function readText(source: string): ReadDocument {
  let text = cleanText(source);
  let title: string | null = null;
  const front = /^---\n([\s\S]{0,4000}?)\n(---|\.\.\.)(\n|$)/.exec(text);
  if (front && /^\w[\w-]*:/m.test(front[1])) {
    title = /^title:\s*["']?(.+?)["']?\s*$/im.exec(front[1])?.[1] ?? null;
    text = text.slice(front[0].length);
  }
  const markdown = MARKDOWN.filter((m) => m.test(text)).length > 0;
  if (markdown) text = withoutBetween(text, "<!--", "-->");
  const blocks = blocksOf(text, markdown);
  // One heading above all others is the document's name.
  const top = Math.min(...blocks.filter((b) => b.level).map((b) => b.level));
  const first = blocks.findIndex((b) => b.level);
  if (first >= 0 && first <= 1 && blocks[first].level === top && blocks.filter((b) => b.level === top).length === 1) {
    title ??= blocks[first].text;
    blocks.splice(first, 1);
  }
  const least = Math.min(...blocks.filter((b) => b.level).map((b) => b.level));
  for (const b of blocks) if (b.level) b.level = Math.min(3, b.level - least + 1);
  return { title, pages: null, read: null, blocks, pictures: [], look: [], blank: [] };
}

function blocksOf(text: string, markdown: boolean): DocBlock[] {
  const blocks: DocBlock[] = [];
  const add = (t: string) => { if (t.trim()) blocks.push({ kind: "text", level: 0, text: t.trim(), page: null }); };
  const head = (level: number, t: string) => { if (t.trim()) blocks.push({ kind: "heading", level, text: t.trim(), page: null }); };

  // Paragraphs: what blank lines part, a fenced listing in one piece.
  const paras: string[] = [];
  let fence: string | null = null;
  let now: string[] = [];
  const end = () => { if (now.length) paras.push(now.join("\n")); now = []; };
  for (const line of text.split("\n")) {
    const f = markdown ? FENCE.exec(line)?.[1] ?? null : null;
    if (fence) { now.push(line); if (f === fence) { fence = null; end(); } continue; }
    if (f) { end(); fence = f; now.push(line); continue; }
    if (!line.trim()) end(); else now.push(line);
  }
  end();

  paras.forEach((para, i) => {
    if (markdown && FENCE.test(para)) return add(para.split("\n").slice(1).filter((l) => !FENCE.test(l)).join("\n"));
    let rest = para;
    if (markdown) {
      for (;;) {
        const atx = /^(#{1,6})\s+(.+?)\s*#*(?:\n|$)/.exec(rest);
        const line = atx ? null : /^([^\n]+)\n(=|-)\2{2,}(?:\n|$)/.exec(rest);
        if (!atx && !line) break;
        head(atx ? atx[1].length : line![2] === "=" ? 1 : 2, plainLine(atx ? atx[2] : line![1]));
        rest = rest.slice((atx ?? line)![0].length);
      }
      if (/^(\*|-|_)(\s*\1){2,}\s*$/.test(rest)) return;
      const rows = rest.split("\n");
      if (rows.length > 1 && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(rows[1]) && rows[0].includes("|")) {
        return add(rows.filter((_, k) => k !== 1).map((r) => cellsOf(r).join(" | ")).join("\n"));
      }
      rest = rest.replace(/^\s*>\s?/gm, "");
    } else if (names(rest, paras[i + 1])) {
      const numbered = /^(\d+(?:\.\d+)*)\.?\s/.exec(rest.trim());
      return head(numbered ? Math.min(3, numbered[1].split(".").length) : 1, rest);
    }
    // The items of a list keep their lines. Other lines were broken to fit a width, except where they were left short.
    const lines = rest.split("\n");
    const width = Math.max(...lines.map((l) => l.length));
    const out: string[] = [];
    lines.forEach((l, k) => {
      const t = markdown ? plainLine(l.replace(/^(\s*)[*+-]\s+(\[[ x]\]\s*)?/, "$1• ")) : l.trim();
      if (!t) return;
      const breaks = k === 0 || LIST_ITEM.test(l) || lines[k - 1].length < 0.6 * width || /\s\s$/.test(lines[k - 1]) || (l.includes("|") && !markdown);
      if (breaks) out.push(t); else out[out.length - 1] += ` ${t}`;
    });
    add(out.join("\n"));
  });
  return blocks;
}
