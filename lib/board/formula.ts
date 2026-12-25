// A formula in x, as he writes it for a curve ("x^2 / 4", "2 sin(x)", "e^(-x)"): read into a function, never run as code.
// Pure, for the check on the server and the drawing on the page.

const CONSTANTS: Record<string, number> = { pi: Math.PI, "π": Math.PI, e: Math.E };
const FUNCTIONS: Record<string, (n: number) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, arcsin: Math.asin, arccos: Math.acos,
  arctan: Math.atan, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, exp: Math.exp, ln: Math.log, log: Math.log10, sqrt: Math.sqrt,
  abs: Math.abs, sign: Math.sign, floor: Math.floor, ceil: Math.ceil, round: Math.round,
};
const POWERS: Record<string, string> = { "²": "^2", "³": "^3", "⁴": "^4" };

type Token = { is: "number"; value: number } | { is: "name"; name: string } | { is: "sign"; sign: string };

function tokens(text: string): Token[] | string {
  const src = text.replace(/[²³⁴]/g, (c) => POWERS[c]).replace(/\*\*/g, "^").replace(/[−–]/g, "-").replace(/[·×⋅]/g, "*").replace(/÷/g, "/").replace(/√/g, "sqrt")
    .replace(/^\s*(?:y|[a-zA-Z]\(x\))\s*=/, "").replace(/[$\\{}]/g, (c) => (c === "{" ? "(" : c === "}" ? ")" : ""));
  const out: Token[] = [];
  const re = /\s*(?:(\d+(?:\.\d+)?|\.\d+)|([a-zA-Zπ]+)|([-+*/^()|,]))/y;
  while (re.lastIndex < src.length) {
    const from = re.lastIndex;
    const m = re.exec(src);
    if (!m) return src.slice(from).trim() ? `can't read "${src.slice(from).trim().slice(0, 12)}"` : out;
    if (m[1]) out.push({ is: "number", value: Number(m[1]) });
    else if (m[3]) out.push({ is: "sign", sign: m[3] });
    else {
      // Letters run together: known names first, the longest that fits, then single letters, so "xsin" is x times sin.
      let rest = m[2];
      while (rest) {
        const known = [...Object.keys(FUNCTIONS), ...Object.keys(CONSTANTS), "x"].filter((n) => rest.startsWith(n)).sort((a, b) => b.length - a.length)[0];
        if (!known) return `doesn't know "${rest}": only x, numbers, pi, e and functions such as sin, sqrt, exp and ln`;
        out.push({ is: "name", name: known });
        rest = rest.slice(known.length);
      }
    }
  }
  return out;
}

type Fn = (x: number) => number;

/** The function a formula in x stands for, or what is wrong with it. */
export function readFormula(text: string): Fn | string {
  const read = tokens(text);
  if (typeof read === "string") return read;
  if (!read.length) return "is empty";
  let i = 0;
  const sign = (s: string) => { const t = read[i]; if (t?.is === "sign" && t.sign === s) { i++; return true; } return false; };
  class Unreadable extends Error {}

  // sum: product ± product. product: power, also side by side ("2x"). power: unary ^ power.
  const sum = (): Fn => {
    let left = product();
    for (;;) {
      const a = left;
      if (sign("+")) { const b = product(); left = (x) => a(x) + b(x); }
      else if (sign("-")) { const b = product(); left = (x) => a(x) - b(x); }
      else return left;
    }
  };
  const starts = () => { const t = read[i]; return !!t && (t.is !== "sign" || t.sign === "("); };
  const product = (): Fn => {
    let left = unary();
    for (;;) {
      const a = left;
      if (sign("*")) { const b = unary(); left = (x) => a(x) * b(x); }
      else if (sign("/")) { const b = unary(); left = (x) => a(x) / b(x); }
      else if (starts()) { const b = power(); left = (x) => a(x) * b(x); }
      else return left;
    }
  };
  const unary = (): Fn => {
    if (sign("-")) { const a = unary(); return (x) => -a(x); }
    if (sign("+")) return unary();
    return power();
  };
  const power = (): Fn => {
    const base = atom();
    if (!sign("^")) return base;
    const up = unary();
    return (x) => Math.pow(base(x), up(x));
  };
  const atom = (): Fn => {
    const t = read[i];
    if (!t) throw new Unreadable("ends too early");
    if (sign("(")) { const a = sum(); if (!sign(")")) throw new Unreadable("has a bracket that isn't closed"); return a; }
    if (sign("|")) { const a = sum(); if (!sign("|")) throw new Unreadable("has a | that isn't closed"); return (x) => Math.abs(a(x)); }
    if (t.is === "sign") throw new Unreadable(`has a "${t.sign}" where a value belongs`);
    i++;
    if (t.is === "number") return () => t.value;
    if (t.name === "x") return (x) => x;
    if (t.name in CONSTANTS) { const c = CONSTANTS[t.name]; return () => c; }
    const f = FUNCTIONS[t.name];
    // "sin x" and "sin 2x" take what stands next to them; "sin(x)^2" is the square of the sine.
    if (read[i]?.is === "sign") {
      const a = atom();
      return (x) => f(a(x));
    }
    let a = power();
    while (read[i] && read[i].is !== "sign" && !(read[i] as { name?: string }).name?.match(/../)) { const l = a, r = power(); a = (x) => l(x) * r(x); }
    const inner = a;
    return (x) => f(inner(x));
  };
  try {
    const f = sum();
    if (i < read.length) return `can't go on after "${text.trim().slice(0, 30)}"`;
    return f;
  } catch (e) {
    if (e instanceof Unreadable) return e.message;
    throw e;
  }
}
