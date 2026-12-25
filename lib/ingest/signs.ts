// Signs of a formula that a PDF puts together from parts, which say nothing or something wrong by themselves:
//   tall brackets  drawn as two to five parts above each other: ⎛⎝ is "("
//   roots          the sign and its bar are drawn apart from what stands under the bar, sometimes both as mere lines. Without
//                  them √3/2 reads as 3/2, so whatever is under the bar gets the sign: √3, √(2πσ)
// Both change the pieces of text before their lines are worked out (lines.ts).

import type { Box } from "./drawings";
import type { Piece } from "./lines";

const PARTS: [RegExp, string][] = [[/[⎛⎜⎝]/g, "("], [/[⎞⎟⎠]/g, ")"], [/[⎡⎢⎣]/g, "["], [/[⎤⎥⎦]/g, "]"], [/[⎧⎨⎩]/g, "{"], [/[⎫⎬⎭⎪]/g, "}"]];
const PART = /^[\u239b-\u23ad]+$/;

/** One bracket for all the parts that stand over each other. */
export function wholeBrackets(pieces: Piece[]): Piece[] {
  const out: Piece[] = [];
  let last = { sign: "", x: 0 };
  for (const p of pieces) {
    if (!PART.test(p.str.trim())) { if (p.str.trim()) last = { sign: "", x: 0 }; out.push(p); continue; }
    const sign = [...new Set(PARTS.reduce((s, [part, whole]) => s.replace(part, whole), p.str.trim()))].join("");
    if (last.sign === sign && Math.abs(last.x - p.x) < 0.2 * p.size) continue;
    last = { sign, x: p.x };
    out.push({ ...p, str: sign, tall: true });
  }
  return out;
}

/** A root sign and what it stands over are often one piece of text: parts it where the bar begins. */
function atTheSign(p: Piece, bars: Box[]): Piece[] {
  const parts = p.str.split(/(?<=√)(?=\s*\S)/);
  if (parts.length < 2) return [p];
  const out: Piece[] = [];
  let [str, x, seen] = ["", p.x, 0];
  for (const part of parts) {
    str += part;
    seen += part.length;
    const about = p.x + (p.width * seen) / p.str.length;
    const bar = seen < p.str.length && bars.find((b) => Math.abs(b.x - about) < 0.7 * p.size && b.y > p.y + 0.4 * p.size && b.y < p.y + 1.4 * p.size);
    if (!bar) continue;
    out.push({ ...p, str, x, width: bar.x - x, eol: false });
    [str, x] = ["", bar.x];
  }
  return [...out, { ...p, str, x, width: p.x + p.width - x }];
}

/** `bars` are the short level lines of the page, `roots` what a drawn root sign stands over. */
export function withRoots(drawn: Piece[], bars: Box[], roots: Box[]): Piece[] {
  if (!roots.length && !drawn.some((p) => p.str.includes("√"))) return drawn;
  const pieces = drawn.flatMap((p) => atTheSign(p, bars));
  const signs = pieces.filter((p) => /√\s*$/.test(p.str));
  if (!signs.length && !roots.length) return pieces;
  const all = pieces.map((p) => ({ ...p }));
  const closing = new Map<Piece, Piece>();
  const under = (box: Box) => {
    const inside = all.filter((p) => p.str.trim() && p.x + p.width / 2 > box.x - 1 && p.x + p.width / 2 < box.end + 1 && p.y < box.top && p.y > box.y);
    if (!inside.length) return false;
    const several = inside.reduce((n, p) => n + [...p.str.trim()].length, 0) > 1;
    const [first, last] = [inside[0], inside.at(-1)!];
    first.str = `√${several ? "(" : ""}${first.str.trimStart()}`;
    // The bracket closes at the height it was opened at, and not in a power that ends there.
    if (several && Math.abs(last.y - first.y) <= 0.12 * first.size) last.str = `${last.str.trimEnd()})`;
    else if (several) closing.set(last, { ...first, str: ")", x: last.x + last.width, width: 0, eol: last.eol });
    return true;
  };
  for (const r of roots) under(r);
  for (const [i, p] of pieces.entries()) {
    if (!signs.includes(p)) continue;
    // The sign hangs from its bar, which begins where the sign ends.
    const end = p.x + p.width;
    const bar = bars.find((b) => Math.abs(b.x - end) < 0.2 * p.size && b.y > p.y - 0.4 * p.size && b.y < p.y + 1.4 * p.size);
    if (bar && under({ ...bar, y: bar.y - (p.tall ? 2.8 : 1.3) * p.size, top: bar.y })) all[i].str = all[i].str.replace(/√\s*$/, "");
  }
  return all.filter((p, i) => p.str || !pieces[i].str).flatMap((p) => (closing.has(p) ? [p, closing.get(p)!] : [p]));
}
