// Signs of a formula that a PDF puts together from parts, which say nothing or something wrong by themselves:
//   tall brackets  drawn as two to five parts above each other: ⎛⎝ is "("
//   roots          the sign and its bar are drawn apart from what stands under the bar, sometimes both as mere lines. Without
//                  them √3/2 reads as 3/2, so whatever is under the bar gets the sign: √3, √(2πσ)
//   accents        a sign of its own, drawn before the letter it stands over: "¯x" is x̄, and "Schr¨odinger" is Schrödinger
//   strokes        TeX draws ≠ and ∉ as a stroke and the sign it goes through
// All change the pieces of text before their lines are worked out (lines.ts).

import type { Box, Root } from "./drawings";
import type { Piece } from "./lines";

const text = (p: Piece) => p.str.trim();
const end = (p: Piece) => p.x + p.width;
const middle = (p: Piece) => p.x + p.width / 2;
/** How wide a character is beside others, to tell where in a piece of text a bar begins or ends. */
const wide = (c: string) => (/[\s.,;:'′|!()[\]{}/ijltfrI]/.test(c) ? 0.6 : /[mwMW]/.test(c) ? 1.5 : 1);
const wideAll = (s: string) => [...s].reduce((n, c) => n + wide(c), 0);
/** About how wide its first (0) or its last (-1) character is. */
const widthOf = (p: Piece, at: 0 | -1) => (p.width * wide([...text(p)].at(at)!)) / wideAll(text(p));

/** Accents that stand beside a letter as signs of their own, and the ones that go onto it. */
const ACCENTS: Record<string, string> = { "`": "\u0300", "´": "\u0301", "ˆ": "\u0302", "^": "\u0302", "˜": "\u0303", "~": "\u0303", "¯": "\u0304", "ˉ": "\u0304", "˘": "\u0306", "˙": "\u0307", "¨": "\u0308", "˝": "\u030b", "ˇ": "\u030c" };
const ALONE = /^[`´ˆ^˜~¯ˉ˘˙¨˝ˇ\u0300-\u036f\u20d0-\u20f0]$/u;
const onto = (letter: string, accent: string) => (({ ı: "i", ȷ: "j" })[letter] ?? letter).concat(ACCENTS[accent] ?? accent).normalize("NFC");
/** An accent before its letter in one text. */
const AHEAD = /(?<=(^|.))([ˆ˜¯ˉ˘˙¨˝ˇ\u0300-\u036f\u20d0-\u20f0])\s?(\p{L})/gu;
const inText = (s: string) => s.replace(AHEAD, (as, before: string, accent: string, letter: string) =>
  // Most marks follow their letter. "2ˆn" is a power somebody typed, and "/˜ada" an address.
  (/[\u0300-\u036f\u20d0-\u20f0]/.test(accent) && /[\p{L}\p{M}]/u.test(before)) || (accent === "ˆ" && /[\p{L}\p{N})]/u.test(before)) || (accent === "˜" && before === "/") ? as : onto(letter, accent));

/** The last one is KaTeX's. */
const STROKE = /^[/\u0338\ue020]$/;
/** What an accent and what a stroke goes onto, at the beginning and at the end of a text. */
const LETTER = [/^\s*\p{L}/u, /\p{L}\s*$/u], STRUCK = [/^\s*[=∈∋<>≤≥≡∼≈≃≅⊂⊃⊆⊇∃∥→]/u, /[=∈∋<>≤≥≡∼≈≃≅⊂⊃⊆⊇∃∥→]\s*$/u];

/** Puts each accent onto the letter it stands over, and each stroke through its sign. */
export function withAccents(drawn: Piece[]): Piece[] {
  const out = drawn.map((p) => ({ ...p, str: inText(p.str) }));
  const full = out.filter(text);
  full.forEach((a, i) => {
    const stroke = STROKE.test(text(a));
    if (!stroke && !ALONE.test(text(a).slice(-1))) return;
    const alone = stroke || ALONE.test(text(a));
    const [first, final] = stroke ? STRUCK : LETTER;
    // Where the accent stands: its middle, or the end of the text it is the last sign of.
    const x = alone ? middle(a) : end(a) - 0.1 * a.size;
    const over = (p: Piece | undefined, from: number, to: number) => !!p && Math.abs(p.y - a.y) <= 0.6 * p.size && x > from - 0.1 * p.size && x < to + 0.1 * p.size;
    const [last, next] = [full[i - 1], full[i + 1]];
    const take = (c: string) => { const accent = stroke ? "\u0338" : text(a).slice(-1); a.str = a.str.trimEnd().slice(0, -1); return onto(c, accent); };
    if (next && first.test(next.str) && over(next, next.x, next.x + widthOf(next, 0))) next.str = next.str.trimStart().replace(/^./u, take);
    else if (alone && last && final.test(last.str) && over(last, end(last) - widthOf(last, -1), end(last))) last.str = last.str.trimEnd().replace(/.$/u, take);
  });
  return out.filter((p, i) => p.str || !drawn[i].str);
}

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

/** Some browsers set a root's sign higher than the text it stands before: puts it on that line. */
export function signsLevel(pieces: Piece[]): Piece[] {
  const full = pieces.filter(text);
  return pieces.map((p) => {
    if (!p.str.includes("√")) return p;
    const next = full[full.indexOf(p) + 1];
    const [S, dy] = [p.size, next ? p.y - next.y : 0];
    return next && Math.abs(next.size - S) <= 0.05 * S && dy > 0.1 * S && dy < 0.35 * S && Math.abs(next.x - end(p)) < 0.5 * S ? { ...p, y: next.y } : p;
  });
}

/** Parts a piece of text where `x` runs through it, between the two characters it is nearest to. */
function partedAt(p: Piece, x: number): Piece[] {
  const chars = [...p.str];
  const all = wideAll(p.str);
  let [best, off, before] = [0, Math.abs(x - p.x), 0];
  chars.forEach((c, i) => {
    before += wide(c);
    const away = Math.abs(p.x + (p.width * before) / all - x);
    if (away < off) [best, off] = [i + 1, away];
  });
  const [a, b] = [chars.slice(0, best).join(""), chars.slice(best).join("")];
  return a.trim() && b.trim() ? [{ ...p, str: a, width: x - p.x, eol: false }, { ...p, str: b, x, width: end(p) - x }] : [p];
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
    // The bar of a fraction the root is in begins where the sign begins, so it is the nearest one.
    const off = (b: Box) => Math.abs(b.x - about);
    const bar = seen < p.str.length && bars.filter((b) => off(b) < 0.7 * p.size && b.y > p.y + 0.4 * p.size && b.y < p.y + 1.4 * p.size).sort((b, c) => off(b) - off(c))[0];
    if (!bar) continue;
    out.push({ ...p, str, x, width: bar.x - x, eol: false });
    [str, x] = ["", bar.x];
  }
  return [...out, { ...p, str, x, width: end(p) - x }];
}

const under = (p: Piece, box: Box) => !!text(p) && middle(p) > box.x - 1 && middle(p) < box.end + 1 && p.y < box.top && p.y > box.y;

/** `bars` are the short level lines of the page, `roots` what a drawn root sign stands over. */
export function withRoots(drawn: Piece[], bars: Box[], roots: Root[]): Piece[] {
  if (!roots.length && !drawn.some((p) => p.str.includes("√"))) return drawn;
  /** The place under each root, and its sign where that is a piece of text. */
  const places: { box: Box; sign?: Piece; from?: number }[] = roots.map((box) => ({ box, from: box.from }));
  let pieces = drawn.flatMap((p) => atTheSign(p, bars));
  for (const sign of pieces) {
    if (!/√\s*$/.test(sign.str)) continue;
    // The sign hangs from its bar, which begins where the sign ends. A fraction's bar below ends what is under the root.
    const S = sign.size;
    const bar = bars.find((b) => Math.abs(b.x - end(sign)) < 0.2 * S && b.y > sign.y - 0.4 * S && b.y < sign.y + 1.4 * S);
    if (!bar) continue;
    const floor = bars.filter((b) => b.x < end(sign) - 0.3 * S && b.end > bar.end - 1 && b.y < bar.y - 0.4 * S).map((b) => b.y);
    const low = bar.y - (sign.tall ? 2.8 : 1.3) * S;
    // Its sign can be drawn larger to go around a fraction, and is still a letter of the text's size.
    const inner = bars.filter((b) => b.x > bar.x - 1 && b.end < bar.end + 1 && b.y < bar.y - 0.4 * S && b.y > low).map((b) => b.y - 1.3 * S);
    places.push({ sign, box: { ...bar, y: Math.max(Math.min(low, ...inner), ...floor), top: bar.y } });
  }
  // The bar can end within a piece of text: of "hF", only h is under the root.
  for (const { box } of places) pieces = pieces.flatMap((p) => (text(p) && p.x > box.x - 1 && p.x < box.end - 0.25 * p.size && end(p) > box.end + 0.25 * p.size && p.y < box.top && p.y > box.y && !places.some((r) => r.sign === p) ? partedAt(p, box.end) : [p]));

  const before = new Map<Piece, Piece[]>(), after = new Map<Piece, Piece[]>(), written = new Set<Piece>();
  for (const { box, sign, from } of places) {
    // What is drawn right after the sign, if that is under the bar: a line below can reach up as high.
    const next = sign ? pieces.slice(pieces.indexOf(sign) + 1).filter(text) : [];
    const stop = next.findIndex((p) => !under(p, box));
    const inside = stop && next.length ? next.slice(0, stop < 0 ? undefined : stop) : pieces.filter((p) => under(p, box));
    if (!inside.length) continue;
    const [first, last] = [inside[0], inside.at(-1)!];
    // The sign and its bracket stand at the height of the root's own text. A fraction in it stands above and below that.
    const own = inside.find((p) => !p.tall && text(p) !== "√" && p.size > 0.88 * Math.max(...inside.map((q) => q.size))) ?? first;
    const over = (p: Piece, b: Box) => middle(p) > b.x && middle(p) < b.end;
    const bar = bars.find((b) => over(own, b) && b.x > box.x - 1 && b.end < box.end + 1 && inside.some((p) => over(p, b) && p.y > b.y) && inside.some((p) => over(p, b) && p.y < b.y - 0.4 * p.size));
    const at = { ...own, y: bar ? bar.y - 0.25 * own.size : own.y, eol: false };
    const several = inside.reduce((n, p) => n + [...text(p)].length, 0) > 1;
    // Its place goes over to the bracket, unless there is other text before it in the same piece.
    const alone = sign && text(sign) === "√";
    const x = Math.min(first.x, alone ? sign.x : from ?? first.x);
    before.set(first, [...(before.get(first) ?? []), { ...at, str: several ? "√(" : "√", x, width: first.x - x }]);
    if (several) after.set(last, [{ ...at, str: ")", x: Math.max(...inside.map(end)), width: 0 }, ...(after.get(last) ?? [])]);
    if (sign) written.add(sign);
  }
  return pieces.flatMap((p) => {
    const rest = written.has(p) ? p.str.replace(/√\s*$/, "") : p.str;
    return [...(before.get(p) ?? []), ...(rest || !written.has(p) ? [{ ...p, str: rest }] : []), ...(after.get(p) ?? [])];
  });
}
