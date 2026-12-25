// What a widget says, as plain letters: a question that comes back on another day (lib/recall) is said aloud and answered with
// buttons, and neither can draw a formula. Simple maths reads well that way ("x² + 1/2"); what doesn't gives null.

const SIGNS: Record<string, string> = {
  times: "×", cdot: "·", div: "÷", pm: "±", mp: "∓", le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠", approx: "≈", sim: "~", equiv: "≡", propto: "∝",
  to: "→", rightarrow: "→", longrightarrow: "→", leftarrow: "←", Rightarrow: "⇒", implies: "⇒", iff: "⇔", rightleftharpoons: "⇌", infty: "∞", circ: "°",
  land: "∧", wedge: "∧", lor: "∨", vee: "∨", lnot: "¬", neg: "¬", in: "∈", notin: "∉", cup: "∪", cap: "∩", subset: "⊂", emptyset: "∅", angle: "∠", perp: "⊥",
  partial: "∂", nabla: "∇", sum: "Σ", int: "∫", ldots: "…", dots: "…", cdots: "…", prime: "′", quad: " ", qquad: " ", left: "", right: "", displaystyle: "",
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ",
  pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
};
const NAMES = /^(sin|cos|tan|cot|arcsin|arccos|arctan|sinh|cosh|tanh|ln|log|exp|lim|max|min|gcd|det)$/;
const RAISED: Record<string, string> = Object.fromEntries([..."0123456789+-=()n"].map((c, i) => [c, [..."⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿ"][i]]));
const LOWERED: Record<string, string> = Object.fromEntries([..."0123456789+-=()"].map((c, i) => [c, [..."₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎"][i]]));
const GROUP = "\\{([^{}]*)\\}";

/** One formula in letters, or null when it needs to be drawn. */
function formula(tex: string): string | null {
  const bracket = (s: string) => `(${s.trim()})`;
  /** Above a line: nothing added or taken away. Under one, or under a root: one number or one letter, with what is raised at it. */
  const product = (s: string) => (/^[\p{L}\p{N}\p{No}.,°′\uE000]+$/u.test(s.trim()) ? s.trim() : bracket(s));
  const single = (s: string) => (/^(?:[\d.,]+|\p{L}|\uE000)[\p{No}′°]*$/u.test(s.trim()) ? s.trim() : bracket(s));
  const small = (s: string, letters: Record<string, string>, sign: string) => ([...s].every((c) => c in letters) ? [...s].map((c) => letters[c]).join("") : `${sign}${[...s].length > 1 ? `(${s})` : s}`);
  let s = tex;
  // From the inside out, until nothing changes: a fraction may stand in a fraction.
  for (let was = ""; was !== s; ) {
    was = s;
    s = s
      .replace(/\\([%$#&_{}])/g, (_, c: string) => (c === "{" ? "\uE001" : c === "}" ? "\uE002" : c === "_" ? "\uE003" : c))
      .replace(new RegExp(`\\^(?:${GROUP}|([^\\s{\\\\]))`, "g"), (_, many: string | undefined, one: string | undefined) => { const up = (many ?? one)!.trim(); return /^[°′]+$/.test(up) ? up : small(up, RAISED, "^"); })
      .replace(new RegExp(`_(?:${GROUP}|([^\\s{\\\\]))`, "g"), (_, many: string | undefined, one: string | undefined) => small((many ?? one)!.trim(), LOWERED, "\uE003"))
      .replace(new RegExp(`\\\\(?:text|textrm|mathrm|mathbf|mathit|operatorname|ce|bf)\\s*${GROUP}`, "g"), "$1")
      .replace(new RegExp(`\\\\[dt]?frac\\s*${GROUP}\\s*${GROUP}`, "g"), (_, a: string, b: string) => `${product(a)}/${single(b)}`)
      .replace(new RegExp(`\\\\sqrt\\s*${GROUP}`, "g"), (_, a: string) => `√${single(a)}`)
      .replace(/\\([A-Za-z]+)/g, (whole, name: string) => (Object.hasOwn(SIGNS, name) ? SIGNS[name] : NAMES.test(name) ? `${name} ` : whole))
      .replace(/\\[ ,;:!]|~/g, " ");
  }
  s = s.replace(/[{}]/g, "").replace(/\uE001/g, "{").replace(/\uE002/g, "}");
  return s.includes("\\") ? null : s;
}

/** A gap to be filled, in what is asked. */
export const HOLE = "\uE000";

/** Words with **bold** and $maths$, as plain letters on one line. null: some of its maths can't be read that way. */
export function plainText(text: string): string | null {
  let bad = false;
  const plain = text.replace(/\$\$?([^$]+)\$\$?/g, (_, tex: string) => formula(tex) ?? ((bad = true), "")).replace(/\*\*|`/g, "");
  return bad ? null : plain.replaceAll(HOLE, "___").replaceAll("\uE003", "_").replace(/\s+/g, " ").trim();
}
