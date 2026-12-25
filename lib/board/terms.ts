// Finding the words he marks in what is written on the board: a term of a formula, or a few words of a text. The server says
// with it when a mark would miss, and the page marks what it finds. Pure.
import katex from "katex";

/** A formula may come wrapped as maths in text would be: $…$, $$…$$, \[…\] or \(…\). */
export const bareTex = (text: string) =>
  text.trim().replace(/^\$\$([\s\S]*)\$\$$/, "$1").replace(/^\\\[([\s\S]*)\\\]$/, "$1").replace(/^\\\(([\s\S]*)\\\)$/, "$1")
    .replace(/^\$([\s\S]*)\$$/, "$1").trim();

/** Where `words` stands in `tex`, spaces aside: whole commands and whole groups only, so that a class can go round it. */
export function findTerm(tex: string, words: string): [number, number] | null {
  const want = bareTex(words).replace(/\s+/g, "");
  if (!want) return null;
  const at: number[] = [];
  let bare = "";
  [...tex].reduce((i, c) => { if (!/\s/.test(c)) { for (let k = 0; k < c.length; k++) at.push(i + k); bare += c; } return i + c.length; }, 0);
  for (let from = bare.indexOf(want); from >= 0; from = bare.indexOf(want, from + 1)) {
    const start = at[from], end = at[from + want.length - 1] + 1;
    // Not from inside a command ("s" of \sin), nor up to inside one.
    const before = /\\[a-zA-Z]*$/.exec(tex.slice(0, start))?.[0];
    if (before && /^[a-zA-Z]/.test(want)) continue;
    if (/\\[a-zA-Z]+$/.test(tex.slice(start, end)) && /^[a-zA-Z]/.test(tex.slice(end))) continue;
    if (/[_^]$/.test(tex.slice(0, start).trimEnd()) && want.length > 1 && !want.startsWith("{")) continue;
    let depth = 0, whole = true;
    for (const c of tex.slice(start, end)) { if (c === "{") depth++; if (c === "}" && --depth < 0) whole = false; }
    if (!whole || depth) continue;
    if (renders(withClass(tex, [start, end], "t"))) return [start, end];
  }
  return null;
}

const withClass = (tex: string, [start, end]: [number, number], name: string) => `${tex.slice(0, start)}\\htmlClass{${name}}{${tex.slice(start, end)}}${tex.slice(end)}`;
function renders(tex: string): boolean {
  try {
    katex.renderToString(tex, { displayMode: true, throwOnError: true, strict: "ignore", maxSize: 20, maxExpand: 500, trust: (c) => c.command === "\\htmlClass" });
    return true;
  } catch {
    return false;
  }
}

/** The formula with each of the terms that is in it given a class of its own: "bd-term-0", "bd-term-1". */
export function markTerms(tex: string, terms: readonly (string | null)[]): string {
  const spans = terms.flatMap((t, i) => { const at = t && findTerm(tex, t); return at ? [{ at, name: `bd-term-${i}` }] : []; }).sort((a, b) => a.at[0] - b.at[0] || b.at[1] - a.at[1]);
  // One may lie in another; one that only overlaps another is left out.
  const kept = spans.filter((s, i) => !spans.slice(0, i).some((o) => s.at[0] < o.at[1] && s.at[1] > o.at[1]));
  let out = "";
  for (let i = 0; i <= tex.length; i++) {
    out += "}".repeat(kept.filter((s) => s.at[1] === i).length) + kept.filter((s) => s.at[0] === i).map((s) => `\\htmlClass{${s.name}}{`).join("") + (tex[i] ?? "");
  }
  return out;
}

const plain = (text: string) => text.replace(/\*\*|\$/g, "").replace(/\s+/g, " ").trim().toLowerCase();
/** Whether some words are in a text as it reads, or in one of its pieces of maths. */
export const inText = (text: string, words: string) => plain(text).includes(plain(words)) || plain(text).replace(/ /g, "").includes(plain(words).replace(/ /g, ""));
