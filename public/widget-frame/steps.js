// The widget kind "steps" (lib/widgets/kinds/steps.ts, docs/design/steps.md). A problem worked out line by line: each line
// comes out of the one before, its terms travelling to their new places; some lines are the student's to say; a similar problem
// after it leaves them more; and at the end the whole of it stands there as one page.
//
// Two halves. The first only computes and needs no page: reading a line into pieces, what became of each piece from one line to
// the next, and judging what a student typed by its meaning (a parser of our own, never eval). It is also what the server
// checks a gap with before anyone sees it, and what tests/widgets/steps.test.ts tries. The second half is the frame.
(() => {
  "use strict";

  /* ================================================================================================================
     1. Reading a line: $maths$, **bold**, `code`, plain words, and [[what the student fills in]]
     ================================================================================================================ */

  /** Where a gap that starts at `i` (at its "[[") ends: the index after its "]]". 0 when it isn't one: a list such as [[1, 2], [3, 4]]. */
  function gapEnd(s, i) {
    if (s[i] !== "[" || s[i + 1] !== "[") return 0;
    let depth = 0;
    for (let k = i + 2; k < s.length; k++) {
      if (s[k] === "[") depth++;
      else if (s[k] === "]") {
        if (depth) depth--;
        else return s[k + 1] === "]" && k > i + 2 ? k + 2 : 0;
      }
    }
    return 0;
  }

  /** The gaps of a line: what goes in each, and where it stands (maths, code or words). */
  function gapsOf(line) {
    return partsOf(line).flatMap((part) => {
      const out = [];
      for (let i = 0; i < part.text.length; i++) {
        const end = gapEnd(part.text, i);
        if (!end) continue;
        out.push({ answer: part.text.slice(i + 2, end - 2).trim(), where: part.kind === "maths" || part.kind === "code" ? part.kind : "words", before: part.text.slice(0, i), after: part.text.slice(end) });
        i = end - 1;
      }
      return out;
    });
  }

  /** As runtime.js reads text (**bold**, $maths$), and `code`. */
  function partsOf(line) {
    const parts = [];
    const re = /\$((?:\\.|[^$\\])+?)\$|\*\*([^*]+)\*\*|`([^`]+)`/g;
    let at = 0;
    for (let m; (m = re.exec(line)); ) {
      if (m.index > at) parts.push({ kind: "words", text: line.slice(at, m.index) });
      parts.push(m[1] !== undefined ? { kind: "maths", text: m[1] } : m[2] !== undefined ? { kind: "bold", text: m[2] } : { kind: "code", text: m[3] });
      at = re.lastIndex;
    }
    if (at < line.length) parts.push({ kind: "words", text: line.slice(at) });
    return parts;
  }

  const set = (words) => new Set(words.split(" "));
  /** TeX with one argument whose inside is still maths, with two, and with one that stays in one piece. */
  const INSIDE = set("sqrt cancel bcancel xcancel overline underline boxed underbrace overbrace phantom");
  const TWO = set("frac dfrac tfrac cfrac binom");
  const WHOLE = set("text mathrm mathbf mathit mathsf mathbb mathcal operatorname textbf textit textrm texttt boldsymbol bm mbox vec hat bar dot ddot tilde widehat widetilde overrightarrow");
  const BIG = set("sum prod int iint oint lim max min sup inf bigcup bigcap");
  const SPACE = /^(quad|qquad|displaystyle|textstyle|limits|nolimits|[,;:! >])$/;
  const DELIMITER = /^(left|right|middle|[bB]igg?[lrm]?)$/;

  /** The index of the brace that closes the one at `i`. */
  function closing(s, i) {
    let depth = 0;
    for (let k = i; k < s.length; k++) {
      if (s[k] === "\\") k++;
      else if (s[k] === "{") depth++;
      else if (s[k] === "}" && --depth === 0) return k;
    }
    return s.length;
  }

  /** Walks TeX: `next()` gives the command or character at hand, `arg()` what belongs to it. */
  function reader(src) {
    let i = 0;
    const r = {
      get more() { return i < src.length; },
      get at() { return i; },
      set at(n) { i = n; },
      rest: () => src.slice(i),
      match(re) {
        const m = re.exec(src.slice(i));
        if (m) i += m[0].length;
        return m;
      },
      /** An argument without its braces. A command as an argument keeps its own. */
      arg() {
        r.match(/^\s+/);
        if (src[i] === "{") {
          const end = closing(src, i);
          const inner = src.slice(i + 1, end);
          i = end + 1;
          return inner;
        }
        const c = r.match(/^\\([a-zA-Z]+|.)/);
        if (!c) return i < src.length ? src[i++] : "";
        const from = i;
        for (let n = TWO.has(c[1]) ? 2 : INSIDE.has(c[1]) || WHOLE.has(c[1]) ? 1 : 0; n > 0; n--) r.arg();
        return c[0] + src.slice(from, i);
      },
      optional() {
        const m = r.match(/^\s*\[([^\]]*)\]/);
        return m ? m[1] : null;
      },
    };
    return r;
  }

  const NOISE = /^(?:[-+=()[\]{}.,;:!?/*|&<>"'“”„‚‘’«»。，、；：！？（）「」…–—]|\\(?:cdot|times|div|pm|left|right|to|rightarrow|Rightarrow|leq?|geq?|neq?|approx|equiv|iff|implies))$/;
  const RELATION = /^(?:[=<>≤≥≈≠→⇌]|\\(?:leq?|geq?|neq?|approx|equiv|sim|to|rightarrow|longrightarrow|Rightarrow|implies|iff|leftrightarrow|Leftrightarrow|rightleftharpoons))$/;

  /**
   * TeX with every piece handed to `piece(tex, key, depth)`, which gives back what to write in its place, and every gap to
   * `gap(answer)`. The frame colours each piece with a number of its own and so finds it again in what KaTeX drew: \textcolor
   * changes neither size nor spacing.
   */
  function eachPiece(src, piece, gap, depth = 0) {
    const r = reader(src);
    const inner = (s) => eachPiece(s, piece, gap, depth + 1);
    const plainKey = (s) => s.replace(/\\(?:mathrm|text|mathbf|mathit|operatorname)\b|[{}\s]/g, "");
    /** A name and its index are one piece: v_0, x_{1,2}. With a power after it the index stays where TeX puts it, under the power. */
    const named = (tex, key) => {
      const from = r.at;
      const sub = r.match(/^_/) ? r.arg() : "";
      if (sub && !(gap && sub.includes("[[")) && !/^\s*\^/.test(src.slice(r.at))) return piece(`${tex.trim()}_{${sub}}`, `${key}_${plainKey(sub)}`, depth);
      r.at = from;
      return piece(tex, key, depth);
    };
    let out = "";
    while (r.more) {
      const end = gap ? gapEnd(src, r.at) : 0;
      if (end) {
        const answer = src.slice(r.at + 2, end - 2).trim();
        r.at = end;
        out += gap(answer);
        continue;
      }
      let m;
      if ((m = r.match(/^\s+/))) out += " ";
      else if ((m = r.match(/^\{/))) {
        r.at -= 1;
        out += `{${inner(r.arg())}}`;
      } else if ((m = r.match(/^[\^_]/))) out += `${m[0]}{${inner(r.arg())}}`;
      else if ((m = r.match(/^\\begin\s*\{([^}]*)\}/))) {
        const close = src.indexOf(`\\end{${m[1]}}`, r.at);
        const stop = close < 0 ? src.length : close + m[1].length + 6;
        const whole = m[0] + src.slice(r.at, stop);
        r.at = stop;
        out += piece(whole, plainKey(whole), depth);
      } else if ((m = r.match(/^\\([a-zA-Z]+|.)/))) {
        const name = m[1];
        if (SPACE.test(name) || name === "\\" || name === "&") out += `${m[0]} `;
        else if (DELIMITER.test(name)) out += m[0] + (r.match(/^\s*(\\[a-zA-Z]+|\\.|.)/)?.[0] ?? "");
        else if (TWO.has(name)) out += `${m[0]}{${inner(r.arg())}}{${inner(r.arg())}}`;
        else if (INSIDE.has(name)) {
          const n = name === "sqrt" ? r.optional() : null;
          out += `${m[0]}${n === null ? "" : `[${n}]`}{${inner(r.arg())}}`;
        } else if (WHOLE.has(name)) {
          const content = r.arg();
          // A whole reaction inside one \mathrm: its molecules and signs are the pieces.
          const reaction = /^(mathrm|text)$/.test(name) && /\s\+\s|\\(?:to|rightarrow|longrightarrow)\b/.test(content);
          const written = (part) => !reaction ? piece(`${m[0]}{${part}}`, plainKey(part) || name, depth) : part.split(/(\s+|\\[a-zA-Z]+)/).filter(Boolean).map((s) => {
            if (/^\s+$/.test(s)) return " ";
            if (s.startsWith("\\") || s === "+") return piece(`${s} `, s, depth);
            const c = /^(\d+)(.+)$/.exec(s);
            return c ? piece(c[1], c[1], depth) + piece(`\\${name}{${c[2]}}`, plainKey(c[2]), depth) : piece(`\\${name}{${s}}`, plainKey(s), depth);
          }).join("");
          let from = 0;
          for (let k = 0; gap && k < content.length; k++) {
            const stop = gapEnd(content, k);
            if (!stop) continue;
            if (k > from) out += written(content.slice(from, k));
            out += `${m[0]}{${gap(content.slice(k + 2, stop - 2).trim())}}`;
            from = stop;
            k = stop - 1;
          }
          if (from < content.length || !content) out += written(content.slice(from));
        } else if (BIG.has(name)) {
          const from = r.at;
          while (r.match(/^\s*[\^_]/)) r.arg();
          const whole = m[0] + src.slice(from, r.at);
          out += piece(whole, plainKey(whole), depth);
        } else out += named(`${m[0]} `, m[0]);
      } else if ((m = r.match(/^\d+(?:(?:\.|\{,\}|\\,(?=\d{3}(?!\d)))\d+)*/))) out += piece(m[0], m[0].replace("{,}", ",").replace(/\\,/g, ""), depth);
      else if ((m = r.match(/^[A-Za-z]'*/))) out += named(m[0], m[0]);
      else {
        const c = String.fromCodePoint(src.codePointAt(r.at));
        r.at += c.length;
        out += c === "&" || c === "~" || c === "'" || c === "}" ? (c === "}" ? "" : c) : c === "%" || c === "#" ? piece(`\\${c}`, c, depth) : piece(c, c, depth);
      }
    }
    return out;
  }

  let segmenter = null;
  /** Words, the marks between them and the spaces, in any language: Chinese has no spaces to go by. */
  function wordsOf(text) {
    segmenter ??= typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: "word" }) : false;
    if (segmenter) return [...segmenter.segment(text)].map((s) => s.segment);
    return text.match(/\s+|[\p{L}\p{N}]+|./gsu) ?? [];
  }
  const codeWords = (text) => text.match(/\s+|[\p{L}_][\p{L}\p{N}_]*|\d+(?:\.\d+)?|[=!<>]=|\*\*|[-+*/]=|./gsu) ?? [];

  /* ================================================================================================================
     2. What became of each piece from one line to the next
     ================================================================================================================ */

  const isNumber = (key) => /^\d/.test(key);
  const weight = (key) => (RELATION.test(key) ? 4 : NOISE.test(key) ? 1 : 3);

  /**
   * From the keys of a line's pieces to those of the next: what stayed (in the same order), what went elsewhere, what is gone
   * and what is new. `alike` is false when hardly anything stayed, so there is nothing to follow with the eye;
   * `telling` is false when so much is new and gone that pointing it out would point at everything.
   */
  function follow(a, b) {
    const best = Array.from({ length: a.length + 1 }, () => new Float64Array(b.length + 1));
    for (let i = a.length - 1; i >= 0; i--) {
      for (let j = b.length - 1; j >= 0; j--) {
        best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], a[i] === b[j] ? best[i + 1][j + 1] + weight(a[i]) : 0);
      }
    }
    const kept = [];
    for (let i = 0, j = 0; i < a.length && j < b.length; ) {
      if (a[i] === b[j] && best[i][j] === best[i + 1][j + 1] + weight(a[i])) kept.push([i++, j++]);
      else if (best[i + 1][j] >= best[i][j + 1]) i++;
      else j++;
    }
    // Of two equal pieces, the one beside what it stood beside before: in ¬r becoming ¬(¬r), the second ¬ is the old one.
    const slide = (keys, at) => {
      for (let k = kept.length - 2; k >= 0; k--) {
        const [now, next, before] = [kept[k], kept[k + 1], kept[k - 1]];
        const joined = before && before[0] === now[0] - 1 && before[1] === now[1] - 1;
        if (!joined && next[at] > now[at] + 1 && next[1 - at] === now[1 - at] + 1 && keys[next[at] - 1] === keys[now[at]]) now[at] = next[at] - 1;
      }
    };
    slide(b, 1);
    slide(a, 0);
    const others = (keys, at, name) => keys.flatMap((_, n) => (kept.some((x) => x[at] === n) ? [] : [{ [name]: n, gap: kept.filter((x) => x[at] < n).length }]));
    const gone = others(a, 0, "i");
    const fresh = others(b, 1, "j");
    // The one = of both lines is the same = even when the two sides have changed places.
    for (const g of gone.filter((x) => RELATION.test(a[x.i]))) {
      const f = fresh.find((x) => b[x.j] === a[g.i]);
      if (!f) continue;
      gone.splice(gone.indexOf(g), 1);
      fresh.splice(fresh.indexOf(f), 1);
      kept.push([g.i, f.j]);
    }
    // A number that took another number's place, one for one, is a new value: `i = 2` becoming `i = 3` has nothing to do with
    // a 3 elsewhere in the line. Any other piece that is gone here and new there has moved.
    const real = (list, gap, keys, at) => list.filter((x) => x.gap === gap && !NOISE.test(keys[x[at]]));
    const swapped = (x, keys, at) => {
      const [g, f] = [real(gone, x.gap, a, "i"), real(fresh, x.gap, b, "j")];
      return isNumber(keys[x[at]]) && g.length === 1 && f.length === 1 && isNumber(a[g[0].i]) && isNumber(b[f[0].j]);
    };
    const moved = [];
    const taken = new Set();
    for (const g of gone) {
      if (NOISE.test(a[g.i]) || swapped(g, a, "i")) continue;
      const to = fresh.find((f) => b[f.j] === a[g.i] && !taken.has(f.j) && !swapped(f, b, "j"));
      if (!to) continue;
      taken.add(to.j);
      moved.push([g.i, to.j]);
    }
    const sum = (list) => list.reduce((n, key) => n + weight(key), 0);
    const share = (sum(kept.map(([i]) => a[i])) + sum(moved.map(([i]) => a[i]))) / Math.max(1, Math.min(sum(a), sum(b)));
    const part = (list, keys, at) => sum(list.map((x) => keys[x[at]])) / Math.max(1, sum(keys));
    return { kept, moved, gone, fresh, alike: share >= 0.34, telling: part(gone, a, "i") < 0.72 || part(fresh, b, "j") < 0.72 };
  }

  /* ================================================================================================================
     3. Maths as a person types it: a small safe parser. No eval.
     ================================================================================================================ */

  const GREEK = "alpha α beta β gamma γ delta δ epsilon ε varepsilon ε zeta ζ eta η theta θ vartheta θ iota ι kappa κ lambda λ mu μ nu ν xi ξ rho ρ sigma σ tau τ phi φ varphi φ chi χ psi ψ omega ω Gamma Γ Delta Δ Theta Θ Lambda Λ Xi Ξ Sigma Σ Phi Φ Psi Ψ Omega Ω pi π".split(" ");
  const LETTER = Object.fromEntries(GREEK.flatMap((x, i) => (i % 2 ? [] : [[x, GREEK[i + 1]]])));
  const TEX_OF = Object.fromEntries(Object.entries(LETTER).filter(([n]) => !n.startsWith("var")).map(([n, c]) => [c, `\\${n} `]));
  const FUNCTIONS = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan, cot: (x) => 1 / Math.tan(x), sec: (x) => 1 / Math.cos(x), csc: (x) => 1 / Math.sin(x),
    arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, exp: Math.exp, ln: Math.log, lg: Math.log10, log: Math.log10, sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs,
  };
  const FUNCTION_NAMES = Object.keys(FUNCTIONS).sort((a, b) => b.length - a.length);
  const TEX_SIGNS = {
    cdot: "*", times: "*", ast: "*", div: "/", leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", ne: "≠", lt: "<", gt: ">", approx: "≈",
    land: "∧", wedge: "∧", lor: "∨", vee: "∨", neg: "¬", lnot: "¬", to: "→", rightarrow: "→", Rightarrow: "→", implies: "→", longrightarrow: "→",
    iff: "↔", leftrightarrow: "↔", Leftrightarrow: "↔", equiv: "↔", top: "⊤", bot: "⊥", circ: "°", infty: "∞", "%": "%", lbrace: "(", rbrace: ")", "{": "(", "}": ")", lvert: "|", rvert: "|",
  };

  /** What makes a typed answer unreadable: thrown by the parser, said to the student (SAY.read). */
  class Unreadable extends Error {
    constructor(code, what = "") {
      super(code);
      this.code = code;
      this.what = what;
    }
  }

  /** TeX as a person would type it: \frac{a}{b} → ((a)/(b)). `odd`: something in it that can't be typed and judged. */
  function typedForm(tex) {
    let odd = false;
    let roman = false;
    const walk = (src) => {
      const r = reader(src);
      let out = "";
      let m;
      while (r.more) {
        if (r.match(/^\s+/)) continue;
        if ((m = r.match(/^\^\s*(?:\\circ\b|\{\s*\\circ\s*\})/))) out += "°";
        else if (r.match(/^\^/)) out = `${out.trimEnd()}^(${walk(r.arg())})`;
        else if (r.match(/^_/)) {
          const sub = r.arg().replace(/\\(?:text|mathrm)\b|[{}\s]/g, "");
          if (!/^[\p{L}\p{N},]+$/u.test(sub)) odd = true;
          out = `${out.trimEnd()}_${sub.replace(/,/g, "")} `;
        } else if ((m = r.match(/^\\([a-zA-Z]+|.)/))) {
          const name = m[1];
          if (SPACE.test(name)) out += " ";
          else if (DELIMITER.test(name)) r.match(/^\s*\./);
          else if (TWO.has(name) && name !== "binom") {
            const [a, b] = [walk(r.arg()), walk(r.arg())];
            // 3\frac{1}{2} is three and a half, as people write it by hand, never 3 times a half.
            out += /(?:^|[^\d.,])\d+$/.test(out) && /^\d+$/.test(a) && /^\d+$/.test(b) ? ` ${a}/${b} ` : `((${a})/(${b}))`;
          }
          else if (name === "sqrt") {
            const n = r.optional();
            const x = walk(r.arg());
            out += n ? `((${x})^(1/(${walk(n)})))` : `sqrt(${x})`;
          } else if (INSIDE.has(name)) out += `(${walk(r.arg())})`;
          else if (name === "operatorname") out += `${r.arg()} `;
          else if (WHOLE.has(name)) {
            roman = true;
            out += `${r.arg().replace(/[_^{}]|\\[,; ]/g, "")} `;
          } else if (LETTER[name]) out += `${LETTER[name]} `;
          else if (FUNCTIONS[name]) out += `${name} `;
          else if (TEX_SIGNS[name]) out += TEX_SIGNS[name];
          else odd = true;
        } else if (r.match(/^\{,\}/)) out += ",";
        else if (r.rest()[0] === "{") out += `(${walk(r.arg())})`;
        else if ((m = r.match(/^[A-Za-z]/))) out += `${m[0]} `;
        else if ((m = r.match(/^\d+(?:\\,\d{3}(?!\d))*/))) out += m[0].replace(/\\,/g, "");
        else out += r.match(/^[\s\S]/)[0];
      }
      return out;
    };
    const text = walk(tex).replace(/\s+/g, " ").trim();
    return { text, odd, roman };
  }

  const RAISED = "⁰¹²³⁴⁵⁶⁷⁸⁹";
  /** What people and their keyboards write for the same signs, made one: full width digits, −, ×, ², **, ≤. */
  function tidy(typed) {
    return typed
      .replace(/⁻?[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (s) => `^(${s.replace("⁻", "-").replace(/[⁰-⁹¹²³]/g, (c) => RAISED.indexOf(c))})`)
      .normalize("NFKC")
      .replace(/[−–—]/g, "-").replace(/[×·∙⋅•]/g, "*").replace(/\*\*/g, "^").replace(/[÷⁄∶]/g, "/")
      .replace(/√/g, "sqrt ").replace(/<=|=</g, "≤").replace(/>=/g, "≥").replace(/!=/g, "≠").replace(/~=/g, "≈").replace(/\{/g, "(").replace(/\}/g, ")")
      .replace(/(\d)\s*[xX]\s*(?=10\s*\^)/g, "$1*").replace(/(\d)\s(?=\d{3}(?!\d))/g, "$1").trim();
  }

  /**
   * A number as it was typed, read with a decimal point or a decimal comma (1.500 is then fifteen hundred). null when it
   * can't be read that way. No thousands start with a 0: 0,125 is an eighth, whichever way one reads.
   */
  function numberOf(s, comma) {
    const [point, group] = comma ? [",", "\\."] : ["\\.", ","];
    if (new RegExp(`^[1-9]\\d{0,2}(?:${group}\\d{3})+(?:${point}\\d+)?$`).test(s)) return Number(s.replace(comma ? /\./g : /,/g, "").replace(",", "."));
    if (!s.includes(",")) return /^\d*\.?\d+$|^\d+\.$/.test(s) ? Number(s) : null;
    return comma && /^\d+,\d+$/.test(s) ? Number(s.replace(",", ".")) : null;
  }

  /**
   * Splits what was typed into numbers, names and signs. `names` are the names the line uses, so that `v0` is v_0, and X typed
   * for x is x. A letter it doesn't know is a name of its own: xy is x times y.
   */
  function lex(text, names = [], comma = false) {
    const long = names.filter((n) => n.length > 1).flatMap((n) => [[n, n], [n.replace(/_/g, ""), n]]).sort((a, b) => b[0].length - a[0].length);
    const out = [];
    let s = text;
    const take = (n, t) => {
      out.push({ ...t, gap: false });
      s = s.slice(n);
    };
    const letters = (word) => [...word].every((c) => names.includes(c));
    while (s) {
      const space = /^\s+/.exec(s);
      if (space) {
        s = s.slice(space[0].length);
        continue;
      }
      let m;
      // Three and a half, typed 3 1/2.
      if ((m = /^(\d+)\s+(\d+)\s*\/\s*(\d+)(?![\d.,^])/.exec(s)) && Number(m[2]) < Number(m[3])) {
        take(m[0].length, { t: "num", v: Number(m[1]) + m[2] / m[3], s: m[0], mixed: m });
        continue;
      }
      if ((m = /^(?:\d[\d.,]*\d|\d+\.?|\.\d+)/.exec(s))) {
        const v = numberOf(m[0], comma);
        if (v === null) throw new Unreadable("odd", m[0]);
        take(m[0].length, { t: "num", v, s: m[0] });
        continue;
      }
      const known = long.find(([typed]) => s.startsWith(typed));
      if (known) {
        take(known[0].length, { t: "name", n: known[1] });
        continue;
      }
      if (/^\p{L}/u.test(s)) {
        const low = s.toLowerCase();
        // log_2 8, or log2(8).
        if ((m = /^log(?:_\(?(\d+|\p{L})\)?|(\d+)(?=\s*\())/iu.exec(s))) {
          const b = m[1] ?? m[2];
          take(m[0].length, { t: "fn", n: "log", of: /\d/.test(b) ? { t: "num", v: Number(b), s: b } : { t: "var", n: b } });
          continue;
        }
        // In a line about l and g, lg is their product.
        const fn = FUNCTION_NAMES.find((f) => low.startsWith(f) && !letters(f));
        if (fn) {
          take(fn.length, { t: "fn", n: fn });
          continue;
        }
        // Run together, as in 2pir or omegat, a Greek letter is one where the line has it.
        const greek = Object.keys(LETTER).find((g) => g.length > 1 && s.startsWith(g) && (!/^\p{L}/u.test(s.slice(g.length)) || names.includes(LETTER[g]) || (g === "pi" && !names.includes("p"))));
        if (greek) {
          take(greek.length, { t: "name", n: LETTER[greek] });
          continue;
        }
        m = /^(\p{L})(?:_\(?([\p{L}\p{N}]+)\)?)?/u.exec(s);
        let n = m[2] ? `${m[1]}_${m[2]}` : m[1];
        // X for x; and E where the line has only an E_kin.
        if (!names.includes(n)) {
          const [same, longer] = [names.filter((x) => x.toLowerCase() === n.toLowerCase()), names.filter((x) => x.startsWith(`${n}_`))];
          n = same[0] ?? (longer.length === 1 ? longer[0] : n);
        }
        take(m[0].length, { t: "name", n });
        continue;
      }
      const c = String.fromCodePoint(s.codePointAt(0));
      if (!"+-*/:^()[]|=<>≤≥≠≈!%°∞".includes(c)) throw new Unreadable("odd", c);
      take(c.length, { t: { "[": "(", "]": ")", ":": "/" }[c] ?? c });
    }
    return out;
  }

  const isRelation = (t) => "=<>≤≥≠≈".includes(t);

  /**
   * A tree from what was typed. `tight` reads 1/2x as 1/(2x) rather than (1/2)x: people mean either, so the judge tries both.
   */
  function parse(text, { names = [], comma = false, tight = false } = {}) {
    const list = lex(text, names, comma);
    let i = 0;
    let bars = 0;
    const at = () => list[i]?.t;
    const shown = (t) => (t.s ?? t.n ?? t.t);
    const need = (t) => {
      if (at() !== t) throw new Unreadable(i >= list.length ? "open" : "odd", i < list.length ? shown(list[i]) : "");
      i++;
    };
    const startsFactor = () => at() === "num" || at() === "name" || at() === "fn" || at() === "(" || at() === "∞" || (at() === "|" && !bars);

    function relation() {
      const l = sum();
      if (!at() || !isRelation(at())) return l;
      const op = list[i++].t;
      const r = sum();
      if (at() && isRelation(at())) throw new Unreadable("odd", at());
      return { t: "rel", op, l, r };
    }
    function sum() {
      const terms = [product()];
      while (at() === "+" || at() === "-") {
        const minus = list[i++].t === "-";
        const x = product();
        terms.push(minus ? { t: "neg", x } : x);
      }
      return terms.length === 1 ? terms[0] : { t: "add", a: terms };
    }
    function product() {
      let x = unary();
      for (;;) {
        if (at() === "*") {
          i++;
          x = { t: "mul", l: x, r: unary() };
        } else if (at() === "/") {
          i++;
          x = { t: "div", l: x, r: tight ? joined(unary()) : unary() };
        } else if (startsFactor()) x = { t: "mul", l: x, r: power(), side: true };
        else return x;
      }
    }
    /** Factors written side by side, as in the 2x of 1/2x. */
    function joined(x) {
      while (startsFactor()) x = { t: "mul", l: x, r: power(), side: true };
      return x;
    }
    function unary() {
      if (at() === "-") {
        i++;
        return { t: "neg", x: unary() };
      }
      if (at() === "+") {
        i++;
        return unary();
      }
      return power();
    }
    function power() {
      const b = postfix();
      if (at() !== "^") return b;
      i++;
      return { t: "pow", b, e: unary() };
    }
    function postfix() {
      let x = atom();
      while (at() === "!" || at() === "%" || at() === "°") x = { t: { "!": "fact", "%": "percent", "°": "degree" }[list[i++].t], x };
      return x;
    }
    function atom() {
      const t = list[i++];
      if (!t) throw new Unreadable("end");
      if (t.t === "num") return { t: "num", v: t.v, s: t.s, ...(t.mixed && { mixed: t.mixed }) };
      if (t.t === "name") return t.n === "π" || t.n === "e" ? { t: "const", n: t.n } : { t: "var", n: t.n };
      if (t.t === "∞") return { t: "num", v: Infinity, s: "∞" };
      if (t.t === "(") {
        const x = sum();
        need(")");
        return { ...x, wrapped: true };
      }
      if (t.t === "|") {
        bars++;
        const x = sum();
        need("|");
        bars--;
        return { t: "fn", n: "abs", x };
      }
      if (t.t === "fn") {
        let e = null;
        if (at() === "^") {
          i++;
          e = unary();
        }
        // sqrt 2x is √2 · x; sin 2x is sin(2x).
        const x = at() === "(" ? atom() : t.n === "sqrt" || t.n === "cbrt" ? power() : argument();
        if (e?.t === "neg" && e.x.t === "num" && e.x.v === 1 && FUNCTIONS[`arc${t.n}`]) return { t: "fn", n: `arc${t.n}`, x };
        const f = { t: "fn", n: t.n, x, ...(t.of && { of: t.of }) };
        return e ? { t: "pow", b: f, e } : f;
      }
      if (t.t === ")") throw new Unreadable("close");
      throw new Unreadable(isRelation(t.t) || "+-*/^".includes(t.t) ? (i >= list.length ? "end" : "odd") : "odd", shown(t));
    }
    function argument() {
      let x = unary();
      while (at() === "num" || at() === "name") x = { t: "mul", l: x, r: power(), side: true };
      return x;
    }

    if (!list.length) throw new Unreadable("end");
    const tree = relation();
    if (i < list.length) throw new Unreadable(at() === ")" ? "close" : "odd", shown(list[i]));
    return tree;
  }

  const factorial = (n) => {
    if (!Number.isInteger(n) || n < 0 || n > 170) return NaN;
    let out = 1;
    for (let k = 2; k <= n; k++) out *= k;
    return out;
  };
  function value(x, env) {
    switch (x.t) {
      case "num": return x.v;
      case "const": return x.n === "e" ? Math.E : Math.PI;
      case "var": return env[x.n] ?? NaN;
      case "add": return x.a.reduce((n, t) => n + value(t, env), 0);
      case "neg": return -value(x.x, env);
      case "mul": return value(x.l, env) * value(x.r, env);
      case "div": return value(x.l, env) / value(x.r, env);
      case "pow": {
        const [b, e] = [value(x.b, env), value(x.e, env)];
        // The odd roots of a negative number: (-8)^(1/3) is -2.
        const odd = 1 / e;
        return b < 0 && !Number.isInteger(e) && Math.abs(odd - Math.round(odd)) < 1e-9 && Math.round(odd) % 2 ? -((-b) ** e) : b ** e;
      }
      case "fact": return factorial(value(x.x, env));
      case "percent": return value(x.x, env) / 100;
      case "degree": return (value(x.x, env) * Math.PI) / 180;
      case "fn": return x.of ? Math.log(value(x.x, env)) / Math.log(value(x.of, env)) : FUNCTIONS[x.n](value(x.x, env));
      default: return NaN;
    }
  }
  function namesIn(x, out = new Set()) {
    if (!x || typeof x !== "object") return out;
    if (x.t === "var") out.add(x.n);
    for (const k of ["l", "r", "x", "b", "e", "of"]) namesIn(x[k], out);
    for (const y of x.a ?? []) namesIn(y, out);
    return out;
  }

  /**
   * About how large the numbers were that a value was added up from: 1 - 1 is worth nothing and comes from ones. Rounding in
   * the last digits is measured against this, so that 1.6·10⁻¹⁹ isn't taken for nothing.
   */
  function bulk(x, env) {
    switch (x.t) {
      case "add": return x.a.reduce((n, t) => n + bulk(t, env), 0);
      case "neg": return bulk(x.x, env);
      case "mul": return bulk(x.l, env) * bulk(x.r, env);
      case "div": return bulk(x.l, env) / Math.abs(value(x.r, env));
      case "pow": return Math.max(Math.abs(value(x, env)), bulk(x.b, env) ** Math.max(0, value(x.e, env)));
      case "fn": return Math.max(1, Math.abs(value(x, env)));
      default: return Math.abs(value(x, env));
    }
  }
  const near = (a, b, from = 0) => Math.abs(a - b) <= 1e-7 * Math.max(Math.abs(a), Math.abs(b)) || Math.abs(a - b) <= 1e-11 * from;
  /** Values to try names at: small whole numbers first (they make a check one can do in one's head), then others of both signs. */
  function* places(names) {
    const small = [2, 3, 1, 4, 5];
    for (let k = 0; k < 48; k++) {
      const env = {};
      names.forEach((n, j) => {
        const whole = small[(k + j * (1 + (k >> 2))) % 5];
        env[n] = k < 10 ? whole : k < 18 ? ((k + j) % 2 ? whole : -whole) : (((k * 37 + j * 101 + 13) % 97) / 97) * 6 - (k % 3 ? 3 : -0.1);
      });
      yield env;
    }
  }

  /** Whether two expressions have the same value wherever both have one. A place where they differ comes back in `at`. */
  function sameValue(a, b) {
    const names = [...new Set([...namesIn(a), ...namesIn(b)])];
    let tried = 0;
    for (const env of places(names)) {
      const [x, y] = [value(a, env), value(b, env)];
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        if (x === y && !names.length) return { same: true };
        continue;
      }
      tried++;
      if (!near(x, y, bulk(a, env) + bulk(b, env))) return { same: false, at: env, a: x, b: y };
      if (!names.length) break;
    }
    return { same: tried > 0 };
  }

  const FLIP = { "<": ">", ">": "<", "≤": "≥", "≥": "≤", "=": "=", "≠": "≠", "≈": "≈" };
  /** An equation as the expression that is 0 where it holds. */
  const minus = (r) => ({ t: "add", a: [r.l, { t: "neg", x: r.r }] });
  /** Whether two equations or inequalities are one another times a number, their sides swapped or not. */
  function sameRelation(a, b) {
    const names = [...new Set([...namesIn(a), ...namesIn(b)])];
    const [f, g] = [minus(a), minus(b)];
    let k = null;
    let tried = 0;
    for (const env of places(names)) {
      const [x, y] = [value(f, env), value(g, env)];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const [none, nought] = [near(x, 0, bulk(f, env)), near(y, 0, bulk(g, env))];
      if (none && nought) continue;
      if (none || nought || (k !== null && !near(x / y, k))) return false;
      k ??= x / y;
      tried++;
    }
    if (!tried) return false;
    return k > 0 ? a.op === b.op : a.op === FLIP[b.op];
  }
  /** Where an expression in one name is 0, between -20 and 20: where it changes its sign, and not by a leap. */
  function zeros(f, n, env) {
    const at = (x) => value(f, { ...env, [n]: x });
    const found = [];
    let [x, y] = [-20.0137, at(-20.0137)];
    for (let k = 1; k <= 160; k++) {
      const [x2, y2] = [-20.0137 + k * 0.25, at(-20.0137 + k * 0.25)];
      if (Number.isFinite(y) && Number.isFinite(y2) && y * y2 < 0) {
        let [lo, hi] = [x, x2];
        for (let i = 0; i < 60; i++) {
          const mid = (lo + hi) / 2;
          if (at(mid) * y > 0) lo = mid;
          else hi = mid;
        }
        if (Math.abs(at(lo)) < 1e-6 * Math.max(Math.abs(y), Math.abs(y2))) found.push(lo);
      }
      [x, y] = [x2, y2];
    }
    return found;
  }
  /** Whether equation b holds wherever a does, as x² = 16 does where x = 4: tried at what solves a, in a name of both. */
  function follows(a, b) {
    const names = [...new Set([...namesIn(a), ...namesIn(b)])];
    const [f, g] = [minus(a), minus(b)];
    const n = names.find((x) => namesIn(a).has(x) && namesIn(b).has(x));
    if (!n) return false;
    let tried = 0;
    let k = 0;
    for (const env of places(names.filter((x) => x !== n))) {
      if (k++ > 5) break;
      for (const x of zeros(f, n, env)) {
        const there = { ...env, [n]: x };
        const y = value(g, there);
        if (!Number.isFinite(y)) continue;
        if (Math.abs(y) > 1e-6 * bulk(g, there)) return false;
        tried++;
      }
    }
    return tried > 0;
  }

  /** What a product is made of, whatever the order: its sign, what stands on top and what stands below. */
  function factorsOf(x) {
    if (x.t === "neg") {
      const f = factorsOf(x.x);
      return { ...f, minus: !f.minus };
    }
    if (x.t !== "mul" && x.t !== "div") return { minus: false, top: [x], below: [] };
    const [l, r] = [factorsOf(x.l), factorsOf(x.r)];
    const [top, below] = x.t === "mul" ? [r.top, r.below] : [r.below, r.top];
    return { minus: l.minus !== r.minus, top: [...l.top, ...top], below: [...l.below, ...below] };
  }
  /** How it is written, whatever the order of its terms and factors: 2 + 2x and 2x + 2 are the same, 2(x + 1) isn't. */
  function written(x) {
    switch (x.t) {
      case "num": return String(x.v);
      case "const": case "var": return x.n;
      case "add": return `(${x.a.map(written).sort().join("+")})`;
      case "neg": case "mul": case "div": {
        const { minus: negative, top, below } = factorsOf(x);
        const all = [...top.map(written), ...below.map((f) => `1/${written(f)}`)].filter((f) => f !== "1" && f !== "1/1").sort();
        return `${negative ? "-" : ""}${all.length === 1 ? all[0] : `[${all.join("*")}]`}`;
      }
      case "pow": return `${written(x.b)}^${written(x.e)}`;
      case "rel": return [written(x.l), written(x.r)].sort().join(x.op);
      default: return `${x.n ?? x.t}${x.of ? written(x.of) : ""}<${written(x.x)}>`;
    }
  }
  const greatest = (a, b) => (b ? greatest(b, a % b) : a);
  /** Whether something in it is still to be worked out: 27 - 6, 4x - 2x, 4 · 3p, 6x/4. */
  function unfinished(x) {
    if (!x || typeof x !== "object") return false;
    if (x.t === "add") {
      for (let i = 1; i < x.a.length; i++) if (x.a.slice(0, i).some((y) => alike(y, x.a[i]))) return true;
    }
    if (x.t === "mul" || x.t === "div") {
      const { top, below } = factorsOf(x);
      const [a, b] = [top, below].map((list) => list.filter((y) => y.t === "num"));
      if (a.length > 1 || b.length > 1) return true;
      if (a[0] && b[0] && [a[0].v, b[0].v].every(Number.isInteger) && greatest(a[0].v, b[0].v) > 1) return true;
    }
    return ["l", "r", "x", "b", "e"].some((k) => unfinished(x[k])) || (x.a ?? []).some(unfinished);
  }
  /** Two terms that can be put together: numbers, or the same thing a different number of times. */
  function alike(a, b) {
    const env = places([...new Set([...namesIn(a), ...namesIn(b)])]).next().value;
    const [x, y] = [value(a, env), value(b, env)];
    const number = (t) => !namesIn(t).size && workedOut(t) && !hasConst(t);
    if (!namesIn(a).size && !namesIn(b).size) return number(a) && number(b);
    return Number.isFinite(x / y) && x !== 0 && sameValue({ t: "mul", l: { t: "num", v: y / x }, r: a }, b).same;
  }
  const hasConst = (x, n) => !!x && typeof x === "object" && ((x.t === "const" && (!n || x.n === n)) || ["l", "r", "x", "b", "e"].some((k) => hasConst(x[k], n)) || (x.a ?? []).some((y) => hasConst(y, n)));
  /** A number that is worked out: 6, -2.5, 3/4, π, 20 %. Not 18/3 or 2 + 4. */
  function workedOut(x) {
    if (x.t === "neg" || x.t === "percent" || x.t === "degree") return workedOut(x.x);
    if (x.t === "num" || x.t === "const") return true;
    return x.t === "div" && x.l.t === "num" && x.r.t === "num" && x.r.v !== 1 && Number.isInteger(x.l.v) && Number.isInteger(x.r.v) && greatest(x.l.v, x.r.v) === 1;
  }

  /** A tree as TeX, to show how what they typed is read. */
  function toTex(x, over = 0) {
    const wrap = (level, s) => (level < over ? `(${s})` : s);
    switch (x.t) {
      case "num": return x.mixed ? `${x.mixed[1]}\\tfrac{${x.mixed[2]}}{${x.mixed[3]}}` : x.s === "∞" ? "\\infty " : (x.s ?? String(x.v)).replace(/,/g, "{,}");
      case "const": return x.n === "e" ? "e" : "\\pi ";
      case "var": {
        const [n, sub] = x.n.split("_");
        return `${TEX_OF[n] ?? n}${sub ? `_{${sub.length > 1 && /\D/.test(sub) ? `\\text{${sub}}` : sub}}` : ""}`;
      }
      case "add": return wrap(1, x.a.map((t, i) => (t.t === "neg" ? `-${toTex(t.x, 2)}` : `${i ? "+" : ""}${toTex(t, 1)}`)).join(""));
      case "neg": return wrap(1, `-${toTex(x.x, 2)}`);
      case "mul": {
        const [l, r] = [toTex(x.l, 2), toTex(x.r, x.r.t === "neg" ? 3 : 2)];
        return wrap(2, x.side && !/^[\d]/.test(r) ? l + r : `${l}\\cdot ${r}`);
      }
      case "div": return `\\frac{${toTex(x.l)}}{${toTex(x.r)}}`;
      case "pow": return x.b.t === "fn" && x.b.n !== "abs" && x.b.n !== "sqrt" ? `\\${x.b.n}^{${toTex(x.e)}}(${toTex(x.b.x)})` : `${toTex(x.b, 4)}^{${toTex(x.e)}}`;
      case "fact": return `${toTex(x.x, 4)}!`;
      case "percent": return `${toTex(x.x, 4)}\\%`;
      case "degree": return `${toTex(x.x, 4)}^{\\circ}`;
      case "fn": return x.n === "sqrt" ? `\\sqrt{${toTex(x.x)}}` : x.n === "cbrt" ? `\\sqrt[3]{${toTex(x.x)}}` : x.n === "abs" ? `|${toTex(x.x)}|`
        : `${/^a(sin|cos|tan)$/.test(x.n) ? `\\arc${x.n.slice(1)}` : `\\${x.n}`}${x.of ? `_{${toTex(x.of)}}` : ""}(${toTex(x.x)})`;
      case "rel": return `${toTex(x.l)}${{ "≤": "\\le ", "≥": "\\ge ", "≠": "\\ne ", "≈": "\\approx " }[x.op] ?? x.op}${toTex(x.r)}`;
      default: return "";
    }
  }

  /* ---------- logic: and, or, not, if … then ---------- */

  function parseLogic(text, names = []) {
    const s = tidy(text)
      .replace(/<->|<=>|≤>|⇔|≡|\biff\b/gi, "↔").replace(/->|=>|=≥|⇒|\bimplies\b/gi, "→").replace(/&&?|\/\\|\band\b|\bund\b|\^|且|与/gi, "∧")
      .replace(/\|\|?|\\\/|\bor\b|\boder\b|或/gi, "∨").replace(/[!~]|\bnot\b|\bnicht\b|-|非/gi, "¬").replace(/\btrue\b/gi, "⊤").replace(/\bfalse\b/gi, "⊥");
    const list = s.match(/[∧∨¬→↔()⊤⊥[\]]|\p{L}|\S/gu) ?? [];
    let i = 0;
    const two = (sign, next) => () => {
      const l = next();
      if (list[i] !== sign) return l;
      i++;
      return { t: sign, l, r: two(sign, next)() };
    };
    const not = () => {
      const c = list[i++];
      if (c === undefined) throw new Unreadable("end");
      if (c === "¬") return { t: "¬", x: not() };
      if (c === "(" || c === "[") {
        const x = whole();
        if (list[i] !== ")" && list[i] !== "]") throw new Unreadable("open");
        i++;
        return x;
      }
      if (c === "⊤" || c === "⊥") return { t: c };
      if (c === ")" || c === "]") throw new Unreadable("close");
      if (!/\p{L}/u.test(c)) throw new Unreadable("odd", c);
      return { t: "var", n: names.includes(c) ? c : names.find((n) => n.toLowerCase() === c.toLowerCase()) ?? c };
    };
    // v is how people type ∨, unless the line has a v of its own.
    if (!names.includes("v")) for (let k = 1; k < list.length; k++) if (list[k] === "v" && /[\p{L})\]]/u.test(list[k - 1])) list[k] = "∨";
    const and = two("∧", not);
    const or = two("∨", and);
    const then = two("→", or);
    const whole = two("↔", then);
    const tree = whole();
    if (i < list.length) throw new Unreadable(list[i] === ")" ? "close" : "odd", list[i]);
    return tree;
  }
  function truth(x, env) {
    switch (x.t) {
      case "var": return env[x.n] === true;
      case "⊤": return true;
      case "⊥": return false;
      case "¬": return !truth(x.x, env);
      case "∧": return truth(x.l, env) && truth(x.r, env);
      case "∨": return truth(x.l, env) || truth(x.r, env);
      case "→": return !truth(x.l, env) || truth(x.r, env);
      default: return truth(x.l, env) === truth(x.r, env);
    }
  }
  function sameTruth(a, b) {
    const names = [...new Set([...namesIn(a), ...namesIn(b)])].sort().slice(0, 8);
    for (let k = 0; k < 2 ** names.length; k++) {
      const env = Object.fromEntries(names.map((n, j) => [n, !((k >> j) & 1)]));
      const [x, y] = [truth(a, env), truth(b, env)];
      if (x !== y) return { same: false, at: env, a: x, b: y };
    }
    return { same: true };
  }
  function logicTex(x, inside = false) {
    if (x.t === "var") return x.n;
    if (x.t === "⊤" || x.t === "⊥") return x.t === "⊤" ? "\\top " : "\\bot ";
    if (x.t === "¬") return `\\neg ${logicTex(x.x, true)}`;
    const s = `${logicTex(x.l, true)}${{ "∧": "\\land ", "∨": "\\lor ", "→": "\\to ", "↔": "\\leftrightarrow " }[x.t]}${logicTex(x.r, true)}`;
    return inside ? `(${s})` : s;
  }

  /* ================================================================================================================
     4. Judging what they typed
     ================================================================================================================ */

  const bare = (s) => s.normalize("NFKC").replace(/\\(?:mathrm|text|operatorname)\b|\\[,;: ]|[_^{}$`\s]/g, "").replace(/\\(?:to|rightarrow|longrightarrow)\b/g, "→").replace(/->/g, "→").replace(/\\([%#&])/g, "$1");

  /** Full width letters and signs, as a Chinese keyboard writes them, made plain. x² stays x². */
  const halfWidth = (s) => s.replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/\u3000/g, " ");
  /** What joins several answers: x = 2 or x = 3; 2, 3; (2; 3). A comma with no space after it may be a decimal comma. */
  const OR = "or|oder|ou|o|или|或|and|und|et|y|и|和";
  /**
   * Several answers in one gap, in or out of brackets: the items, and the brackets they stand in ("" for none). null when it
   * is one answer. `typed`: as people type it, not TeX.
   */
  function itemsOf(text, typed = false) {
    let s = typed ? halfWidth(text).trim() : text.replace(/\{,\}/g, "\u0001").replace(/\\left|\\right/g, "").replace(/\\([{}])/g, (_, c) => (c === "{" ? "\u0002" : "\u0003")).trim();
    if (!typed) s = s.replace(/^\u0002(.*)\u0003$/s, "{$1}").replace(/[\u0002\u0003]/g, (c) => (c === "\u0002" ? "\\{" : "\\}"));
    let pair = "";
    const last = s.at(-1);
    if (/^[([{]/.test(s) && /[)\]}]$/.test(s)) {
      let depth = 0;
      const ends = [...s].findIndex((c) => (/[([{]/.test(c) ? !++depth : /[)\]}]/.test(c) && !--depth));
      if (ends === s.length - 1) {
        pair = s[0] + last;
        s = s.slice(1, -1);
      }
    }
    const words = typed ? `\\s+(?:${OR}|v)\\s+|∨|或|和` : `\\\\text\\{\\s*(?:${OR})\\s*\\}|\\\\(?:lor|vee|qquad|quad)(?![a-zA-Z])|∨`;
    const cut = (comma) => {
      const out = [""];
      let depth = 0;
      const re = new RegExp(`${words}|[\\s\\S]`, "giy");
      for (let m; (m = re.exec(s)); ) {
        const c = m[0];
        if (/^[([{]$/.test(c)) depth++;
        else if (/^[)\]}]$/.test(c)) depth--;
        if (!depth && (c.length > 1 || c === "∨" || c === ";" || (c === "|" && pair === "()") || (c === "," && comma(s.slice(re.lastIndex))))) out.push("");
        else out[out.length - 1] += c;
      }
      return out.map((x) => x.replace(/\u0001/g, "{,}").trim()).filter(Boolean);
    };
    let items = cut((rest) => (!typed && pair) || /^\s/.test(rest));
    if (items.length < 2 && typed) items = cut(() => true);
    return items.length > 1 ? { items, pair } : null;
  }

  /**
   * What kind of answer a gap has, which decides how it is judged: a number, an expression, a relation (an equation or
   * inequality), a list of those, logic, a formula (H_2O: as written, capitals count), code (as written) or words. null: it
   * can't be judged.
   */
  function gapKind({ answer, where }) {
    if (where === "code") return { kind: /^-?\d+(\.\d+)?$/.test(answer) ? "number" : "code", tree: /^-?\d/.test(answer) ? tryParse(answer) : null, names: [] };
    if (where === "words") {
      const tree = /^[-−+]?[\d.,]+(\s*\/\s*\d+)?\s*%?$/.test(answer) ? tryParse(tidy(answer)) ?? tryParse(tidy(answer), { comma: true }) : null;
      return tree ? { kind: "number", tree, names: [] } : { kind: "words", names: [] };
    }
    const list = itemsOf(answer);
    if (list) {
      const kinds = list.items.map((x) => gapKind({ answer: x, where }));
      if (kinds.every((k) => k && /^(number|expression|relation)$/.test(k.kind))) return { kind: "list", names: [...new Set(kinds.flatMap((k) => k.names))], kinds, ...list };
    }
    const { text, odd, roman } = typedForm(answer);
    if (odd || !text) return null;
    if (roman) return bare(answer).length <= 40 ? { kind: "formula", names: [] } : null;
    if (/[∧∨¬]/.test(text) || (/[→↔]/.test(text) && !/[\d+*/]/.test(text))) {
      try {
        const tree = parseLogic(text);
        return { kind: "logic", tree, names: [...namesIn(tree)] };
      } catch { return null; }
    }
    const [point, comma] = [tryParse(text), tryParse(text, { comma: true })];
    const tree = point ?? comma;
    if (!tree) return bare(answer).length <= 24 && !/\\/.test(bare(answer)) ? { kind: "formula", names: [] } : null;
    const names = [...namesIn(tree)];
    if (tree.t === "rel") return { kind: "relation", tree, names };
    if (names.length) return { kind: "expression", tree, names };
    // 1{,}250 and 12.000 can be read in two ways, and nothing here says which: a right answer is never called wrong for it.
    const also = comma && point && comma.t === "num" && comma.v !== point.v && /,|\.000$/.test(text) ? comma : null;
    return { kind: "number", tree, names, also };
  }
  function tryParse(text, options) {
    try { return parse(text, options); } catch { return null; }
  }

  /** The ways what they typed can be read: a comma as in 1,5 or 1,500, and 1/2x either way. Throws when there is none. */
  function readings(typed, names, goal = null) {
    let text = tidy(typed).replace(/^[=≈]\s*/, "").replace(/=>/g, "≥");
    // 1.6e-19, unless the answer has the number e in it.
    if (!hasConst(goal, "e") && !names.some((n) => /^e$/i.test(n))) text = text.replace(/(\d)[eE]([+-]?\d+)(?![\d.]*\p{L})/gu, "$1*10^($2)");
    const out = [];
    let error = null;
    for (const comma of /,|\d\.\d{3}(?!\d)/.test(text) ? [true, false] : [false]) {
      for (const tight of /[/:]/.test(text) ? [false, true] : [false]) {
        try { out.push(parse(text, { names, comma, tight })); } catch (e) { error ??= e; }
      }
    }
    if (!out.length) throw error;
    return out;
  }

  /** The decimals a number is written with, also as in 1.6 · 10⁻¹⁹. */
  const decimalsIn = (x) => (x.t === "neg" || x.t === "percent" || x.t === "degree" ? decimalsIn(x.x) : x.t === "mul" ? (power10(x) ? decimalsIn(x.l) : 0)
    : x.t === "num" && !x.mixed ? (/[.,](\d+)$/.exec(x.s ?? "")?.[1].length ?? 0) : 0);
  const power10 = (x) => x.t === "mul" && x.r.t === "pow" && x.r.b.t === "num" && x.r.b.v === 10;
  /** Half a step of a number's last digit, which is as well as it is known: 0.005 for 9.81. null when it isn't one number written out. */
  function grain(x) {
    const inner = x.t === "neg" || x.t === "percent" || x.t === "degree" ? grain(x.x) : null;
    if (x.t === "num") return x.mixed ? null : 0.5 * 10 ** -decimalsIn(x);
    if (power10(x)) return grain(x.l) === null ? null : grain(x.l) * value(x.r, {});
    return inner === null ? null : x.t === "percent" ? inner / 100 : x.t === "degree" ? (inner * Math.PI) / 180 : inner;
  }

  const right = { right: true };
  const nudge = (say, ...what) => ({ right: false, miss: false, say, what });
  const miss = (say, ...what) => ({ right: false, miss: true, say, what });

  const squeezed = (s) => s.replace(/[\s_]/g, "").toLowerCase();
  /** What stands before the gap, up to its equals sign: the y of `y = [[…]]`, and every link of a chain. */
  function namedBefore(gap) {
    const before = (gap.before ?? "").replace(/\s+$/, "");
    if (gap.where === "words") return [/([\p{L}_][\p{L}\p{N}_]*)\s*=$/u.exec(before)?.[1] ?? ""].map(squeezed);
    const m = /^([\s\S]*?)(?:=|\\approx|≈)$/.exec(before);
    if (!m) return [];
    const near_ = m[1].split(gap.where === "code" ? /[,;]/ : /\\(?:Rightarrow|implies|iff|Leftrightarrow|to|quad|qquad)(?![a-zA-Z])|\\text\{[^}]*\}|[,;]/).at(-1);
    return near_.split(/=|\\approx|≈/).map((x) => squeezed(gap.where === "code" ? x : typedForm(x).text));
  }
  /** What they typed without what stands round the gap already: "y = 2x" and "2x = 8" where the line is y = [[2x]] = 8. */
  function onlyTheirs(gap, typed) {
    let t = halfWidth(typed).trim();
    const first = /^([^=≈<>]+)[=≈](?!=)/.exec(t);
    if (first && namedBefore(gap).includes(squeezed(tidy(first[1])))) t = t.slice(first[0].length).trim();
    const after = gap.where === "maths" ? /^\s*(?:=|\\approx)([^=]+)/.exec(gap.after ?? "") : null;
    const last = /[=≈]([^=≈<>]+)$/.exec(t);
    if (after && last && squeezed(typedForm(after[1]).text) === squeezed(tidy(last[1]))) t = t.slice(0, last.index).trim();
    return t || typed;
  }

  /** Whether number x is the one that's asked, `goal`, or what's off. `about`: the line says it's rounded. */
  function numberVerdict(gap, goal, x, about) {
    const [a, v] = [value(goal, {}), value(x, {})];
    if (Number.isNaN(v)) return miss("other");
    const plain = workedOut(goal);
    const places_ = decimalsIn(goal);
    // Two numbers written out are the same to the last digit: 268435457 isn't 2 to the 28th.
    if (v === a || (plain && workedOut(x) ? Math.abs(v - a) <= 1e-12 * Math.abs(a) : near(v, a, a ? 0 : bulk(x, {})))) {
      if (plain && !workedOut(x) && !(power10(x) && workedOut(x.l))) return nudge("workout");
      // A program tells 3.0 from 3.
      if (gap.where === "code" && places_ && !decimalsIn(x)) return nudge("decimals", places_);
      return gap.exact && places_ === 0 && written(x) !== written(goal) ? nudge("form") : right;
    }
    const off = Math.abs(v - a);
    const within = (room) => room !== null && off <= room * (1 + 1e-6);
    if ((about || places_) && within(grain(goal) ?? 0.005 * Math.abs(a))) {
      if (plain && !workedOut(x)) return nudge("workout");
      // 9.807 is as good as 9.81. 0.46 is only 0.5 where the line says it is rounded.
      return about || off <= 0.005 * Math.abs(a) ? right : nudge("decimals", places_);
    }
    if (within(grain(x)) && off <= 0.11 * Math.abs(a)) {
      if (decimalsIn(x) < places_) return nudge("decimals", places_);
      if (!plain || goal.t === "div") return nudge("rounded");
    }
    if (x.t === "percent" && goal.t !== "percent" && numberVerdict(gap, goal, x.x, about).right) return nudge("unit", "");
    if (goal.t === "percent" && near(v, value(goal.x, {}))) return nudge("mark", "%");
    if (goal.t === "degree" && near(v, value(goal.x, {}))) return nudge("mark", "°");
    if (near(v, -a)) return miss("sign");
    const tens = Math.log10(v / a);
    if (Number.isFinite(tens) && Math.abs(tens) > 0.5 && Math.abs(tens - Math.round(tens)) < 1e-7) return miss("point");
    return Number.isFinite(v) ? miss(v > a ? "big" : "small") : miss("other");
  }
  /** Of several ways to read what they typed, the kindest that is true. */
  function best(trees, verdict) {
    let last = null;
    for (const x of trees) {
      const v = verdict(x);
      if (v.right || (!v.miss && (!last || last.miss)) || !last) last = v;
      if (v.right) break;
    }
    return last;
  }
  const isAbout = (gap) => /(\\approx|≈|\\sim|\\doteq)\s*$/.test(gap.before ?? "");

  function judgeNumber(gap, kind, typed) {
    // "6 kg" where the line goes on with kg, or "x = 6" where it starts with x =: the number is what's asked.
    let t = onlyTheirs(gap, typed);
    const next = squeezed(typedForm(gap.after ?? "").text).replace(/[()]/g, "");
    const unit = /^([-−+]?[\d.,\s]*\d)\s*([^\d\s.,+*/^()=-].*)$/u.exec(t);
    if (unit && next && next.startsWith(squeezed(tidy(unit[2])).replace(/[()]/g, ""))) t = unit[1];
    t = t.replace(/^[€$£¥]\s*(?=[\d.-])/, "");
    /** The number is there, with a word after it that doesn't belong in the gap: 7 euros. */
    const number = () => {
      const m = /^([-−+]?\d[\d.,]*(?:\s*\/\s*\d+)?)\s*[\p{L}€$£¥%°].*$/u.exec(t);
      const inner = m && judgeNumber({ ...gap, after: "" }, kind, m[1]);
      return !inner ? null : inner.right ? nudge("unit", /\\(?:text|mathrm)|%|\\circ/.test(gap.after ?? "") ? /^[^,;=]{1,8}/.exec(next)?.[0] ?? "" : "") : inner;
    };
    let trees;
    try { trees = readings(t, namesOfLine(gap), kind.tree); } catch (e) {
      const inner = number();
      return inner ?? (/\d/.test(t) || e.code !== "odd" ? nudge("read", e.code ?? "odd", e.what ?? "") : nudge("number"));
    }
    const goals = [kind.tree, kind.also].filter(Boolean);
    return best(trees, (tree) => {
      let x = tree;
      if (x.t === "rel") {
        if (!"=≈".includes(x.op)) return nudge("number");
        x = x.l.t === "var" ? x.r : x.r.t === "var" ? x.l : x;
      }
      const strange = [...namesIn(x)][0];
      if (strange || x.t === "rel") return number() ?? (/\d/.test(t) ? miss("unknown", strange ?? "=") : nudge("number"));
      return best(goals, (goal) => numberVerdict(gap, goal, x, isAbout(gap)));
    });
  }

  /** The names the rest of the line uses, so that "x = 6" typed into `x = [[6]]` is understood. */
  function namesOfLine(gap) {
    if (gap.where !== "maths") return [];
    return [...new Set((typedForm(`${gap.before ?? ""} ${gap.after ?? ""}`).text.match(/\p{L}(?:_[\p{L}\p{N}]+)?/gu) ?? []))];
  }

  function expressionVerdict(gap, goal, names, x, typed) {
    if (x.t === "rel") return nudge("side");
    const strange = [...namesIn(x)].find((n) => !names.includes(n));
    if (strange) return miss("unknown", strange);
    const { same, at, a, b } = sameValue(x, goal);
    if (same) return finished(gap, goal, x, typed);
    if (sameValue({ t: "neg", x }, goal).same) return miss("sign");
    return at ? miss("differs", at, a, b) : miss("other");
  }
  function relationVerdict(gap, goal, names, x, typed) {
    const alone = [goal.l, goal.r].find((s) => s.t === "var");
    const other = alone === goal.l ? goal.r : goal.l;
    const solved = alone && goal.op === "=" && !namesIn(other).has(alone.n) ? alone.n : null;
    /** Only the value of what stands alone: 4 for x = 4. */
    const only = (y) => (namesIn(other).size || !workedOut(other) ? expressionVerdict({ ...gap, exact: false }, other, names, y, typed)
      : [...namesIn(y)].length ? miss("unknown", [...namesIn(y)][0]) : numberVerdict({ ...gap, exact: false }, other, y, false));
    if (x.t !== "rel") return solved ? only(x) : nudge("sides");
    const strange = [...namesIn(x)].find((n) => !names.includes(n));
    if (strange) return miss("unknown", strange);
    if (!sameRelation(x, goal)) {
      if (solved && x.op === "=") {
        const theirs = x.l.t === "var" && x.l.n === solved ? x.r : x.r.t === "var" && x.r.n === solved ? x.l : null;
        if (theirs && !namesIn(theirs).has(solved)) return only(theirs);
      }
      const both = x.op === "=" && goal.op === "=";
      const [on, back] = both ? [follows(goal, x), follows(x, goal)] : [false, false];
      if (solved && on) return nudge("alone", solved);
      if (!on) {
        if (back) return miss("lost");
        if (x.op === goal.op) for (const l of ["l", "r"]) if (sameValue(x[l], goal[l]).same && namesIn(goal[l]).size) return miss("half", l === "l");
        if (sameRelation({ ...x, op: "=" }, { ...goal, op: "=" })) return miss("way");
        return miss("other");
      }
    }
    if (solved) {
      const theirs = x.l.t === "var" && x.l.n === solved ? x.r : x.r.t === "var" && x.r.n === solved ? x.l : null;
      if (!theirs || namesIn(theirs).has(solved)) return nudge("alone", solved);
      if (!namesIn(other).size && workedOut(other) && !workedOut(theirs)) return nudge("workout");
    }
    return finished(gap, goal, x, typed);
  }
  function judgeMaths(gap, kind, typed) {
    const t = kind.tree.t === "rel" ? typed : onlyTheirs(gap, typed);
    let trees;
    try { trees = readings(t, kind.names, kind.tree); } catch (e) { return nudge("read", e.code ?? "odd", e.what ?? ""); }
    return best(trees, (x) => (kind.tree.t === "rel" ? relationVerdict : expressionVerdict)(gap, kind.tree, kind.names, x, t));
  }
  /** Its meaning is right. Is it also this step, or still the line above, or not the form that was asked for? */
  function finished(gap, goal, x, typed) {
    if (written(x) === written(goal)) return right;
    const squeeze = (s) => s.replace(/[\s*()]/g, "");
    if (gap.above && squeeze(typedForm(gap.above).text).includes(squeeze(tidy(typed))) && squeeze(tidy(typed)).length > 1) return nudge("above");
    if (!unfinished(goal) && unfinished(x)) return nudge("workout");
    return gap.exact ? nudge("form") : right;
  }

  /** Several answers: x = 2 or x = 3 in either order, but the numbers of a point (2, 3) in theirs. */
  function judgeList(gap, kind, typed) {
    const bracketed = kind.pair && kind.pair !== "{}";
    const theirs = itemsOf(onlyTheirs(gap, typed), true);
    const n = kind.items.length;
    if (!theirs) return judge({ ...gap, answer: kind.items[0], wrong: undefined }, typed)?.say === "read" ? nudge("read", "end", "") : nudge("more", n);
    if (theirs.items.length !== n) return nudge("more", n);
    const gapsOfList = kind.items.map((answer) => ({ where: "maths", answer }));
    const verdicts = gapsOfList.map((g, i) => judge(g, theirs.items[i]));
    const swapped = verdicts.some((v) => !v.right) && permuted(gapsOfList, theirs.items);
    if (swapped && bracketed) return miss("order");
    const bad = swapped ? null : verdicts.find((v) => !v.right && v.miss) ?? verdicts.find((v) => !v.right);
    if (bad) return bad.miss && !["sign", "point", "unknown"].includes(bad.say) ? miss("other") : bad;
    return bracketed && theirs.pair && theirs.pair !== kind.pair ? nudge("brackets") : right;
  }
  /** Whether the right answers are all there, each in another's place. */
  function permuted(gaps, typed) {
    const left = [...gaps];
    return typed.every((t) => {
      const i = left.findIndex((g) => judge(g, t)?.right);
      return i >= 0 && left.splice(i, 1).length > 0;
    });
  }

  function judgeLogic(gap, kind, typed) {
    let x;
    try { x = parseLogic(typed, kind.names); } catch (e) { return nudge("read", e.code ?? "odd", e.what ?? ""); }
    const strange = [...namesIn(x)].find((n) => !kind.names.includes(n));
    if (strange) return miss("unknown", strange);
    const { same, at, a, b } = sameTruth(x, kind.tree);
    if (!same) return miss("truth", at, a, b);
    if (logicTex(x) === logicTex(kind.tree)) return right;
    const squeeze = (s) => s.replace(/[\s()]/g, "");
    if (gap.above && squeeze(typedForm(gap.above).text).includes(squeeze(typedForm(logicTex(x)).text))) return nudge("above");
    return gap.exact ? nudge("form") : right;
  }

  /** How many letters to add, drop, change or swap to get from one word to the other. */
  function distance(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
    return d[a.length][b.length];
  }
  const spoken = (s) => s.normalize("NFKC").replace(/[’‘`´]/g, "'").replace(/[“”„«»]/g, '"').replace(/\s+/g, " ").replace(/^[\s"'.,;:!?。，]+|[\s"'.,;:!?。，]+$/g, "");
  /** Without accents; the letters Unicode doesn't take apart are spelled the way people type them. */
  const PLAIN = { ß: "ss", œ: "oe", æ: "ae", ø: "o", ł: "l", đ: "d", ı: "i", ð: "d", þ: "th" };
  const noAccents = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC").replace(/[ßœæøłđıðþ]/g, (c) => PLAIN[c]);
  /** ä typed as ae and ß as ss, as on a keyboard without them. */
  const spelledOut = (s) => s.replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");

  function judgeWords(gap, typed) {
    const said = spoken(typed);
    if (!said) return nudge("read", "end", "");
    // In words, "|" stands between answers that are all right.
    const answers = gap.answer.split("|").map(spoken).filter(Boolean);
    const low = said.toLowerCase();
    if (answers.some((x) => x === said)) return right;
    const same = answers.find((x) => spelledOut(x.toLowerCase()) === spelledOut(low));
    if (same) return gap.exact ? nudge("capitals") : right;
    if (answers.some((x) => noAccents(x.toLowerCase()) === noAccents(low))) return nudge("accents");
    if (answers.some((x) => x.length >= 5 && distance(x.toLowerCase(), low) === 1)) return nudge("spelling");
    return miss("other");
  }

  function judgeAsWritten(gap, typed) {
    if (gap.where === "code") {
      // Spaces count only inside quotes, and "a" is 'a'.
      const tight = (s) => (s.normalize("NFKC").match(/"[^"]*"|'[^']*'|[^\s"']+|["']/g) ?? []).map((x) => (/^'.*'$/.test(x) ? `"${x.slice(1, -1)}"` : x)).join("");
      const [want, got] = [tight(gap.answer), tight(typed)];
      return want === got ? right : want.toLowerCase() === got.toLowerCase() ? nudge("capitals") : miss("other");
    }
    const [want, got] = [bare(gap.answer), bare(tidy(typed).replace(/[()*]/g, ""))].map((s) => s.replace(/[()]/g, ""));
    // The molecules on one side of a reaction may come in any order.
    const sides = (s) => s.split("→").map((side) => side.split("+").sort().join("+")).join("→");
    if (want === got || sides(want) === sides(got)) return right;
    return sides(want.toLowerCase()) === sides(got.toLowerCase()) ? nudge("capitals") : miss("other");
  }

  /**
   * Judges what was typed into a gap: `{right: true}`, or why not (`say`, `what`) and whether it counts as a miss: something
   * unreadable, unfinished or misspelt doesn't. `gap` is one of gapsOf(line), with `exact`, the maths of the line `above`,
   * and the mistakes the lesson knows (`wrong`: [{answer, why}]); one of those comes back as `known`.
   */
  function judge(gap, typed) {
    if (!String(typed).trim()) return null;
    const kind = gapKind(gap);
    const by = (g, k) => {
      if (!k) return miss("other");
      if (k.kind === "words") return judgeWords(g, typed);
      if (k.kind === "formula" || k.kind === "code") return judgeAsWritten(g, typed);
      if (k.kind === "logic") return judgeLogic(g, k, typed);
      if (k.kind === "list") return judgeList(g, k, typed);
      return k.kind === "number" ? judgeNumber(g, k, typed) : judgeMaths(g, k, typed);
    };
    const verdict = by(gap, kind);
    if (verdict.right || !gap.wrong?.length) return verdict;
    const known = gap.wrong.findIndex((w) => {
      const other = { ...gap, answer: stripDollars(w.answer), exact: false, above: null };
      const v = by(other, gapKind(other));
      return v.right || ["workout", "unit"].includes(v.say);
    });
    return known < 0 ? verdict : { right: false, miss: true, known };
  }

  /**
   * All the gaps of a line. Where the gaps ask for the same kind of thing in the same place, as in x = [[2]] or x = [[3]] and
   * (x + [[2]])(x + [[3]]), an answer is right in any of them, once. Elsewhere right answers in each other's places are no miss:
   * they are told so.
   */
  function judgeAll(gaps, typed) {
    const verdicts = gaps.map((gap, i) => judge(gap, typed[i]));
    if (gaps.length < 2 || verdicts.every((v) => !v || v.right) || typed.some((t) => !String(t).trim())) return verdicts;
    if (new Set(gaps.map(placeOf)).size > 1 || placeOf(gaps[0]) === null) {
      return permuted(gaps.map((g) => ({ ...g, wrong: undefined })), typed) ? verdicts.map((v) => (v.right ? right : nudge("swapped"))) : verdicts;
    }
    const free = gaps.filter((_, i) => !verdicts[i].right);
    const taken = verdicts.map((v, i) => {
      const k = v.right ? -1 : free.findIndex((g) => judge(g, typed[i]).right);
      if (k >= 0) free.splice(k, 1);
      return v.right || k >= 0;
    });
    // What answers none of them is held against the ones that are left.
    return taken.map((ok, i) => (ok ? right : judge(free.shift(), typed[i])));
  }
  /** What a gap stands in, other gaps as □: its equation, its side of it and its own term. null inside a fraction, a power or an index. */
  function placeOf(gap) {
    if (gap.where !== "maths") return null;
    const plain = (t) => t.replace(/\\(?:left|right)(?![a-zA-Z])/g, "").replace(/\[\[.*?\]\]/g, "□");
    const [before, after] = [plain(gap.before), plain(gap.after)];
    if ((before.match(/\{/g) ?? []).length !== (before.match(/\}/g) ?? []).length || /[_^]\s*$/.test(before)) return null;
    const parts = `${before}@${after}`.split(/[,;()]|\\(?:lor|vee|quad|qquad)(?![a-zA-Z])|\\text\{[^}]*\}/);
    const mine = parts.find((x) => x.includes("@")).replace(/\s/g, "");
    const side = mine.split("=").find((x) => x.includes("@"));
    const [, sign, term] = /(^|[-+])([^-+]*@[^-+]*)/.exec(side);
    if (/\\(?:div|frac)|[/:]/.test(term)) return null;
    return [mine, side, `${sign === "-" ? "-" : ""}${term}`].map((x) => x.replace("@", "□")).join("|");
  }
  const stripDollars = (s) => s.trim().replace(/^\$([^$]+)\$$/, "$1").replace(/^`([^`]+)`$/, "$1");

  /** How what they typed is read, as TeX, while they type; null when it says no more than what stands in the box already. */
  function readAs(gap, typed) {
    const kind = gapKind(gap);
    if (!kind || !["number", "expression", "relation", "logic"].includes(kind.kind)) return null;
    // 36/4 says all there is to say.
    if (/^\s*[-−]?[\d.,]+\s*(?:[-+*/]\s*[\d.,]+\s*)?$/.test(typed)) return null;
    try {
      if (kind.kind === "logic") return /and|or|not|[&|!~>-]/i.test(typed) ? logicTex(parseLogic(typed, kind.names)) : null;
      if (!/[/^*√²³]|sqrt|pi|\*\*/i.test(typed)) return null;
      // Of 1/2x and the like, the reading most people mean: 1 over 2x.
      return toTex(readings(typed, kind.names, kind.tree).at(-1));
    } catch {
      return null;
    }
  }

  /** What they typed as TeX, to look at later; null when it doesn't read as maths. */
  function typedTex(gap, typed) {
    const kind = gapKind(gap);
    try {
      if (kind?.kind === "logic") return logicTex(parseLogic(typed, kind.names));
      return kind && /^(number|expression|relation)$/.test(kind.kind) && gap.where === "maths" ? toTex(readings(typed, [...kind.names, ...namesOfLine(gap)], kind.tree).at(-1)) : null;
    } catch {
      return null;
    }
  }

  // For the server (lib/widgets/kinds/steps.ts) and the tests. In the frame nobody else runs.
  globalThis.stepsLogic = { gapsOf, partsOf, gapKind, judge, judgeAll, readAs, follow, eachPiece, stripDollars };

  /* ================================================================================================================
     5. The frame
     ================================================================================================================ */

  const P = globalThis.widgetPure;

  // COPY: the buttons and questions.
  const WORDS = {
    back: "Back",
    next: "Next line",
    check: "Check",
    hint: "Hint",
    show: "Show me",
    similar: "Now a similar one",
    whole: "See the whole solution",
    again: "Start again",
    why: "Why?",
    askDo: "What would you do next?",
    askLine: "What does the line turn into?",
    gap: "Your answer",
    reads: "Reads as",
    said: (n) => (n ? "Then you said" : "First you said"),
    stop: ".",
    filled: "This one was filled in for you.",
    page: "The whole solution",
    allRight: (n) => (n === 1 ? "You got it at the first try" : `You got all ${n} at the first try`),
    someRight: (right, asked) => (right ? `You got ${right} of ${asked} at the first try` : asked === 1 ? "It took more than one try" : "None of them worked at the first try"),
    progress: (line, lines, n, of) => (of > 1 ? `Problem ${n} of ${of}, line ${line} of ${lines}` : `Line ${line} of ${lines}`),
  };
  const shown = (v) => (typeof v === "number" ? P.fmt(Number(v.toPrecision(6))) : String(v));
  // COPY: why an answer isn't right, worked out from the answer itself. A mistake the lesson knows has words of its own.
  const SAY = {
    read: (code, what) => ({
      open: "A bracket is still open.",
      close: "There's a closing bracket too many.",
      end: "Something is missing at the end.",
    })[code] ?? `The “${what}” doesn't fit there.`,
    workout: () => "That's right. Now work it out.",
    decimals: (n) => `Close. Give it to ${n} decimal ${n === 1 ? "place" : "places"}.`,
    form: () => "It's worth the same, but this step wants it written another way.",
    rounded: () => "That's rounded. Write it exactly.",
    number: () => "A number goes in here.",
    unit: (unit) => (unit ? `Only the number goes in here, in ${unit}.` : "Only the number goes in here."),
    mark: (sign) => `The number is right. It needs ${sign} after it.`,
    more: (n) => `${n} answers go in here, with a comma between them.`,
    order: () => "The right ones are there, but not in this order.",
    brackets: () => "The numbers are right. Look at the brackets again.",
    swapped: () => "The right ones are there, but not each in its own place.",
    above: () => "That's still how the line above has it.",
    alone: (x) => `That's true, but ${x} isn't on its own yet.`,
    sides: () => "Write the whole line, both sides of it.",
    side: () => "Only the missing part goes in here.",
    sign: () => "The size is right, but the sign isn't.",
    point: () => "The digits are right, but the decimal point is in another place.",
    big: () => "That's too big.",
    small: () => "That's too small.",
    unknown: (x) => `The ${x} doesn't belong in here.`,
    differs: (at, yours, right) => `Try ${Object.entries(at).map(([n, v]) => `${n.replace("_", "")} = ${shown(v)}`).join(" and ")}: yours gives ${shown(yours)}, and it should give ${shown(right)}.`,
    truth: (at, yours) => `When ${Object.entries(at).map(([n, v]) => `${n} is ${v}`).join(" and ")}, yours comes out ${yours}, and it should be ${!yours}.`,
    half: (left) => (left ? "The left side is right. Look at the right side again." : "The right side is right. Look at the left side again."),
    way: () => "Both sides are right. Look at the sign between them.",
    lost: () => "That leaves out a solution.",
    spelling: () => "Almost. Look at it letter by letter.",
    accents: () => "Almost. Check the accents.",
    capitals: () => "Almost. Check the capital letters.",
    other: () => "That isn't it yet.",
  };

  /** Its own marks, which the spec can replace with one of the same id. The notes are his, never the student's. */
  const MARKS = [
    { id: "done", when: null, note: "They worked through all of it: {right} of {asked} questions right at the first try, {shown} filled in for them. Mistakes: {mistakes}." },
    { id: "stuck", when: null, note: "They're stuck on line {line} of problem {problem} ({asking}). Last they tried: {tried}." },
  ];

  /** A line, or an answer to pick, that is one formula and nothing else. */
  const ONE_FORMULA = /^\s*\$[^$]*\$\s*$/;
  /** A number and its unit stay in one row: 2 €, 20 m/s, 5 %. */
  const together = (s) => s.replace(/(\d|^) (?=(?:[€$£¥%‰°]|(?:[kcmdµnM]?(?:m|g|l|s|N|J|W|V|A|K|Hz|Pa)|min|h|km\/h|kWh)(?:[²³]|\/\p{L}+[²³]?)?(?![\p{L}])))/gu, "$1\u00a0");

  const SVG = "http://www.w3.org/2000/svg";
  function shape(tag, attributes) {
    const el = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, v);
    return el;
  }
  const EASE = "cubic-bezier(0.3, 0.7, 0.2, 1)";
  const COLOUR = 0x100000;
  const union = (rects) => {
    const x = Math.min(...rects.map((r) => r.x));
    const y = Math.min(...rects.map((r) => r.y));
    return { x, y, w: Math.max(...rects.map((r) => r.x + r.w)) - x, h: Math.max(...rects.map((r) => r.y + r.h)) - y };
  };
  /** Lists that follow one another, as runs: [1,2,3,7] → [[1,2,3],[7]]. */
  const runs = (list) => list.reduce((out, n) => {
    if (out.length && n === out.at(-1).at(-1) + 1) out.at(-1).push(n);
    else out.push([n]);
    return out;
  }, []);

  function build(host, spec) {
    const { make } = host;
    host.marks(MARKS);

    /** A button; `quiet` for everything but the way on. */
    const button = (words, className, press) => {
      const b = make("button", className, words);
      b.type = "button";
      b.addEventListener("click", press);
      return b;
    };

    /* ---------- drawing a line: its text, and the pieces it is made of ---------- */

    /**
     * Draws `text` into `el` and gives back its pieces in order: {key, els, mine}. `slot(n, gap)` gives the box that stands
     * in a gap; without it the gaps are drawn filled in, and their pieces are `mine`: the student's.
     */
    function draw(el, text, slot) {
      const pieces = [];
      const gaps = gapsOf(text);
      const alone = ONE_FORMULA.test(text);
      let g = 0;

      function maths(src) {
        const span = make("span", "maths");
        const mine = [];
        const from = pieces.length;
        // A line that is one formula is written as on paper: its fractions at full size.
        const size = alone ? "\\displaystyle " : "";
        const paint = (piece, tex) => `\\textcolor{#${(COLOUR + pieces.push(piece) - 1).toString(16)}}{${tex}}`;
        const note = (own) => (tex, key, depth) => paint({ key, depth, els: [], mine: own }, tex);
        const painted = eachPiece(src, note(false), (answer) => {
          const n = g++;
          if (!slot) return eachPiece(answer, note(true), null);
          const box = slot(n, gaps[n]);
          mine.push(box);
          return paint({ key: "\u0000", depth: 0, els: [], box }, `\\rule[-0.5em]{${box.dataset.wide}em}{1.6em}`);
        });
        host.tex(span, `$${size}${painted}$`);
        if (span.querySelector(".katex-error")) {
          // KaTeX can't draw it in pieces: then it is one piece, and a gap's box stands after it.
          pieces.length = from;
          host.tex(span, `$${size}${src.replace(/\[\[|\]\]/g, "")}$`);
          pieces.push({ key: src, depth: 0, els: [span] }, ...mine.map((box) => ({ key: "\u0000", depth: 0, els: [box], box })));
          return [span, ...mine];
        }
        for (const x of span.querySelectorAll("[style*=color]")) {
          const c = /(\d+)\D+(\d+)\D+(\d+)/.exec(x.style.color);
          const piece = c && pieces[Number(c[1]) * 65536 + Number(c[2]) * 256 + Number(c[3]) - COLOUR];
          x.style.color = "";
          x.style.borderColor = "";
          if (!piece || piece.els.some((y) => y.contains(x))) continue;
          if (piece.box) {
            x.replaceWith(piece.box);
            piece.els = [piece.box];
          } else {
            x.classList.add("piece");
            piece.els.push(x);
          }
        }
        return [span];
      }

      function words(part) {
        const box = part.kind === "code" ? make("code") : part.kind === "bold" ? make("b") : document.createDocumentFragment();
        const cut = part.kind === "code" ? codeWords : wordsOf;
        const add = (s, mine) => {
          for (const w of cut(part.kind === "code" ? s : together(s))) {
            if (/^\s+$/.test(w)) {
              box.append(w);
              continue;
            }
            const span = make("span", "piece", w);
            pieces.push({ key: part.kind === "code" ? w : w.toLowerCase(), depth: 0, els: [span], mine });
            box.append(span);
          }
        };
        let from = 0;
        for (let i = 0; i < part.text.length; i++) {
          const end = gapEnd(part.text, i);
          if (!end) continue;
          add(part.text.slice(from, i));
          const n = g++;
          if (slot) {
            const input = slot(n, gaps[n]);
            pieces.push({ key: "\u0000", depth: 0, els: [input], box: input });
            box.append(input);
          } else add(gaps[n].answer.split("|")[0].trim(), true);
          from = end;
          i = end - 1;
        }
        add(part.text.slice(from));
        return [box];
      }

      el.replaceChildren(...partsOf(text).flatMap((part) => (part.kind === "maths" ? maths(part.text) : words(part))));
      return pieces.filter((x) => x.els.length);
    }

    /* ---------- the problems ---------- */

    const problems = [spec.data, spec.data.again].filter(Boolean).map((p, n) => ({
      n,
      text: p.problem,
      code: p.code ? p.code.split("\n") : null,
      seen: 0, // the last line they've come to
      lines: p.lines.map((l, i) => {
        const above = i ? partsOf(p.lines[i - 1].line.replace(/\[\[|\]\]/g, "")).filter((x) => x.kind === "maths").map((x) => x.text).join(" ") : null;
        const gaps = gapsOf(l.line).map((gap) => ({ ...gap, exact: l.exact, above, wrong: l.wrong }));
        return {
          ...l, i, problem: n, gaps,
          ask: gaps.length ? "fill" : l.wrong?.[0].do ? "do" : l.wrong?.length ? "line" : null,
          state: null, // how it got there: "right", "shown" (they gave up) or "his"
          misses: [], hinted: false, open: false, typed: gaps.map(() => ""), fine: gaps.map(() => false),
        };
      }),
    }));
    const asked = problems.flatMap((p) => p.lines).filter((l) => l.ask);
    /** The signs in this problem that an ordinary keyboard doesn't have, to press instead. */
    for (const p of problems) {
      const all = p.lines.map((l) => l.line).join(" ");
      const maths = partsOf(all).filter((x) => x.kind === "maths").map((x) => typedForm(x.text.replace(/\[\[|\]\]/g, "")).text).join(" ");
      const signs = new Set([...(maths.match(/[α-ωΑ-Ω∧∨¬→↔≤≥∞°]/gu) ?? []), ...(/sqrt/.test(maths) ? ["√"] : [])]);
      const letters = new Set(partsOf(all).filter((x) => x.kind !== "maths").map((x) => x.text).join(" ").toLowerCase().match(/[à-öø-ÿœæßğışžčćřňěůąęłńśźżőű¿¡]/g) ?? []);
      // Only where some answer of this problem needs one.
      const answers = p.lines.flatMap((l) => l.gaps).map((g) => (g.where === "maths" ? typedForm(g.answer).text.replace(/sqrt/g, "√") : g.answer.toLowerCase())).join(" ");
      const needed = (list) => (list.some((c) => answers.includes(c)) ? list : []);
      p.keys = { maths: needed([...signs]).slice(0, 8), words: needed([...letters]).slice(0, 10) };
    }

    /* ---------- one problem's working, on the board or as a page ---------- */

    function sheet(problem, whole) {
      const el = make("div", whole ? "sheet whole" : "sheet");
      const marks = shape("svg", { class: "marks", "aria-hidden": "true" });
      el.append(marks);
      const rows = problem.lines.map((l) => {
        const line = make("div", "line");
        const says = make("span", "says");
        const why = l.why ? button(WORDS.why, "whybutton", () => openWhy(l, !l.open, true)) : null;
        const reason = l.why ? make("p", "reason") : null;
        if (reason) draw(reason, l.why);
        // On the finished page a coral dot marks a step that took more than one try; what happened stands under the lines.
        const slip = whole && (l.misses.length || l.state === "shown") ? make("span", "tripped", "\u2060") : null;
        const step = make("div", "step", l.do || why ? make("p", "sayline", l.do ? says : null, slip, l.do && why ? " " : null, why) : null, reason);
        if (l.do) draw(says, l.do);
        el.append(line, step);
        const row = { l, line, step, why, reason, pieces: [], x: 0, y: 0, w: 0, h: 0, mid: 0 };
        write(row);
        if (!whole) {
          line.addEventListener("click", () => l.i <= problem.seen && l.i !== at && go(l.i, true));
          line.addEventListener("keydown", (e) => {
            if (e.target !== line) return;
            const to = { ArrowUp: l.i - 1, ArrowDown: l.i + 1, Enter: l.i, " ": l.i }[e.key];
            if (to === undefined) return;
            e.preventDefault();
            if (to < 0 || to > problem.seen) return;
            if (to !== at) go(to, true);
            rows[to].line.focus({ preventScroll: true });
          });
        }
        return row;
      });

      /** The line's text: with its boxes while it's being asked, filled in after. */
      function write(row) {
        const { l } = row;
        const open = !whole && l.ask === "fill" && !l.state;
        row.line.classList.toggle("prose", !ONE_FORMULA.test(l.line));
        row.line.classList.toggle("open", open);
        row.boxes = [];
        row.pieces = draw(row.line, l.line, open ? (n, gap) => (row.boxes[n] = boxFor(l, n, gap)) : undefined);
        row.pivot = ONE_FORMULA.test(l.line) ? row.pieces.find((x) => x.depth === 0 && RELATION.test(x.key)) ?? null : null;
      }


      const rel = (r, base) => ({ x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height });
      /** Where each piece stands inside its line. */
      function places(row) {
        const base = row.line.getBoundingClientRect();
        return row.pieces.map((x) => union(x.els.map((e) => rel(e.getBoundingClientRect(), base))));
      }

      /**
       * Puts everything in its place for a room of w by h. The equals signs stand under one another. What was done stands
       * beside the lines when there's room, joined to the two lines it links, and between them when the lines are long. All
       * lines are measured, also those still to come, so nothing already there moves when the next one comes.
       */
      let chosen = null;
      let stacked = false;
      let bracket = 0;
      let tight = false; // the lines have moved closer to make room for a question, and stay so
      function arrange(room, upTo, panel) {
        const rem = host.rem();
        const wide = room.w / rem;
        const sizes = whole ? (room.beside ? [1.5, 1.25, 1.1] : [1.25, 1.1]) : wide > 54 ? [2.35, 1.95, 1.65, 1.4, 1.2] : wide > 44 ? [1.95, 1.65, 1.4, 1.2] : wide > 32 ? [1.65, 1.4, 1.2] : [1.4, 1.2];
        const measure = (size) => {
          el.style.setProperty("--line", `${size}rem`);
          let before = 0;
          for (const row of rows) {
            row.line.style.maxWidth = "none";
            row.w = row.line.offsetWidth;
            row.lead = row.pivot ? row.pivot.els[0].getBoundingClientRect().left - row.line.getBoundingClientRect().left : 0;
            before = Math.max(before, row.lead);
          }
          if (size === chosen?.size) before = chosen.lead = Math.max(chosen.lead, before);
          for (const row of rows) row.x = row.pivot ? before - row.lead : 0;
          return Math.max(...rows.map((row) => row.x + row.w));
        };
        const gutter = 1.9 * rem;
        const roomFor = (widest) => widest <= room.w * (wide < 32 ? 0.6 : 0.56) && room.w - Math.max(widest, room.w * 0.34) >= 12.3 * rem;
        // Chosen once for a box: an answer that is shorter than the box it was typed in moves nothing.
        if (chosen?.w !== room.w || chosen.rem !== rem) {
          chosen = { w: room.w, rem, lead: 0, widest: 0 };
          const beside = sizes.find((size) => roomFor(measure(size)));
          chosen.stacked = beside === undefined;
          chosen.size = beside ?? sizes.find((size) => measure(size) <= room.w - gutter) ?? sizes.at(-1);
        }
        const widest = measure(chosen.size);
        chosen.widest = Math.max(chosen.widest, widest);
        ({ stacked } = chosen);
        if (stacked && widest > room.w - gutter) for (const row of rows) row.x = 0;
        el.classList.toggle("stacked", stacked);
        bracket = stacked ? 0.95 * rem : Math.max(chosen.widest, room.w * 0.34) + 1.1 * rem;
        const stepX = stacked ? gutter : bracket + 1.7 * rem;
        for (const row of rows) {
          if (stacked) row.x += gutter;
          row.line.style.maxWidth = stacked ? `${room.w - gutter}px` : "none";
          row.h = row.line.offsetHeight;
          row.step.style.width = `${Math.min(room.w - stepX, (stacked ? 40 : 27) * rem)}px`;
          row.stepH = row.step.offsetHeight;
          row.sayH = row.step.firstChild?.offsetHeight ?? 0;
        }
        const air = (whole ? 0.35 : 0.7) * rem;
        const roomy = whole ? (room.beside ? 2.75 : 2.2) * rem : tight ? 2.85 * rem : P.clamp(room.h / rows.length, 2.85 * rem, (wide > 54 ? 5.4 : 4.4) * rem);
        rows.forEach((row, n) => {
          const last = rows[n - 1];
          if (stacked) {
            const gap = row.stepH ? row.stepH + air * 1.4 : air;
            row.y = last ? Math.max(last.mid + roomy - row.h / 2, last.y + last.h + gap) : row.stepH ? row.stepH + air : 0;
            row.stepY = last ? (last.y + last.h + row.y - row.stepH) / 2 : 0;
          } else {
            // What was done stands half way between its two lines, and its reason hangs below it. Where a reason above is in
            // the way it stands under that one, and only then do the lines move apart.
            const clear = last ? last.stepY + last.stepH + air * (last.stepH > last.sayH ? 1 : 0.7) : 0;
            let mid = !last ? Math.max(row.h, row.sayH) / 2 : last.mid + Math.max(roomy, (last.h + row.h) / 2 + air * 1.35, row.sayH + air * 0.6);
            row.stepY = (last ? (last.mid + mid) / 2 : mid) - row.sayH / 2;
            if (last && row.stepY < clear) {
              row.stepY = clear;
              mid = Math.max(mid, clear + row.sayH);
            }
            row.y = mid - row.h / 2;
          }
          row.mid = row.y + row.h / 2;
          row.line.style.transform = `translate(${row.x}px, ${row.y}px)`;
          row.step.style.transform = `translate(${stepX}px, ${row.stepY}px)`;
        });
        let bottom = Math.max(rows[upTo].y + rows[upTo].h, rows[upTo].stepY + rows[upTo].stepH);
        if (panel) {
          const top = bottom + 0.9 * rem;
          panel.style.transform = `translate(0, ${top}px)`;
          panel.style.width = `${Math.min(room.w, 52 * rem)}px`;
          // The answers to pick are as tall as one another, except where one tells why it isn't right.
          const open = [...panel.querySelectorAll(".option:not(.missed)")];
          // Side by side while no formula has to break for it.
          const list = panel.querySelector(".options.short");
          if (list && [...list.querySelectorAll(".words")].some((x) => x.scrollWidth > x.clientWidth + 1)) list.classList.replace("short", "mid");
          for (const o of panel.querySelectorAll(".option")) o.style.minHeight = "";
          const tall = Math.max(0, ...open.map((o) => o.offsetHeight));
          for (const o of open) o.style.minHeight = `${tall}px`;
          bottom = top + panel.offsetHeight;
        }
        // How it reads what they type comes below the box as they type: the room for it is made before, so nothing moves then.
        const typing = panel && rows[upTo].boxes.length ? 2.4 * rem : 0;
        if (!whole && !tight && bottom + typing > room.h && roomy > 2.85 * rem) {
          tight = true;
          return arrange(room, upTo, panel);
        }
        el.style.height = `${bottom + 0.4 * rem}px`;
        return { top: rows[Math.max(0, upTo - 1)].y, bottom };
      }

      /** What became of the pieces of the line above in line n. */
      function link(n) {
        const [a, b] = [rows[n - 1], rows[n]];
        return follow(a.pieces.map((x) => x.key), b.pieces.map((x) => x.key));
      }
      const quietMark = /^[()[\]{},.;:!?。，、；：！？“”„"'«»|]$/;
      /** Without commas at its ends, and without a bracket there whose other half isn't in it. What they typed stays whole. */
      const trimmed = (row, run) => {
        const key = (k) => (row.pieces[k].box ? "," : row.pieces[k].key);
        const out = [...run];
        const count = (marks) => out.filter((k) => marks.includes(key(k))).length;
        const loose = (k, first) => {
          if (row.pieces[k].mine || !quietMark.test(key(k))) return false;
          const [opens, closes] = ["([{".includes(key(k)), ")]}".includes(key(k))];
          if (first ? !opens : !closes) return true;
          return first ? count("([{") > count(")]}") : count(")]}") > count("([{");
        };
        while (out.length && loose(out[0], true)) out.shift();
        while (out.length && loose(out.at(-1), false)) out.pop();
        return out;
      };
      /** The boxes round pieces that stand side by side, in the sheet's own pixels. */
      function boxes(row, list, all) {
        const rem = host.rem();
        // Words that go on in the next row are a box of their own.
        const rows_ = (run) => run.reduce((out, k) => {
          const before = out.at(-1)?.at(-1);
          if (before !== undefined && all[k].x > all[before].x) out.at(-1).push(k);
          else out.push([k]);
          return out;
        }, []);
        const found = runs([...list].sort((x, y) => x - y))
          .flatMap(rows_)
          .filter((run) => !run.every((k) => quietMark.test(row.pieces[k].key) || row.pieces[k].box))
          .map((run) => {
            const r = union(trimmed(row, run).filter((k) => !row.pieces[k].box).map((k) => all[k]));
            const pad = 0.16 * rem;
            return { x: row.x + r.x - pad, y: row.y + r.y - pad * 0.4, w: r.w + 2 * pad, h: r.h + pad * 0.8 };
          });
        // Boxes that lie over one another, as in the two halves of a fraction, are one.
        const over = (r, q) => r.x < q.x + q.w && q.x < r.x + r.w && r.y < q.y + q.h && q.y < r.y + r.h;
        for (let i = 0; i < found.length; i++) {
          const j = found.findIndex((q, k) => k > i && over(found[i], q));
          if (j < 0) continue;
          found[i] = union([found[i], ...found.splice(j, 1)]);
          i = -1;
        }
        return found;
      }

      /**
       * Draws what links the lines: for every step a bracket from line to line, and for the step in view what went (on the line
       * above), what is new, and where a piece moved to. Yellow is what the student put there.
       */
      function mark(now, upTo, pieces = true) {
        const rem = host.rem();
        const out = [];
        el.dataset.parts = "";
        const parts = {};
        for (let n = 1; n <= upTo; n++) {
          if (rows[n].hidden) continue;
          const [y1, y2] = [rows[n - 1].mid + 0.42 * rem, rows[n].mid - 0.42 * rem];
          const d = (stacked ? -1 : 1) * 0.6 * rem;
          const c = 0.35 * rem;
          const s = Math.sign(d);
          const x = stacked ? 1.35 * rem : bracket;
          out.push(shape("path", { class: `bracket${n === now ? " now" : ""}`, d: `M${x} ${y1}h${d - s * c}q${s * c} 0 ${s * c} ${c}V${y2 - c}q0 ${c} ${-s * c} ${c}h${-(d - s * c)}` }));
          out.push(shape("path", { class: `head${n === now ? " now" : ""}`, d: `M${x + s * 0.36 * rem} ${y2 - 0.3 * rem}L${x - s * 0.02 * rem} ${y2}L${x + s * 0.36 * rem} ${y2 + 0.3 * rem}` }));
        }
        const rect = (b, className) => shape("rect", { class: className, x: b.x, y: b.y, width: b.w, height: b.h, rx: 0.28 * rem });
        if (whole) {
          for (const row of rows) {
            const all = places(row);
            const own = row.pieces.flatMap((x, k) => (x.mine && row.l.state !== "shown" && row.l.state !== "his" ? [k] : []));
            for (const b of boxes(row, own, all)) out.push(rect(b, "new mine"));
          }
        } else if (pieces && now > 0 && !rows[now].hidden) {
          const [a, b] = [rows[now - 1], rows[now]];
          const f = link(now);
          const [A, B] = [places(a), places(b)];
          // From words to a formula everything is new: the pieces that go along are enough, and what they put there themselves.
          if (!f.alike || !f.telling || a.line.classList.contains("prose") !== b.line.classList.contains("prose")) {
            const mine = b.l.state === "right" ? boxes(b, b.pieces.flatMap((x, k) => (x.mine ? [k] : [])), B) : [];
            for (const r of mine) out.push(rect(r, "new mine"));
            if (mine.length) parts[`line${now + 1}.new`] = union(mine);
          } else {
            const went = boxes(a, f.gone.map((x) => x.i), A);
            // While a line is being asked, the box is what to look at: what else is new in it is marked once it's there.
            const came = b.boxes.length ? f.moved.map(([, j]) => j) : f.fresh.map((x) => x.j);
            const yours = b.l.state === "right" && (b.l.ask === "line" || b.l.ask === "fill");
            const own = !yours ? [] : b.l.ask === "line" ? came : b.pieces.flatMap((x, k) => (x.mine ? [k] : []));
            const his = boxes(b, came.filter((k) => !own.includes(k)), B);
            const mine = boxes(b, own, B);
            for (const r of went) out.push(rect(r, "went"));
            for (const r of his) out.push(rect(r, "new"));
            for (const r of mine) out.push(rect(r, "new mine"));
            // Pieces that moved together go along one thread. With words between the lines it would run through them: there
            // the way they came and the two colours have to say it.
            const threads = stacked ? [] : f.moved.reduce((list, [i, j]) => {
              const t = list.at(-1);
              if (t && t.i.at(-1) + 1 === i && t.j.at(-1) + 1 === j) {
                t.i.push(i);
                t.j.push(j);
              }
              else list.push({ i: [i], j: [j] });
              return list;
            }, []);
            if (threads.length <= 3) {
              for (const t of threads) {
                const from = union(t.i.map((k) => A[k]));
                const to = union(t.j.map((k) => B[k]));
                const [x1, x2] = [a.x + from.x + from.w / 2, b.x + to.x + to.w / 2];
                const [y1, y2] = [a.y + from.y + from.h, b.y + to.y - 0.12 * rem];
                const bend = Math.max(0.5 * rem, (y2 - y1) * 0.55);
                out.push(shape("path", { class: "thread", pathLength: 1, d: `M${x1} ${y1}C${x1} ${y1 + bend} ${x2} ${y2 - bend} ${x2} ${y2 - 0.2 * rem}` }));
                out.push(shape("path", { class: "tip", d: `M${x2 - 0.26 * rem} ${y2 - 0.34 * rem}L${x2} ${y2}L${x2 + 0.26 * rem} ${y2 - 0.34 * rem}Z` }));
              }
            }
            if (went.length) parts[`line${now}.gone`] = union(went);
            if (his.length || mine.length) parts[`line${now + 1}.new`] = union([...his, ...mine]);
          }
        }
        marks.replaceChildren(...out);
        return parts;
      }

      /** The pieces of line n come from their places in the line above; what is new appears where it takes its place. */
      function travel(n) {
        const [a, b] = [rows[n - 1], rows[n]];
        const f = a ? link(n) : null;
        if (!f?.alike) {
          for (const x of b.pieces.length ? [b.line] : []) x.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 360, easing: "ease-out" });
          b.step.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 360 });
          return;
        }
        const [A, B] = [places(a), places(b)];
        const from = (i, j) => ({ left: `${a.x + A[i].x - b.x - B[j].x}px`, top: `${a.y + A[i].y - b.y - B[j].y}px` });
        const home = { left: "0px", top: "0px" };
        const run = (j, frames, options) => b.pieces[j].els.forEach((x) => x.animate(frames, { fill: "backwards", easing: EASE, ...options }));
        for (const [i, j] of f.kept) run(j, [from(i, j), home], { duration: 460 });
        const moved = new Set();
        for (const [i, j] of f.moved) {
          moved.add(j);
          run(j, [from(i, j), home], { duration: 640, delay: 120 });
        }
        for (const { j } of f.fresh) if (!moved.has(j)) run(j, [{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: 420, easing: "ease-out" });
        b.step.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260 });
        for (const x of marks.children) {
          if (x.matches(".went")) x.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, fill: "backwards" });
          else if (x.matches(".new")) x.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: 460, fill: "backwards" });
          else if (x.matches(".thread")) x.animate([{ strokeDasharray: "0 2" }, { strokeDasharray: "1 2" }], { duration: 640, delay: 120, easing: EASE, fill: "backwards" });
          else if (x.matches(".tip")) x.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, delay: 640, fill: "backwards" });
          else if (x.matches(".now")) x.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, fill: "backwards" });
        }
      }

      /** Fills the gaps in: what stood round them slides to its new place. */
      function fill(row) {
        const before = places(row).filter((_, k) => !row.pieces[k].box);
        write(row);
        return () => {
          const now = places(row);
          let k = 0;
          row.pieces.forEach((x, j) => {
            if (x.mine) {
              x.els.forEach((e) => e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180 }));
              return;
            }
            const was = before[k++];
            if (was) x.els.forEach((e) => e.animate([{ left: `${was.x - now[j].x}px`, top: `${was.y - now[j].y}px` }, { left: "0px", top: "0px" }], { duration: 300, easing: EASE }));
          });
        };
      }

      return { el, rows, arrange, mark, travel, fill, write };
    }

    /* ---------- the box to type in ---------- */

    function boxFor(l, n, gap) {
      const input = make("input", `gap ${gap.where}`);
      input.type = "text";
      input.autocomplete = "off";
      input.spellcheck = false;
      input.setAttribute("autocapitalize", "off");
      input.setAttribute("autocorrect", "off");
      input.setAttribute("enterkeyhint", "go");
      input.setAttribute("aria-label", WORDS.gap);
      // About as wide as the answer, in steps, so the box doesn't give its length away.
      const length = gap.where === "maths" ? typedForm(gap.answer).text.replace(/[\s()]/g, "").length : gap.answer.split("|")[0].length;
      const wide = gap.where === "maths" ? P.clamp(Math.ceil((length * 0.62 + 1.3) / 1.4) * 1.4, 2.8, 15) : P.clamp(Math.ceil((length * 0.62 + 1.4) / 2) * 2, 4, 20);
      input.dataset.wide = wide.toFixed(1);
      const grow = () => (input.style.width = `${Math.max(wide, Math.min(20, input.value.length * 0.6 + 1.3))}em`);
      input.value = l.typed[n];
      input.readOnly = l.fine[n];
      input.classList.toggle("fine", l.fine[n]);
      grow();
      input.addEventListener("input", () => {
        l.typed[n] = input.value;
        input.classList.remove("off");
        grow();
        reading(gap, input.value);
        footer();
      });
      input.addEventListener("focus", () => {
        active = input;
        reading(gap, input.value);
      });
      input.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.isComposing) return;
        e.preventDefault();
        check();
      });
      return input;
    }

    /* ---------- the page ---------- */

    let p = 0; // the problem in view
    let at = 0; // its line in view
    let page = false; // the finished page
    let finished = false;
    let hints = 0;
    let sheets = [];
    let active = null;
    let reported = {};

    const problemText = make("p", "problem");
    const work = make("div", "work");
    const codeBox = make("div", "program");
    const strip = make("div", "strip");
    // Cut off a little outside the sheet: the lines still to come are there to be measured, and must leave nothing to scroll to.
    const board = make("div", "board");
    const sheetTop = () => board.offsetTop + (parseFloat(getComputedStyle(board).paddingTop) || 0);
    const body = make("div", "body", problemText, work);
    const panel = make("div", "panel");
    const back = button(WORDS.back, "btn quiet back", () => goBack(true));
    const far = make("div", "far");
    far.setAttribute("role", "img");
    const groups = problems.map((q) => make("div", "group", ...q.lines.slice(1).map(() => make("span"))));
    far.append(...groups);
    const hint = button(WORDS.hint, "btn quiet", () => giveHint(true));
    const show = button(WORDS.show, "btn quiet", () => giveUp(true));
    const on = button("", "btn on", () => (asking() ? check() : goOn(true)));
    const main = make("main", "steps", body, make("footer", null, back, far, make("span", "space"), hint, show, on));
    document.body.append(main);

    const lines = () => problems[p].lines;
    const asking = () => !page && at === problems[p].seen && !!lines()[at].ask && !lines()[at].state;
    const view = () => sheets[p];

    function openProblem() {
      const q = problems[p];
      draw(problemText, q.text);
      codeBox.replaceChildren();
      work.classList.toggle("traced", !!q.code);
      if (q.code) {
        codeBox.append(strip, ...q.code.map((text, n) => make("div", "codeline", make("span", "number", String(n + 1)), make("code", null, text || " "))));
        work.replaceChildren(codeBox, board);
      } else work.replaceChildren(board);
      sheets[p] ??= sheet(q, false);
      board.replaceChildren(view().el);
      view().el.append(panel);
    }

    /** Which lines show, how, and everything in its place. `move`: the line in view arrives; `first`: nothing glides yet. */
    function show_(move = false) {
      if (page) return;
      const q = problems[p];
      const s = view();
      const open = asking();
      const l = lines()[at];
      s.rows.forEach((row, n) => {
        const pending = n === q.seen && !!row.l.ask && !row.l.state;
        // A line they're to find isn't there yet; one with gaps is, with its boxes.
        row.hidden = n > q.seen || (pending && row.l.ask !== "fill");
        const later = n > at && !row.hidden;
        for (const x of [row.line, row.step]) {
          x.classList.toggle("off", row.hidden);
          x.classList.toggle("later", later);
          x.classList.toggle("now", n === at);
          x.inert = row.hidden || (later && row.l.ask === "fill" && !row.l.state);
        }
        const canPress = !row.hidden && !(n === at && open);
        row.line.tabIndex = canPress ? 0 : -1;
        if (canPress) row.line.setAttribute("role", "button");
        else row.line.removeAttribute("role");
        if (row.why) {
          row.why.hidden = n !== at || open;
          row.why.setAttribute("aria-expanded", String(l.open));
        }
        if (row.reason) row.reason.hidden = !(n === at && !open && row.l.open);
      });
      panel.hidden = !open;
      const upTo = open && l.ask !== "fill" ? at - 1 : at;
      const place = place_(upTo, open);
      const shownTo = Math.max(at, q.seen - (s.rows[q.seen].hidden ? 1 : 0));
      reported = s.mark(open && l.ask !== "fill" ? 0 : at, Math.min(shownTo, s.rows.length - 1));
      if (move && !s.rows[at].hidden) s.travel(at);
      codeAt(l.at);
      footer();
      return place;
    }
    let lastPlace = null;
    function place_(upTo, open) {
      const s = view();
      const rem = host.rem();
      const room = { w: s.el.clientWidth, h: body.clientHeight - sheetTop() - 0.6 * rem };
      let last = upTo;
      // Lines after the one in view (they stepped back) are still there, faded.
      const q = problems[p];
      if (!open) last = s.rows[q.seen].hidden ? q.seen - 1 : q.seen;
      const area = s.arrange(room, Math.max(0, last), open ? panel : null);
      const focus = s.rows[Math.max(0, at)];
      lastPlace = open ? area : { top: s.rows[Math.max(0, at - 1)].y, bottom: Math.max(focus.y + focus.h, focus.stepY + focus.stepH) };
      return lastPlace;
    }

    function codeAt(n) {
      const line = n && codeBox.children[n];
      strip.classList.toggle("on", !!line);
      if (!line) return;
      strip.style.transform = `translateY(${line.offsetTop}px)`;
      strip.style.height = `${line.offsetHeight}px`;
      if (codeBox.scrollHeight > codeBox.clientHeight) codeBox.scrollTop = line.offsetTop - codeBox.clientHeight / 2;
    }

    /** Scrolls so that the step in view, with the line it comes from, can be seen. */
    function look(smooth) {
      if (page || !lastPlace) return;
      const top = sheetTop() + lastPlace.top;
      const bottom = sheetTop() + lastPlace.bottom + 0.5 * host.rem();
      let to = body.scrollTop;
      if (bottom > to + body.clientHeight) to = bottom - body.clientHeight;
      if (top < to) to = Math.max(0, bottom - top > body.clientHeight ? bottom - body.clientHeight : top);
      if (at === 0) to = 0;
      if (Math.abs(to - body.scrollTop) > 1) body.scrollTo({ top: to, behavior: smooth ? "smooth" : "instant" });
      report();
    }

    function report() {
      edges();
      const frame = (x) => {
        const r = x.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      };
      const out = { problem: frame(problemText) };
      if (page) {
        out.whole = frame(work);
      } else {
        const base = view().el.getBoundingClientRect();
        view().rows.forEach((row, n) => {
          if (row.hidden) return;
          out[`line${n + 1}`] = { x: base.left + row.x, y: base.top + row.y, w: row.w, h: row.h };
          if (row.l.do) out[`do${n + 1}`] = frame(row.step);
        });
        for (const [name, r] of Object.entries(reported)) out[name] = { ...r, x: base.left + r.x, y: base.top + r.y };
        if (asking()) out.ask = lines()[at].ask === "fill" ? frame(view().rows[at].line) : frame(panel);
        if (problems[p].code) out.code = frame(codeBox);
      }
      host.parts(out);
    }

    const canCheck = () => lines()[at].ask === "fill" && lines()[at].typed.every((t) => t.trim());
    function footer() {
      const open = asking();
      const l = lines()[at];
      const last = at === lines().length - 1;
      back.hidden = !page && p === 0 && at === 0;
      hint.hidden = !open || !l.hint || l.hinted;
      show.hidden = !open || !(l.hinted || l.misses.length || !l.hint);
      on.hidden = open && l.ask !== "fill";
      on.setAttribute("aria-disabled", String(open && !canCheck()));
      on.classList.toggle("quiet", page);
      on.textContent = page ? WORDS.again : open ? WORDS.check : at < problems[p].seen || !last ? WORDS.next : p < problems.length - 1 ? WORDS.similar : WORDS.whole;
      problems.forEach((q, n) => [...groups[n].children].forEach((bar, k) => {
        const x = q.lines[k + 1];
        const there = (n < p || page || k + 1 <= q.seen) && (!x.ask || x.state);
        bar.className = !page && n === p && k + 1 === Math.max(1, at) ? "now" : there ? (x.state === "shown" || x.misses.length ? "missed" : "done") : "";
      }));
      far.setAttribute("aria-label", WORDS.progress(at + 1, lines().length, p + 1, problems.length));
    }

    /* ---------- asking ---------- */

    const reads = make("p", "reads");
    const said = make("div", "answer");
    said.setAttribute("aria-live", "polite");
    function ask() {
      const l = lines()[at];
      reads.replaceChildren();
      said.replaceChildren();
      if (!asking()) {
        panel.replaceChildren();
        return;
      }
      if (l.ask === "fill") {
        const keys = problems[p].keys[l.gaps[0].where === "maths" ? "maths" : "words"];
        panel.replaceChildren(...(keys.length ? [make("div", "keys", ...keys.map((k) => press(k)))] : []), said, reads);
      } else {
        const right = l.ask === "do" ? l.do : l.line;
        const options = P.shuffled([{ text: right, right: true }, ...l.wrong.map((w) => ({ text: w[l.ask], why: w.why }))], (o) => o.text);
        const question = make("p", "asked");
        if (l.ask === "line") {
          const step = make("b");
          draw(step, l.do);
          question.append(step, make("span", null, WORDS.askLine));
        } else question.append(WORDS.askDo);
        const longest = Math.max(...options.map((o) => o.text.replace(/[\\${}]/g, "").length));
        const list = make("div", `options ${l.ask === "line" ? "lines" : "dos"}${longest <= 40 ? " short" : longest <= 80 ? " mid" : ""}`, ...options.map((o) => {
          const words = make("span", "words");
          draw(words, o.text);
          const b = button(words, "option", () => pick(l, o, b));
          o.button = b;
          return b;
        }));
        panel.replaceChildren(question, list, said);
      }
      if (l.hinted) said.replaceChildren(sayHint(l));
    }
    /** A key for a sign the keyboard doesn't have. It writes where they are in the box. */
    function press(sign) {
      const b = button(sign, "key", () => {
        const input = active?.isConnected && !active.readOnly ? active : view().rows[at].boxes.find((x) => !x.readOnly);
        if (!input) return;
        input.focus();
        input.setRangeText(sign, input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length, "end");
        input.dispatchEvent(new Event("input"));
      });
      b.addEventListener("pointerdown", (e) => e.preventDefault()); // the box keeps the focus
      return b;
    }
    function reading(gap, typed) {
      const tex = readAs(gap, typed);
      const was = reads.childNodes.length > 0;
      reads.replaceChildren();
      if (tex) {
        const span = make("span", "maths");
        host.tex(span, `$${tex}$`);
        reads.append(`${WORDS.reads} `, span);
      }
      if (was !== !!tex) relayout();
    }
    const sayHint = (l) => {
      const x = make("p", "said come");
      draw(x, l.hint);
      return x;
    };

    const label = (l) => `${problems.length > 1 ? `problem ${l.problem + 1}, ` : ""}line ${l.i + 1}`;
    /** `text` is what they said, for him; `show` the same as it's drawn on the finished page, and `why` what was off with it. */
    function missed(l, text, why, was, show = text) {
      l.misses.push({ text, why, was, show });
      if (l.misses.length === 2) stuck = true;
    }
    let stuck = false;
    /** This try, for what they know: line 3 of the first problem is "p1.l3". */
    const keep = (l, picked, right, helped) => host.tried(`p${l.problem + 1}.l${l.i + 1}`, { picked, right, helped });

    function pick(l, o, b) {
      if (!asking()) return;
      if (!o.tried) keep(l, o.text, !!o.right, l.hinted);
      if (o.right) return settle(l, "right", true);
      // The reason stands below the answers, as wide as they are; pressed again, an answer that was tried says it again.
      const why = make("p", "said miss come");
      draw(why, o.why);
      said.replaceChildren(why);
      if (!o.tried) {
        o.tried = true;
        b.classList.add("missed");
        missed(l, o.text, o.why, "picked");
      }
      after();
    }

    function check() {
      const l = lines()[at];
      if (!asking() || l.ask !== "fill") return;
      const inputs = view().rows[at].boxes;
      const empty = inputs.find((x) => !x.value.trim());
      if (empty) return empty.focus();
      let first = null;
      judgeAll(l.gaps, l.typed).forEach((verdict, n) => {
        if (l.fine[n]) return;
        if (verdict.right) {
          l.fine[n] = true;
          inputs[n].readOnly = true;
          inputs[n].classList.add("fine");
          return;
        }
        inputs[n].classList.toggle("off", verdict.miss);
        first ??= { verdict, n };
      });
      const typed_ = l.typed.map((t) => t.trim()).join(", ");
      if (!first) {
        keep(l, typed_, true, l.hinted);
        return settle(l, "right", true);
      }
      const { verdict, n } = first;
      // One that is nearly there is no wrong try.
      if (verdict.miss) keep(l, typed_, false, l.hinted);
      const known = verdict.known === undefined ? null : l.wrong[verdict.known];
      const words = known ? known.why : SAY[verdict.say](...(verdict.what ?? []));
      const box = make("p", `said come${verdict.miss ? " miss" : ""}`);
      if (known) draw(box, words);
      else box.append(words);
      // What isn't right for a reason we can't name comes with the way there.
      const help = verdict.miss && !known ? l.hint ?? l.why : null;
      if (help) {
        const more = make("span");
        draw(more, help);
        box.append(" ", more);
        l.hinted = true;
      }
      said.replaceChildren(box);
      reads.replaceChildren();
      if (verdict.miss) {
        const typed = l.typed[n].trim().slice(0, 60);
        const tex = typedTex(l.gaps[n], l.typed[n]);
        missed(l, typed, known?.why ?? (verdict.say === "other" ? null : words), "typed", tex ? `$${tex}$` : typed.replace(/\$/g, ""));
      }
      inputs[n].focus();
      inputs[n].select();
      after();
    }

    function after() {
      show_();
      look(true);
      tell();
      if (stuck) {
        stuck = false;
        host.mark("stuck");
      }
    }

    function giveHint(byStudent) {
      const l = lines()[at];
      if (!asking() || !l.hint) return;
      if (!l.hinted && byStudent) hints++;
      l.hinted = true;
      said.replaceChildren(sayHint(l));
      after();
      if (byStudent) focusQuestion();
    }
    function giveUp(byStudent) {
      const l = lines()[at];
      if (!asking()) return;
      const already = l.misses.length >= 2;
      if (byStudent && !l.misses.length) keep(l, null, false, l.hinted); // they didn't know it; after a miss that's known already
      if (byStudent && !already) {
        tell();
        host.mark("stuck");
      }
      settle(l, byStudent ? "shown" : "his", byStudent);
    }

    /** The line is there: it takes its place, says why, and the way on is open. */
    function settle(l, how, byStudent) {
      const s = view();
      const row = s.rows[l.i];
      l.state = how;
      const slide = l.ask === "fill" ? s.fill(row) : null;
      l.open = how !== "his" && !!l.why;
      panel.replaceChildren();
      show_(!slide);
      slide?.();
      look(true);
      arrived();
      if (byStudent) on.focus({ preventScroll: true });
    }

    function openWhy(l, open, byStudent) {
      l.open = open;
      if (page) {
        for (const s of pages) for (const row of s.rows) if (row.l === l) {
          row.reason.hidden = !open;
          row.why.setAttribute("aria-expanded", String(open));
        }
        spread();
        return;
      }
      show_();
      look(byStudent);
    }

    /** The box to type in, or the first answer they haven't tried: the keyboard goes on from there. */
    function focusQuestion() {
      (view().rows[at].boxes.find((x) => !x.readOnly) ?? panel.querySelector(".option:not(.missed)"))?.focus({ preventScroll: true });
    }

    /* ---------- going on, back and to a line ---------- */

    function go(n, byStudent, arriving = false) {
      const q = problems[p];
      for (const l of q.lines) if (l.i !== n) l.open = false;
      at = n;
      q.seen = Math.max(q.seen, n);
      ask();
      show_(arriving || n > 0);
      look(true);
      if (byStudent && asking()) focusQuestion();
      arrived();
    }
    /** To problem n, at the line it had come to; the first time, at its first step. */
    function turnTo(n, byStudent, line) {
      p = n;
      page = false;
      main.classList.remove("ended");
      const q = problems[p];
      const fresh = q.seen === 0;
      openProblem();
      at = line ?? (fresh ? 1 : q.seen);
      q.seen = Math.max(q.seen, at);
      ask();
      show_();
      // The first step is there from the start, unless the problem and two long lines are more than the box shows at once.
      if (fresh && line === undefined && sheetTop() + lastPlace.bottom > body.clientHeight) {
        at = q.seen = 0;
        ask();
        show_();
      }
      body.scrollTop = 0;
      look(false);
      if (byStudent) {
        board.animate([{ opacity: 0, transform: "translateX(1.2rem)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: EASE });
        if (asking()) focusQuestion();
      }
      arrived();
    }
    function goOn(byStudent) {
      if (page) {
        if (byStudent) startAgain();
        return;
      }
      if (asking()) return giveUp(false);
      if (at < lines().length - 1) go(at + 1, byStudent, true);
      else if (p < problems.length - 1) turnTo(p + 1, byStudent, problems[p + 1].seen ? 1 : undefined);
      else openPage(byStudent);
    }
    function goBack(byStudent) {
      if (page) turnTo(p, false, at);
      else if (at > 0) go(at - 1, byStudent);
      else if (p > 0) turnTo(p - 1, false, problems[p - 1].lines.length - 1);
    }

    function arrived() {
      const q = problems.at(-1);
      const l = q.lines.at(-1);
      const all = p === problems.length - 1 && q.seen === q.lines.length - 1 && (!l.ask || !!l.state);
      const now = all && !finished;
      if (all) finished = true;
      tell();
      if (now) host.mark("done");
    }

    function startAgain() {
      for (const q of problems) {
        q.seen = 0;
        for (const l of q.lines) Object.assign(l, { state: null, misses: [], hinted: false, open: false, typed: l.gaps.map(() => ""), fine: l.gaps.map(() => false) });
      }
      sheets = [];
      finished = false;
      hints = 0;
      turnTo(0, true);
    }

    /* ---------- the finished page ---------- */

    let pages = [];
    const pagesBox = make("div", "pages");
    function openPage(byStudent) {
      page = true;
      main.classList.add("ended");
      // The questions they came to: he can open the page before they have done them all.
      const met = asked.filter((l) => l.state === "right" || l.state === "shown");
      const right = met.filter((l) => l.state === "right" && !l.misses.length).length;
      problemText.replaceChildren(!met.length ? WORDS.page : right === met.length ? WORDS.allRight(right) : WORDS.someRight(right, met.length));
      pages = problems.map((q) => sheet(q, true));
      pagesBox.replaceChildren(...pages.map((s, n) => {
        const text = make("p", "problem");
        draw(text, problems[n].text);
        const code = problems[n].code ? make("pre", "listing", problems[n].code.join("\n")) : null;
        for (const row of s.rows) {
          if (row.reason) row.reason.hidden = true;
          row.line.classList.toggle("yours", row.l.ask === "line" && row.l.state === "right");
          row.step.classList.toggle("yours", row.l.ask === "do" && row.l.state === "right");
          row.l.open = false;
        }
        return make("article", null, text, code, s.el, slipsOf(problems[n]));
      }));
      const end = spec.data.end ? make("p", "said end") : null;
      if (end) draw(end, spec.data.end);
      work.classList.remove("traced");
      work.replaceChildren(...[end, pagesBox].filter(Boolean));
      spread();
      body.scrollTop = 0;
      footer();
      tell();
      report();
      if (byStudent) {
        work.animate([{ opacity: 0, transform: "translateY(0.8rem)" }, { opacity: 1, transform: "none" }], { duration: 360, easing: EASE });
        on.focus({ preventScroll: true });
      }
    }
    /** What went wrong on the way, under the lines and one step after the other; null when nothing did. */
    function slipsOf(q) {
      const items = q.lines.filter((l) => l.misses.length || l.state === "shown").map((l) => {
        const step = make("b");
        draw(step, l.do);
        const item = make("li", null, step);
        l.misses.forEach((m, k) => {
          const [show, why] = [make("span", "theirs"), make("span")];
          draw(show, m.show);
          if (m.why) draw(why, m.why);
          item.append(make("p", null, `${WORDS.said(k)} `, show, WORDS.stop, m.why ? " " : null, m.why ? why : null));
        });
        if (l.state === "shown") item.append(make("p", null, WORDS.filled));
        return item;
      });
      return items.length ? make("ul", "slips", ...items) : null;
    }
    function spread() {
      const rem = host.rem();
      const beside = pages.length > 1 && work.clientWidth > 50 * rem;
      pagesBox.classList.toggle("two", beside);
      for (const s of pages) {
        s.arrange({ w: s.el.clientWidth, h: 0, beside }, s.rows.length - 1, null);
        s.mark(-1, s.rows.length - 1);
      }
    }

    /* ---------- what he can read and do ---------- */

    function tell() {
      const l = lines()[at];
      const open = asking();
      // A state holds 200 letters: with many mistakes, the last one on each line.
      const say = (list) => list.map(([x, m]) => `${label(x)}: ${m.was} "${m.text.length > 48 ? `${m.text.slice(0, 47)}…` : m.text}"`).join("; ");
      const all = asked.flatMap((x) => x.misses.map((m) => [x, m]));
      const slips = say(all).length <= 200 ? say(all) : say(all.filter(([x, m]) => m === x.misses.at(-1)));
      host.state({
        problem: p + 1, line: at + 1,
        asking: !open ? "" : l.ask === "fill" ? `fill in ${l.line}` : l.ask === "do" ? "pick what to do next" : `pick the line after "${l.do}"`,
        tried: l.misses.at(-1)?.text ?? "nothing", mistakes: slips || "none", done: finished,
        asked: asked.length, right: asked.filter((x) => x.state === "right" && !x.misses.length).length, answered: asked.filter((x) => x.state === "right").length,
        shown: asked.filter((x) => x.state === "shown").length, hints, lines: lines().length, problems: problems.length,
      });
    }

    host.action("next", () => goOn(false));
    host.action("back", () => goBack(false));
    host.action("hint", () => giveHint(false));
    host.action("show", () => giveUp(false));
    host.action("why", () => !page && !asking() && lines()[at].why && openWhy(lines()[at], !lines()[at].open, true));
    host.action("whole", () => !page && openPage(false));
    host.action("again", () => startAgain());
    host.onSet((values) => {
      if (typeof values.problem === "number") {
        const n = P.clamp(Math.round(values.problem), 1, problems.length) - 1;
        if (n !== p || page) turnTo(n, false);
      }
      if (typeof values.line !== "number") return;
      if (page) turnTo(p, false);
      const n = P.clamp(Math.round(values.line), 1, lines().length) - 1;
      // The lines he passes over are filled in as his; a question he stops at is theirs.
      for (const l of lines().slice(0, n)) if (l.ask && !l.state) {
        l.state = "his";
        view().write(view().rows[l.i]);
      }
      if (n !== at || problems[p].seen < n) go(n, false, true);
    });

    function relayout() {
      if (page) spread();
      else {
        show_();
        look(false);
      }
      report();
    }
    host.onSize(relayout);
    body.addEventListener("scroll", () => {
      edges();
      report();
    }, { passive: true });
    /** Whether there is more above or below what the box shows: there it fades out instead of being cut in two. */
    function edges() {
      body.classList.toggle("scrolled", body.scrollTop > 2);
      body.classList.toggle("more", body.scrollHeight - body.clientHeight - body.scrollTop > 0.9 * host.rem());
    }

    turnTo(0, false);
    // The way on, the hint and the problem's text always show whole; the working scrolls when it is longer than the box.
    host.fit(main);
    host.ready();
  }

  (globalThis.widgetKinds ??= {}).steps = build;
})();
