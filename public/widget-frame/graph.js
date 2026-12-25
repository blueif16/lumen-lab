// The widget kind "graph" (lib/widgets/kinds/graph.ts, docs/design/graph.md): functions, points and data on axes. The model
// writes formulas as text and never says how to draw; all of that is here.
//
// Two parts. The first only computes: it reads a formula, evaluates it, writes it as maths, and finds where a curve breaks,
// crosses and turns, and how far a try is off. The server uses the very same part to check what the model wrote
// (lib/widgets/kinds/graph.ts imports this file for it), so a formula that passes there draws here. The second part is the
// widget in its frame, and only runs where there is a page.
(() => {
  "use strict";

  /* ================================ reading a formula ================================ */

  class FormulaError extends Error {}
  const bad = (message) => { throw new FormulaError(message); };

  /** Functions of one value, two for some. Angles are in radians unless the graph's x axis is in degrees (compile). */
  const FUNCTIONS = {
    sin: 1, cos: 1, tan: 1, asin: 1, acos: 1, atan: 1, sinh: 1, cosh: 1, tanh: 1, exp: 1, ln: 1, log: [1, 2], log2: 1,
    sqrt: 1, cbrt: 1, abs: 1, sign: 1, floor: 1, ceil: 1, round: 1, min: [2, 8], max: [2, 8], mod: 2, if: 3,
  };
  const ALIAS = { arcsin: "asin", arccos: "acos", arctan: "atan", tg: "tan", lg: "log", log10: "log", sgn: "sign", root: "sqrt" };
  const CONSTANTS = { pi: Math.PI, e: Math.E };
  const GREEK = { α: "alpha", β: "beta", γ: "gamma", δ: "delta", ε: "epsilon", θ: "theta", λ: "lambda", μ: "mu", ρ: "rho", σ: "sigma", τ: "tau", φ: "phi", ω: "omega", π: "pi" };
  const GREEK_NAMES = new Set(Object.values(GREEK));
  /** A letter nobody declared can still stand for a number: one letter, or one with an index (v0, k_1). x2 is a slip for x^2. */
  const LOOSE = /^(?:(?!x\d)[A-Za-z](?:_?\d)?)$/;
  const isFunction = (name) => Object.hasOwn(FUNCTIONS, name) || Object.hasOwn(ALIAS, name);
  /** Names a slider or a point can't have, because they mean something in a formula. */
  const TAKEN = new Set(["x", "y", ...Object.keys(CONSTANTS), ...Object.keys(FUNCTIONS), ...Object.keys(ALIAS)]);

  const SUPERSCRIPT = { "⁰": 0, "¹": 1, "²": 2, "³": 3, "⁴": 4, "⁵": 5, "⁶": 6, "⁷": 7, "⁸": 8, "⁹": 9, "⁻": "-", "ⁿ": "n" };
  /** What a person or a model may type for the same thing. */
  const plain = (text) => String(text).replace(/\$/g, "").replace(/[−–—]/g, "-").replace(/[×·⋅∙∗]/g, "*").replace(/÷/g, "/").replace(/\*\*/g, "^")
    .replace(/[≤⩽]/g, "<=").replace(/[≥⩾]/g, ">=").replace(/√/g, "sqrt").replace(/[’′]/g, "'").replace(/[“”"]/g, "").replace(/[\[{]/g, "(").replace(/[\]}]/g, ")")
    .replace(/[α-ω]/g, (c) => GREEK[c] ?? c).replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻ⁿ]+/g, (s) => `^(${[...s].map((c) => SUPERSCRIPT[c]).join("")})`);

  const TOKEN = /\s*(?:(\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|\.\d+)|([A-Za-z][A-Za-z0-9_]*(?:\.[xy](?![A-Za-z0-9_]))?)|(<=|>=|!=|==|[-+*/^(),|<>=!']))/y;

  function tokenize(source, known) {
    const text = plain(source);
    const out = [];
    let at = 0;
    while (text.slice(at).trim()) {
      TOKEN.lastIndex = at;
      const m = TOKEN.exec(text);
      if (!m) bad(`"${text.slice(at).trim()[0]}" can't be read in "${source}"`);
      at = TOKEN.lastIndex;
      if (m[1] !== undefined) out.push({ t: "num", v: Number(m[1]) });
      else if (m[2] !== undefined) out.push(...names(m[2], known, source));
      else out.push({ t: m[3] === "==" ? "=" : m[3] });
    }
    return out;
  }

  /** "ax" is a times x, "sinx" is sin x: a name nobody declared is taken apart where every piece but one is known. */
  function names(name, known, source) {
    const whole = (n) => known.has(n) || Object.hasOwn(CONSTANTS, n) || n === "x" || n === "y" || isFunction(n) || n === "and" || n === "or";
    if (whole(name) || LOOSE.test(name) || GREEK_NAMES.has(name)) return [{ t: "name", v: name }];
    const out = [];
    let loose = 0;
    for (let rest = name; rest; ) {
      let n = rest.length;
      while (n > 0 && !whole(rest.slice(0, n))) n--;
      if (!n) { n = 1; loose++; }
      const piece = rest.slice(0, n);
      out.push(/^\d+$/.test(piece) ? { t: "num", v: Number(piece) } : { t: "name", v: piece });
      rest = rest.slice(n);
    }
    if (!loose || (loose === 1 && name.length <= 3 && /[xy]$/.test(name))) return out;
    if (/^[a-z]\d$/.test(name)) bad(`"${name}" in "${source}": write ${name[0]}^${name[1]} for a power, or ${name[1]}*${name[0]}`);
    return bad(`"${name}" in "${source}" is no function, slider or curve here; a letter that stands for a number is one letter, or the id of a slider`);
  }

  /**
   * The tree of a formula. `letters`: the ids of sliders, "A.x" and "A.y" of points and other named numbers; `curves`: the
   * names of curves it may use, as f(x) or f'(x). Throws a FormulaError that says what to change. Trees are plain arrays:
   * ["num", 2], ["var", "x"], ["+", a, b], ["neg", a], ["call", "sin", [a]], ["curve", "f", 1, a], ["rel", "<", a, b].
   */
  function parse(source, { letters = [], curves = [] } = {}) {
    const fns = new Set(curves);
    const toks = tokenize(source, new Set([...letters, ...curves]));
    let i = 0;
    const peek = () => toks[i]?.t;
    const take = (t) => (peek() === t ? toks[i++] : null);
    const need = (t) => take(t) ?? bad(`"${source}": ${i >= toks.length ? `"${t}" is missing at the end` : `"${t}" was expected before "${toks[i].v ?? toks[i].t}"`}`);
    let bars = 0; // inside |…|, where the next | closes

    const isRel = (t) => t === "<" || t === ">" || t === "<=" || t === ">=" || t === "=" || t === "!=";
    function condition() {
      let left = relation();
      while (toks[i]?.t === "name" && (toks[i].v === "and" || toks[i].v === "or")) left = [toks[i++].v, left, relation()];
      return left;
    }
    function relation() {
      let left = sum();
      let out = null;
      while (isRel(peek())) {
        const op = toks[i++].t;
        const right = sum();
        const one = ["rel", op, left, right];
        out = out ? ["and", out, one] : one;
        left = right;
      }
      return out ?? left;
    }
    function sum() {
      let left = take("-") ? ["neg", product()] : (take("+"), product());
      for (;;) {
        if (take("+")) left = ["+", left, product()];
        else if (take("-")) left = ["-", left, product()];
        else return left;
      }
    }
    /** Something that can be multiplied without a sign comes next: 2x, 3(x+1), x sin(x). */
    const follows = () => peek() === "num" || (peek() === "name" && toks[i].v !== "and" && toks[i].v !== "or") || peek() === "(" || (peek() === "|" && !bars);
    function product() {
      let left = signed();
      for (;;) {
        if (take("*")) left = ["*", left, signed()];
        else if (take("/")) left = ["/", left, signed()];
        else if (follows()) left = ["*", left, power()];
        else return left;
      }
    }
    const signed = () => (take("-") ? ["neg", signed()] : take("+") ? signed() : power());
    function power() {
      let base = atom();
      while (take("!")) base = ["call", "factorial", [base]];
      if (take("^")) return ["^", base, signed()];
      return base;
    }
    /** What a function without brackets takes: sin 2x, ln x. */
    function bare() {
      let left = power();
      while (peek() === "num" || (peek() === "name" && !isFunction(toks[i].v) && !fns.has(toks[i].v))) left = ["*", left, power()];
      return left;
    }
    function atom() {
      const tok = toks[i];
      if (!tok) return bad(`"${source}" stops in the middle: something is missing at the end`);
      if (take("num")) return ["num", tok.v];
      if (take("(")) {
        const had = bars;
        bars = 0;
        const inner = condition();
        need(")");
        bars = had;
        return inner;
      }
      if (take("|")) {
        bars++;
        const inner = sum();
        need("|");
        bars--;
        return ["call", "abs", [inner]];
      }
      if (!take("name")) return bad(`"${source}": "${tok.t}" can't stand there`);
      const name = Object.hasOwn(ALIAS, tok.v) && !letters.includes(tok.v) ? ALIAS[tok.v] : tok.v;
      if (fns.has(name)) {
        let order = 0;
        while (take("'")) order++;
        if (order > 2) bad(`"${source}": at most the second derivative, ${name}''`);
        if (!take("(")) return ["curve", name, order, ["var", "x"]];
        const at = sum();
        need(")");
        return ["curve", name, order, at];
      }
      if (!isFunction(name) || letters.includes(name)) return Object.hasOwn(CONSTANTS, name) ? ["const", name] : ["var", name];
      // sin^2(x) is (sin x)^2.
      const raised = take("^") ? signedAtom() : null;
      let args;
      if (take("(")) {
        const had = bars;
        bars = 0;
        args = [condition()];
        while (take(",")) args.push(condition());
        need(")");
        bars = had;
      } else args = [bare()];
      const [least, most] = [FUNCTIONS[name]].flat().length > 1 ? FUNCTIONS[name] : [FUNCTIONS[name], FUNCTIONS[name]];
      if (args.length < least || args.length > most) bad(`"${source}": ${name} takes ${least === most ? least : `${least} to ${most}`} value${most === 1 ? "" : "s"}, not ${args.length}`);
      const call = ["call", name, args];
      return raised ? ["^", call, raised] : call;
    }
    const signedAtom = () => (take("-") ? ["neg", atom()] : atom());

    if (!toks.length) bad("the formula is empty");
    const tree = condition();
    if (i < toks.length) bad(`"${source}": "${toks[i].v ?? toks[i].t}" can't stand there`);
    return tree;
  }

  /** Every name of a number the tree uses: "x", "a", "A.x". Curves it calls come as "f()". */
  function uses(tree, out = new Set()) {
    if (tree[0] === "var") out.add(tree[1]);
    else if (tree[0] === "curve") { out.add(`${tree[1]}()`); uses(tree[3], out); }
    else for (const part of tree.slice(1)) if (Array.isArray(part)) (Array.isArray(part[0]) ? part : [part]).forEach((p) => uses(p, out));
    return out;
  }

  /**
   * The name a formula gives itself: "g(x) = x^2", "f'(x) = 2x", "d = v*x". `of` is the letter in the brackets, `letters` the
   * ones that stand for a number: with a slider r, "r = x" is where x is r and no curve called r.
   */
  function named(source, letters = []) {
    const m = /^\s*([A-Za-z][A-Za-z0-9_]{0,11})\s*(?:('*)\s*\(\s*([A-Za-z])\s*\))?\s*=(?!=)(.*)$/s.exec(plain(source));
    if (!m || m[1] === "x" || m[1] === "y" || letters.includes(m[1]) || TAKEN.has(m[1])) return null;
    const body = m[4];
    if (!m[3] && (new RegExp(`(?<![A-Za-z])${m[1]}(?![A-Za-z0-9_])`).test(body) || /(?<![A-Za-z])y(?![A-Za-z])/.test(body))) return null;
    return { name: m[1], primes: (m[2] ?? "").length, of: m[3] ?? null, body };
  }

  /**
   * What a curve is: `fn`, a value for each x ("x^2", "y = x^2", "f(x) = x^2"), or `relation`, all points where both sides are
   * the same ("x^2 + y^2 = 9", "x = 2"). An inequality is a region's, and says so.
   */
  function parseCurve(source, ctx) {
    const head = named(source, ctx?.letters);
    const text = head ? head.body : plain(source).replace(/^\s*y\s*=(?!=)/, "");
    const tree = parse(text, ctx);
    if (tree[0] === "rel" && tree[1] === "=") {
      const [, , left, right] = tree;
      if (right[0] === "var" && right[1] === "y" && !uses(left).has("y")) return { kind: "fn", tree: left };
      return { kind: "relation", tree: ["-", left, right] };
    }
    if (tree[0] === "rel" || tree[0] === "and" || tree[0] === "or") bad(`"${source}" is an inequality: put it into "regions"`);
    if (uses(tree).has("y")) {
      if (text !== plain(source)) return { kind: "relation", tree: ["-", ["var", "y"], tree] };
      bad(`"${source}" has a y in it but no "=": write both sides, such as "x^2 + y^2 = 9"`);
    }
    return { kind: "fn", tree };
  }

  /** An inequality as a tree, and its sides as something that is above 0 inside: "y > x^2" is y - x^2. */
  function parseRegion(source, ctx) {
    const tree = parse(source, ctx);
    const parts = [];
    (function walk(t) {
      if (t[0] === "and") { walk(t[1]); walk(t[2]); return; }
      if (t[0] !== "rel" || t[1] === "=" || t[1] === "!=") bad(`"${source}": a region is an inequality with <, <=, > or >=, such as "y > 2x + 1"`);
      const [, op, a, b] = t;
      parts.push({ strict: op.length === 1, tree: op[0] === ">" ? ["-", a, b] : ["-", b, a] });
    })(tree);
    return { tree, parts };
  }

  /* ================================ a formula's value ================================ */

  /** x! for any x, by Lanczos: exact enough to be whole for whole numbers. */
  function factorial(n) {
    if (Number.isInteger(n)) {
      if (n < 0) return NaN;
      if (n > 170) return Infinity;
      let out = 1;
      for (let k = 2; k <= n; k++) out *= k;
      return out;
    }
    if (n < -0.5) return Math.PI / (Math.sin(Math.PI * -n) * factorial(-n - 1));
    const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    let a = c[0];
    for (let k = 1; k < 9; k++) a += c[k] / (n + k);
    const t = n + 7.5;
    return Math.sqrt(2 * Math.PI) * t ** (n + 0.5) * Math.exp(-t) * a;
  }

  /** p/q in lowest terms when a tree is a plain fraction of whole numbers with an odd q: x^(1/3) is real for every x. */
  function oddRoot(tree) {
    if (tree[0] === "neg") { const r = oddRoot(tree[1]); return r && [-r[0], r[1]]; }
    if (tree[0] !== "/" || tree[1][0] !== "num" || tree[2][0] !== "num") return null;
    let [p, q] = [tree[1][1], tree[2][1]];
    if (!Number.isInteger(p) || !Number.isInteger(q) || !q) return null;
    const gcd = (a, b) => (b ? gcd(b, a % b) : a);
    const g = gcd(p, q);
    p /= g; q /= g;
    return q % 2 && q > 1 ? [p, q] : null;
  }

  /** The slope of f at x, or how the slope changes (order 2). NaN where it has none: a corner, an end, a gap. `h` is a small step. */
  function derivative(f, x, order, h) {
    const y0 = f(x);
    if (!Number.isFinite(y0)) return NaN;
    const [l2, l1, r1, r2] = [f(x - 2 * h), f(x - h), f(x + h), f(x + 2 * h)];
    if (order === 2) return (-l2 + 16 * l1 - 30 * y0 + 16 * r1 - r2) / (12 * h * h);
    const left = (3 * y0 - 4 * l1 + l2) / (2 * h);
    const right = (-3 * y0 + 4 * r1 - r2) / (2 * h);
    if (!Number.isFinite(left)) return right;
    if (!Number.isFinite(right)) return left;
    // A corner or a jump: the slopes from both sides stay apart.
    if (Math.abs(left - right) > 1e-2 * (1 + Math.abs(left) + Math.abs(right))) return NaN;
    return (l2 - 8 * l1 + 8 * r1 - r2) / (12 * h);
  }

  /**
   * The tree as a function of x and y. `at` holds the letters' values and is read at every call, so moving a slider needs no
   * new function. `curve(name)` gives another curve's function; `deg`: angles in degrees; `h`: the step for slopes.
   */
  function compile(tree, { at = {}, curve = () => () => NaN, deg = false, h = 1e-4 } = {}) {
    const into = deg ? Math.PI / 180 : 1;
    const go = (t) => {
      switch (t[0]) {
        case "num": { const v = t[1]; return () => v; }
        case "const": { const v = CONSTANTS[t[1]]; return () => v; }
        case "var": {
          if (t[1] === "x") return (x) => x;
          if (t[1] === "y") return (x, y) => y;
          const name = t[1];
          return () => at[name];
        }
        case "neg": { const a = go(t[1]); return (x, y) => -a(x, y); }
        case "+": { const [a, b] = [go(t[1]), go(t[2])]; return (x, y) => a(x, y) + b(x, y); }
        case "-": { const [a, b] = [go(t[1]), go(t[2])]; return (x, y) => a(x, y) - b(x, y); }
        case "*": { const [a, b] = [go(t[1]), go(t[2])]; return (x, y) => a(x, y) * b(x, y); }
        case "/": { const [a, b] = [go(t[1]), go(t[2])]; return (x, y) => a(x, y) / b(x, y); }
        case "^": {
          const a = go(t[1]);
          const root = oddRoot(t[2]);
          if (root) return (x, y) => { const v = a(x, y); return v < 0 ? (root[0] % 2 ? -1 : 1) * (-v) ** (root[0] / root[1]) : v ** (root[0] / root[1]); };
          const b = go(t[2]);
          return (x, y) => a(x, y) ** b(x, y);
        }
        case "curve": {
          const [, name, order, inner] = t;
          const a = go(inner);
          return (x, y) => { const f = curve(name); const v = a(x, y); return order ? derivative(f, v, order, h) : f(v); };
        }
        case "rel": {
          const [, op, l, r] = t;
          const [a, b] = [go(l), go(r)];
          if (op === "<") return (x, y) => a(x, y) < b(x, y);
          if (op === "<=") return (x, y) => a(x, y) <= b(x, y);
          if (op === ">") return (x, y) => a(x, y) > b(x, y);
          if (op === ">=") return (x, y) => a(x, y) >= b(x, y);
          if (op === "=") return (x, y) => a(x, y) === b(x, y);
          return (x, y) => a(x, y) !== b(x, y);
        }
        case "and": { const [a, b] = [go(t[1]), go(t[2])]; return (x, y) => a(x, y) && b(x, y); }
        case "or": { const [a, b] = [go(t[1]), go(t[2])]; return (x, y) => a(x, y) || b(x, y); }
        case "call": {
          const args = t[2].map(go);
          const [a, b, c] = args;
          switch (t[1]) {
            case "sin": return (x, y) => Math.sin(a(x, y) * into);
            case "cos": return (x, y) => Math.cos(a(x, y) * into);
            case "tan": return (x, y) => Math.tan(a(x, y) * into);
            case "asin": return (x, y) => Math.asin(a(x, y)) / into;
            case "acos": return (x, y) => Math.acos(a(x, y)) / into;
            case "atan": return (x, y) => Math.atan(a(x, y)) / into;
            case "ln": return (x, y) => Math.log(a(x, y));
            case "log": return b ? (x, y) => Math.log(a(x, y)) / Math.log(b(x, y)) : (x, y) => Math.log10(a(x, y));
            case "min": case "max": { const f = Math[t[1]]; return (x, y) => f(...args.map((g) => g(x, y))); }
            case "mod": return (x, y) => { const [v, m] = [a(x, y), b(x, y)]; return v - m * Math.floor(v / m); };
            case "if": return (x, y) => (a(x, y) ? b(x, y) : c(x, y));
            case "factorial": return (x, y) => factorial(a(x, y));
            default: { const f = Math[t[1]]; return (x, y) => f(a(x, y)); }
          }
        }
      }
      throw new Error(`no such part: ${t[0]}`);
    };
    return go(tree);
  }

  /** A formula without x and y, now. */
  const constant = (source, ctx, env) => (typeof source === "number" ? source : Number(compile(parse(source, ctx), env)(NaN, NaN)));

  /* ================================ a formula as maths ================================ */

  const OPS = { "<": "<", ">": ">", "<=": "\\le", ">=": "\\ge", "=": "=", "!=": "\\ne" };
  const nameTex = (name) => {
    const [head, axis] = name.split(".");
    if (axis) return `${axis}_{${nameTex(head)}}`;
    if (GREEK_NAMES.has(name)) return `\\${name === "epsilon" ? "varepsilon" : name}`;
    const m = /^([A-Za-z])_?(\d+)$/.exec(name);
    if (m) return `${m[1]}_{${m[2]}}`;
    return name.length === 1 ? name : `\\mathrm{${name.replace(/_/g, "\\_")}}`;
  };
  /**
   * LaTeX for KaTeX. `now(name)` gives a letter's value as text, to write the formula with its numbers, or null to keep the
   * letter; `paint(tex)` marks what came from a letter, so the numbers they set stand out.
   */
  function toTex(tree, { now = () => null, paint = (t) => t } = {}) {
    let turned = null; // the letter whose minus sign has gone into the + or − before it: "x + (−3)" is written "x − 3"
    const isNegative = (t) => t !== turned && (t[0] === "neg" || (t[0] === "num" && t[1] < 0) || (t[0] === "var" && /^[-−]/.test(now(t[1]) ?? "")));
    const added = (op, right) => {
      let head = right;
      while (head[0] === "*") head = head[1];
      const had = turned;
      if (head[0] === "var" && isNegative(head)) { turned = head; op = op === "+" ? "-" : "+"; }
      const s = op + go(right, 1.5, false);
      turned = had;
      return s;
    };
    const startsWithDigit = (t) => {
      if (t[0] === "num") return true;
      if (t[0] === "var") return now(t[1]) !== null;
      if (t[0] === "*" || t[0] === "^") return startsWithDigit(t[1]);
      return false;
    };
    const wrap = (s) => (/\\(frac|sqrt|begin)/.test(s) ? `\\left(${s}\\right)` : `(${s})`);
    const PREC = { rel: 0, and: 0, or: 0, "+": 1, "-": 1, neg: 1, "*": 2, "/": 2, "^": 3 };
    const go = (t, least = 0, first = true) => {
      let s;
      switch (t[0]) {
        case "num": s = String(t[1]); break;
        case "const": s = t[1] === "pi" ? "\\pi" : "e"; break;
        case "var": {
          const v = now(t[1]) ?? null;
          s = v === null ? nameTex(t[1]) : paint(v.replace("−", "-").slice(t === turned ? 1 : 0));
          break;
        }
        case "neg": s = `-${go(t[1], 2, false)}`; break;
        case "+":
        case "-": s = go(t[1], 1, first) + added(t[0], t[2]); break;
        case "*": s = `${go(t[1], 2, first)}${startsWithDigit(t[2]) ? "\\cdot " : /^\\(sin|cos|tan|ln|log)/.test(go(t[2], 2.5, false)) ? "\\," : " "}${go(t[2], 2.5, false)}`; break;
        case "/": s = `\\frac{${go(t[1])}}{${go(t[2])}}`; break;
        case "^": {
          const [, base, power] = t;
          if (base[0] === "call" && /^(sin|cos|tan)$/.test(base[1]) && power[0] === "num") s = `\\${base[1]}^{${power[1]}}${wrap(go(base[2][0]))}`;
          else s = `${go(base, 4, false)}^{${go(power)}}`;
          break;
        }
        case "curve": s = `${nameTex(t[1])}${"'".repeat(t[2])}(${go(t[3])})`; break;
        case "rel": s = `${go(t[2])}${OPS[t[1]]} ${go(t[3])}`; break;
        case "and": {
          // 0 < x < 3 was read as two, and is written as one again.
          const [, a, b] = t;
          const last = a[0] === "and" ? a[2] : a;
          s = last[0] === "rel" && b[0] === "rel" && last[3] === b[2] ? `${go(a)}${OPS[b[1]]} ${go(b[3])}` : `${go(a)},\\;${go(b)}`;
          break;
        }
        case "or": s = `${go(t[1])}\\,\\lor\\,${go(t[2])}`; break;
        case "call": {
          const args = t[2].map((a) => go(a));
          const inside = wrap(args[0]);
          const NAMED = { sin: 1, cos: 1, tan: 1, sinh: 1, cosh: 1, tanh: 1, ln: 1, min: 1, max: 1 };
          if (t[1] === "sqrt") s = `\\sqrt{${args[0]}}`;
          else if (t[1] === "cbrt") s = `\\sqrt[3]{${args[0]}}`;
          else if (t[1] === "abs") s = `\\left|${args[0]}\\right|`;
          else if (t[1] === "floor") s = `\\left\\lfloor ${args[0]}\\right\\rfloor`;
          else if (t[1] === "ceil") s = `\\left\\lceil ${args[0]}\\right\\rceil`;
          else if (t[1] === "exp") s = `e^{${args[0]}}`;
          else if (t[1] === "factorial") s = `${go(t[2][0], 4, false)}!`;
          else if (t[1] === "log" && args[1]) s = `\\log_{${args[1]}}${inside}`;
          else if (t[1] === "log" || t[1] === "log2") s = `\\log_{${t[1] === "log" ? 10 : 2}}${inside}`;
          else if (/^a(sin|cos|tan)$/.test(t[1])) s = `\\arc${t[1].slice(1)}${inside}`;
          else if (t[1] === "if") {
            // Every row says where it holds, as in a book: "x < 0", then "0 ≤ x < 2", and the last "x ≥ 2".
            const rows = [];
            let rest = t;
            let had = null; // the row before, when it is a plain "x < 2" or "x > 2"
            const plainRel = (c) => (c[0] === "rel" && /^[<>]=?$/.test(c[1]) && c[2][0] === "var" && c[2][1] === "x" ? c : null);
            const FLIP = { "<": "\\le", "<=": "<", ">": "\\ge", ">=": ">" };
            const NOT = { "<": "\\ge", "<=": ">", ">": "\\le", ">=": "<" };
            while (rest[0] === "call" && rest[1] === "if") {
              const c = plainRel(rest[2][0]);
              rows.push(`${go(rest[2][1])}&${c && had && c[1][0] === had[1][0] ? `${go(had[3])} ${FLIP[had[1]]} ${go(c)}` : go(rest[2][0])}`);
              had = rows.length === 1 || had ? c && (!had || c[1][0] === had[1][0]) ? c : null : null;
              rest = rest[2][2];
            }
            rows.push(`${go(rest)}${had ? `&x ${NOT[had[1]]} ${go(had[3])}` : ""}`);
            s = `\\begin{cases}${rows.join("\\\\")}\\end{cases}`;
          } else s = `${NAMED[t[1]] ? `\\${t[1]}` : `\\operatorname{${t[1]}}`}${wrap(args.join(",\\,"))}`;
          break;
        }
        default: s = "";
      }
      const prec = PREC[t[0]] ?? 5;
      return prec < least || (!first && isNegative(t)) ? wrap(s) : s;
    };
    return go(tree);
  }

  /* ================================ a curve ================================ */

  const finite = Number.isFinite;
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  /**
   * The number a person would write for it, when it is that number up to the accuracy it was found with (`near`): 1.9999999
   * is 2. Round numbers are looked for a thousand times further apart than that, so one that only happens to be close isn't.
   */
  const tidy = (v, near) => {
    const power = 10 ** (Math.ceil(Math.log10(near)) + 3);
    const round = Number((Math.round(v / power) * power).toPrecision(12));
    return Math.abs(round - v) < near ? round + 0 : v;
  };

  /**
   * A function between x0 and x1, looked at in `n` places: its runs without a break, each a list of [x, y], and its breaks.
   * Between two places it leaps, the leap is closed in on: if it stays, the curve breaks there, and each side is drawn right
   * up to it; if it shrinks, the curve is only steep. `tall` is the height of the view.
   */
  function sample(f, x0, x1, n, tall) {
    const runs = [];
    const breaks = [];
    let run = [];
    const end = () => { if (run.length) runs.push(run); run = []; };
    const far = tall * 40;
    const put = (x, y) => run.push([x, clamp(y, -1e12 * tall, 1e12 * tall)]);
    let xa = x0;
    let ya = f(xa);
    if (finite(ya)) put(xa, ya);
    for (let i = 1; i <= n; i++) {
      const xb = x0 + ((x1 - x0) * i) / n;
      const yb = f(xb);
      const [okA, okB] = [finite(ya), finite(yb)];
      if (okA && okB) {
        if (Math.abs(yb - ya) > tall * 0.03) {
          let [a, b, u, v, gap] = [xa, xb, ya, yb, false];
          for (let k = 0; k < 46 && Math.abs(v - u) > tall * 0.004; k++) {
            const m = (a + b) / 2;
            if (m <= Math.min(a, b) || m >= Math.max(a, b)) break;
            const w = f(m);
            if (!finite(w)) { gap = true; break; }
            if (Math.abs(w - u) > Math.abs(v - w)) { b = m; v = w; } else { a = m; u = w; }
          }
          if (gap || Math.abs(v - u) > tall * 0.004) {
            put(a, u);
            end();
            breaks.push({ x: (a + b) / 2, left: u, right: v, pole: gap || Math.max(Math.abs(u), Math.abs(v)) > far });
            put(b, v);
          }
        }
        put(xb, yb);
      } else if (okA !== okB) {
        // One side has a value and the other hasn't: the last place that has one is where the curve ends.
        let [a, b, w] = okA ? [xa, xb, ya] : [xb, xa, yb];
        for (let k = 0; k < 46; k++) {
          const m = (a + b) / 2;
          const y = f(m);
          if (finite(y)) { a = m; w = y; } else b = m;
        }
        if (okA) { put(a, w); end(); } else { end(); put(a, w); put(xb, yb); }
        breaks.push({ x: b, left: okA ? w : NaN, right: okA ? NaN : w, pole: Math.abs(w) > far, end: true });
      }
      xa = xb;
      ya = yb;
    }
    end();
    return { runs, breaks };
  }

  /** What a formula can break at: where it divides by 0, where a tan stands upright, where a logarithm starts. */
  function suspects(tree, out = []) {
    if (tree[0] === "/") out.push(tree[2]);
    if (tree[0] === "^" && (tree[2][0] === "neg" || (tree[2][0] === "num" && tree[2][1] < 0))) out.push(tree[1]);
    if (tree[0] === "call" && tree[1] === "tan") out.push(["call", "cos", tree[2]]);
    if (tree[0] === "call" && (tree[1] === "ln" || tree[1] === "log" || tree[1] === "log2")) out.push(tree[2][0]);
    for (const part of tree.slice(1)) if (Array.isArray(part)) (Array.isArray(part[0]) ? part : [part]).forEach((p) => suspects(p, out));
    return out;
  }

  /** Where g is 0 between x0 and x1: it changes sign, or it only touches. */
  function zeros(g, x0, x1, n = 600) {
    const out = [];
    const near = (x1 - x0) * 1e-10;
    const add = (x, sure = near) => { if (!out.some((o) => Math.abs(o - x) < near * 1e4)) out.push(tidy(x, sure)); };
    const xs = Array.from({ length: n + 1 }, (_, i) => x0 + ((x1 - x0) * i) / n);
    const ys = xs.map((x) => g(x));
    const size = ys.reduce((m, y) => (finite(y) ? Math.max(m, Math.min(Math.abs(y), 1e6)) : m), 0) || 1;
    for (let i = 0; i <= n; i++) {
      const y = ys[i];
      if (!finite(y)) continue;
      if (y === 0) {
        // A stretch where it is 0 everywhere has no place to point at.
        if (ys[i - 1] !== 0 && ys[i + 1] !== 0) add(xs[i]);
        continue;
      }
      const next = ys[i + 1];
      if (finite(next) && next !== 0 && y < 0 !== next < 0) {
        let [a, b, u] = [xs[i], xs[i + 1], y];
        for (let k = 0; k < 60; k++) {
          const m = (a + b) / 2;
          const w = g(m);
          if (!finite(w)) break;
          if (w === 0) { a = b = m; break; }
          if (w < 0 === u < 0) { a = m; u = w; } else b = m;
        }
        const at = (a + b) / 2;
        if (Math.abs(g(at)) < size * 1e-5) add(at);
      }
      const before = ys[i - 1];
      if (finite(before) && finite(next) && y < 0 === before < 0 && y < 0 === next < 0 && Math.abs(y) <= Math.abs(before) && Math.abs(y) < Math.abs(next)) {
        const at = turnAt((x) => -Math.abs(g(x)), xs[i - 1], xs[i + 1]);
        if (Math.abs(g(at)) < size * 1e-10) add(at, (x1 - x0) * 1e-6);
      }
    }
    return out.sort((a, b) => a - b);
  }

  /** The place of the greatest value between a and b, which has one inside. */
  function turnAt(f, a, b) {
    const k = (Math.sqrt(5) - 1) / 2;
    let [c, d] = [b - k * (b - a), a + k * (b - a)];
    let [fc, fd] = [f(c), f(d)];
    for (let i = 0; i < 70 && b - a > 1e-15 * (1 + Math.abs(a)); i++) {
      if (fc >= fd) { b = d; d = c; fd = fc; c = b - k * (b - a); fc = f(c); } else { a = c; c = d; fc = fd; d = a + k * (b - a); fd = f(d); }
    }
    return (a + b) / 2;
  }

  /** Where a curve turns: its local highest and lowest points inside the runs, never at a break or an end. */
  function turns(f, runs, wide, tall) {
    const out = [];
    for (const run of runs) {
      for (let i = 1; i < run.length - 1; i++) {
        const [[xa, ya], [xm, ym]] = [run[i - 1], run[i]];
        // Closer together than this counts as the same height: a slope that was worked out is a little rough.
        const same = tall * 1e-9;
        if (Math.abs(ym - ya) <= same || Math.abs(ym) > tall * 1e4) continue;
        const up = ym > ya;
        // A flat top may lie over several places: go on to where it leaves it.
        let j = i + 1;
        while (j < run.length - 1 && Math.abs(run[j][1] - ym) <= same) j++;
        const [xb, after] = run[j];
        if (up ? after >= ym - same : after <= ym + same) continue;
        const at = j > i + 3 ? (xm + run[j - 1][0]) / 2 : tidy(turnAt(up ? f : (x) => -f(x), xa, xb), wide * 1e-6);
        const y = f(at);
        if (!finite(y) || Math.abs(y - ym) > tall * 0.2) continue;
        out.push({ kind: up ? "max" : "min", x: at, y: tidy(y, tall * 1e-9) });
        i = j - 1;
      }
    }
    return out;
  }

  /** The asymptotes and holes of a formula between x0 and x1: what happens on both sides of where it could break. */
  function gaps(tree, f, env, x0, x1, tall) {
    const wide = x1 - x0;
    const out = { asymptotes: [], holes: [] };
    for (const part of suspects(tree)) {
      let at;
      try { at = zeros(compile(part, env), x0, x1); } catch { continue; }
      if (at.length > 24) continue;
      for (const x of at) {
        const [l, r] = [f(x - wide * 1e-7), f(x + wide * 1e-7)];
        const [l2, r2] = [f(x - wide * 1e-5), f(x + wide * 1e-5)];
        // It goes off without end when it keeps growing the closer one comes, a logarithm as slowly as it does.
        const off = (near, further) => finite(near) && Math.abs(near) > Math.abs(further) + tall * 0.05 && (Math.abs(near) > tall * 40 || Math.abs(Math.abs(near) - Math.abs(further)) > tall * 0.05);
        if (off(l, l2) || off(r, r2)) { if (!out.asymptotes.includes(x)) out.asymptotes.push(x); }
        else if (finite(l) && finite(r) && Math.abs(l - r) < tall * 1e-3 && !finite(f(x))) out.holes.push({ x, y: tidy((l + r) / 2, tall * 1e-5) });
      }
    }
    return out;
  }

  /**
   * Where F is above 0 in the view, as shapes to fill, and its edge, as lines. The view is cut into cells, and where the sign
   * changes along a cell's side the place is closed in on; where F leaps there instead (a pole), there is no edge to draw.
   */
  function contour(F, { x0, x1, y0, y1 }, cols, rows) {
    const [dx, dy] = [(x1 - x0) / cols, (y1 - y0) / rows];
    const X = (i) => x0 + i * dx;
    const Y = (j) => y0 + j * dy;
    const v = new Float64Array((cols + 1) * (rows + 1));
    const id = (i, j) => j * (cols + 1) + i;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) v[id(i, j)] = F(X(i), Y(j));
    const cut = new Map();
    /** Where the edge crosses the side between two corners: its key joins the lines of neighbouring cells. */
    function cross(i, j, k, l) {
      const key = i === k ? `v${i},${Math.min(j, l)}` : `h${Math.min(i, k)},${j}`;
      let p = cut.get(key);
      if (p) return p;
      let [xa, ya, xb, yb] = [X(i), Y(j), X(k), Y(l)];
      let u = v[id(i, j)];
      const most = Math.max(Math.abs(u), Math.abs(v[id(k, l)]));
      let w = u;
      for (let n = 0; n < 24; n++) {
        const [xm, ym] = [(xa + xb) / 2, (ya + yb) / 2];
        w = F(xm, ym);
        if (w > 0 === u > 0) { xa = xm; ya = ym; u = w; } else { xb = xm; yb = ym; }
      }
      p = { key, x: (xa + xb) / 2, y: (ya + yb) / 2, real: finite(w) ? Math.abs(w) <= most * 0.51 + 1e-12 : false };
      cut.set(key, p);
      return p;
    }
    const fill = [];
    const links = new Map();
    const link = (p, q) => { for (const [a, b] of [[p, q], [q, p]]) links.set(a, [...(links.get(a) ?? []), b]); };
    for (let j = 0; j < rows; j++) {
      let from = -1;
      for (let i = 0; i <= cols; i++) {
        const corners = i < cols ? [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]] : [];
        const inside = corners.map(([a, b]) => v[id(a, b)] > 0);
        const whole = i < cols && inside.every(Boolean);
        if (whole && from < 0) from = i;
        if (!whole && from >= 0) {
          fill.push([[X(from), Y(j)], [X(i), Y(j)], [X(i), Y(j + 1)], [X(from), Y(j + 1)]]);
          from = -1;
        }
        if (whole || i === cols || !inside.some(Boolean)) continue;
        const shape = [];
        const edge = [];
        for (let c = 0; c < 4; c++) {
          const [a, b] = [corners[c], corners[(c + 1) % 4]];
          if (inside[c]) shape.push([X(a[0]), Y(a[1])]);
          if (inside[c] !== inside[(c + 1) % 4]) {
            const p = cross(a[0], a[1], b[0], b[1]);
            shape.push([p.x, p.y]);
            edge.push(p);
          }
        }
        if (shape.length > 2) fill.push(shape);
        for (let e = 0; e + 1 < edge.length; e += 2) if (edge[e].real && edge[e + 1].real) link(edge[e], edge[e + 1]);
      }
    }
    // The pieces of the edge, joined end to end, so a dashed line keeps its dashes.
    const lines = [];
    const used = new Set();
    const follow = (start) => {
      const line = [[start.x, start.y]];
      used.add(start);
      for (let at = start; ; ) {
        const next = links.get(at).find((q) => !used.has(q));
        if (!next) {
          if (line.length > 2 && links.get(at).includes(start)) line.push([start.x, start.y]);
          break;
        }
        used.add(next);
        line.push([next.x, next.y]);
        at = next;
      }
      if (line.length > 1) lines.push(line);
    };
    for (const [p, to] of links) if (to.length === 1 && !used.has(p)) follow(p);
    for (const p of links.keys()) if (!used.has(p)) follow(p);
    return { fill, lines };
  }

  /** The area between f and g from a to b, with its sign, by Simpson. */
  function integral(f, g, a, b, n = 400) {
    const h = (b - a) / n;
    let sum = 0;
    for (let i = 0; i <= n; i++) {
      let y = f(a + i * h) - g(a + i * h);
      if (!finite(y)) y = i === 0 || i === n ? f(a + (i ? i - 1e-6 : 1e-6) * h) - g(a + (i ? i - 1e-6 : 1e-6) * h) : NaN;
      sum += y * (i === 0 || i === n ? 1 : i % 2 ? 4 : 2);
    }
    return (sum * h) / 3;
  }

  /* ================================ the view ================================ */

  /** 1, 2 or 5 times a power of ten, not under `rough`; in quarters of a turn for degrees and in parts of pi for pi. */
  function niceStep(rough, unit = null) {
    if (unit === "deg" && rough > 0.5 && rough <= 360) return [1, 5, 10, 15, 30, 45, 90, 180, 360].find((s) => s >= rough * 0.999);
    if (unit === "pi" && rough > Math.PI / 60 && rough <= 2 * Math.PI) return [1 / 12, 1 / 6, 1 / 4, 1 / 2, 1, 2].map((k) => k * Math.PI).find((s) => s >= rough * 0.999);
    const scale = unit === "pi" ? Math.PI : 1;
    const r = rough / scale;
    const power = 10 ** Math.floor(Math.log10(r));
    return ([1, 2, 5, 10].map((m) => m * power).find((s) => s >= r * 0.999) ?? 10 * power) * scale;
  }

  /**
   * The heights to show for these values: all of them, or, when a few run off without end, where the rest are. Zero is in it
   * when it is near, and it ends on round numbers.
   */
  function fitRange(values, { base = false } = {}) {
    const all = values.filter(finite).sort((a, b) => a - b);
    if (!all.length) return [-10, 10];
    const at = (q) => all[Math.round((all.length - 1) * q)];
    let [lo, hi] = [all[0], all.at(-1)];
    const [q1, q3] = [at(0.08), at(0.92)];
    if (hi - lo > 5 * (q3 - q1) && q3 > q1) {
      const room = (q3 - q1) * 0.75;
      [lo, hi] = [Math.max(lo, q1 - room), Math.min(hi, q3 + room)];
    }
    if (hi - lo < 1e-9 * (1 + Math.abs(hi))) { const by = Math.abs(hi) / 2 || 1; lo -= by; hi += by; }
    if (base || (lo > 0 && lo < 0.7 * hi)) lo = Math.min(lo, 0);
    if (base || (hi < 0 && hi > 0.7 * lo)) hi = Math.max(hi, 0);
    const pad = (hi - lo) * 0.07;
    const step = niceStep((hi - lo) / 10);
    return [lo === 0 ? 0 : Math.floor((lo - pad) / step) * step, hi === 0 ? 0 : Math.ceil((hi + pad) / step) * step].map((v) => Number(v.toPrecision(12)) + 0);
  }

  /** Values into bins of the same width, which start on round numbers. The last bin takes the value on its right edge. */
  function binned(values, width = null, from = null) {
    const [lo, hi] = [Math.min(...values), Math.max(...values)];
    const w = width ?? niceStep((hi - lo || Math.abs(lo) || 1) / Math.max(4, Math.min(14, Math.ceil(Math.sqrt(values.length)) + 1)));
    const start = from ?? Number((Math.floor(lo / w + 1e-9) * w).toPrecision(12));
    const n = Math.max(1, Math.min(60, Math.ceil((hi - start) / w - 1e-9) || 1));
    const counts = Array(n).fill(0);
    for (const v of values) {
      const i = Math.floor((v - start) / w + 1e-9);
      if (i >= 0 && i <= n) counts[Math.min(i, n - 1)]++;
    }
    return counts.map((count, i) => ({ from: Number((start + i * w).toPrecision(12)), to: Number((start + (i + 1) * w).toPrecision(12)), count }));
  }

  function stats(values) {
    const n = values.length;
    const mean = values.reduce((s, v) => s + v, 0) / n;
    const sorted = [...values].sort((a, b) => a - b);
    return { mean, median: (sorted[(n - 1) >> 1] + sorted[n >> 1]) / 2, sd: Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, n - 1)) };
  }

  /* ================================ judging ================================ */

  /** The turns that matter in a line drawn by hand: where it goes back by at least `least`. */
  function bigTurns(xs, ys, least) {
    const out = [];
    let [hi, lo, way] = [0, 0, 0];
    for (let i = 1; i < ys.length; i++) {
      if (ys[i] > ys[hi]) hi = i;
      if (ys[i] < ys[lo]) lo = i;
      if (way >= 0 && ys[hi] - ys[i] >= least) { if (hi > 0) out.push({ kind: "max", x: xs[hi], y: ys[hi] }); way = -1; lo = i; hi = i; }
      else if (way <= 0 && ys[i] - ys[lo] >= least) { if (lo > 0) out.push({ kind: "min", x: xs[lo], y: ys[lo] }); way = 1; lo = i; hi = i; }
    }
    return out;
  }

  /**
   * A drawn curve against the real one, both as heights at `xs`. How far off on average, whether that's close enough for a
   * hand (`tall`: the height of the view), and the one thing most worth saying: the shape is right but shifted, it goes the
   * other way, it turns in another place or not at all, or simply the biggest gap.
   */
  function judgeSketch(xs, mine, its, tall) {
    const at = xs.map((x, i) => i).filter((i) => finite(mine[i]) && finite(its[i]) && Math.abs(its[i]) < tall * 1e3);
    if (at.length < 2) return { ok: false, off: NaN, why: null };
    const [X, M, I] = [at.map((i) => xs[i]), at.map((i) => mine[i]), at.map((i) => its[i])];
    const d = M.map((m, i) => m - I[i]);
    const mean = (list) => list.reduce((s, v) => s + v, 0) / list.length;
    const off = mean(d.map(Math.abs));
    // How much too high or low all of it is: the middle one, which the few places at the edge of the view don't pull along.
    const by = [...d].sort((a, b) => a - b)[Math.floor(d.length / 2)];
    const height = Math.max(Math.max(...I) - Math.min(...I), tall * 0.35);
    const gaps = d.map(Math.abs).sort((a, b) => a - b);
    const ok = off <= height * 0.07 && gaps[Math.floor((gaps.length - 1) * 0.95)] <= height * 0.2;
    const worst = d.reduce((w, v, i) => (Math.abs(v) > Math.abs(d[w]) ? i : w), 0);
    const gap = { kind: "gap", x: X[worst], y: I[worst], you: M[worst] };
    if (ok) return { ok, off, worst: gap, why: null };

    if (Math.abs(by) > off * 0.7 && mean(d.map((v) => Math.abs(v - by))) <= height * 0.06) {
      // Shown where it is just that much, as near the middle as can be.
      const typical = d.reduce((b, v, i) => { const c = Math.abs(v - by) / height + (Math.abs(i / (d.length - 1) - 0.5) * 0.02); return c < b.c ? { c, i } : b; }, { c: Infinity, i: 0 }).i;
      return { ok, off, worst: gap, why: { kind: "shift", by, x: X[typical], y: I[typical], you: M[typical] } };
    }
    const least = height * 0.12;
    const [theirs, real] = [bigTurns(X, M, least), bigTurns(X, I, least)];
    // The stretches between its turns: the longest one they drew the other way round.
    const stops = [0, ...real.map((t) => X.indexOf(t.x)), X.length - 1];
    let turned = null;
    for (let k = 0; k + 1 < stops.length; k++) {
      const [a, b] = [stops[k], stops[k + 1]];
      const [went, goes] = [M[b] - M[a], I[b] - I[a]];
      if (Math.abs(goes) > height * 0.25 && Math.sign(went) === -Math.sign(goes) && Math.abs(went) > height * 0.1 && (!turned || b - a > turned.n)) turned = { n: b - a, a, b, up: goes > 0 };
    }
    if (turned) return { ok, off, worst: gap, why: { kind: "way", from: X[turned.a], to: X[turned.b], up: turned.up } };
    const wide = X.at(-1) - X[0];
    let moved = null;
    for (const t of real) {
      const same = theirs.filter((m) => m.kind === t.kind).sort((p, q) => Math.abs(p.x - t.x) - Math.abs(q.x - t.x))[0];
      if (!same) return { ok, off, worst: gap, why: { kind: "missing", what: t.kind, x: t.x, y: t.y, you: M[X.indexOf(t.x)] } };
      const far = Math.hypot((same.x - t.x) / wide, (same.y - t.y) / height);
      if (far > 0.09 && (!moved || far > moved.far)) moved = { far, kind: "moved", what: t.kind, x: t.x, y: t.y, atX: same.x, atY: same.y };
    }
    if (moved) return { ok, off, worst: gap, why: moved };
    if (theirs.length > real.length) {
      const extra = theirs.find((m) => !real.some((t) => t.kind === m.kind && Math.abs(t.x - m.x) < wide * 0.15)) ?? theirs[0];
      return { ok, off, worst: gap, why: { kind: "extra", x: extra.x, y: I[X.indexOf(extra.x)], you: extra.y } };
    }
    return { ok, off, worst: gap, why: gap };
  }

  /** Bars guessed against the real ones: close enough, or the two that are the wrong way round, or the one that's furthest off. */
  function judgeBars(mine, its) {
    const tall = Math.max(...its.map(Math.abs)) || 1;
    const d = mine.map((m, i) => Math.abs(m - its[i]));
    const off = d.reduce((s, v) => s + v, 0) / d.length;
    const worst = d.indexOf(Math.max(...d));
    const ok = off <= tall * 0.07 && d[worst] <= tall * 0.15;
    if (ok) return { ok, off, why: null };
    let swap = null;
    for (let i = 0; i < its.length; i++) for (let j = 0; j < its.length; j++) {
      const apart = (its[i] - its[j]) / tall;
      if (apart > 0.12 && mine[j] - mine[i] > tall * 0.04 && (!swap || apart > swap.apart)) swap = { apart, kind: "order", more: i, less: j };
    }
    return { ok, off, why: swap ?? { kind: "gap", i: worst, y: its[worst], you: mine[worst] } };
  }

  /** A point put in a place: there, or how it missed: x and y the wrong way round, a sign, or which way to go. */
  function judgePlace([x, y], [tx, ty], nearX, nearY) {
    const same = (a, b, near) => Math.abs(a - b) <= near * 1.0001;
    if (same(x, tx, nearX) && same(y, ty, nearY)) return { ok: true, why: null };
    const kind = !same(tx, ty, Math.max(nearX, nearY)) && same(x, ty, nearX) && same(y, tx, nearY) ? "swapped"
      : same(-x, tx, nearX) && same(-y, ty, nearY) && !same(tx, 0, nearX) && !same(ty, 0, nearY) ? "signs"
      : same(-x, tx, nearX) && same(y, ty, nearY) ? "signX"
      : same(x, tx, nearX) && same(-y, ty, nearY) ? "signY"
      : same(x, tx, nearX) ? "onlyY" : same(y, ty, nearY) ? "onlyX" : "both";
    return { ok: false, why: { kind, dx: tx - x, dy: ty - y } };
  }

  /**
   * The least of `cost` over some numbers, each in its range: a coarse look everywhere, then smaller and smaller steps from the
   * best places found. For at most four numbers, which is all a graph has.
   */
  function least(cost, ranges) {
    const n = ranges.length;
    const per = n <= 2 ? 9 : 5;
    const seeds = [];
    for (let k = 0; k < per ** n; k++) {
      const p = ranges.map(([lo, hi], i) => lo + ((hi - lo) * (Math.floor(k / per ** i) % per)) / (per - 1));
      const c = cost(p);
      if (finite(c)) seeds.push({ p, c });
    }
    seeds.sort((a, b) => a.c - b.c);
    let best = { p: ranges.map(([lo, hi]) => (lo + hi) / 2), c: Infinity };
    for (const seed of seeds.slice(0, 6)) {
      let { p, c } = seed;
      const step = ranges.map(([lo, hi]) => (hi - lo) / per);
      for (let round = 0; round < 200 && step.some((s, i) => s > (ranges[i][1] - ranges[i][0]) * 1e-6); round++) {
        const was = p;
        for (let i = 0; i < n; i++) for (const way of [1, -1]) {
          const q = p.map((v, k) => (k === i ? clamp(v + way * step[i], ...ranges[i]) : v));
          const cq = cost(q);
          if (cq < c) { p = q; c = cq; break; }
        }
        if (p === was) { for (let i = 0; i < n; i++) step[i] /= 2; continue; }
        // Two numbers that pull on each other (a slope and a height) make a narrow valley: go on in the direction it went.
        const on = p.map((v, k) => clamp(2 * v - was[k], ...ranges[k]));
        const cOn = cost(on);
        if (cOn < c) { p = on; c = cOn; }
      }
      if (c < best.c) best = { p, c };
    }
    return best;
  }

  /* ================================ a graph's formulas ================================ */

  /**
   * Everything a graph (its checked data) can work out: `at`, the numbers its formulas may name (sliders, "A.x" of a point they
   * drag, and mean, median and sd of a histogram), read at every call so changing one is enough; its curves by name, each
   * with `f(x)` or, for a relation, `f(x, y)` that is 0 on it; and `value(formula)` for a single number.
   */
  function world(data) {
    const at = {};
    for (const s of data.sliders ?? []) at[s.id] = s.value;
    for (const p of data.points ?? []) if (p.drag && !p.on) { at[`${p.id}.x`] = Number(p.x); at[`${p.id}.y`] = Number(p.y); }
    if (data.histogram) Object.assign(at, stats(data.histogram.values));
    const letters = Object.keys(at);
    const deg = data.x?.unit === "°";
    const curves = {};
    const wide = Array.isArray(data.x?.range) ? Math.abs(data.x.range[1] - data.x.range[0]) : 20;
    const env = { at, curve: (name) => curves[name].f, deg, h: (wide || 20) * 1e-4 };
    const ctx = { letters, curves: [] };
    const compiled = new Map();
    const value = (source) => {
      if (typeof source === "number") return source;
      let f = compiled.get(source);
      if (!f) compiled.set(source, (f = compile(parse(source, ctx), env)));
      return Number(f(NaN, NaN));
    };
    for (const c of data.curves ?? []) {
      const { kind, tree } = parseCurve(c.f, ctx);
      const raw = compile(tree, env);
      const [from, to] = [c.from ?? null, c.to ?? null];
      const f = from === null && to === null ? raw : (x, y) => ((from !== null && x < value(from)) || (to !== null && x > value(to)) ? NaN : raw(x, y));
      curves[c.id] = { id: c.id, kind, tree, f, spec: c };
      ctx.curves.push(c.id);
    }
    const regions = (data.regions ?? []).map((r) => {
      const { tree, parts } = parseRegion(r.f, ctx);
      const fs = parts.map((p) => compile(p.tree, env));
      return { tree, spec: r, strict: parts.map((p) => p.strict), parts: fs, holds: compile(tree, env), F: (x, y) => fs.reduce((m, f) => { const v = f(x, y); return v < m || !(v === v) ? v : m; }, Infinity) };
    });
    return { at, letters, curves, env, ctx, value, regions, deg };
  }

  const M = {
    world, FormulaError, FUNCTIONS, TAKEN, LOOSE, plain, parse, named, parseCurve, parseRegion, uses, compile, constant, toTex, nameTex, derivative, tidy,
    sample, zeros, turns, gaps, contour, integral, niceStep, fitRange, binned, stats, bigTurns, judgeSketch, judgeBars, judgePlace, least,
  };
  globalThis.graphMath = M;
  if (typeof document === "undefined") return; // on the server: only to check a formula

  /* ================================================================================== */
  /*                                      the widget                                      */
  /* ================================================================================== */

  const P = window.widgetPure;
  const SVG = "http://www.w3.org/2000/svg";
  /** Up to four things told apart (checked for colour-blind eyes on white): the line, and the same hue dark enough for words. */
  const HUES = [["#2676c4", "#1d5f9e"], ["#d9730d", "#9a4f00"], ["#a3195b", "#8a124b"], ["#0f9f98", "#0b6e69"]];
  const YOU = "#7a5600";
  const NB = "\u00a0";

  // COPY: every word the graph itself says to a student. What the model wrote (its ask, its labels) comes in their language.
  const WORDS = {
    zoomIn: "Zoom in", zoomOut: "Zoom out", home: "Back to the first view", table: "Table of values",
    check: "Check", again: "Try again", redraw: "Draw it again", clear: "Clear", hint: "Hint", show: "Show me", restart: "Start again",
    askSketchFormula: (f) => `Draw ${f}.`, askSketchData: "Draw how you think this goes.", askBars: "Pull each bar to where you think it ends.",
    askMatch: "Move your curve onto the dashed one.", askData: "Get your line as close to all the dots as you can.",
    askPlace: (list) => `Move ${list}.`, askPlaceOne: (p, to) => `${p} to ${to}`,
    drawHint: "Draw across the yellow part, from one side to the other.", drawMore: "Go on to the end of the yellow part.", drawReady: "You can draw over any part again.",
    barsHint: (n, all) => (!n ? "Each bar has a knob to pull." : n < all ? `${n} of ${all} set` : "All of them are set. You can still change any."), barsLeft: (names) => `Still to do: ${names}.`,
    placeHint: "Drag the yellow point, or use the arrow keys.",
    off: (v) => `${v}${NB}off on average`,
    right: (v) => `That's it, only ${v} off on average.`, exact: "That's it.",
    fits: "It fits.", best: (v) => `That's as close as it gets: the dots are still ${v} away on average.`,
    placed: "Yes, that's the place.",
    shift: (by, up) => `The shape is right, but all of it is ${by} too ${up ? "high" : "low"}.`,
    way: (a, b, up) => `Between ${a} and ${b} it goes ${up ? "up" : "down"}. Yours goes ${up ? "down" : "up"} there.`,
    missing: (what, at, y) => `It turns at ${at}: ${what === "max" ? `up to ${y} and then down` : `down to ${y} and then up`}. Yours goes straight on.`,
    moved: (what, at, mine) => `It ${what === "max" ? "goes highest" : "goes lowest"} at ${at}. Yours does at ${mine}.`,
    extra: (at) => `Yours turns at ${at}, where the real one goes straight on.`,
    gap: (at, you, it) => `You're furthest off at ${at}: you drew ${you}, and it's ${it}.`,
    order: (more, less) => `${more} is more than ${less}. You had it the other way round.`,
    barGap: (name, you, it) => `${name} is furthest off: you said ${you}, and it's ${it}.`,
    swapped: "Those two numbers are the other way round: the first is how far right, the second is how far up.",
    signs: "The numbers are right, but both signs are the other way round.",
    signX: "The height is right, but it's on the other side: look at the sign of the first number.",
    signY: "That's the right way along, but up and down are mixed up: look at the sign of the second number.",
    go: (ways) => `Go further ${ways}.`, heightRight: (ways) => `The height is right. Go further ${ways}.`, alongRight: (ways) => `That's far enough along. Go further ${ways}.`,
    left: "left", right_: "right", up: "up", down: "down", and: " and ",
    tooSmall: (name) => `Try ${name}: it's still too small.`, tooBig: (name) => `Try ${name}: it's still too big.`, movePoint: (name, ways) => `Try ${name}: move it further ${ways}.`,
    shown: "This is what it looks like.",
    slope: "slope", noSlope: "no slope here", area: "area", bothHold: "both hold", allHold: "all hold", strips: (n) => (n === 1 ? "1 strip" : `${n} strips`), noValue: "–", goal: "goal", yours: "yours", count: "How many",
    plot: "Use the left and right arrow keys to move along the curve.",
  };

  function build(host, spec) {
    const { make, tex } = host;
    const d = spec.data;
    const task = d.task ?? null;
    const W = M.world(d);
    const at = W.at;
    const letters = new Map((d.sliders ?? []).map((s) => [s.id, s]));
    const deg = W.deg;
    const xUnit = deg ? "deg" : d.x.pi ? "pi" : null;
    const isBars = !!d.bars;
    const series = d.data ?? [];
    const asked = d.show ?? [];
    const curves = (d.curves ?? []).map((c, i) => ({ ...W.curves[c.id], hue: HUES[(i + (d.histogram ? 1 : 0)) % 4] })); // the bars have the first
    const byId = new Map(curves.map((c) => [c.id, c]));
    const dots = series.map((s, i) => ({ ...s, id: `data${i + 1}`, hue: HUES[(curves.length + i) % 4] }));
    const regions = W.regions.map((r, i) => ({ ...r, hue: HUES[i % 4] }));
    const bins = d.histogram ? M.binned(d.histogram.values, d.histogram.width) : null;
    if (bins) for (const b of bins) b.y = d.histogram.density ? b.count / (d.histogram.values.length * (b.to - b.from)) : b.count;
    const range = d.x.range ?? [0, 1];
    const { clamp } = P;

    /* ---------- numbers as text ---------- */

    const minus = (s) => s.replace(/-/g, "−");
    /** As exact as the picture is: about a pixel. `more`: one figure more, without zeros at the end, for a place that was worked out. */
    function num(v, span, more = false) {
      if (!finite(v)) return WORDS.noValue;
      if (Math.abs(span) >= 1e6 || Math.abs(span) < 1e-3) return minus(P.fmt(v));
      const digits = clamp(Math.ceil(-Math.log10(Math.abs(span) / 250)), 0, 8);
      if (!more) return minus(P.fmt(v, digits));
      const short = Number(v.toFixed(Math.min(8, digits + 1)));
      return minus(P.fmt(short, P.decimalsOf(Math.abs(short) || 1)));
    }
    /** A place in a line drawn by hand, or how far off it is: no more exact than a hand. */
    const rough = (v, span) => minus(P.fmt(Number(v.toFixed(clamp(Math.ceil(-Math.log10(Math.abs(span) / 50)), 0, 8)))));
    const average = (v) => withUnit(num(Number(v.toPrecision(2)), Math.max(v, 1e-3), true), d.y.unit);
    const TIGHT = /^(°$|%|′|″|'|")/;
    const MONEY = /^[$£¥₹₩]$/;
    const withUnit = (text, unit) => (!unit || text === WORDS.noValue ? text : MONEY.test(unit) ? (/^−/.test(text) ? `−${unit}${text.slice(1)}` : unit + text) : TIGHT.test(unit) ? text + unit : `${text}${NB}${unit}`);
    /** 1.5707963 as "π/2", where the axis counts in pi. */
    function pi(v) {
      const twelfths = Math.round((v / Math.PI) * 12);
      if (Math.abs(v - (twelfths * Math.PI) / 12) > 1e-6 * (1 + Math.abs(v))) return null;
      if (!twelfths) return "0";
      const gcd = (a, b) => (b ? gcd(b, a % b) : a);
      const g = gcd(Math.abs(twelfths), 12);
      const [n, q] = [Math.abs(twelfths) / g, 12 / g];
      return `${v < 0 ? "−" : ""}${n === 1 ? "" : n}π${q === 1 ? "" : `/${q}`}`;
    }
    const spanX = () => view.x1 - view.x0;
    const spanY = () => view.y1 - view.y0;
    const textX = (v, more) => (xUnit === "pi" && pi(v)) || num(v, spanX(), more);
    const textY = (v, more) => num(v, spanY(), more);
    const valueX = (v, more) => withUnit(textX(v, more), d.x.unit);
    const valueY = (v, more) => withUnit(textY(v, more), d.y.unit);
    const pairText = (x, y) => `(${textX(x, true)}, ${textY(y, true)})`;
    /** A place along x, in a sentence: "3 s", "day 3", "x = 3". */
    const placeX = (v) => (d.x.unit ? valueX(v, true) : d.x.label ? `${d.x.label} ${textX(v, true)}` : `x = ${textX(v, true)}`);
    /** A letter's number: on its slider with the decimals of its steps, so it doesn't jump about; in a formula as short as it goes. */
    const letterText = (id, short = false) => {
      const s = letters.get(id);
      let digits = s ? P.decimalsOf(s.step) : clamp(P.decimalsOf(snapX()), 0, 3);
      if (digits === 1 && /^[$€£¥₹₩]$/.test(s?.unit ?? "")) digits = 2; // money
      const v = Number(at[id].toFixed(digits));
      return minus(P.fmt(v, short ? P.decimalsOf(Math.abs(v) || 1) : digits));
    };

    /* ---------- the page ---------- */

    const svgEl = (tag, attrs) => {
      const el = document.createElementNS(SVG, tag);
      for (const k in attrs) el.setAttribute(k, attrs[k]);
      return el;
    };
    const icon = (path) => {
      const svg = svgEl("svg", { viewBox: "0 0 20 20", "aria-hidden": "true" });
      svg.append(svgEl("path", { d: path }));
      return svg;
    };
    const button = (className, label, fn, picture = null) => {
      const b = make("button", className, picture ? icon(picture) : label);
      b.type = "button";
      if (picture) { b.setAttribute("aria-label", label); b.title = label; }
      b.addEventListener("click", fn);
      return b;
    };
    const top = make("p", "top");
    const formulas = make("div", "formulas");
    const tools = make("div", "tools");
    const svg = svgEl("svg", { class: "drawing", role: "img", "aria-label": spec.title });
    const words = make("div", "words");
    const plot = make("div", "plot", svg, words);
    const table = make("div", "table");
    const middle = make("div", "middle", plot, table);
    const sliders = make("div", "sliders");
    const verdict = make("p", "verdict");
    verdict.setAttribute("role", "status");
    const buttons = make("div", "buttons");
    const foot = make("div", "foot", verdict, buttons);
    const bar = make("div", "bar", formulas, tools);
    const main = make("main", "graph", top, bar, middle, sliders, foot);
    foot.hidden = !task;
    sliders.hidden = !letters.size;
    table.hidden = true;

    const defs = svgEl("defs");
    const clipRect = svgEl("rect");
    const clip = svgEl("clipPath", { id: "plane" });
    clip.append(clipRect);
    defs.append(clip);
    svg.append(defs);
    const layers = {};
    for (const [name, cut] of [["ground", 0], ["grid", 1], ["fills", 1], ["bars", 0], ["axes", 1], ["lines", 1], ["curves", 1], ["ends", 0], ["data", 0], ["over", 1], ["marks", 0], ["read", 0], ["numbers", 0], ["handles", 0]]) {
      layers[name] = svgEl("g", { class: name, ...(cut && { "clip-path": "url(#plane)" }) });
      svg.append(layers[name]);
    }

    /* ---------- drawing: says what is there now, and what isn't said any more goes ---------- */

    let stamp = 0;
    const pool = new Map();
    const r1 = (n) => Math.round(n * 10) / 10;
    function put(layer, key, tag, attrs, text) {
      const name = `${layer}/${key}`;
      let e = pool.get(name);
      if (!e) {
        e = { el: svgEl(tag), had: Object.create(null) };
        layers[layer].append(e.el);
        pool.set(name, e);
        e.fresh = true;
      } else e.fresh = false;
      e.stamp = stamp;
      for (const k in attrs) {
        const v = attrs[k] === null || attrs[k] === undefined ? null : String(attrs[k]);
        if (e.had[k] === v) continue;
        if (v === null) e.el.removeAttribute(k);
        else e.el.setAttribute(k, v);
        e.had[k] = v;
      }
      if (text !== undefined && e.text !== text) { e.el.textContent = text; e.text = text; }
      return e;
    }
    /** Words over the drawing, which may hold maths. Placed by its middle; its size is measured once for each text and type size. */
    const said = new Map();
    function label(key, className, text) {
      let e = said.get(key);
      if (!e) {
        e = { el: make("span", ""), key: null };
        words.append(e.el);
        said.set(key, e);
      }
      e.stamp = stamp;
      const same = `${className}|${rem}|${fonts}|${size.w}|${text}`;
      if (e.same !== same) {
        e.same = same;
        e.el.className = `word ${className}`;
        tex(e.el, /^(name|note)/.test(className) ? hyphened(text, Math.min((/narrow/.test(className) ? 7 : 15) * rem, wideWords) - 0.5 * rem, 0.86 * rem, 600) : text);
        e.el.style.width = "";
        if (/^(name|note)/.test(className) && e.el.offsetHeight > 1.6 * rem) {
          // Words over several lines are only as wide as their longest line: the empty rest would cover points and curves.
          const all = document.createRange();
          all.selectNodeContents(e.el);
          const spare = e.el.clientWidth - all.getBoundingClientRect().width;
          const pad = parseFloat(getComputedStyle(e.el).paddingLeft) * 2;
          if (spare > pad + 4) e.el.style.width = `${Math.ceil(e.el.offsetWidth - spare + pad) + 1}px`;
        }
        e.w = e.el.offsetWidth;
        e.h = e.el.offsetHeight;
      }
      return e;
    }
    const moveTo = (e, x, y, colour = null) => {
      const t = `translate(${r1(x - e.w / 2)}px, ${r1(y - e.h / 2)}px)`;
      if (e.t !== t) e.el.style.transform = e.t = t;
      if (e.colour !== colour) e.el.style.color = e.colour = colour ?? "";
    };
    const sweep = () => {
      for (const [k, e] of pool) if (e.stamp !== stamp) { e.el.remove(); pool.delete(k); }
      for (const [k, e] of said) if (e.stamp !== stamp) { e.el.remove(); said.delete(k); }
    };

    /* ---------- the view ---------- */

    let rem = 16;
    let wideWords = 240; // how wide a name in the plane may be
    let size = { w: 0, h: 0 };
    let box = { l: 0, t: 0, w: 1, h: 1 };
    /** What it first shows. A relation (a circle) and an inequality have the same scale on both axes, so they keep their shape. */
    const square = !d.y.range && !dots.length && !bins && (curves.some((c) => c.kind === "relation") || !curves.some((c) => c.kind === "fn"));
    const fitted = d.y.range ?? (square ? [range[0], range[1]] : M.fitRange(heights(), { base: !!bins }));
    let view = { x0: range[0], x1: range[1], y0: fitted[0], y1: fitted[1] };
    let home = view;
    let moved = false;

    /** Every height that should be in the first view: the curves as they start, a little of where the sliders take them, and the rest. */
    function heights() {
      const out = [...dots.flatMap((s) => s.points.map((p) => p[1])), ...(bins ?? []).map((b) => b.y)];
      for (const p of d.points ?? []) if (!p.on) { const v = W.value(p.y); if (finite(v)) out.push(v); }
      if (task?.do === "place") for (const [, y] of Object.values(task.to)) out.push(W.value(y));
      const look = (list = []) => {
        for (const c of curves) if (c.kind === "fn") for (let i = 0; i <= 240; i++) list.push(c.f(range[0] + ((range[1] - range[0]) * i) / 240));
        return list;
      };
      out.push(...look());
      const goal = task?.do === "match" && task.to !== "data" ? task.to : null;
      if (goal) out.push(...withLetters(goal, look));
      // Where a curve turns, starts and meets another is what one looks at: a branch that shoots up doesn't get all the room.
      let turning = false;
      const core = [0, ...dots.flatMap((s) => s.points.map((p) => p[1])), ...marks0()];
      for (const c of curves) if (c.kind === "fn") {
        const { at2, ends } = landmarks(c);
        turning ||= at2.length > 0;
        core.push(...[...at2, ...ends, c.f(0)].filter(finite));
        for (const o of curves) if (o !== c && o.kind === "fn") core.push(...M.zeros((x) => c.f(x) - o.f(x), ...range).slice(0, 12).map(c.f).filter(finite));
      }
      const [low, high] = [Math.min(...core), Math.max(...core)];
      const [least, most] = [Math.min(...out.filter(finite)), Math.max(...out.filter(finite))];
      if (turning && high > low && most - least > (high - low) * 3.2 && !bins) {
        const room = (high - low) * 1.15;
        for (let i = 0; i < out.length; i++) out[i] = finite(out[i]) ? clamp(out[i], low - room, high + room) : out[i];
      }
      const now = M.fitRange(out);
      const wide = now[1] - now[0];
      for (const s of letters.values()) for (const v of [s.min, s.max]) {
        const all = withLetters({ [s.id]: v }, () => look()).filter(finite);
        if (!all.length) continue;
        // How high the waves go matters, how far a branch shoots up doesn't.
        const peaks = withLetters({ [s.id]: v }, () => curves.filter((c) => c.kind === "fn").flatMap((c) => landmarks(c).at2));
        const [lo, hi] = peaks.length > 1 ? [Math.min(...peaks), Math.max(...peaks)] : [Math.min(...all), Math.max(...all)];
        if (peaks.length > 1) out.push(clamp(lo, now[0] - wide * 0.8, now[1]), clamp(hi, now[0], now[1] + wide * 0.8));
        else if (hi - lo < wide * 2.4) out.push(clamp(lo, now[0] - wide * 0.6, now[1]), clamp(hi, now[0], now[1] + wide * 0.6));
      }
      return out;
    }
    /** The heights one looks at on a curve: where it turns, and both ends of a jump. */
    function landmarks(c) {
      const { runs, breaks } = M.sample(c.f, ...range, 240, 1);
      return { at2: M.turns(c.f, runs, range[1] - range[0], 1).map((t) => t.y), ends: breaks.filter((b) => !b.pole && !b.end).flatMap((b) => [b.left, b.right]) };
    }
    function marks0() { return (d.points ?? []).filter((p) => !p.on).map((p) => W.value(p.y)).filter(finite); }
    /** What `fn` gives with other values for some letters. */
    function withLetters(values, fn) {
      const had = { ...at };
      Object.assign(at, values);
      try { return fn(); } finally { Object.assign(at, had); }
    }

    const X = (x) => box.l + ((x - view.x0) / (view.x1 - view.x0)) * box.w;
    const Y = (y) => box.t + ((view.y1 - y) / (view.y1 - view.y0)) * box.h;
    const unX = (px) => view.x0 + ((px - box.l) / box.w) * (view.x1 - view.x0);
    const unY = (py) => view.y1 - ((py - box.t) / box.h) * (view.y1 - view.y0);
    const inX = (x) => x >= view.x0 - spanX() * 1e-9 && x <= view.x1 + spanX() * 1e-9;
    const inView = (x, y) => inX(x) && y >= view.y0 - spanY() * 1e-9 && y <= view.y1 + spanY() * 1e-9;
    /** The stops of something dragged: quarters, halves and wholes, about a hundred across the view. */
    const stop = (span, unit = null) => {
      if (unit === "pi") return Math.PI / 12;
      const power = 10 ** Math.floor(Math.log10(span / 100));
      return [1, 2.5, 5, 10].map((m) => m * power).find((s) => s >= (span / 100) * 0.999);
    };
    const snapX = () => stop(home.x1 - home.x0, xUnit);
    const snapY = () => stop(home.y1 - home.y0);
    const onStop = (v, s) => Number((Math.round(v / s) * s).toPrecision(12)) + 0;

    function ticks(lo, hi, about, unit = null) {
      const step = M.niceStep((hi - lo) / Math.max(1, about), unit);
      const list = [];
      for (let i = Math.ceil(lo / step - 1e-9); i * step <= hi + step * 1e-9 && list.length < 80; i++) list.push(unit === "pi" ? i * step : Number((i * step).toPrecision(12)) + 0);
      return { step, list };
    }
    /** The finest round steps whose numbers have `need` pixels each. `least`: things that are counted have no halves. */
    function roomy(lo, hi, room, need, unit = null, least = 0) {
      const perPx = (hi - lo) / Math.max(1, room);
      let step = M.niceStep(Math.max(least, perPx * rem), unit);
      for (let n = 0; n < 16 && step / perPx < need(step); n++) step = M.niceStep(step * 1.01, unit);
      return step;
    }
    const every = (lo, hi, step, unit = null) => {
      const list = [];
      for (let i = Math.ceil(lo / step - 1e-9); i * step <= hi + step * 1e-9 && list.length < 120; i++) list.push(unit === "pi" ? i * step : Number((i * step).toPrecision(12)) + 0);
      return { step, list };
    };
    const apartY = (h) => Math.max(1.5 * rem, h / 9);
    const whole = (list) => list.length > 0 && list.every(Number.isInteger);
    /** Months, days and years are counted, and so are the values in a bin. */
    const leastX = !curves.length && !bins && dots.length && whole(dots.flatMap((s) => s.points.map((p) => p[0]))) ? 1 : 0;
    const leastY = bins && !d.histogram.density ? 1 : 0;
    /** The numbers on both axes. A plane with one scale has the same steps on both. */
    function numbers() {
      const small = rem * 0.8;
      let x = roomy(view.x0, view.x1, box.w, (st) => {
        const { list } = every(view.x0, view.x1, st, xUnit);
        return Math.max(1.9 * rem, box.w / 13, ...list.map((v) => widthOf(tickText(v, st, xUnit), small) + 1.1 * rem));
      }, xUnit, leastX);
      let y = roomy(view.y0, view.y1, box.h, () => apartY(box.h), null, leastY);
      if (square && !xUnit) x = y = Math.max(x, y);
      return { x: every(view.x0, view.x1, x, xUnit), y: every(view.y0, view.y1, y) };
    }
    const tickText = (v, step, unit) => (v === 0 ? "0" : unit === "pi" ? pi(v) ?? num(v, step * 10) : Math.abs(v) >= 1e6 || step < 1e-4 ? minus(P.fmt(v)) : minus(P.fmt(v, P.decimalsOf(step))));

    const pen = document.createElement("canvas").getContext("2d");
    const widthOf = (text, px, weight = 400) => {
      pen.font = `${weight} ${px}px Lexend, system-ui, sans-serif`;
      return pen.measureText(text).width;
    };
    const VOWEL = /[aeiouyäöüáàâãåæéèêëíìîïóòôõøœúùûаеёиоуыэюя]/i;
    /**
     * A word that is wider than its place gets soft hyphens between its syllables, so the browser breaks it there and writes
     * the hyphen; every other word stays whole. Before the consonant a vowel follows is right in German and good enough
     * elsewhere: Ge-schwin-dig-keit. Chinese breaks between any two characters by itself.
     */
    const hyphened = (text, wide, px, weight = 400) => (/\$/.test(text) ? text : text.replace(/[\p{L}\p{M}]{7,}/gu, (w) => {
      if (/[\u2e80-\u9fff\uac00-\ud7af\u3040-\u30ff]/.test(w) || widthOf(w, px, weight) <= wide) return w;
      let out = "";
      let since = 0;
      for (let i = 0; i < w.length; i++) {
        const pair = /^(sch|ch|ck|ph|th|sh|qu)/i.exec(w.slice(i))?.[0].length ?? 1;
        const inPair = /(sc|c|p|t|s|q)$/i.test(w.slice(0, i)) && /^(sch|ch|ck|ph|th|sh|qu)/i.test(w.slice(i - 1));
        const joint = /(ung|[hk]eit|ion|tät|schaft)s$/i.test(w.slice(0, i)); // Geschwindigkeits-messung
        if (joint && w.length - i >= 3) { out += "\u00ad"; since = 0; } else if (since >= 2 && w.length - i >= 3 && !inPair && !(w[i] === "s" && /(ung|[hk]eit|ion|tät|schaft)$/i.test(w.slice(0, i))) && !VOWEL.test(w[i]) && VOWEL.test(w[i + pair] ?? "") && VOWEL.test(w.slice(i - since, i))) { out += "\u00ad"; since = 0; }
        out += w[i];
        since++;
      }
      return out;
    }));
    const axisName = (a, fallback) => [a.label ?? (a.unit && !TIGHT.test(a.unit) ? null : fallback), a.unit && `(${a.unit})`].filter(Boolean).join(" ");

    let tableOpen = false;
    let tableAuto = d.table === true && !isBars; // there from the start, as long as they haven't opened or closed it
    let settled = "";
    let fitting = false;
    /** The largest type in which everything fits, looked for again; host.onSize stays quiet meanwhile. */
    function refit() {
      fitting = true;
      host.fit(null);
      fitting = false;
    }
    let shrunk = "";
    /** A sentence got longer than there is room for: what stands beside the plane moves closer together, and then the type gets smaller. */
    function crowded() {
      if (main.scrollHeight <= main.clientHeight + 1) return false;
      if (main.classList.contains("side") && !main.classList.contains("tight")) { main.classList.add("tight"); return true; }
      const now = `${settled}${verdict.textContent}${top.textContent}`;
      if (now === shrunk) return false;
      shrunk = now;
      refit();
      return true;
    }
    let fonts = 0; // counts up when a font has arrived: words measured before that are measured again
    function layout() {
      main.classList.toggle("mute", top.hidden);
      // What one moves and reads stands under the plane or beside it, whichever leaves the plane more room, each tried in the
      // type that fits it. It's settled for a size of the box, not again when a sentence gets longer, so nothing jumps about.
      const now = [main.clientWidth, main.clientHeight, fonts].join();
      if (isBars && now !== settled) {
        // Many bars with long names lie down, and each needs a line: the type gets smaller until they have it.
        settled = now;
        main.style.removeProperty("--least-plot");
        refit();
        const slot = (plot.offsetWidth - 2 * host.rem()) / d.bars.length;
        const lying = Math.max(...d.bars.map((b) => widthOf(b.name, host.rem() * 0.85))) > slot - 0.5 * host.rem();
        if (lying) main.style.setProperty("--least-plot", `${Math.max(6.5, d.bars.length * (task ? 1.2 : 1.05) + (named(d.y) ? 1.7 : 0.2) + (task ? 1.6 : 0.3)).toFixed(2)}rem`);
        refit();
      }
      if (letters.size && now !== settled) {
        settled = now;
        main.classList.remove("tight");
        measureFormulas();
        const room = (side) => {
          main.classList.toggle("side", side);
          nameSliders();
          refit();
          nameSliders();
          return Math.min(plot.offsetWidth - 3 * host.rem(), (plot.offsetHeight - 2.5 * host.rem()) * 1.35);
        };
        if (room(false) >= room(true)) room(false);
      }
      rem = host.rem();
      fitFormulas();
      // A table that would show only a line or two takes the plane's place instead, until it's closed.
      main.classList.remove("over");
      if (tableAuto) showTable(true);
      if (tableOpen) {
        const over = main.classList.contains("side") ? table.offsetHeight < 9 * rem : plot.offsetWidth < 19 * rem;
        // One that was there from the start stays closed instead, so the first thing they see is the graph.
        if (over && tableAuto) showTable(false);
        else main.classList.toggle("over", over);
      }
      const r = plot.getBoundingClientRect();
      const k = plot.offsetWidth ? r.width / plot.offsetWidth || 1 : 1; // the frame's own pixels
      size = { w: Math.max(40, Math.floor(r.width / k)), h: Math.max(40, Math.floor(r.height / k)) };
      wideWords = Math.max(7 * rem, size.w * 0.44);
      words.style.setProperty("--wide", `${r1(wideWords)}px`);
      svg.setAttribute("width", size.w);
      svg.setAttribute("height", size.h);
      svg.setAttribute("viewBox", `0 0 ${size.w} ${size.h}`);
      gutters();
    }
    /** The room the numbers on the axes need. It only follows the view in whole steps, so the plane doesn't shiver while it's dragged. */
    function gutters() {
      if (isBars) return;
      const small = rem * 0.8;
      // With nothing else at the top the few tools stand in the plane's own margin (graph.css, .bare.mute).
      const alone = !tools.hidden && main.classList.contains("bare") && main.classList.contains("mute") && !main.classList.contains("side");
      const t = (named(d.y) || bins || alone ? 1.7 : 0.6) * rem;
      topRoom = alone ? tools.offsetWidth + 0.5 * rem : 0;
      const b = (named(d.x) ? 2.7 : 1.65) * rem;
      const h = Math.max(20, size.h - t - b);
      const { step, list } = every(view.y0, view.y1, roomy(view.y0, view.y1, h, () => apartY(h), null, leastY));
      const wide = Math.max(1.4 * rem, ...list.map((v) => widthOf(tickText(v, step), small))) + 0.6 * rem;
      const l = Math.ceil(wide / 4) * 4;
      box = { l, t, w: Math.max(20, size.w - l - 0.9 * rem), h };
      if (square) {
        // The scale that shows all of x and all of y, the same on both.
        const s = Math.min(box.w / (range[1] - range[0]), box.h / (fitted[1] - fitted[0]));
        const mid = [(range[0] + range[1]) / 2, (fitted[0] + fitted[1]) / 2];
        const keep = range[0] === 0 && fitted[0] === 0; // both start at 0: they still do
        const next = keep ? { x0: 0, x1: box.w / s, y0: 0, y1: box.h / s }
          : { x0: mid[0] - box.w / s / 2, x1: mid[0] + box.w / s / 2, y0: mid[1] - box.h / s / 2, y1: mid[1] + box.h / s / 2 };
        if (!moved) view = next;
        home = next;
      }
      for (const [k2, v] of Object.entries({ x: box.l, y: box.t, width: box.w, height: box.h, rx: 0.25 * rem })) clipRect.setAttribute(k2, r1(v));
    }
    let topRoom = 0; // what the tools take of the line with the y axis's name
    const named = (a) => !!(a.label || (a.unit && !TIGHT.test(a.unit)));

    /* ---------- movement ---------- */

    let tween = null;
    const ease = (k) => 1 - (1 - k) ** 3;
    /** Runs step(0…1) over a moment. Out of sight there are no frames, so it's done at once. A new one ends the last at its end. */
    function animate(ms, step, done) {
      tween?.end();
      const finish = () => { tween = null; step(1); done?.(); };
      if (!host.visible) return finish();
      const start = performance.now();
      const mine = { end: () => { host.unframe(mine.id); finish(); } };
      const run = (now) => {
        const k = clamp((now - start) / ms, 0, 1);
        if (k >= 1) return finish();
        step(ease(k));
        mine.id = host.frame(run);
      };
      tween = mine;
      mine.id = host.frame(run);
    }
    host.onVisible((v) => { if (!v) tween?.end(); });

    let waiting = false;
    function redraw() {
      if (!host.visible) return draw();
      if (waiting) return;
      waiting = true;
      host.frame(() => { waiting = false; draw(); });
    }

    /* ---------- letters: sliders, and whatever stands at a letter in the drawing ---------- */

    const own = {}; // places that aren't a slider's: where the tangent touches, the ends of the area
    const inputs = new Map();
    /** A place written as a number is theirs to move; at a slider's letter, moving it moves the slider; at a formula, it follows. */
    function place(source, name, snap = snapX) {
      if (typeof source === "number") {
        own[name] = source;
        return { get: () => own[name], set: (v) => { own[name] = clamp(onStop(v, snap()), ...range); }, name };
      }
      if (letters.has(source)) return { get: () => at[source], set: (v) => setLetter(source, v), name: source };
      return { get: () => W.value(source), set: null, name };
    }
    function setLetter(id, v, exact = false) {
      const s = letters.get(id);
      if (!s) { at[id] = v; return; }
      at[id] = exact ? clamp(v, s.min, s.max) : P.snap(v, s.min, s.max, s.step);
      inputs.get(id)?.show();
    }
    for (const s of letters.values()) {
      const input = make("input");
      Object.assign(input, { type: "range", min: s.min, max: s.max, step: s.step, value: s.value });
      input.setAttribute("aria-label", s.label ?? s.id);
      const out = make("output");
      const letter = make("span", "letter");
      tex(letter, `$${M.nameTex(s.id)}$`);
      const name = s.label ? make("span", "name") : null;
      if (name) tex(name, s.label);
      const el = make("label", "slider", make("span", "who", letter, name), input, out);
      out.style.minWidth = `${Math.max(...[s.min, s.max, s.min + s.step].map((v) => withUnit(minus(P.fmt(v, P.decimalsOf(s.step))), s.unit).length)) * 0.62}em`;
      const show = () => {
        input.value = at[s.id];
        input.style.setProperty("--k", `${((at[s.id] - s.min) / (s.max - s.min)) * 100}%`);
        out.textContent = withUnit(letterText(s.id), s.unit);
      };
      inputs.set(s.id, { el, input, show, name, letter, out });
      input.addEventListener("input", () => { touched(); at[s.id] = Number(input.value); show(); redraw(); });
      input.addEventListener("change", () => letGo(s.id));
      show();
      sliders.append(el);
    }
    sliders.style.setProperty("--least", [...letters.values()].some((s) => s.label) ? "14rem" : "10rem");
    const touch = d.tangent && { on: byId.get(d.tangent.on), at: place(d.tangent.at, "tangent") };
    const chord = d.secant && { on: byId.get(d.secant.on), from: place(d.secant.from, "secant.from"), to: place(d.secant.to, "secant.to") };
    const shade = d.area && { ...d.area, f: byId.get(d.area.under), g: d.area.over ? byId.get(d.area.over) : null, a: place(d.area.from, "area.from"), b: place(d.area.to, "area.to") };
    const marks = (d.points ?? []).map((p) => {
      if (p.on) { const x = place(p.x, `${p.id}.x`); return { ...p, x, y: { get: () => byId.get(p.on).f(x.get()), set: null }, theirs: true }; }
      if (p.drag) {
        const axis = (a, snap) => ({ get: () => at[`${p.id}.${a}`], set: (v) => { at[`${p.id}.${a}`] = onStop(v, snap()); } });
        return { ...p, x: axis("x", snapX), y: axis("y", snapY), theirs: true };
      }
      const [x, y] = [p.x, p.y].map((v) => (typeof v === "number" ? { get: () => v, set: null } : place(v, null)));
      return { ...p, x, y, theirs: !!(x.set || y.set) };
    });
    const guides = (d.lines ?? []).map((l) => { const upright = l.x !== undefined && l.x !== null; const v = upright ? l.x : l.y; return { ...l, upright, at: typeof v === "number" ? { get: () => v, set: null } : place(v, null) }; });

    /* ---------- the task ---------- */

    const sketching = task?.do === "sketch";
    const matching = task?.do === "match";
    const placing = task?.do === "place";
    /** do: they're at it. seen: judged, and not there yet. done. */
    let phase = "do";
    let tries = 0;
    let inRow = 0;
    let hints = 0;
    let off = 0;
    let mistake = "";
    let solved = false;
    let verdictNow = null; // {text, kind: "good" | "miss" | "tip"}
    let why = null;
    let reveal = 1;
    const start = { ...at };
    const say = (text, kind = "tip") => { verdictNow = text ? { text, kind } : null; };

    /* what they draw */
    const COLUMNS = 160;
    const target = sketching && task.what !== "bars" ? byId.get(task.what) ?? dots.find((s) => s.id === task.what) : null;
    const isData = !!target?.points;
    const sorted = isData ? [...target.points].sort((p, q) => p[0] - q[0]) : null;
    const between = (pts, x) => {
      const i = pts.findIndex((p) => p[0] >= x);
      if (i < 0) return x <= pts.at(-1)[0] + 1e-9 ? pts.at(-1)[1] : NaN;
      if (i === 0) return x >= pts[0][0] - 1e-9 ? pts[0][1] : NaN;
      const [[xa, ya], [xb, yb]] = [pts[i - 1], pts[i]];
      return ya + ((yb - ya) * (x - xa)) / (xb - xa || 1);
    };
    const real = target ? (isData ? (x) => between(sorted, x) : (x) => clamp(target.f(x), home.y0 - (home.y1 - home.y0) * 0.02, home.y1 + (home.y1 - home.y0) * 0.02)) : null;
    let stretch = null; // where they draw, from and to
    const drawn = new Array(COLUMNS + 1).fill(NaN);
    let pencil = null; // {i, y}
    const columnX = (i) => stretch[0] + ((stretch[1] - stretch[0]) * i) / COLUMNS;
    if (target) {
      let [a, b] = isData ? [sorted[0][0], sorted.at(-1)[0]] : [task.from ?? range[0], task.to ?? range[1]];
      if (!isData) {
        const has = Array.from({ length: 401 }, (_, i) => a + ((b - a) * i) / 400).filter((x) => finite(target.f(x)));
        [a, b] = has.length > 1 ? [has[0], has.at(-1)] : [a, b];
      }
      stretch = [a, b];
    }
    const covered = () => drawn.filter(finite).length / drawn.length;
    /** Their line with its small gaps closed. */
    const theirs = () => {
      const pts = drawn.map((y, i) => [columnX(i), y]).filter((p) => finite(p[1]));
      return (x) => (!pts.length ? NaN : x <= pts[0][0] ? pts[0][1] : x >= pts.at(-1)[0] ? pts.at(-1)[1] : between(pts, x));
    };
    let hadAt = null; // where the hand was, also when that was beside the part they draw
    function drawTo(px, py, fresh) {
      const u = ((unX(px) - stretch[0]) / (stretch[1] - stretch[0])) * COLUMNS;
      const y = clamp(unY(py), view.y0, view.y1);
      const was = fresh ? null : hadAt;
      hadAt = { u, y };
      const inside = (v) => v >= -0.5 && v <= COLUMNS + 0.5;
      /** Its height where the hand went over the end of the part: what it does beyond doesn't bend the line. */
      const atEnd = (end) => was.y + ((y - was.y) * (end - was.u)) / (u - was.u);
      if (inside(u)) {
        if (was && !inside(was.u)) { const end = was.u < 0 ? 0 : COLUMNS; setPencil(end, atEnd(end), true); }
        setPencil(Math.round(clamp(u, 0, COLUMNS)), y, fresh || !pencil);
      } else if (was && (inside(was.u) || was.u < 0 !== u < 0)) {
        const ends = u < 0 ? [COLUMNS, 0] : [0, COLUMNS];
        if (!inside(was.u)) setPencil(ends[0], atEnd(ends[0]), true); // all the way across in one go
        setPencil(ends[1], atEnd(ends[1]));
      }
    }
    function setPencil(i, y, fresh = false) {
      const from = pencil && !fresh ? pencil : { i, y };
      const n = Math.abs(i - from.i);
      for (let k = 0; k <= n; k++) drawn[from.i + Math.sign(i - from.i) * k] = n ? from.y + ((y - from.y) * k) / n : y;
      pencil = { i, y };
      say(null);
      panel();
    }

    /* bars they guess */
    const guess = isBars ? d.bars.map(() => null) : null;

    const goalWith = matching && task.to !== "data" ? task.to : null;
    const movers = matching ? task.curves.map((id) => byId.get(id)) : [];
    /** Drawn as theirs: a curve they move, until it lies on the goal and is simply that curve; a line through dots stays theirs. */
    const isTheirs = (c) => movers.includes(c) && (phase !== "done" || !!fitTo);
    const fitTo = matching && task.to === "data" ? dots[0] : null;
    /** How far a curve is from the dots, on average. */
    const missOf = (c) => fitTo.points.reduce((s, [x, y]) => s + Math.abs(c.f(x) - y), 0) / fitTo.points.length;
    const squares = (c) => fitTo.points.reduce((s, [x, y]) => s + (c.f(x) - y) ** 2, 0);
    let bestFit = null;
    function best() {
      if (bestFit) return bestFit;
      const free = [...letters.values()].map((s) => ({ name: s.id, lo: s.min, hi: s.max }));
      for (const p of d.points ?? []) if (p.drag && !p.on) free.push({ name: `${p.id}.x`, lo: home.x0, hi: home.x1 }, { name: `${p.id}.y`, lo: home.y0, hi: home.y1 });
      const using = free.slice(0, 4);
      const all = (v) => Object.fromEntries(using.map((f, i) => [f.name, v[i]]));
      const { p, c } = M.least((v) => withLetters(all(v), () => squares(movers[0])), using.map((f) => [f.lo, f.hi]));
      bestFit = { at: all(p), squares: c, miss: withLetters(all(p), () => missOf(movers[0])) };
      return bestFit;
    }
    /** How far the moved curves are from the goal, on average over the view. */
    function distance() {
      if (fitTo) return missOf(movers[0]);
      const [lo, hi] = [home.y0 - (home.y1 - home.y0) * 0.05, home.y1 + (home.y1 - home.y0) * 0.05];
      let [sum, n] = [0, 0];
      for (const c of movers) {
        const xs = Array.from({ length: 121 }, (_, i) => home.x0 + ((home.x1 - home.x0) * i) / 120);
        const goal = withLetters(goalWith, () => xs.map((x) => c.f(x)));
        xs.forEach((x, i) => {
          const y = c.f(x);
          if (!finite(goal[i]) && !finite(y)) return;
          // Where only one of them has a value they are as far apart as can be.
          sum += finite(goal[i]) && finite(y) ? Math.abs(clamp(y, lo, hi) - clamp(goal[i], lo, hi)) : (home.y1 - home.y0) * 0.5;
          n++;
        });
      }
      return n ? sum / n : 0;
    }
    const fits = () => (fitTo
      ? Math.sqrt(squares(movers[0]) / fitTo.points.length) <= Math.sqrt(best().squares / fitTo.points.length) * 1.02 + (home.y1 - home.y0) * 0.006
      : off <= (home.y1 - home.y0) * 0.009);

    const both = (dx, dy, nearX, nearY) => [Math.abs(dx) > nearX && (dx > 0 ? WORDS.right_ : WORDS.left), Math.abs(dy) > nearY && (dy > 0 ? WORDS.up : WORDS.down)].filter(Boolean).join(WORDS.and);

    function finish(text, kind = "good") {
      phase = "done";
      // Where the question didn't give the formula away, it's said now.
      const formula = target && !isData && task.ask ? `$y=${formulaOf(target)}$` : null;
      say([text, formula].filter(Boolean).join(" "), kind);
      mistake = solved ? "they were shown it" : mistake || "no mistakes";
      host.state({ done: true, tries, mistake, ...(matching && { hints }) });
      if (!solved) host.mark("done");
    }
    function missedOnce(text, note) {
      phase = "seen";
      inRow++;
      mistake = `${mistake ? `${mistake}; ` : ""}try ${tries}: ${note}`.slice(-190);
      say(text, "miss");
      host.state({ tries, mistake });
      if (inRow >= 2 && !solved) { inRow = 0; host.mark("stuck"); }
    }

    /** Their drawing, bars or point against the real thing. */
    function check() {
      if (!task || phase !== "do") return;
      if (target) {
        if (covered() < 0.9) { say(WORDS.drawMore, "miss"); return panel(); }
        const mine = theirs();
        for (let i = 0; i <= COLUMNS; i++) if (!finite(drawn[i])) drawn[i] = mine(columnX(i));
        const xs = isData ? sorted.map((p) => p[0]) : drawn.map((_, i) => columnX(i));
        const tall = home.y1 - home.y0;
        const result = M.judgeSketch(xs, xs.map(mine), xs.map(real), tall);
        tries++;
        off = result.off;
        why = result.ok ? null : result.why;
        pencil = null;
        const unit = (v) => withUnit(rough(Math.abs(v), tall), d.y.unit);
        const across3 = (v) => { const r = rough(v, home.x1 - home.x0); return xUnit === "pi" ? `x = ${textX(v)}` : d.x.unit ? withUnit(r, d.x.unit) : d.x.label ? `${d.x.label} ${r}` : `x = ${r}`; };
        const up3 = (v) => withUnit(rough(v, tall), d.y.unit);
        const mine2 = (x, y) => `(${xUnit === "pi" ? textX(x) : rough(x, home.x1 - home.x0)}, ${rough(y, tall)})`;
        const w = why;
        if (result.ok) finish(off < tall * 0.002 ? WORDS.exact : WORDS.right(average(off)));
        else {
          const [text, note] = w.kind === "shift" ? [WORDS.shift(unit(w.by), w.by > 0), `right shape, ${unit(w.by)} too ${w.by > 0 ? "high" : "low"} everywhere`]
            : w.kind === "way" ? [WORDS.way(placeX(w.from), placeX(w.to), w.up), `went ${w.up ? "down" : "up"} from ${placeX(w.from)} to ${placeX(w.to)}, where it goes ${w.up ? "up" : "down"}`]
            : w.kind === "missing" ? [WORDS.missing(w.what, placeX(w.x), valueY(w.y, true)), `no turn at ${placeX(w.x)}, where it has its ${w.what === "max" ? "highest" : "lowest"} point`]
            : w.kind === "moved" ? [WORDS.moved(w.what, pairText(w.x, w.y), mine2(w.atX, w.atY)), `${w.what === "max" ? "highest" : "lowest"} point at ${mine2(w.atX, w.atY)} instead of ${pairText(w.x, w.y)}`]
            : w.kind === "extra" ? [WORDS.extra(across3(w.x)), `a turn at ${across3(w.x)} that isn't there`]
            : [WORDS.gap(across3(w.x), up3(w.you), up3(w.y)), `furthest off at ${across3(w.x)}: ${up3(w.you)} instead of ${up3(w.y)}`];
          missedOnce(w.kind === "shift" ? text : `${text} ${WORDS.off(average(off))}.`, note);
        }
        show();
      } else if (isBars) {
        if (guess.some((g) => g === null)) { say(WORDS.barsLeft(d.bars.filter((_, i) => guess[i] === null).slice(0, 3).map((b) => b.name).join(", ")), "miss"); return panel(); }
        const result = M.judgeBars(guess, d.bars.map((b) => b.value));
        tries++;
        off = result.off;
        why = result.why;
        const text = (v) => withUnit(num(v, barSpan(), true), d.y.unit);
        const name = (i) => d.bars[i].name;
        if (result.ok) finish(WORDS.right(text(off)));
        else if (why.kind === "order") missedOnce(WORDS.order(name(why.more), name(why.less)), `took ${name(why.less)} for more than ${name(why.more)}`);
        else missedOnce(WORDS.barGap(name(why.i), text(why.you), text(why.y)), `${name(why.i)} at ${text(why.you)} instead of ${text(why.y)}`);
        show();
      } else if (placing) {
        tries++;
        const near = [Math.max(snapX(), (home.x1 - home.x0) * 0.012), Math.max(snapY(), (home.y1 - home.y0) * 0.012)];
        const wrong = [];
        for (const [id, to] of Object.entries(task.to)) {
          const p = marks.find((m) => m.id === id);
          const spot = to.map((v) => W.value(v));
          const now = [p.x.get(), p.y.get()];
          const r = M.judgePlace(now, spot, ...near);
          if (!r.ok) wrong.push({ id, spot, now, ...r.why });
        }
        if (!wrong.length) {
          // The last pixel: into the place itself.
          for (const [id, to] of Object.entries(task.to)) movePoint(id, to.map((v) => W.value(v)));
          finish(WORDS.placed);
        } else {
          const w = wrong[0];
          why = w;
          const ways = both(w.dx, w.dy, ...near);
          const text = { swapped: WORDS.swapped, signs: WORDS.signs, signX: WORDS.signX, signY: WORDS.signY, onlyX: WORDS.heightRight(ways), onlyY: WORDS.alongRight(ways), both: WORDS.go(ways) }[w.kind];
          missedOnce(wrong.length > 1 || Object.keys(task.to).length > 1 ? `${w.id}: ${text}` : text, `${w.id} at ${pairText(...w.now)} instead of ${pairText(...w.spot)}${w.kind === "swapped" ? ", x and y swapped" : /^sign/.test(w.kind) ? ", a sign mixed up" : ""}`);
        }
      }
      panel();
      redraw();
    }
    /** The real curve draws itself over theirs, so the two can be compared as it goes. */
    function show() {
      reveal = 0;
      animate(isBars ? 420 : 760, (k) => { reveal = k; draw(); });
    }
    function movePoint(id, [x, y]) {
      const p = marks.find((m) => m.id === id);
      if (p.on) { own[`${id}.x`] = x; if (letters.has(p.x.name)) p.x.set(x); } else { at[`${id}.x`] = x; at[`${id}.y`] = y; }
    }

    function again() {
      if (!task) return;
      if (phase === "done") { tries = 0; mistake = ""; hints = 0; solved = false; stuckSaid = false; lastMove = { name: "", at: 0 }; }
      if (phase === "done" && target) drawn.fill(NaN);
      const restart = phase === "done";
      phase = "do";
      why = null;
      say(null);
      inRow = restart ? 0 : inRow;
      host.state({ done: false, tries, mistake, ...(matching && { hints }) });
      if (isBars && restart) guess.fill(null);
      panel();
      if (restart && (matching || placing)) glide(start);
      else redraw();
    }
    /** What it should be, without them: his, or theirs after two tries. */
    function solve() {
      if (!task || phase === "done") return;
      solved = true;
      if (target) { why = null; pencil = null; finish(WORDS.shown, "tip"); show(); }
      else if (isBars) { why = null; finish(WORDS.shown, "tip"); show(); }
      else if (placing) {
        const goal = {};
        for (const [id, to] of Object.entries(task.to)) { const spot = to.map((v) => W.value(v)); goal[`${id}.x`] = spot[0]; goal[`${id}.y`] = spot[1]; }
        glide(goal, () => { finish(WORDS.shown, "tip"); panel(); });
      } else glide(goalWith ?? best().at, () => { off = distance(); finish(fitTo ? WORDS.best(withUnit(num(off, spanY(), true), d.y.unit)) : WORDS.shown, "tip"); panel(); });
      panel();
    }
    /** The letter that is furthest from where it has to be, and which way it has to go. */
    let pointed = null;
    function hint() {
      if (!matching || phase !== "do") return;
      const goal = goalWith ?? best().at;
      let most = null;
      for (const [name, v] of Object.entries(goal)) {
        const s = letters.get(name);
        const wide = s ? s.max - s.min : name.endsWith(".x") ? home.x1 - home.x0 : home.y1 - home.y0;
        const gap = (v - at[name]) / wide;
        if (!most || Math.abs(gap) > Math.abs(most.gap)) most = { name, gap };
      }
      if (!most) return;
      hints++;
      host.state({ hints });
      pointed = most.name;
      const [id, axis] = most.name.split(".");
      if (axis) say(WORDS.movePoint(id, axis === "x" ? (most.gap > 0 ? WORDS.right_ : WORDS.left) : most.gap > 0 ? WORDS.up : WORDS.down));
      else say(most.gap > 0 ? WORDS.tooSmall(id) : WORDS.tooBig(id));
      panel();
      redraw();
    }
    /** Something was moved: what was said about the last place no longer holds. */
    function touched() {
      tween?.end();
      pointed = null;
      if (!task || phase === "done") return;
      if (phase === "seen" && placing) phase = "do";
      if (phase === "do" && verdictNow && !sketching) { say(null); why = null; panel(); }
    }
    let lastMove = { name: "", at: 0 };
    let stuckSaid = false;
    let offAtFirst = null;
    /** What is still wrong in a match, in words for him: "b is 4.4, it has to be 3.4". */
    function stillOff() {
      const goal = goalWith ?? best().at;
      return Object.entries(goal).filter(([name, v]) => {
        const s = letters.get(name);
        return Math.abs(at[name] - v) > (s ? Math.max(s.step * 0.51, (s.max - s.min) * 0.02) : 1e-6 + snapX() * 0.51);
      }).map(([name, v]) => `${name} is ${letterText(name, true)}, ${fitTo ? "best is about" : "it has to be"} ${minus(P.fmt(Number(v.toPrecision(3))))}`).join("; ");
    }
    /** They let go of a slider or a point. A row of arrow keys on the same one is one move. */
    function letGo(name = "") {
      if (!matching || phase !== "do") return;
      const now = performance.now();
      if (name !== lastMove.name || now - lastMove.at > 1200) tries++;
      lastMove = { name, at: now };
      off = distance();
      const fit = fits();
      mistake = fit ? "" : stillOff();
      if (!fit) host.state({ tries, off, mistake });
      if (!fit && !stuckSaid && (tries >= 8 || hints >= 3) && off > offAtFirst * 0.3) { stuckSaid = true; host.mark("stuck"); }
      if (fit) finish(fitTo ? WORDS.best(withUnit(num(off, home.y1 - home.y0, true), d.y.unit)) : WORDS.fits);
      panel();
      redraw();
    }
    /** Letters and places go to new values so the eye can follow: his set, a goal shown, a fresh start. */
    function glide(values, done) {
      const from = {};
      for (const name of Object.keys(values)) from[name] = name in at ? at[name] : name in own ? own[name] : 0;
      const put2 = (name, v, last) => {
        if (letters.has(name)) setLetter(name, v, !last || v === from[name]);
        else if (name in at) at[name] = v;
        else own[name] = v;
      };
      animate(620, (k) => {
        for (const [name, v] of Object.entries(values)) put2(name, k >= 1 ? v : from[name] + (v - from[name]) * k, k >= 1);
        draw();
      }, () => { done?.(); redraw(); });
    }

    /* ---------- the lines around the drawing ---------- */

    const formulaOf = (c, shown = false) => {
      const now = (name) => (shown && name in at ? letterText(name, true) : null);
      const paint = (t) => `\\textcolor{${YOU}}{${t}}`;
      const tree = c.kind === "fn" ? c.tree : M.parse(c.spec.f, W.ctx);
      // A letter is written in the colour of what they move, as its slider is.
      return M.toTex(tree, { now, paint: shown ? paint : (t) => t });
    };
    const letterful = (tree) => [...M.uses(tree)].some((n) => letters.has(n) || (n in at && n.includes(".")));
    const nameOf = (c) => (c.spec.label ? c.spec.label : `$${M.nameTex(c.id)}$`);
    let topNow = null;
    function headline() {
      let text = d.notice ?? "";
      // The question makes room for the insight once it's answered: the drawing keeps its size, and both can be seen together.
      const over = phase === "done" && !!text;
      if (task && !over) {
        const given = target && !isData ? `$y=${formulaOf(target)}$` : null;
        text = task.ask ?? (sketching ? (isBars ? WORDS.askBars : given ? WORDS.askSketchFormula(given) : WORDS.askSketchData)
          : matching ? (fitTo ? WORDS.askData : WORDS.askMatch)
          : WORDS.askPlace(Object.entries(task.to).map(([id, to]) => WORDS.askPlaceOne(`**${id}**`, `(${to.map((v, i) => { const n = W.value(v); return i ? textY(n, true) : textX(n, true); }).join(", ")})`)).join(WORDS.and)));
      }
      if (text === topNow) return;
      topNow = text;
      top.hidden = !text;
      top.classList.toggle("ask", !!task && !over);
      tex(top, text);
      top.classList.toggle("come", over);
    }
    const rows = new Map();
    /** How wide each formula with its numbers can get, in em, measured with the longest ones: its line keeps that much, so nothing moves while they do. */
    const widest = new Map();
    function measureFormulas() {
      const probe2 = make("span", "now");
      const holder = make("span", "formula", probe2);
      holder.style.cssText = "position:absolute;visibility:hidden";
      formulas.append(holder);
      const px = parseFloat(getComputedStyle(probe2).fontSize) || 16;
      for (const c of curves) {
        if (!(c.kind === "fn" && letterful(c.tree))) continue;
        const longest = (name) => {
          const s = letters.get(name);
          const all = s ? [s.min, s.max, s.min + s.step] : name in at && name.includes(".") ? [range[0], range[1], range[0] + snapX()] : null;
          return all && all.map((v) => minus(P.fmt(v, s ? P.decimalsOf(s.step) : 2))).sort((a, b) => b.length - a.length)[0].replace(/^−/, "");
        };
        tex(probe2, `$${curves.length === 1 ? "y=" : `${M.nameTex(c.id)}(x)=`}${M.toTex(c.tree, { now: longest })}$`);
        widest.set(c.id, probe2.offsetWidth / px + 0.2);
      }
      holder.remove();
    }
    function fitFormulas() {
      const room = formulas.clientWidth;
      for (const [key, e] of rows) {
        const em = widest.get(key);
        const now = e.el.children[2];
        if (!em) continue;
        const px = 1.02 * rem;
        const k = Math.min(1, (room - 2) / (em * px));
        now.style.fontSize = k < 1 ? `${k.toFixed(3)}em` : "";
        now.style.minWidth = `${em.toFixed(2)}em`;
      }
    }
    /** The names beside the sliders, with places to break a word that is longer than its line. */
    function nameSliders() {
      const r = host.rem();
      const side = main.classList.contains("side");
      for (const [id, i] of inputs) {
        if (!i.name) continue;
        const wide = side ? i.el.clientWidth - i.out.offsetWidth - i.letter.offsetWidth - 2 * r : 9.5 * r - i.letter.offsetWidth - 0.6 * r;
        const text = hyphened(letters.get(id).label, Math.max(3 * r, wide), 0.92 * r);
        if (i.said !== text) { i.said = text; tex(i.name, text); }
      }
    }
    function legend() {
      const list = [];
      const lone = curves.length === 1;
      for (const c of curves) {
        // The curve they draw is written out once it's there, unless the question names it already.
        if (hides(c) || (target === c && (!task.ask || lone))) continue;
        const own2 = c.kind === "fn" ? (lone ? "y=" : `${M.nameTex(c.id)}(x)=`) : "";
        const live = c.kind === "fn" && letterful(c.tree);
        list.push({ key: c.id, colour: isTheirs(c) ? "you" : c.hue[0], shape: "line", text: `$${own2}${formulaOf(c)}$`, now: live ? `$${main.classList.contains("tight") ? own2 : "="}${formulaOf(c, true)}$` : "" });
      }
      regions.forEach((r, i) => list.push({ key: `region${i}`, colour: r.hue[0], shape: "patch", text: `$${M.toTex(r.tree)}$`, now: "" }));
      for (const s of dots) if (s.label && s.label !== d.y.label && !(target === s && phase === "do")) list.push({ key: s.id, colour: s.hue[0], shape: s.line ? "line" : "dot", text: s.label, now: "" });
      const seen = new Set();
      for (const l of list) {
        seen.add(l.key);
        let e = rows.get(l.key);
        if (!e) {
          e = { el: make("span", "formula", make("i", ""), make("span", "text"), make("span", "now")), a: null, b: null };
          rows.set(l.key, e);
          formulas.append(e.el);
        }
        const [key, text, now] = e.el.children;
        key.className = `key ${l.shape} ${l.colour === "you" ? "you" : ""}`;
        key.style.color = l.colour === "you" ? "" : l.colour;
        if (e.a !== l.text) { e.a = l.text; tex(text, l.text); }
        if (e.b !== l.now) { e.b = l.now; tex(now, l.now); }
      }
      for (const [k, e] of rows) if (!seen.has(k)) { e.el.remove(); rows.delete(k); }
    }

    const ICON = { in: "M10 4v12M4 10h12", out: "M4 10h12", home: "M4 8V4h4M16 8V4h-4M4 12v4h4M16 12v4h-4", table: "M3.5 4.5h13v11h-13zM3.5 8.5h13M8 4.5v11" };
    const zoomOut = button("tool", WORDS.zoomOut, () => zoom(1.5), ICON.out);
    const zoomIn = button("tool", WORDS.zoomIn, () => zoom(1 / 1.5), ICON.in);
    const goHome = button("tool", WORDS.home, () => toHome(), ICON.home);
    const tableButton = button("tool", WORDS.table, () => openTable(!tableOpen), ICON.table);
    if (!isBars) tools.append(goHome, zoomOut, zoomIn);
    if (!isBars) tools.append(tableButton); // every bar already says its number
    else tools.hidden = true;

    const checkButton = button("btn", WORDS.check, () => check());
    const againButton = button("btn", WORDS.again, () => again());
    const quietButton = button("btn quiet", WORDS.clear, () => {
      if (phase === "done") return again();
      if (matching) return hint();
      if (placing) return solve();
      drawn.fill(NaN);
      guess?.fill(null);
      pencil = null;
      say(null);
      panel();
      redraw();
    });
    let panelNow = "";
    /** What the line under the drawing says, and its buttons. */
    function panel() {
      if (!task) return;
      const anything = target ? covered() > 0 : isBars ? guess.some((g) => g !== null) : false;
      const ready = target ? covered() >= 0.9 : isBars ? guess.every((g) => g !== null) : phase === "do";
      const shown = verdictNow ?? { kind: "tip", text: target ? (!anything ? WORDS.drawHint : ready ? WORDS.drawReady : WORDS.drawMore) : isBars ? WORDS.barsHint(guess.filter((g) => g !== null).length, guess.length) : matching ? WORDS.off(withUnit(num(off, home.y1 - home.y0), d.y.unit)) : WORDS.placeHint };
      const now = JSON.stringify([phase, shown, ready, anything, tries > 1]);
      if (now === panelNow) return;
      panelNow = now;
      const news = verdict.dataset.text !== shown.text;
      verdict.dataset.text = shown.text;
      verdict.className = `verdict${shown.kind === "tip" ? "" : ` said ${shown.kind}`}`;
      tex(verdict, shown.text);
      if (news && shown.kind !== "tip") { void verdict.offsetWidth; verdict.classList.add("come"); }
      const list = [];
      const quiet = (words2) => { quietButton.textContent = words2; list.push(quietButton); };
      if (phase === "done") quiet(sketching && !isBars ? WORDS.redraw : WORDS.restart);
      else if (matching) quiet(WORDS.hint);
      else if (phase === "seen" && !placing) list.push(againButton);
      else {
        if (placing ? tries > 1 : anything) quiet(placing ? WORDS.show : WORDS.clear);
        checkButton.setAttribute("aria-disabled", String(!ready));
        list.push(checkButton);
      }
      if (list.length !== buttons.childElementCount || list.some((b, i) => buttons.children[i] !== b)) {
        const had = buttons.contains(document.activeElement);
        buttons.replaceChildren(...list);
        if (had) list.at(-1).focus({ preventScroll: true });
      }
    }

    /* ---------- drawing the plane ---------- */

    const hides = (c) => target === c && phase === "do";
    const flags = { zeros: asked.includes("zeros"), extremes: asked.includes("extremes"), crossings: asked.includes("crossings") };
    let pins = []; // places they tapped: {curve, kind, x}
    let dot = null; // the place being read: {key, x, y?}
    let probe = null; // a point tried in a region
    let taken = []; // boxes with words in them already
    let stands = []; // where a point stands, [x, y, how bad it is to cover it]: his points weigh more than the small dots on a curve
    /** What it costs to lay a word there over points that they then can't see. */
    const hidden = (b) => stands.reduce((sum, [x, y, bad]) => sum + (x > b[0] - 0.15 * rem && x < b[2] + 0.15 * rem && y > b[1] - 0.15 * rem && y < b[3] + 0.15 * rem ? bad : 0), 0);
    let bodies = []; // the bars of a histogram: words lie better beside them than on them
    let held = null; // the handle in their hand
    let binAt = -1;

    const far = (py) => clamp(py, -20 * size.h, 21 * size.h);
    const path = (pts) => pts.map(([x, y], i) => `${i ? "L" : "M"}${r1(X(x))} ${r1(far(Y(y)))}`).join("");
    const across = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
    /** How badly a box would lie: out of the plane, over other words, over a curve. */
    function cost(b, overCurves = true) {
      const plane = [box.l, box.t, box.l + box.w, box.t + box.h];
      const area = (b[2] - b[0]) * (b[3] - b[1]);
      let c = (area - across(b, plane)) * 60;
      if (b[0] < X(0) && b[2] > X(0) && inX(0)) c += rem * 3;
      if (b[1] < Y(0) && b[3] > Y(0)) c += rem * 3;
      for (const t of taken) c += across(b, t) * 40;
      for (const t of bodies) c += across(b, t) * 4;
      c += hidden(b);
      if (overCurves) for (const curve of [...shownCurves, ...rulers]) {
        if (!curve.heights) continue;
        for (let px = b[0]; px <= b[2]; px += 4) {
          const y = curve.heights[Math.round((px - box.l) / 4)];
          if (y > b[1] - 2 && y < b[3] + 2) c += rem * 5;
        }
      }
      return c;
    }
    /** Puts words by a place: the first of these sides where they lie well, or else the best of them. */
    const SIDES = { ne: [1, -1], nw: [-1, -1], se: [1, 1], sw: [-1, 1], n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };
    function beside(key, className, text, px, py, { sides = "ne nw se sw n s e w", gap = 0.45, colour = null, or = [], free = false } = {}) {
      const e = label(key, className, text);
      let best = null;
      let n = 0;
      const had = lastAt.get(key); // where it stood: it stays there until that is clearly worse
      for (const [px2, py2, sides2] of [[px, py, sides], ...or]) sides2.split(" ").forEach((s, i) => {
        const [dx, dy] = SIDES[s];
        const g = gap * rem;
        const cx = px2 + dx * (e.w / 2 + (dy ? g * 0.6 : g));
        const cy = py2 + dy * (e.h / 2 + (dx ? g * 0.4 : g));
        const b = [cx - e.w / 2, cy - e.h / 2, cx + e.w / 2, cy + e.h / 2];
        const c = cost(b) + i * 3 - (had === n ? 60 : 0);
        if (!best || c < best.c) best = { c, cx, cy, b, n };
        n++;
      });
      // Words that can be left out are, before they lie on others.
      const off2 = free && taken.reduce((sum, t) => sum + across(best.b, t), 0) > e.w * e.h * 0.12;
      if (off2 !== !!e.away) { e.away = off2; e.el.style.visibility = off2 ? "hidden" : ""; }
      if (off2) return e;
      lastAt.set(key, best.n);
      const cx = clamp(best.cx, e.w / 2 + 1, Math.max(e.w / 2 + 1, size.w - e.w / 2 - 1));
      const cy = clamp(best.cy, e.h / 2 + 1, Math.max(e.h / 2 + 1, size.h - e.h / 2 - 1));
      moveTo(e, cx, cy, colour);
      taken.push([cx - e.w / 2, cy - e.h / 2, cx + e.w / 2, cy + e.h / 2]);
      return e;
    }

    const lastAt = new Map();
    let shownCurves = [];
    let sig = "";
    let everywhere = null; // where all the regions hold
    let foundFor = "";
    let rulers = []; // tangents and secants: words keep clear of them as of a curve
    function look(c) {
      if (c.kind === "relation") {
        c.runs = M.contour(c.f, view, Math.round(box.w / 7), Math.round(box.h / 7)).lines;
        c.breaks = [];
        c.heights = null;
        return;
      }
      Object.assign(c, M.sample(c.f, view.x0, view.x1, clamp(Math.round(box.w / 1.5), 60, 900), spanY()));
      // The last bit of a step that begins right at the edge is no more than a speck.
      c.runs = c.runs.filter((r) => X(r.at(-1)[0]) - X(r[0][0]) > 2 || Math.abs(Y(r.at(-1)[1]) - Y(r[0][1])) > 2);
      c.heights = Array.from({ length: Math.floor(box.w / 4) + 2 }, (_, i) => Y(c.f(unX(box.l + i * 4))));
    }
    /** Its zeros, turns and where it meets the y axis; and, once for all, where two curves cross. */
    function findings() {
      const out = [];
      for (const c of shownCurves) {
        if (c.kind !== "fn") continue;
        for (const x of M.zeros(c.f, view.x0, view.x1)) out.push({ curve: c, kind: "zero", x, y: 0 });
        for (const t of M.turns(c.f, c.runs, spanX(), spanY())) if (Math.abs(t.y) > spanY() * 1e-7) out.push({ curve: c, kind: t.kind, x: t.x, y: t.y });
        else for (const f of out) if (f.curve === c && f.kind === "zero" && Math.abs(f.x - t.x) < spanX() * 1e-5) f.also = t.kind;
        const y0 = c.f(0);
        if (inX(0) && finite(y0) && !out.some((f) => f.curve === c && Math.abs(f.x) < spanX() * 1e-6)) out.push({ curve: c, kind: "start", x: 0, y: y0 });
      }
      const fns = shownCurves.filter((c) => c.kind === "fn");
      for (let i = 0; i < fns.length; i++) for (let j = i + 1; j < fns.length; j++) {
        for (const x of M.zeros((v) => fns[i].f(v) - fns[j].f(v), view.x0, view.x1)) out.push({ curve: fns[i], with: fns[j], kind: "cross", x, y: fns[i].f(x) });
      }
      // A circle and a line: where the line's points are on the circle.
      for (const r of shownCurves) if (r.kind === "relation") for (const c of fns) for (const x of M.zeros((v) => r.f(v, c.f(v)), view.x0, view.x1)) out.push({ curve: c, with: r, kind: "cross", x, y: c.f(x) });
      // At a jump the ends say it all.
      const atJump = (f) => [f.curve, f.with].some((c) => c?.breaks.some((b) => Math.abs(b.x - f.x) < spanX() * 1e-6));
      return out.filter((f) => inView(f.x, f.y) && !atJump(f));
    }
    let found = [];
    const isShown = (f) => (flags.zeros && f.kind === "zero") || (flags.extremes && (f.kind === "max" || f.kind === "min" || f.also)) || (flags.crossings && f.kind === "cross");

    function drawGround() {
      put("ground", "plane", "rect", { class: "plane", x: r1(box.l), y: r1(box.t), width: r1(box.w), height: r1(box.h), rx: r1(0.25 * rem) });
      const small = rem * 0.8;
      const { x: xs, y: ys } = numbers();
      const grid = (list, sub, lo, hi, line) => {
        const out = [];
        for (let i = Math.ceil(lo / sub - 1e-9); i * sub <= hi + sub * 1e-9 && out.length < 400; i++) out.push(line(i * sub));
        return out.join("");
      };
      /** The fine lines cut a step into round parts, no closer together than one can tell apart. */
      const subOf = (t, unit, perPx, least) => {
        const parts = unit === "pi" || unit === "deg" ? [2] : /^2/.test(String(Number(t.step.toPrecision(1)) / 10 ** Math.floor(Math.log10(t.step) + 1e-9))) ? [4, 2] : [5, ...(/^1/.test(String(Number(t.step.toPrecision(1)) / 10 ** Math.floor(Math.log10(t.step) + 1e-9))) ? [2] : [])];
        return t.step / (parts.find((n) => t.step / n / perPx >= 0.42 * rem && t.step / n >= least) ?? 1);
      };
      const up = (x) => `M${r1(X(x))} ${r1(box.t)}V${r1(box.t + box.h)}`;
      const flat = (y) => `M${r1(box.l)} ${r1(Y(y))}H${r1(box.l + box.w)}`;
      put("grid", "fine", "path", { class: "fine", d: grid(xs, subOf(xs, xUnit, spanX() / box.w, leastX), view.x0, view.x1, up) + grid(ys, subOf(ys, null, spanY() / box.h, leastY), view.y0, view.y1, flat) });
      put("grid", "grid", "path", { class: "gridline", d: xs.list.map(up).join("") + ys.list.map(flat).join("") });
      const zero = (inX(0) ? up(0) : "") + (view.y0 <= 0 && view.y1 >= 0 ? flat(0) : "");
      put("axes", "zero", "path", { class: "axis", d: zero });
      const base = box.t + box.h + 1.18 * rem;
      const r = reading(); // its numbers stand on the axes, and need the room
      const dotAt = r && inX(r.x) ? { x: X(r.x), half: (widthOf(valueX(r.x), small, 600) + 0.8 * rem) / 2, y: inView(r.x, r.y) ? Y(r.y) : NaN } : null;
      xs.list.forEach((x, i) => {
        const text = tickText(x, xs.step, xUnit);
        const half = widthOf(text, small) / 2;
        if (dotAt && Math.abs(X(x) - dotAt.x) < half + dotAt.half) return;
        put("numbers", `x${i}`, "text", { class: "tick", x: r1(clamp(X(x), half + 1, size.w - half - 1)), y: r1(base), "text-anchor": "middle", "font-size": r1(small) }, text);
      });
      ys.list.forEach((y, i) => {
        if (dotAt && Math.abs(Y(y) - dotAt.y) < 1.15 * rem) return;
        put("numbers", `y${i}`, "text", { class: "tick", x: r1(box.l - 0.45 * rem), y: r1(Y(y) + 0.28 * rem), "text-anchor": "end", "font-size": r1(small) }, tickText(y, ys.step));
      });
      // A name with words stands beside the numbers; a bare letter at the end of its axis, as in a book.
      const nameX = axisName(d.x, "x");
      const nameY = bins && !named(d.y) ? WORDS.count : axisName(d.y, "y");
      const sized = (text, room) => rem * 0.85 * Math.min(1, room / widthOf(text, rem * 0.85, 500)); // a long name in a small box
      if (named(d.x)) put("numbers", "xname", "text", { class: "axis-name", x: r1(box.l + box.w), y: r1(base + 1.2 * rem), "text-anchor": "end", "font-size": r1(sized(nameX, box.l + box.w - 2)) }, nameX);
      else {
        const y = clamp(Y(0), box.t + 1.6 * rem, box.t + box.h) - 0.45 * rem;
        put("numbers", "xname", "text", { class: "axis-name letter", x: r1(box.l + box.w - 0.4 * rem), y: r1(y), "text-anchor": "end", "font-size": r1(rem) }, nameX);
        taken.push([box.l + box.w - 1.1 * rem, y - 0.6 * rem, box.l + box.w, y + 0.2 * rem]);
      }
      if (named(d.y) || bins) put("numbers", "yname", "text", { class: "axis-name", x: r1(Math.max(2, box.l - Math.min(box.l - 2, 2 * rem))), y: r1(box.t - 0.7 * rem), "font-size": r1(sized(nameY, size.w - 4 - topRoom)) }, nameY);
      else {
        const x = clamp(X(0), box.l, box.l + box.w - 1.2 * rem) + 0.45 * rem;
        put("numbers", "yname", "text", { class: "axis-name letter", x: r1(x), y: r1(box.t + 0.85 * rem), "font-size": r1(rem) }, nameY);
        taken.push([x, box.t, x + 0.7 * rem, box.t + 1.1 * rem]);
      }
    }

    function drawRegions() {
      regions.forEach((r, i) => {
        if (r.sig !== sig) { r.look = M.contour(r.F, view, Math.round(box.w / 7), Math.round(box.h / 7)); r.sig = sig; }
        const look2 = r.look;
        put("fills", `r${i}`, "path", { class: "region", d: look2.fill.map((p) => `${path(p)}Z`).join(""), fill: r.hue[0], opacity: regions.length > 1 ? 0.1 : 0.16 });
        put("lines", `r${i}`, "path", { class: "edge", d: look2.lines.map(path).join(""), stroke: r.hue[0], "stroke-dasharray": r.strict.every(Boolean) ? `${r1(0.5 * rem)} ${r1(0.35 * rem)}` : null });
      });
      if (regions.length > 1) {
        // Where all of them hold at once is what the question is about.
        if (everywhere?.sig !== sig) everywhere = { ...M.contour((x, y) => Math.min(...regions.map((r) => r.F(x, y))), view, Math.round(box.w / 7), Math.round(box.h / 7)), sig };
        const all = everywhere;
        put("fills", "all", "path", { class: "region all", d: all.fill.map((p) => `${path(p)}Z`).join("") });
        const text = regions.length > 2 ? WORDS.allHold : WORDS.bothHold;
        const e = label("all", "holds", text);
        e.el.style.visibility = "hidden";
        if (all.deep === undefined) all.deep = deepest((x, y) => regions.every((r) => r.F(x, y) > 0), e.w / 2 + 0.3 * rem, e.h / 2 + 0.2 * rem);
        // A basket being tried says itself which rules hold.
        if (all.deep && !probe) { e.el.style.visibility = ""; moveTo(e, ...all.deep); taken.push([all.deep[0] - e.w / 2, all.deep[1] - e.h / 2, all.deep[0] + e.w / 2, all.deep[1] + e.h / 2]); }

      }
    }

    /** The middle of the widest place where `holds`, with room for words of this half size, in pixels; null where there is none. */
    function deepest(holds, halfW, halfH) {
      const [cols, rows] = [40, 26];
      const [cw, ch] = [box.w / cols, box.h / rows];
      const grid = Array.from({ length: rows }, (_, j) => Array.from({ length: cols }, (_, i) => holds(unX(box.l + (i + 0.5) * cw), unY(box.t + (j + 0.5) * ch))));
      let best = null;
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        if (!grid[j][i]) continue;
        // How many times larger than the words the free room around this cell is.
        let k = 0;
        for (let grown = true; grown && k < 12; ) {
          const [a, b] = [Math.ceil(((k + 1) * halfW) / cw), Math.ceil(((k + 1) * halfH) / ch)];
          grown = i - a >= 0 && i + a < cols && j - b >= 0 && j + b < rows;
          for (let q = -b; grown && q <= b; q++) for (let p = -a; p <= a; p++) if (!grid[j + q][i + p]) { grown = false; break; }
          if (grown) k += 0.5;
        }
        if (k && (!best || k > best.k)) best = { k, at: [box.l + (i + 0.5) * cw, box.t + (j + 0.5) * ch] };
      }
      return best?.at ?? null;
    }

    function drawBins() {
      const w = 1; // half of the gap between two
      bins.forEach((b, i) => {
        const [l, r] = [X(b.from) + w, X(b.to) - w];
        const [t, base] = [Y(b.y), Y(0)];
        if (r < box.l || l > box.l + box.w) return;
        bodies.push([l, t, r, base]);
        put("fills", `b${i}`, "rect", { class: `bar${binAt === i ? " on" : ""}`, x: r1(l), y: r1(t), width: r1(Math.max(1, r - l)), height: r1(Math.max(0, base - t)), rx: r1(Math.min(3, (r - l) / 4)) });
      });
      const b = bins[binAt];
      if (b) beside("bin", "pin", `**${d.histogram.density ? b.count : num(b.count, 1000)}** ${valueX(b.from, true)} – ${valueX(b.to, true)}`, (X(b.from) + X(b.to)) / 2, Y(b.y), { sides: "n ne nw" });
    }

    function drawArea() {
      const { f, g } = shade;
      if (hides(f)) return;
      const [a, b] = [shade.a.get(), shade.b.get()];
      const under = g ? g.f : () => 0;
      const n = 200;
      const pts = Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n).filter((x) => finite(f.f(x)) && finite(under(x)));
      const strips = (shade.strips ?? null) === null ? null : clamp(Math.round(W.value(shade.strips)), 1, 400);
      const whole = M.integral(f.f, under, a, b);
      shade.value = whole;
      if (pts.length > 1) put("fills", "area", "path", { class: "area", d: `${path([...pts.map((x) => [x, f.f(x)]), ...pts.reverse().map((x) => [x, under(x)])])}Z`, fill: f.hue[0], opacity: strips ? 0.1 : 0.2 });
      let words2 = `${WORDS.area} **${num(whole, Math.max(Math.abs(whole), 1e-6) * 2, true)}**`;
      if (strips) {
        let [sum, shape] = [0, ""];
        const w = (b - a) / strips;
        for (let i = 0; i < strips; i++) {
          const x = a + i * w;
          const [top2, low] = [f.f(x), under(x)];
          if (!finite(top2) || !finite(low)) continue;
          sum += (top2 - low) * w;
          shape += `M${r1(X(x))} ${r1(far(Y(low)))}V${r1(far(Y(top2)))}H${r1(X(x + w))}V${r1(far(Y(low)))}Z`;
        }
        shade.sum = sum;
        put("fills", "strips", "path", { class: "strips", d: shape, fill: f.hue[0], stroke: f.hue[0] });
        words2 = `${WORDS.strips(strips)} **${num(sum, Math.max(Math.abs(sum), 1e-6) * 2, true)}**, ${words2}`;
      }
      if (shade.label) words2 = `${shade.label} ${words2.replace(`${WORDS.area} `, "")}`;
      if (!pts.length) return;
      // The number goes into the area where it is highest, or beside it when it is too low to hold a word.
      const e = label("area", "sum", words2);
      let bestAt = null;
      for (const k of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]) {
        const x = a + (b - a) * k;
        const [p, q] = [clamp(Y(f.f(x)), box.t, box.t + box.h), clamp(Y(under(x)), box.t, box.t + box.h)];
        const tall = Math.abs(p - q);
        if (!finite(tall)) continue;
        const cx = clamp(X(x), box.l + e.w / 2 + 2, box.l + box.w - e.w / 2 - 2);
        // Lower down or higher up in the same place, where it covers no point.
        for (const up of tall > e.h * 1.3 ? [0, -0.25, 0.25] : [0]) {
          const y = (p + q) / 2 + up * Math.max(0, tall - e.h * 1.3);
          const good = tall - Math.abs(up) * 4 - (hidden([cx - e.w / 2, y - e.h / 2, cx + e.w / 2, y + e.h / 2]) ? tall * 0.6 : 0);
          if (!bestAt || good > bestAt.good * 1.25 || (bestAt.good <= 0 && good > bestAt.good)) bestAt = { tall, good, x, y };
        }
      }
      if (bestAt && bestAt.tall > e.h * 1.3 && Math.abs(X(b) - X(a)) > e.w * 0.9) {
        const cx = clamp(X(bestAt.x), box.l + e.w / 2 + 2, box.l + box.w - e.w / 2 - 2);
        moveTo(e, cx, bestAt.y);
        taken.push([cx - e.w / 2, bestAt.y - e.h / 2, cx + e.w / 2, bestAt.y + e.h / 2]);
      } else beside("area", "sum", words2, X((a + b) / 2), Math.min(...[a, (a + b) / 2, b].map((x) => clamp(Y(f.f(x)), box.t, box.t + box.h)).filter(finite)), { sides: "n ne nw s se sw" });
    }

    function drawGuides() {
      const line = (key, cls, upright, v) => put("lines", key, "path", { class: cls, d: upright ? `M${r1(X(v))} ${r1(box.t)}V${r1(box.t + box.h)}` : `M${r1(box.l)} ${r1(Y(v))}H${r1(box.l + box.w)}` });
      const has = guides.filter((g) => g.upright).map((g) => g.at.get());
      for (const c of shownCurves) {
        if (c.kind !== "fn") continue;
        const g = M.gaps(c.tree, c.f, W.env, view.x0, view.x1, spanY());
        g.asymptotes.forEach((x, i) => { if (!has.some((h) => Math.abs(h - x) < spanX() * 1e-3)) line(`as${c.id}${i}`, "asymptote", true, x); });
        g.holes.forEach((h, i) => { if (inView(h.x, h.y)) put("ends", `h${c.id}${i}`, "circle", { class: "open", cx: r1(X(h.x)), cy: r1(Y(h.y)), r: r1(0.28 * rem), stroke: c.hue[0] }); });
        // At a jump, the full end is the one that counts.
        const jumps = c.breaks.filter((b) => !b.pole && !b.end);
        if (jumps.length <= 14) jumps.forEach((b, i) => {
          const v = c.f(M.tidy(b.x, spanX() * 1e-9));
          for (const [side, y] of [["l", b.left], ["r", b.right]]) if (inView(b.x, y) && !(side === "r" && b.x > view.x1 - spanX() * 1e-3) && !(side === "l" && b.x < view.x0 + spanX() * 1e-3)) {
            const full = Math.abs(v - y) < Math.abs(b.left - b.right) * 1e-3;
            put("ends", `j${c.id}${i}${side}`, "circle", { class: full ? "full" : "open", cx: r1(X(b.x)), cy: r1(Y(y)), r: r1(0.24 * rem), stroke: c.hue[0], fill: full ? c.hue[0] : null });
          }
        });
      }
      guides.forEach((g, i) => {
        const v = g.at.get();
        if (!finite(v) || (g.upright ? !inX(v) : v < view.y0 || v > view.y1)) return;
        line(`g${i}`, "guide", g.upright, v);
        g.px = g.upright ? [X(v), box.t + box.h * 0.1] : [box.l + box.w * 0.94, Y(v)];
        const text = g.label ?? (g.at.set ? `$${g.upright ? "x" : "y"}=${g.upright ? textX(v, true) : textY(v, true)}$` : null);
        if (text) beside(`g${i}`, "note", text, g.upright ? X(v) : box.l + box.w * 0.99, g.upright ? box.t + 0.1 * rem : Y(v), {
          sides: g.upright ? "se sw" : "nw sw", gap: 0.35, or: g.upright ? [[X(v), box.t + box.h * 0.99, "ne nw"]] : [[box.l + box.w * 0.01, Y(v), "ne se"], [box.l + box.w * 0.55, Y(v), "ne se"]],
        });
      });
    }

    const lineOf = (key, c, cls = "") => put("curves", key, "path", { class: `curve ${cls}`, d: c.runs.map(path).join(""), stroke: c.hue[0], "stroke-dasharray": c.spec.dash ? `${r1(0.55 * rem)} ${r1(0.4 * rem)}` : null });
    function theirLine(key, dPath, layer = "curves") {
      // Two names of its own: a line that was a plain curve before would otherwise keep its place under the edge.
      put(layer, `${key}-edge`, "path", { class: "yours-edge", d: dPath });
      put(layer, `${key}-core`, "path", { class: "yours", d: dPath });
    }
    function drawCurves() {
      if (goalWith) {
        for (const c of movers) {
          const ghost = { ...c };
          withLetters(goalWith, () => look(ghost));
          c.goal = ghost;
          if (phase !== "done" && ghost.heights) rulers.push({ heights: ghost.heights });
          if (phase !== "done") {
            // What is still between the two shrinks as they come together.
            const xs = Array.from({ length: 161 }, (_, i) => view.x0 + (spanX() * i) / 160);
            const goal = withLetters(goalWith, () => xs.map((x) => c.f(x)));
            const ok = xs.map((x, i) => [x, c.f(x), goal[i]]).filter((p) => finite(p[1]) && finite(p[2]));
            if (ok.length > 2) put("fills", `gap${c.id}`, "path", { class: "between", d: `${path([...ok.map((p) => [p[0], p[1]]), ...ok.reverse().map((p) => [p[0], p[2]])])}Z` });
            put("curves", `goal${c.id}`, "path", { class: "curve goal", d: ghost.runs.map(path).join(""), stroke: c.hue[0], "stroke-dasharray": `${r1(0.55 * rem)} ${r1(0.42 * rem)}` });
          }
        }
      }
      for (const c of shownCurves) {
        if (isTheirs(c)) theirLine(`c${c.id}`, c.runs.map(path).join(""));
        else if (c === target && reveal < 1) lineOf(`c${c.id}`, { ...c, runs: upTo(c.runs) });
        else lineOf(`c${c.id}`, c);
      }
    }
    /** The part of a line that has been drawn so far, from the left. */
    const upTo = (runs) => {
      const end = stretch[0] + (stretch[1] - stretch[0]) * reveal;
      return runs.map((r) => r.filter((p) => p[0] <= end)).filter((r) => r.length > 1);
    };

    function drawDots() {
      for (const s of dots) {
        if (s === target && phase === "do") continue;
        const end = s === target ? stretch[0] + (stretch[1] - stretch[0]) * reveal : Infinity;
        const pts = s.points.filter((p) => p[0] <= end + 1e-9);
        if (s.line || s === target) put("curves", `${s.id}line`, "path", { class: "curve thin", d: path(s.line ? pts : [...pts].sort((p, q) => p[0] - q[0])), stroke: s.hue[0] });
        const r = (s.points.length > 80 ? 0.2 : 0.3) * rem;
        const seen = pts.filter((p) => inView(...p));
        if (!s.line || s.points.length <= 40) put("data", s.id, "path", { class: "dots", d: seen.map(([x, y]) => `M${r1(X(x) - r)} ${r1(Y(y))}a${r1(r)} ${r1(r)} 0 1 0 ${r1(2 * r)} 0a${r1(r)} ${r1(r)} 0 1 0 ${r1(-2 * r)} 0`).join(""), fill: s.hue[0] });
        if (s.line && s !== target) {
          const inOrder = [...s.points].sort((p, q) => p[0] - q[0]);
          rulers.push({ of: s, heights: Array.from({ length: Math.floor(box.w / 4) + 2 }, (_, i) => Y(between(inOrder, unX(box.l + i * 4)))) });
        } else if (seen.length <= 60) for (const [x, y] of seen) taken.push([X(x) - r, Y(y) - r, X(x) + r, Y(y) + r]);
      }
      if (fitTo) {
        // From each dot to the line: these are what they make as short as they can.
        const c = movers[0];
        put("lines", "misses", "path", { class: "misses", d: fitTo.points.filter(([x]) => finite(c.f(x))).map(([x, y]) => `M${r1(X(x))} ${r1(Y(y))}V${r1(far(Y(c.f(x))))}`).join("") });
      }
    }

    function drawSketch() {
      if (!target) return;
      if (phase === "do") {
        // What is still to be drawn is tinted; the tint goes as they draw.
        let [shape, from] = ["", null];
        for (let i = 0; i <= COLUMNS + 1; i++) {
          const open = i <= COLUMNS && !finite(drawn[i]);
          if (open && from === null) from = Math.max(0, i - 1);
          if (!open && from !== null) { const to = Math.min(i, COLUMNS); shape += `M${r1(X(columnX(from)))} ${r1(box.t)}H${r1(X(columnX(to)))}V${r1(box.t + box.h)}H${r1(X(columnX(from)))}Z`; from = null; }
        }
        put("fills", "todo", "path", { class: "todo", d: shape });
      }
      const pieces = [];
      drawn.forEach((y, i) => { if (!finite(y)) return; if (i && finite(drawn[i - 1])) pieces.at(-1).push([columnX(i), y]); else pieces.push([[columnX(i), y]]); });
      if (phase !== "do") {
        const mine = theirs();
        const end = stretch[0] + (stretch[1] - stretch[0]) * reveal;
        const xs = drawn.map((_, i) => columnX(i)).filter((x) => x <= end && finite(real(x)));
        if (pieces.length && xs.length > 1) put("fills", "off", "path", { class: `off${phase === "done" ? " good" : ""}`, d: `${path([...xs.map((x) => [x, mine(x)]), ...xs.reverse().map((x) => [x, real(x)])])}Z` });
      }
      // A hand's line, a little smoothed.
      const soft = pieces.map((p) => p.map(([x, y], i) => [x, p.length < 5 ? y : (p[Math.max(0, i - 2)][1] + p[Math.max(0, i - 1)][1] + y + p[Math.min(p.length - 1, i + 1)][1] + p[Math.min(p.length - 1, i + 2)][1]) / 5]));
      if (soft.length) theirLine("sketch", soft.map(path).join(""), "over");
      if (phase === "do" && interactive() && (pencil || !drawn.some(finite))) {
        const [x, y] = pencil ? [columnX(pencil.i), pencil.y] : [columnX(4), (view.y0 + view.y1) / 2];
        put("marks", "pencil", "circle", { class: "pencil", cx: r1(X(x)), cy: r1(Y(y)), r: r1(0.5 * rem) });
      }
      if (phase !== "do" && reveal >= 1 && pieces.length) {
        const i = [0.16, 0.84, 0.5].map((k) => Math.round(k * COLUMNS)).sort((p, q) => Math.abs(Y(drawn[q]) - Y(real(columnX(q)))) - Math.abs(Y(drawn[p]) - Y(real(columnX(p)))))[0];
        const above = drawn[i] > real(columnX(i));
        beside("yours", "tag", WORDS.yours, X(columnX(i)), Y(drawn[i]), { sides: above ? "n ne nw e w" : "s se sw e w" });
      }
      if (why && reveal >= 1) drawWhy();
    }
    /** What the reason speaks of, in the drawing. */
    function drawWhy() {
      const arrow = (x1, y1, x2, y2) => {
        const long = Math.hypot(x2 - x1, y2 - y1);
        if (long < 1.1 * rem) return;
        const [ux, uy] = [(x2 - x1) / long, (y2 - y1) / long];
        const gap = 0.45 * rem;
        const [ax, ay, bx, by] = [x1 + ux * gap, y1 + uy * gap, x2 - ux * gap, y2 - uy * gap];
        const head = P.arrowHead(ax, ay, bx, by, 0.6 * rem);
        put("marks", "arrow", "path", { class: "arrow", d: `M${r1(ax)} ${r1(ay)}L${r1(bx)} ${r1(by)}M${r1(head[1][0])} ${r1(head[1][1])}L${r1(bx)} ${r1(by)}L${r1(head[2][0])} ${r1(head[2][1])}` });
      };
      const spot = (key, x, y, cls) => put("marks", key, "circle", { class: cls, cx: r1(X(x)), cy: r1(Y(clamp(y, view.y0, view.y1))), r: r1(0.3 * rem) });
      const w = why;
      if (w.kind === "way") {
        put("fills", "way", "rect", { class: "way", x: r1(X(w.from)), y: r1(box.t), width: r1(X(w.to) - X(w.from)), height: r1(box.h) });
      } else if (w.kind === "moved") {
        spot("theirs", w.atX, w.atY, "spot theirs");
        spot("its", w.x, w.y, "spot its");
        arrow(X(w.atX), Y(w.atY), X(w.x), Y(w.y));
        beside("its", "pin", pairText(w.x, w.y), X(w.x), Y(w.y), { sides: w.what === "max" ? "n ne nw" : "s se sw" });
      } else {
        spot("theirs", w.x, w.you, "spot theirs");
        spot("its", w.x, w.y, "spot its");
        arrow(X(w.x), Y(w.you), X(w.x), Y(clamp(w.y, view.y0, view.y1)));
        if (w.kind === "missing") beside("its", "pin", pairText(w.x, w.y), X(w.x), Y(w.y), { sides: w.what === "max" ? "n ne nw" : "s se sw" });
        else beside("its", "pin", withUnit(rough(Math.abs(w.you - w.y), spanY()), d.y.unit), X(w.x), (Y(w.you) + Y(w.y)) / 2, { sides: "e w" });
      }
    }

    function drawSlopes() {
      const through = (key, x, y, m) => {
        const [xa, xb] = [view.x0, view.x1];
        rulers.push({ heights: Array.from({ length: Math.floor(box.w / 4) + 2 }, (_, i) => Y(y + m * (unX(box.l + i * 4) - x))) });
        put("over", key, "path", { class: "ruler", d: `M${r1(X(xa))} ${r1(far(Y(y + m * (xa - x))))}L${r1(X(xb))} ${r1(far(Y(y + m * (xb - x))))}` });
      };
      const unit = d.x.unit && d.y.unit ? `${d.y.unit}/${d.x.unit}` : null;
      const legs = (key, xa, ya, xb, yb) => {
        put("over", key, "path", { class: "legs", d: `M${r1(X(xa))} ${r1(far(Y(ya)))}H${r1(X(xb))}V${r1(far(Y(yb)))}` });
        const down2 = yb < ya;
        beside(`${key}x`, "leg", num(Math.abs(xb - xa), spanX(), true), (X(xa) + X(xb)) / 2, Y(ya), { sides: down2 ? "n s" : "s n", gap: 0.15 });
        beside(`${key}y`, "leg", num(yb - ya, spanY(), true), X(xb), (Y(ya) + clamp(Y(yb), box.t, box.t + box.h)) / 2, { sides: xb > xa ? "e" : "w", gap: 0.2 });
      };
      const slopeText = (m) => `${WORDS.slope} **${withUnit(num(m, Math.max(spanY() / spanX(), Math.abs(m)) * 4, true), unit)}**`;
      const slopeAt = (f, x) => { const m = M.derivative(f, x, 1, W.env.h); return finite(m) ? M.tidy(m, (spanY() / spanX()) * 1e-7) : NaN; };
      if (touch && !hides(touch.on)) {
        const x = touch.at.get();
        const y = touch.on.f(x);
        const m = slopeAt(touch.on.f, x);
        touch.slope = m;
        if (finite(y) && finite(m)) through("tangent", x, y, m);
        else if (inView(x, y)) beside("slope", "tagged", WORDS.noSlope, X(x), Y(y), { gap: 0.9 });
        if (inView(x, y) && finite(m)) {
          const run = M.niceStep(spanX() / 9, xUnit) * (x + spanX() / 5 > view.x1 ? -1 : 1);
          if (Math.abs(Y(y + m * run) - Y(y)) > 0.8 * rem) legs("rise", x, y, x + run, y + m * run);
          beside("slope", "tagged", slopeText(m), X(x), Y(y), { gap: 0.9, sides: m >= 0 ? "nw n se w" : "ne n sw e" });
        }
      }
      if (chord && !hides(chord.on)) {
        const [a, b] = [chord.from.get(), chord.to.get()];
        const [ya, yb] = [chord.on.f(a), chord.on.f(b)];
        // The two points on top of each other: the secant has become the tangent.
        const one = Math.abs(b - a) < spanX() * 1e-6;
        const m = one ? slopeAt(chord.on.f, a) : (yb - ya) / (b - a);
        chord.slope = m;
        if (finite(ya) && finite(yb) && finite(m)) {
          through("secant", a, ya, m);
          if (!one && Math.abs(X(b) - X(a)) > 1.4 * rem && Math.abs(Y(yb) - Y(ya)) > 0.8 * rem) legs("chord", a, ya, b, yb);
          if (inX((a + b) / 2)) beside("slope2", "tagged", slopeText(m), (X(a) + X(b)) / 2, (Y(ya) + Y(yb)) / 2, { gap: 0.9, sides: m >= 0 ? "nw n w se" : "ne n e sw" });
        }
      }
    }

    function drawFindings() {
      const crowd = (c) => found.filter((f) => f.curve === c).length > 18;
      pins = pins.map((p) => {
        // A place that was tapped goes along when the curve moves.
        const near = found.filter((f) => f.curve === p.curve && f.kind === p.kind && f.with === p.with).sort((a, b) => Math.abs(a.x - p.x) - Math.abs(b.x - p.x))[0];
        return near && Math.abs(near.x - p.x) < spanX() * 0.2 ? { ...p, x: near.x, near } : { ...p, near: null };
      });
      found.forEach((f, i) => {
        f.pinned = pins.some((p) => p.near === f);
        f.on = f.pinned || isShown(f);
        if (!f.on && crowd(f.curve)) return;
        put("marks", `f${f.curve.id}${f.kind}${i}`, "circle", { class: `found${f.on ? " on" : ""}${hover === f ? " hover" : ""}`, cx: r1(X(f.x)), cy: r1(Y(f.y)), r: r1((f.on || hover === f ? 0.34 : 0.23) * rem), style: `--c: ${f.curve.hue[0]}` });
      });
      // What they tapped comes first, then the rest while there is room. A lot of zeros say only where on the axis they are.
      const said2 = found.filter((f) => f.on || hover === f).sort((a, b) => (b.pinned || hover === b ? 1 : 0) - (a.pinned || hover === a ? 1 : 0));
      const many = said2.length > 6;
      said2.slice(0, 24).forEach((f) => beside(`f${f.curve.id}${f.with?.id ?? ""}${f.kind}${found.indexOf(f)}`, "pin", many && f.kind === "zero" && !f.pinned && hover !== f ? textX(f.x, true) : pairText(f.x, f.y), X(f.x), Y(f.y), { free: !f.pinned && hover !== f, sides: f.kind === "max" || f.also === "max" ? "n ne nw e w s" : f.kind === "min" || f.also === "min" ? "s se sw e w n" : "ne nw se sw n s" }));
    }

    function drawNames() {
      // On the curve, where there is room: near its right end if it can be, and where it was, while it's fine there.
      if (!matching && curves.length + dots.length + regions.length < 2 && !curves.some((c) => c.spec.label)) return;
      for (const c of shownCurves) {
        if (c === target && reveal < 1) continue;
        const text = isTheirs(c) ? WORDS.yours : nameOf(c);
        if (!c.spec.label && shownCurves.length < 2 && !isTheirs(c)) continue;
        nameLine(`n${c.id}`, isTheirs(c) ? "tag" : "name", text, c, c.hue[1]);
        if (c.goal && phase !== "done") nameLine(`goal${c.id}`, "name", WORDS.goal, c.goal, c.hue[1]);
      }
      if (dots.length > 1) for (const r of rulers) if (r.of?.label) nameLine(`n${r.of.id}`, "name", r.of.label, { kind: "fn", heights: r.heights }, r.of.hue[1]);
    }
    function nameLine(key, cls, text, c, colour) {
      const e = label(key, cls, text);
      const spots = [];
      if (c.kind === "fn") {
        for (let i = 0; i < 25; i++) {
          const k = Math.round((box.w * (0.97 - i * 0.0385)) / 4);
          const py = c.heights[k];
          if (py >= box.t && py <= box.t + box.h) spots.push([box.l + k * 4, py, i]);
        }
      } else for (const run of c.runs) for (let i = 0; i < run.length; i += Math.max(1, Math.floor(run.length / 16))) spots.push([X(run[i][0]), Y(run[i][1]), i / 40]);
      let best = null;
      const had = lastAt.get(key);
      for (const [px, py, i] of spots) for (const s of ["n", "s", "nw", "ne", "se", "sw"]) {
        const [dx, dy] = SIDES[s];
        const cx = px + dx * (e.w / 2 + 0.2 * rem);
        const cy = py + dy * (e.h / 2 + 0.35 * rem);
        const b = [cx - e.w / 2 - 0.3 * rem, cy - e.h / 2 - 1, cx + e.w / 2 + 0.3 * rem, cy + e.h / 2 + 1];
        const same = had && had.s === s && Math.abs(had.i - i) < 0.5;
        const v = cost(b) + i * 7 + (s === "n" ? 0 : 4) - (same ? 70 : 0);
        if (!best || v < best.v) best = { v, cx, cy, b, s, i };
      }
      if (!best) { e.el.style.visibility = "hidden"; e.hiddenNow = true; return; }
      if (e.hiddenNow) { e.el.style.visibility = ""; e.hiddenNow = false; }
      lastAt.set(key, best);
      taken.push(best.b);
      moveTo(e, best.cx, best.cy, cls === "tag" ? null : colour);
    }

    /** The place being read: its lines run to both axes, and the numbers stand on the axes. */
    const chip = (key, text, px, py, side) => {
      const f = rem * 0.8;
      const w = widthOf(text, f, 600) + 0.7 * rem;
      const h = 1.3 * rem;
      const x = side === "x" ? clamp(px - w / 2, 1, size.w - w - 1) : Math.max(1, px - w - 0.2 * rem);
      const y = side === "x" ? py + 0.12 * rem : clamp(py - h / 2, 1, size.h - h - 1);
      put("numbers", `${key}-chip`, "rect", { class: "chip", x: r1(x), y: r1(y), width: r1(w), height: r1(h), rx: r1(0.25 * rem) });
      put("numbers", key, "text", { class: "chip-text", x: r1(x + w / 2), y: r1(y + h / 2 + 0.29 * rem), "text-anchor": "middle", "font-size": r1(f) }, text);
    };
    function reading() {
      if (!dot) return null;
      const c = byId.get(dot.key);
      if (c && (hides(c) || !shownCurves.includes(c))) return null;
      return { x: dot.x, y: dot.y !== undefined ? dot.y : c ? c.f(dot.x) : NaN, c };
    }
    function drawReading() {
      const r = reading();
      if (r) {
        const [px, py] = [X(r.x), Y(r.y)];
        if (inX(r.x)) chip("rx", valueX(r.x), px, box.t + box.h, "x");
        if (inView(r.x, r.y)) {
          put("read", "hairs", "path", { class: "hairs", d: `M${r1(px)} ${r1(py)}V${r1(box.t + box.h)}M${r1(px)} ${r1(py)}H${r1(box.l)}` });
          put("read", "dot", "circle", { class: "dot", cx: r1(px), cy: r1(py), r: r1(0.36 * rem) });
          chip("ry", valueY(r.y), box.l, py, "y");
        } else if (inX(r.x)) put("read", "hairs", "path", { class: "hairs", d: `M${r1(px)} ${r1(box.t)}V${r1(box.t + box.h)}` });
      }
      if (probe && regions.length) {
        const all = regions.map((g) => !!g.holds(probe.x, probe.y));
        put("read", "probe", "circle", { class: `dot ${all.every(Boolean) ? "yes" : "no"}`, cx: r1(X(probe.x)), cy: r1(Y(probe.y)), r: r1(0.36 * rem) });
        beside("probe", "pin lines", `**${pairText(probe.x, probe.y)}**${regions.map((g, i) => `\n${all[i] ? "✓" : "✕"}${NB}$${M.toTex(g.tree)}$`).join("")}`, X(probe.x), Y(probe.y));
      }
    }

    /* ---------- things to take hold of ---------- */

    const grips = new Map();
    function grip(key, x, y, { move, name, cls = "" }) {
      if (!interactive() || !finite(x) || !finite(y)) return;
      const [px, py] = [X(x), Y(y)];
      if (px < box.l - 2 || px > box.l + box.w + 2 || py < box.t - 2 || py > box.t + box.h + 2) return;
      gripAt(key, px, py, { move, name, cls, text: pairText(x, y), at: [x, y] });
    }
    function gripAt(key, px, py, cfg) {
      const e = put("handles", key, "g", { class: `grip ${cfg.cls}${held === key ? " held" : ""}`, transform: `translate(${r1(px)} ${r1(py)})`, tabindex: 0, role: "slider", "aria-label": cfg.name, "aria-valuetext": cfg.text });
      if (e.fresh) {
        e.el.append(svgEl("circle", { class: "hit" }), svgEl("circle", { class: "under" }), svgEl("circle", { class: "knob" }));
        e.el.dataset.grip = key;
        e.el.addEventListener("keydown", (ev) => nudge(ev, key));
        e.el.addEventListener("keyup", (ev) => { if (/^Arrow/.test(ev.key)) letGo(key); });
      }
      if (e.rem !== rem) {
        e.rem = rem;
        const [hit, under, knob] = e.el.children;
        hit.setAttribute("r", r1(1.25 * rem));
        for (const c of [under, knob]) c.setAttribute("r", r1(0.5 * rem));
        under.setAttribute("cy", r1(0.15 * rem));
      }
      taken.push([px - 0.42 * rem, py - 0.42 * rem, px + 0.42 * rem, py + 0.55 * rem]);
      grips.set(key, { ...cfg, px, py });
    }
    function nudge(ev, key) {
      if (isBars && (ev.key === "Enter" || ev.key === " ")) { // it belongs where it is
        ev.preventDefault();
        const i = Number(key.slice(3));
        setGuess(i, guess[i] ?? clamp(0, ...barView));
        return redraw();
      }
      const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[ev.key];
      const g = grips.get(key);
      if (!way || !g) return;
      ev.preventDefault();
      touched();
      g.move(...g.at, way, ev.shiftKey ? 10 : 1);
      redraw();
    }
    const stepped = (v, way, by, s) => (way ? onStop(v, s) + way * by * s : v);
    /** What moves with a place: {x, y} each something to get and maybe set. Arrow keys go one stop at a time. */
    const mover = (x, y) => (wx, wy, way = null, by = 1) => {
      const next = (p, w, i, s) => { if (p?.set && (!way || way[i])) { const l = letters.get(p.name); p.set(way ? (l ? p.get() + way[i] * by * l.step : stepped(p.get(), way[i], by, s)) : w); } };
      next(x, wx, 0, snapX());
      next(y, wy, 1, snapY());
    };
    function drawGrips() {
      const names = [];
      for (const p of marks) { const [px, py] = [X(p.x.get()), Y(p.y.get())]; if (finite(px) && finite(py)) taken.push([px - 0.4 * rem, py - 0.4 * rem, px + 0.4 * rem, py + 0.4 * rem]); }
      marks.forEach((p) => {
        const [x, y] = [p.x.get(), p.y.get()];
        if (!finite(x) || !finite(y) || !inView(x, y)) return;
        const [px, py] = [X(x), Y(y)];
        const wrong = placing && phase === "seen" && why?.id === p.id;
        if (p.theirs) grip(p.id, x, y, { name: p.label ?? p.id, move: mover(p.x, p.y), cls: wrong ? "missed" : placing && phase === "done" ? "right" : "" });
        if (!p.theirs || !interactive()) put("marks", `p${p.id}`, "circle", { class: "point", cx: r1(px), cy: r1(py), r: r1(0.36 * rem) });
        const text = p.label ?? (p.theirs ? p.id : null);
        // Where it is, while it's in their hand; in a task, once they've said that's the place.
        if (wrong || (!placing && held === p.id)) beside(`at${p.id}`, "pin", pairText(x, y), px, py, { gap: 0.8, sides: "se sw ne nw s n" });
        if (text) names.push(() => beside(`p${p.id}`, `name dark${marks.length > 7 ? " narrow" : ""}`, text, px, py, { gap: p.theirs ? 0.75 : 0.5 }));
      });
      // Among many points the first ones take the room of the last, so each finds its place again once all of them stand.
      const boxes = names.map((put3) => { put3(); return taken.at(-1); });
      for (let round = 0; round < 2 && names.length > 5; round++) names.forEach((put3, i) => { taken.splice(taken.indexOf(boxes[i]), 1); put3(); boxes[i] = taken.at(-1); });
      if (touch?.at.set && !hides(touch.on)) grip("tangent", touch.at.get(), touch.on.f(touch.at.get()), { name: WORDS.slope, move: mover(touch.at, null) });
      if (chord && !hides(chord.on)) for (const [k, p] of [["secant.from", chord.from], ["secant.to", chord.to]]) if (p.set) grip(k, p.get(), chord.on.f(p.get()), { name: WORDS.slope, move: mover(p, null) });
      if (shade && !hides(shade.f)) for (const [k, p] of [["area.from", shade.a], ["area.to", shade.b]]) {
        const x = p.get();
        const base = clamp(0, view.y0, view.y1);
        if (inX(x) && finite(shade.f.f(x))) put("over", k, "path", { class: "limit", d: `M${r1(X(x))} ${r1(Y(shade.g ? clamp(shade.g.f(x), view.y0, view.y1) : base))}V${r1(far(Y(shade.f.f(x))))}` });
        if (p.set) grip(k, x, shade.g && finite(shade.g.f(x)) ? clamp(shade.g.f(x), view.y0, view.y1) : base, { name: WORDS.area, move: mover(p, null) });
      }
      guides.forEach((g, i) => {
        if (!g.at.set || !g.px) return;
        const v = g.at.get();
        grip(`line${i}`, g.upright ? v : unX(g.px[0]), g.upright ? unY(g.px[1]) : v, { name: g.label ?? g.at.name, move: g.upright ? mover(g.at, null) : (wx, wy, way, by) => mover(null, g.at)(wx, wy, way, by), cls: "small" });
      });
    }

    /* ---------- bars ---------- */

    const barSpan = () => barView[1] - barView[0];
    let barView = isBars ? (d.y.range ?? M.fitRange(d.bars.map((b) => b.value), { base: true })) : [0, 1];
    let barBoxes = [];
    let across2 = false; // rows instead of columns, when the names need the room
    function drawBars() {
      const n = d.bars.length;
      const small = rem * 0.85;
      const reads = !!task; // while they guess they need the numbers on the axis; otherwise each bar says its own
      const nameW = d.bars.map((b) => widthOf(b.name, small));
      const longest = Math.max(...nameW);
      const valueText = (v) => withUnit(num(v, barSpan(), true), named(d.y) && !TIGHT.test(d.y.unit ?? "") && !MONEY.test(d.y.unit ?? "") ? null : d.y.unit);
      const { step, list } = ticks(barView[0], barView[1], reads ? 5 : 1);
      const tickW = reads ? Math.max(...list.map((v) => widthOf(tickText(v, step), rem * 0.8))) + 0.6 * rem : 0.3 * rem;
      across2 = longest > (size.w - tickW - rem) / n - 0.5 * rem;
      const title = named(d.y) ? 1.5 * rem : 0;
      if (across2) {
        const l = Math.min(size.w * (n > 8 ? 0.56 : 0.42), longest + 0.9 * rem);
        const room = Math.max(...d.bars.map((b) => widthOf(valueText(b.value), rem * 0.9, 600))) + 0.9 * rem;
        box = { l, t: title + 0.2 * rem, w: size.w - l - (reads ? 0.9 * rem : room), h: size.h - title - 0.2 * rem - (reads ? 1.6 * rem : 0.3 * rem) };
      } else {
        const t = title + (reads ? 0.7 : 1.5) * rem;
        box = { l: tickW, t, w: size.w - tickW - 0.5 * rem, h: size.h - t - 2 * rem };
      }
      for (const [k, v] of Object.entries({ x: box.l, y: box.t, width: box.w, height: box.h })) clipRect.setAttribute(k, r1(v));
      const V = (v) => (across2 ? box.l + ((v - barView[0]) / barSpan()) * box.w : box.t + box.h - ((v - barView[0]) / barSpan()) * box.h);
      // Two or three bars stand together in the middle, not at the ends of a wide box.
      const slot = across2 ? box.h / n : Math.min(box.w / n, 9 * rem);
      const first = across2 ? box.t : box.l + (box.w - slot * n) / 2;
      const thick = Math.min(slot * 0.62, across2 ? 3 * rem : 4.5 * rem);
      if (reads) {
        put("ground", "plane", "rect", { class: "plane", x: r1(box.l), y: r1(box.t), width: r1(box.w), height: r1(box.h), rx: 3 });
        put("grid", "grid", "path", { class: "gridline", d: list.map((v) => (across2 ? `M${r1(V(v))} ${r1(box.t)}V${r1(box.t + box.h)}` : `M${r1(box.l)} ${r1(V(v))}H${r1(box.l + box.w)}`)).join("") });
        list.forEach((v, i) => put("numbers", `v${i}`, "text", across2 ? { class: "tick", x: r1(V(v)), y: r1(box.t + box.h + 1.1 * rem), "text-anchor": "middle", "font-size": r1(rem * 0.8) } : { class: "tick", x: r1(box.l - 0.45 * rem), y: r1(V(v) + 0.28 * rem), "text-anchor": "end", "font-size": r1(rem * 0.8) }, tickText(v, step)));
      }
      if (title) put("numbers", "yname", "text", { class: "axis-name", x: r1(across2 ? box.l : 2), y: r1(0.95 * rem), "font-size": r1(rem * 0.85) }, axisName(d.y, ""));
      barBoxes = [];
      if (across2) nameRows(slot, small);
      const known2 = phase !== "do" || !sketching;
      d.bars.forEach((b, i) => {
        const mid = first + slot * (i + 0.5);
        const rect = (key, cls, v, layer = "bars") => {
          const [p, q] = [V(0), V(v)].sort((a, z) => a - z);
          put(layer, key, "rect", { class: cls, x: r1(across2 ? p : mid - thick / 2), y: r1(across2 ? mid - thick / 2 : p), width: r1(across2 ? q - p : thick), height: r1(across2 ? thick : q - p), rx: 3 });
        };
        barBoxes.push(across2 ? [box.l, mid - slot / 2, box.l + box.w, mid + slot / 2] : [mid - slot / 2, box.t, mid + slot / 2, box.t + box.h]);
        const g = guess?.[i] ?? null;
        const its = b.value * (sketching ? reveal : 1);
        if (sketching && phase === "do") {
          // A bar still to be pulled shows where it can go.
          if (g === null) put("fills", `todo${i}`, "rect", { class: "todo", x: r1(across2 ? box.l : mid - thick / 2), y: r1(across2 ? mid - thick / 2 : box.t), width: r1(across2 ? box.w : thick), height: r1(across2 ? thick : box.h) });
          else rect(`g${i}`, "guessed", g);
        }
        if (known2) rect(`b${i}`, `bar${binAt === i ? " on" : ""}`, its);
        if (sketching && phase !== "do" && g !== null) {
          const at2 = V(g);
          const long = thick / 2 + 0.3 * rem;
          const dPath = across2 ? `M${r1(at2)} ${r1(mid - long)}V${r1(mid + long)}` : `M${r1(mid - long)} ${r1(at2)}H${r1(mid + long)}`;
          put("over", `cap${i}-edge`, "path", { class: "yours-edge", d: dPath });
          put("over", `cap${i}`, "path", { class: "yours", d: dPath });
        }
        if (known2 && reveal >= 1) {
          const e = label(`v${i}`, "value", valueText(b.value));
          const end = V(b.value);
          // Clear of their mark, when that lies just past the end of the bar.
          const cap = g !== null && phase !== "do" ? V(g) : null;
          const neg = b.value < 0 ? -1 : 1;
          const near = cap !== null && (across2 ? (cap - end) * neg > -4 && (cap - end) * neg < e.w + 0.6 * rem : (end - cap) * neg > -4 && (end - cap) * neg < e.h + 0.5 * rem);
          const from = near ? cap : end;
          if (across2) moveTo(e, Math.min(from + neg * (e.w / 2 + 0.4 * rem), size.w - e.w / 2 - 1), mid);
          else moveTo(e, mid, from - neg * (e.h / 2 + 0.2 * rem));
        }
        const name = label(`name${i}`, across2 ? "bar-name row" : "bar-name", across2 ? hyphened(b.name, box.l - 0.8 * rem, small) : b.name);
        if (across2) {
          moveTo(name, box.l - 0.5 * rem - name.w / 2, mid);
        } else moveTo(name, mid, box.t + box.h + 1.25 * rem);
        if (why && ((why.kind === "order" && (why.more === i || why.less === i)) || (why.kind === "gap" && why.i === i))) name.el.classList.add("called");
        else name.el.classList.remove("called");
        if (sketching && phase === "do") {
          const v = g ?? clamp(0, ...barView);
          gripAt(`bar${i}`, across2 ? V(v) : mid, across2 ? mid : V(v), {
            name: b.name, cls: g === null ? "fresh" : "", text: valueText(v), at: [i, v],
            move: (_, wy, way, by = 1) => setGuess(i, way ? v + (way[0] + way[1]) * by * stop(barSpan()) : wy),
          });
        }
      });
      put("axes", "base", "path", { class: "axis", d: across2 ? `M${r1(V(0))} ${r1(box.t)}V${r1(box.t + box.h)}` : `M${r1(box.l)} ${r1(V(0))}H${r1(box.l + box.w)}` });
    }
    /** The names of bars that lie, all in one size: the largest in which each has all its lines in its own row. */
    let namedFor = "";
    function nameRows(slot, small) {
      const now = `${box.l}|${slot}|${rem}|${fonts}|${size.w}`;
      if (now === namedFor) return;
      namedFor = now;
      const els = d.bars.map((b, i) => label(`name${i}`, "bar-name row", hyphened(b.name, box.l - 0.8 * rem, small)));
      for (let px = 0.85; ; px -= 0.05) {
        for (const e of els) Object.assign(e.el.style, { maxWidth: `${r1(box.l - 0.6 * rem)}px`, fontSize: `${px.toFixed(2)}rem` });
        for (const e of els) [e.w, e.h] = [e.el.offsetWidth, e.el.offsetHeight];
        if (px <= 0.5 || els.every((e) => e.h <= Math.max(slot, 0.6 * rem))) return;
      }
    }
    function setGuess(i, v) {
      guess[i] = clamp(onStop(v, stop(barSpan())), ...barView);
      say(null);
      panel();
    }
    const barValueAt = (px, py) => (across2 ? barView[0] + ((px - box.l) / box.w) * barSpan() : barView[0] + ((box.t + box.h - py) / box.h) * barSpan());

    /* ---------- the whole drawing ---------- */

    const interactive = () => host.interactive;
    let hover = null;
    function draw() {
      if (host.failed) return;
      stamp++;
      grips.clear();
      taken = [];
      bodies = [];
      stands = [];
      rulers = [];
      headline();
      if (isBars) drawBars();
      else {
        gutters();
        shownCurves = curves.filter((c) => !hides(c));
        // Curves and regions are worked out again when the view or a letter has changed, not for a pointer that goes over them.
        sig = JSON.stringify([view, box, at]);
        for (const c of shownCurves) if (c.sig !== sig) { look(c); c.sig = sig; }
        if (matching && phase === "do") { off = distance(); offAtFirst ??= off; panel(); }
        if (drawn.some(finite)) rulers.push({ heights: Array.from({ length: Math.floor(box.w / 4) + 2 }, (_, i) => { const k = Math.round(((unX(box.l + i * 4) - stretch[0]) / (stretch[1] - stretch[0])) * COLUMNS); return drawn[k] === undefined ? NaN : Y(drawn[k]); }) });
        const now = `${sig}${phase}${shownCurves.length}`;
        if (now !== foundFor) { foundFor = now; found = matching && phase !== "done" ? [] : findings(); }
        for (const f of found) stands.push([X(f.x), Y(f.y), 600]);
        for (const p of marks) { const at2 = [X(p.x.get()), Y(p.y.get())]; if (at2.every(finite)) stands.push([...at2, 8000]); }
        for (const s of dots) if (!s.line && !(s === target && phase === "do") && s.points.length <= 60) for (const q of s.points) stands.push([X(q[0]), Y(q[1]), 3000]);
        drawGround();
        if (regions.length) drawRegions();
        if (bins) drawBins();
        if (shade) drawArea();
        drawGuides();
        drawCurves();
        drawDots();
        drawSketch();
        drawGrips();
        drawSlopes();
        drawFindings();
        drawReading();
        drawNames();
      }
      sweep();
      for (const [id, i] of inputs) i.el.classList.toggle("pointed", pointed === id);
      legend();
      if (tableOpen) fillTable();
      if (crowded()) { layout(); return draw(); }
      report();
    }

    /* ---------- the table ---------- */

    let tableNow = "";
    function showTable(on) {
      tableOpen = on;
      table.hidden = !on;
      main.classList.toggle("tabled", on);
      tableButton.setAttribute("aria-pressed", String(on));
      if (on) fillTable();
    }
    function openTable(on) {
      if (on === tableOpen || isBars) return;
      tableAuto = false;
      showTable(on);
      layout();
      draw();
    }
    function fillTable() {
      const xName = d.x.label ?? "$x$";
      let head;
      let body;
      if (bins && !curves.length) {
        head = [axisName(d.x, "$x$"), d.y.label ?? WORDS.count];
        body = bins.map((b) => ({ cells: [`${textX(b.from, true)} – ${textX(b.to, true)}`, String(b.count)] }));
      } else {
        const fns = shownCurves.filter((c) => c.kind === "fn");
        const shown = dots.filter((s) => !(s === target && phase === "do"));
        const xs = shown.length ? [...new Set(shown.flatMap((s) => s.points.map((p) => p[0])))].sort((a, b) => a - b).slice(0, 60)
          : ticks(view.x0, view.x1, 11, xUnit).list;
        head = [axisName({ ...d.x, label: xName }, "$x$"), ...shown.map((s) => s.label ?? d.y.label ?? "$y$"), ...fns.map((c) => (fns.length === 1 && !shown.length && !c.spec.label ? "$y$" : nameOf(c)))];
        body = xs.map((x) => ({ x, key: fns[0]?.id ?? null, cells: [textX(x, true), ...shown.map((s) => { const p = s.points.find((q) => q[0] === x); return p ? textY(p[1], true) : ""; }), ...fns.map((c) => textY(c.f(x), true))] }));
      }
      const at2 = dot ? body.reduce((b, r, i) => (r.x !== undefined && (b < 0 || Math.abs(r.x - dot.x) < Math.abs(body[b].x - dot.x)) ? i : b), -1) : -1;
      const now = JSON.stringify([head, body, at2]);
      if (now === tableNow) return;
      tableNow = now;
      const cell = (tag, text) => { const c = make(tag, null); tex(c, text); return c; };
      const t = make("table", null, make("thead", null, make("tr", null, ...head.map((h) => cell("th", h)))), make("tbody", null, ...body.map((r, i) => {
        const row = make("tr", i === at2 ? "on" : null, ...r.cells.map((c) => cell("td", c)));
        if (r.key) row.addEventListener("click", () => {
          dot = { key: r.key, x: r.x, stays: true };
          if (main.classList.contains("over")) return openTable(false); // the place is shown in the plane under it
          redraw();
        });
        return row;
      })));
      const top2 = table.scrollTop;
      table.replaceChildren(t);
      table.scrollTop = top2;
    }

    /* ---------- the view moves ---------- */

    function limit(v) {
      const [w, h] = [v.x1 - v.x0, v.y1 - v.y0];
      const [hw, hh] = [home.x1 - home.x0, home.y1 - home.y0];
      return w > hw * 1e-5 && w < hw * 1e4 && h > hh * 1e-5 && h < hh * 1e4 ? v : null;
    }
    function setView(v) {
      const next = limit(v);
      if (!next) return;
      view = next;
      moved = true;
      tools.classList.add("moved");
      tools.hidden = false;
      redraw();
    }
    const scaled = (v, k, x, y) => ({ x0: x + (v.x0 - x) * k, x1: x + (v.x1 - x) * k, y0: y + (v.y0 - y) * k, y1: y + (v.y1 - y) * k });
    function goTo(next, done) {
      const from = view;
      animate(240, (k) => {
        const mix = (a, b) => a + (b - a) * k;
        view = k >= 1 ? next : { x0: mix(from.x0, next.x0), x1: mix(from.x1, next.x1), y0: mix(from.y0, next.y0), y1: mix(from.y1, next.y1) };
        draw();
      }, done);
    }
    function zoom(k) {
      tween?.end();
      const r = reading();
      // Towards what they are reading, or else the curve in the middle, so there is still something to see closer up.
      const mid = [(view.x0 + view.x1) / 2, (view.y0 + view.y1) / 2];
      const there = shownCurves.filter((c) => c.kind === "fn").map((c) => c.f(mid[0])).filter((v) => inView(mid[0], v)).sort((a, b) => Math.abs(a - mid[1]) - Math.abs(b - mid[1]))[0];
      const [x, y] = r && inView(r.x, r.y) ? [r.x, r.y] : [mid[0], there ?? mid[1]];
      const next = limit(scaled(view, k, x, y));
      if (!next) return;
      moved = true;
      tools.classList.add("moved");
      tools.hidden = false;
      goTo(next);
    }
    function toHome() {
      tween?.end();
      tools.classList.remove("moved");
      goTo(home, () => { moved = false; });
    }

    /* ---------- hands ---------- */

    /** A place under a pointer, as exact as it is written: at "6.00" the height is the one at 6, not at 6.003. */
    const readable = (near) => near && (near.y !== undefined || !finite(near.x) ? near : { ...near, x: clamp(Number(near.x.toFixed(clamp(Math.ceil(-Math.log10(spanX() / 250)), 0, 8))), view.x0, view.x1) });
    const pointAt = (e) => {
      const r = plot.getBoundingClientRect();
      const k = plot.offsetWidth ? r.width / plot.offsetWidth || 1 : 1;
      return [(e.clientX - r.left) / k, (e.clientY - r.top) / k];
    };
    const inPlane = ([px, py], by = 0) => px >= box.l - by && px <= box.l + box.w + by && py >= box.t - by && py <= box.t + box.h + by;
    /** The curve or dot nearest to a place in the drawing: how far in pixels, and where on it. */
    function nearest([px, py], only = null) {
      let best = null;
      const add = (c) => { if (!best || c.far < best.far) best = c; };
      const x = unX(px);
      for (const c of shownCurves) {
        if (only && c.id !== only) continue;
        if (c.kind === "fn") {
          const y = c.f(x);
          if (!finite(y)) continue;
          const lean = (Y(c.f(unX(px + 1))) - Y(c.f(unX(px - 1)))) / 2;
          add({ far: Math.abs(Y(y) - py) / Math.hypot(1, finite(lean) ? lean : 0), key: c.id, x });
        } else for (const run of c.runs) for (const [a, b] of run) add({ far: Math.hypot(X(a) - px, Y(b) - py), key: c.id, x: a, y: b });
      }
      for (const s of dots) {
        if ((only && s.id !== only) || (s === target && phase === "do")) continue;
        for (const [a, b] of s.points) add({ far: Math.hypot(X(a) - px, Y(b) - py) * 0.7, key: s.id, x: a, y: b });
      }
      return best;
    }
    const nearFound = ([px, py], reach) => found.filter((f) => f.on || found.length < 40).map((f) => ({ f, far: Math.hypot(X(f.x) - px, Y(f.y) - py) })).filter((o) => o.far < reach).sort((a, b) => a.far - b.far)[0]?.f ?? null;

    // A ring around what has the focus is for those who use keys.
    document.addEventListener("keydown", () => main.classList.add("keys"), true);
    document.addEventListener("pointerdown", () => main.classList.remove("keys"), true);
    plot.addEventListener("mousedown", (e) => e.preventDefault()); // no words are selected while they draw or drag

    const fingers = new Map();
    let hand = null; // what the pointer is doing: {mode, …}
    plot.addEventListener("pointerdown", (e) => {
      if (!interactive() || (e.pointerType === "mouse" && e.button !== 0)) return;
      const p = pointAt(e);
      fingers.set(e.pointerId, p);
      if (fingers.size === 2 && !isBars && !(sketching && phase === "do")) { hand = pinch(); return; }
      if (fingers.size > 1) return;
      const reach = e.pointerType === "mouse" ? 1 * rem : 1.7 * rem;
      const g = e.target.closest?.("[data-grip]")?.dataset.grip;
      try { plot.setPointerCapture(e.pointerId); } catch { /* the pointer is gone already */ }
      if (g && grips.has(g)) {
        const cfg = grips.get(g);
        touched();
        if (!dot?.stays) dot = null;
        held = g;
        hand = { mode: "grip", key: g, from: p, off: [cfg.px - p[0], cfg.py - p[1]] };
        pool.get(`handles/${g}`)?.el.focus({ preventScroll: true });
      } else if (isBars) {
        const i = sketching && phase === "do" ? barBoxes.findIndex((b) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] - rem && p[1] <= b[3] + rem) : -1;
        if (i < 0) return;
        held = `bar${i}`;
        hand = { mode: "grip", key: held, from: p, off: [0, 0] };
        setGuess(i, barValueAt(...p));
      } else if (sketching && phase === "do") {
        if (!inPlane(p, rem)) return;
        hand = { mode: "pencil", from: p };
        drawTo(...p, true);
      } else if (inPlane(p, 4)) {
        const near = nearest(p);
        hand = near && near.far < reach ? { mode: "read", key: near.key, from: p } : { mode: "pan", from: p, view, square };
        if (hand.mode === "read") dot = { ...readable(near), stays: true };
      } else return;
      hand.start = p;
      e.preventDefault();
      if (!g) plot.focus({ preventScroll: true });
      redraw();
    });
    plot.addEventListener("pointermove", (e) => {
      if (!interactive()) return;
      const p = pointAt(e);
      if (fingers.has(e.pointerId)) fingers.set(e.pointerId, p);
      if (!hand) { if (e.pointerType === "mouse" && !fingers.size) glance(p, !!e.target.closest?.("[data-grip]")); return; }
      if (Math.hypot(p[0] - hand.start?.[0], p[1] - hand.start?.[1]) > 5) hand.dragged = true;
      if (hand.mode === "pinch") return pinchTo();
      if (hand.mode === "grip") {
        const g = grips.get(hand.key);
        const q = [p[0] + hand.off[0], p[1] + hand.off[1]];
        if (isBars) setGuess(Number(hand.key.slice(3)), barValueAt(...q));
        else g?.move(clamp(unX(q[0]), view.x0, view.x1), clamp(unY(q[1]), view.y0, view.y1));
      } else if (hand.mode === "pencil") {
        for (const c of e.getCoalescedEvents?.() ?? [e]) drawTo(...pointAt(c), false);
        drawTo(...p, false);
      } else if (hand.mode === "read") {
        const near = nearest(p, hand.key);
        if (near) dot = { ...readable(near), stays: true };
      } else if (hand.mode === "pan" && hand.dragged) {
        const dx = ((p[0] - hand.from[0]) / box.w) * (hand.view.x1 - hand.view.x0);
        const dy = ((p[1] - hand.from[1]) / box.h) * (hand.view.y1 - hand.view.y0);
        plot.classList.add("panning");
        return setView({ x0: hand.view.x0 - dx, x1: hand.view.x1 - dx, y0: hand.view.y0 + dy, y1: hand.view.y1 + dy });
      }
      redraw();
    });
    const release = (e) => {
      if (!fingers.delete(e.pointerId) || !hand) return;
      const was = hand;
      if (was.mode === "pinch" && fingers.size) return;
      hand = null;
      held = null;
      plot.classList.remove("panning");
      if (was.mode === "grip") {
        // A bar that belongs where its knob already is: a tap on the knob says so.
        if (isBars && !was.dragged && sketching && phase === "do") { const i = Number(was.key.slice(3)); setGuess(i, guess[i] ?? clamp(0, ...barView)); }
        letGo(was.key);
      }
      else if (e.type === "pointerup" && !was.dragged && (was.mode === "read" || was.mode === "pan")) tap(was.start, e.pointerType === "mouse" ? rem : 1.6 * rem);
      redraw();
    };
    plot.addEventListener("pointerup", release);
    plot.addEventListener("pointercancel", release);
    plot.addEventListener("pointerleave", (e) => {
      if (hand || e.pointerType !== "mouse") return;
      hover = null;
      binAt = -1;
      if (dot && !dot.stays) dot = null;
      redraw();
    });
    /** A tap: a marked place says its numbers and keeps them, another tap lets it go; the open plane tries a point, or clears. */
    function tap(p, reach) {
      const f = nearFound(p, reach);
      if (f) {
        dot = null;
        if (f.pinned) pins = pins.filter((q) => q.near !== f);
        else { pins.push({ curve: f.curve, with: f.with, kind: f.kind, x: f.x }); readOut(f); }
        return;
      }
      const near = nearest(p);
      if (near && near.far < reach) { dot = { ...readable(near), stays: true }; return; }
      dot = null;
      if (regions.length && inPlane(p)) {
        const s = [snapX(), snapY()];
        const [x, y] = [onStop(unX(p[0]), s[0] * 2), onStop(unY(p[1]), s[1] * 2)];
        probe = probe && Math.hypot(X(probe.x) - p[0], Y(probe.y) - p[1]) < reach ? null : { x, y };
        if (probe) host.state({ read: `${pairText(x, y)}: ${regions.map((g) => `${M.plain(g.spec.f)} ${g.holds(x, y) ? "holds" : "doesn't hold"}`).join(", ")}` });
      }
    }
    const KIND = { zero: "zero", max: "highest point nearby", min: "lowest point nearby", start: "crosses the y axis", cross: "crossing" };
    const readOut = (f) => host.state({ read: `${f.curve.spec.label ?? f.curve.id}${f.with ? ` and ${f.with.spec.label ?? f.with.id}` : ""}: ${KIND[f.kind]} at ${pairText(f.x, f.y)}` });
    /** The mouse goes over the drawing: the nearest curve is read where it is, and marked places answer. */
    function glance(p, onGrip = false) {
      const had = [hover, binAt, dot?.x, dot?.key].join();
      if (isBars) binAt = barBoxes.findIndex((b) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3]);
      else {
        const inside = inPlane(p) && !(sketching && phase === "do");
        hover = inside ? nearFound(p, 0.9 * rem) : null;
        binAt = bins && inside ? bins.findIndex((b) => unX(p[0]) >= b.from && unX(p[0]) < b.to && Y(b.y) - rem <= p[1] && p[1] <= Y(0)) : -1;
        if (!dot?.stays) {
          const near = inside && !hover && !(matching && phase !== "done") ? nearest(p) : null;
          dot = near && near.far < 2.2 * rem && !onGrip ? readable(near) : null;
        }
      }
      plot.classList.toggle("near", !!(hover || dot));
      if (had !== [hover, binAt, dot?.x, dot?.key].join()) redraw();
    }
    const pinch = () => {
      const [a, b] = [...fingers.values()];
      return { mode: "pinch", view, apart: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], start: a, dragged: true };
    };
    function pinchTo() {
      const [a, b] = [...fingers.values()];
      if (!b) return;
      const k = clamp(hand.apart / (Math.hypot(a[0] - b[0], a[1] - b[1]) || 1), 0.02, 50);
      const [w, h] = [hand.view.x1 - hand.view.x0, hand.view.y1 - hand.view.y0];
      const spot = [hand.view.x0 + ((hand.mid[0] - box.l) / box.w) * w, hand.view.y1 - ((hand.mid[1] - box.t) / box.h) * h];
      const v = scaled(hand.view, k, ...spot);
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const [dx, dy] = [((mid[0] - hand.mid[0]) / box.w) * w * k, ((mid[1] - hand.mid[1]) / box.h) * h * k];
      setView({ x0: v.x0 - dx, x1: v.x1 - dx, y0: v.y0 + dy, y1: v.y1 + dy });
    }
    // A plain wheel scrolls the board, as everywhere on it. With Ctrl, which is also what a trackpad's pinch says, it zooms.
    plot.addEventListener("wheel", (e) => {
      if (!interactive() || isBars || !(e.ctrlKey || e.metaKey) || (sketching && phase === "do")) return;
      e.preventDefault();
      const p = pointAt(e);
      if (inPlane(p)) setView(scaled(view, Math.exp(clamp(e.deltaY, -60, 60) * 0.01), unX(p[0]), unY(p[1])));
    }, { passive: false });

    /* keys on the drawing itself */
    plot.tabIndex = 0;
    plot.setAttribute("role", "slider");
    plot.setAttribute("aria-label", WORDS.plot);
    plot.setAttribute("aria-valuenow", "0");
    if (isBars) { plot.removeAttribute("tabindex"); plot.removeAttribute("role"); plot.removeAttribute("aria-valuenow"); }
    plot.addEventListener("keydown", (e) => {
      if (!interactive() || e.target !== plot || isBars) return;
      const way = { ArrowLeft: -1, ArrowRight: 1 }[e.key] ?? 0;
      const rise = { ArrowUp: 1, ArrowDown: -1 }[e.key] ?? 0;
      if (e.key === "+" || e.key === "=" || e.key === "-" || e.key === "0") {
        if (e.ctrlKey || e.metaKey) return;
        e.preventDefault();
        return e.key === "0" ? toHome() : zoom(e.key === "-" ? 1.5 : 1 / 1.5);
      }
      if (e.key === "Escape") { dot = null; probe = null; pins = []; return redraw(); }
      if (sketching && phase === "do") {
        if (e.key === "Enter") { e.preventDefault(); return check(); }
        if (!way && !rise) return;
        e.preventDefault();
        const from = pencil ?? { i: 0, y: (view.y0 + view.y1) / 2 };
        const by = e.shiftKey ? 5 : 1;
        setPencil(clamp(from.i + way * 2 * by, 0, COLUMNS), clamp(from.y + rise * by * spanY() / 60, view.y0, view.y1), !pencil);
        return redraw();
      }
      if (e.key === "Enter" || e.key === " ") {
        const r = reading();
        const f = r && nearFound([X(r.x), Y(r.y)], 0.6 * rem);
        // The place stays the one they stand on, so the next arrow goes on from there.
        if (f) { e.preventDefault(); const at2 = dot; tap([X(f.x), Y(f.y)], rem); dot = at2; redraw(); }
        return;
      }
      if (!way && !rise) return;
      e.preventDefault();
      const fns = shownCurves.filter((c) => c.kind === "fn");
      const all = [...fns.map((c) => c.id), ...dots.filter((s) => s !== target || phase !== "do").map((s) => s.id)];
      if (!all.length) return;
      if (!dot || !all.includes(dot.key)) { const s = dots.find((o) => o.id === all[0]); dot = s ? { key: s.id, x: s.points[0][0], y: s.points[0][1], stays: true } : { key: all[0], x: onStop((view.x0 + view.x1) / 2, snapX()), stays: true }; return redraw(); }
      if (rise) {
        const key = all[(all.indexOf(dot.key) - rise + all.length) % all.length];
        const s = dots.find((o) => o.id === key);
        if (!s) dot = { key, x: dot.x, stays: true };
        else { const q = [...s.points].sort((a, b) => Math.abs(a[0] - dot.x) - Math.abs(b[0] - dot.x))[0]; dot = { key, x: q[0], y: q[1], stays: true }; }
        return redraw();
      }
      const s = dots.find((o) => o.id === dot.key);
      if (s) {
        const list = [...s.points].sort((a, b) => a[0] - b[0]);
        const q = list[clamp(list.findIndex((o) => o[0] === dot.x && o[1] === dot.y) + way, 0, list.length - 1)];
        dot = { key: s.id, x: q[0], y: q[1], stays: true };
      } else {
        // With Shift from one marked place to the next; otherwise a stop at a time.
        const marked = found.filter((f) => (f.curve.id === dot.key || f.with?.id === dot.key) && (f.x - dot.x) * way > spanX() * 1e-6).sort((a, b) => (a.x - b.x) * way)[0];
        dot = { key: dot.key, x: e.shiftKey && marked ? marked.x : clamp(stepped(dot.x, way, 1, stop(spanX(), xUnit)), view.x0, view.x1), stays: true };
      }
      redraw();
    });

    /* ---------- what he sees and does ---------- */

    /** Where there is no number he is told so, and doesn't go on reading the last one. */
    const six = (v) => (typeof v === "number" ? (finite(v) ? (Math.abs(v) < 1e-12 ? 0 : Number(v.toPrecision(6))) : "none") : v);
    let hasRead = false;
    function report() {
      const out = {};
      for (const id of letters.keys()) out[id] = six(at[id]);
      for (const p of marks) if (p.drag) { out[`${p.id}.x`] = six(p.x.get()); out[`${p.id}.y`] = six(p.y.get()); }
      if (touch) { out.tangent = six(touch.at.get()); out.slope = six(touch.slope); }
      if (chord) { out["secant.from"] = six(chord.from.get()); out["secant.to"] = six(chord.to.get()); out["secant.slope"] = six(chord.slope); }
      if (shade) { out["area.from"] = six(shade.a.get()); out["area.to"] = six(shade.b.get()); out.area = six(shade.value); if (shade.sum !== undefined) out["area.strips"] = six(shade.sum); }
      const r = reading();
      if (r && dot.stays) { out.x = six(r.x); out.y = six(r.y); hasRead = true; }
      else if (hasRead) out.x = out.y = "none";
      if (!isBars) plot.setAttribute("aria-valuetext", r ? pairText(r.x, r.y) : "");
      if (!isBars) Object.assign(out, { "view.left": six(view.x0), "view.right": six(view.x1), "view.bottom": six(view.y0), "view.top": six(view.y1) });
      if (!isBars) out.table = tableOpen;
      if (task) { out.tries = tries; out.off = six(off); }
      host.state(out);
      const where = {};
      const rect = (el) => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
      const p0 = plot.getBoundingClientRect();
      const around = (px, py, by = 0.9 * rem) => ({ x: p0.x + px - by, y: p0.y + py - by, w: 2 * by, h: 2 * by });
      for (const c of shownCurves) {
        const e = said.get(`n${c.id}`);
        const mid = c.kind === "fn" ? [0.7, 0.5, 0.3, 0.85, 0.15].map((k) => { const x = view.x0 + spanX() * k; return [x, c.f(x)]; }).find((q) => inView(...q)) : c.runs[0]?.[0];
        if (e && !e.hiddenNow) where[c.id] = rect(e.el);
        else if (mid) where[c.id] = around(X(mid[0]), Y(mid[1]));
      }
      const n = {};
      for (const f of found.slice(0, 20)) { const k = f.kind === "cross" ? "cross" : `${f.curve.id}.${f.kind}`; n[k] = (n[k] ?? 0) + 1; where[`${k}${n[k]}`] = around(X(f.x), Y(f.y)); }
      for (const [k, g] of grips) where[k] = around(g.px, g.py);
      for (const p of marks) if (!where[p.id] && inView(p.x.get(), p.y.get())) where[p.id] = around(X(p.x.get()), Y(p.y.get()));
      for (const [id, i] of inputs) where[id] = rect(i.el);
      for (const s of dots) if (s !== target || phase !== "do") { const q = s.points[Math.floor(s.points.length / 2)]; if (inView(...q)) where[s.id] = around(X(q[0]), Y(q[1])); }
      if (isBars) barBoxes.forEach((b, i) => { where[`bar${i + 1}`] = { x: p0.x + b[0], y: p0.y + b[1], w: b[2] - b[0], h: b[3] - b[1] }; });
      else { where.x_axis = { x: p0.x + box.l, y: p0.y + box.t + box.h, w: box.w, h: size.h - box.t - box.h }; where.y_axis = { x: p0.x, y: p0.y + box.t, w: box.l, h: box.h }; }
      if (said.get("area")) where.area = rect(said.get("area").el);
      if (tableOpen) where.table = rect(table);
      if (task) where.answer = rect(foot);
      host.parts(where);
    }

    host.onSet((v) => {
      const moves = {};
      let next = null;
      for (const [name, value] of Object.entries(v)) {
        if (name === "table") openTable(value === true);
        else if (typeof value !== "number") continue;
        else if (letters.has(name) || name in own || (name in at && name.includes("."))) moves[name] = value;
        else if (/^view\.(left|right|bottom|top)$/.test(name)) { next ??= { ...view }; next[{ left: "x0", right: "x1", bottom: "y0", top: "y1" }[name.slice(5)]] = value; }
        else if (name === "x") {
          // The dot runs along the curve to the place, so the heights on the way are seen too.
          const key = dot && byId.get(dot.key)?.kind === "fn" ? dot.key : shownCurves.find((c) => c.kind === "fn")?.id;
          if (key) {
            const from = dot?.key === key ? dot.x : view.x0;
            animate(700, (k) => { dot = { key, x: from + (value - from) * k, stays: true }; draw(); });
          } else {
            const q = dots.flatMap((s) => s.points.map((p) => [p, s])).sort((a, b) => Math.abs(a[0][0] - value) - Math.abs(b[0][0] - value))[0];
            if (q) { dot = { key: q[1].id, x: q[0][0], y: q[0][1], stays: true }; redraw(); }
          }
        }
      }
      if (next) {
        const good = next.x1 > next.x0 && next.y1 > next.y0 && limit(next);
        if (good) { moved = true; tools.classList.add("moved");
      tools.hidden = false; goTo(good); }
      }
      if (Object.keys(moves).length) { touched(); glide(moves, () => { if (matching && phase === "do" && (off = distance(), fits())) { solved = true; finish(WORDS.fits); } panel(); }); }
    });
    if (!isBars) {
      host.action("zoom_in", () => zoom(1 / 1.5));
      host.action("zoom_out", () => zoom(1.5));
      host.action("reset", toHome);
      if (curves.length) {
        for (const k of ["zeros", "extremes", ...(curves.length > 1 ? ["crossings"] : [])]) host.action(k, () => { flags[k] = true; redraw(); });
        host.action("clear", () => { for (const k of Object.keys(flags)) flags[k] = false; pins = []; dot = null; probe = null; redraw(); });
      }
    }
    if (task) {
      host.action(matching ? "hint" : "check", matching ? hint : check);
      host.action("again", again);
      host.action("solve", solve);
      host.marks([
        { id: "done", when: null, note: matching ? `They got it to fit, in {tries} moves and with {hints} hints.` : "They got it at try {tries}. Before that: {mistake}." },
        { id: "stuck", when: null, note: matching ? "They've moved things {tries} times, with {hints} hints, and it doesn't fit yet: {mistake}." : "Two tries in a row didn't work: {mistake}." },
      ]);
      host.state({ tries: 0, off: 0, mistake: "", done: false, ...(matching && { hints: 0 }) });
    }

    /* ---------- start ---------- */

    document.body.append(main);
    headline();
    legend0();
    panel();
    if (!isBars && !bins && !dots.length && !curves.some((c) => c.kind === "fn")) tableButton.hidden = true; // nothing to list
    if (sketching || placing) tools.hidden = true; // until they have moved the view
    main.classList.toggle("bare", isBars || !(curves.some((c) => c !== target) || regions.length || dots.some((s2) => s2.label)));
    host.fit(main);
    layout();
    draw();
    panel();
    host.onSize(() => { if (fitting) return; layout(); draw(); });
    host.onInteractive(() => redraw());
    document.fonts?.ready.then(() => { fonts++; layout(); draw(); }, () => {});
    new ResizeObserver(() => { const [w, h] = [plot.offsetWidth, plot.offsetHeight]; if (Math.abs(w - size.w) > 1 || Math.abs(h - size.h) > 1) { layout(); draw(); } }).observe(plot);
    host.ready();

    /** The formulas before the first drawing, so the plane is measured with them there. */
    function legend0() {
      shownCurves = curves.filter((c) => !hides(c));
      legend();
    }
  }

  (window.widgetKinds ??= {}).graph = build;
})();
