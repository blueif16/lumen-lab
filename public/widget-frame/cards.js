// Flashcards: a real deck. The card on top asks; they answer (say it, think it or type it), turn it over and put it into one
// of three boxes: forgot, hard, knew it. When the deck is empty the forgotten cards come back up, until none is left or they
// stop, and the end shows which ones to see again. docs/design/cards.md says what it keeps for a spacing schedule.
// Every card is one element that travels: deck, box and back. Nothing changes size on the way: an unseen copy of every side
// (the sizer) holds the room of the biggest one, and host.fit makes the type as big as lets that fit. A long side may set its
// own words smaller than the others do (squeezed), so one long card doesn't make a whole deck small.
(() => {
  "use strict";
  const P = window.widgetPure;

  // COPY: everything the student reads in a deck.
  const WORDS = {
    type: "Type your answer",
    turn: "Turn it over",
    check: "Check",
    firstAsk: "Say it or type it, then turn the card.",
    firstBack: "How did it go? Tap a box, or drag the card there.",
    firstBackKeys: "How did it go? Pick a box, drag the card, or press\u00a0←\u00a0↓\u00a0→.",
    left: (n) => (n === 1 ? "Last card" : `${n} cards to go`),
    backAgain: (n) => (n === 1 ? "Once more, the one you forgot" : `Once more, the ${n} you forgot`),
    stop: "Stop here",
    otherWay: "Other way round",
    forgot: "Forgot",
    hard: "Hard",
    knew: "Knew it",
    unseen: "Not yet",
    inBox: (name, n) => `${name}, ${n === 1 ? "1 card" : `${n} cards`} in this box`,
    wrote: "You wrote",
    example: "Show an example",
    hook: "A way to remember it",
    // Under what they typed, once the card is turned.
    right: "That's it.",
    accents: "That's it. Mind the accents.",
    nearly: "Nearly. Look at the marked letters.",
    part: "That's part of it. The card says a little more.",
    unsure: "Does it mean the same as the card?",
    different: "The card says something else.",
    // After a first miss, while the card still asks.
    other: (front) => (front ? `That's the answer to “${front}”.` : "That's the answer to another card."),
    starts: (start) => `Not that one. It starts with “${start}”.`,
    more: "It's more than that.",
    less: "It's less than that.",
    alsoHas: (x) => `There's also ${x} in it.`,
    hasNo: (x) => `There's no ${x} in it.`,
    builtOther: "Those are the right letters. They go together another way.",
    notThat: "Not that one.",
    // The end.
    allKnown: (n) => `You knew all ${n}`,
    seeAgain: (n) => (n === 1 ? "1 card to see again" : `${n} cards to see again`),
    otherKnown: (n) => (n === 1 ? "You knew the other one straight away." : `You knew the other ${n} straight away.`),
    soFar: (n) => (n === 1 ? "You knew the one you turned" : `You knew all ${n} you turned`),
    notStarted: "You haven't turned a card yet",
    stopped: (n) => (n === 1 ? "There's one you haven't turned yet." : `There are ${n} you haven't turned yet.`),
    none: "None of them came straight away, so another round is worth it.",
    practise: (n) => (n === 1 ? "Practise this one" : `Practise these ${n}`),
    goOn: (n) => (n === 1 ? "Go on with this one" : `Go on with these ${n}`),
    again: "Start again",
    whole: "Read it all",
  };

  /** Its own marks, which the spec can replace with ones of the same id. The notes are his, never the student's. */
  const MARKS = [
    { id: "done", when: null, note: "They went through {seen} of {cards} cards, {way}. To see again: {see_again}. Every try, card by card (1 forgot, 2 hard, 3 knew it): {grades}" },
    { id: "stuck", when: null, note: "They forgot {stuck_on} again. A picture, a link or an example from you may help more than another try." },
  ];

  const GRADES = ["forgot", "hard", "knew"]; // 1, 2 and 3 in `grades`
  /** How long a card takes to its box, as in cards.css (--travel, and a moment to see it land). */
  const LANDED_MS = 420;
  /** Of one card's tries, `grades` keeps the first, which is the one a schedule needs, and the last ones. */
  const TRIES_KEPT = 8;

  /* ---------- what they typed, against the card (pure: tests/widgets/cards.test.ts) ---------- */

  const GREEK = {
    alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", kappa: "κ", lambda: "λ", mu: "μ",
    nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
    Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  };
  const COMMANDS = { cdot: "*", times: "*", ast: "*", div: "/", circ: "°", pm: "±", approx: "≈", infty: "∞", to: "→", rightarrow: "→", leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", ...GREEK };
  const SUPER = "⁰¹²³⁴⁵⁶⁷⁸⁹";
  const SUB = "₀₁₂₃₄₅₆₇₈₉";
  const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;

  /** A formula in KaTeX as somebody would type it: \dfrac{d}{t} → ((d)/(t)), r^{2} → r^(2), \pi → π. */
  function untex(tex) {
    let s = tex.replace(/\\(?:left|right|displaystyle|quad|qquad)(?![a-zA-Z])|\\[,;:! ]/g, " ");
    for (let before = null; s !== before; ) {
      before = s;
      s = s
        .replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\s*\{([^{}]*)\}/g, "\u0001$1")
        .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "(($1)/($2))")
        .replace(/\\sqrt\s*\{([^{}]*)\}/g, "\u0001sqrt($1)") // \u0001: whatever command stands before it ends here
        .replace(/\^\s*\{([^{}]*)\}/g, "^($1)")
        .replace(/_\s*\{([^{}]*)\}/g, (_, x) => `_${x.replace(/\s/g, "")}`);
    }
    return s
      .replace(/([\p{L}\p{N}]?)\\([a-zA-Z]+)\s*(?=([\p{L}\p{N}\u0001]?))/gu, (_, before, name, after) => `${before}${before && " "}${COMMANDS[name] ?? name}${after && " "}`)
      .replace(/[{}\u0001]/g, "").replace(/\s+/g, " ").trim();
  }
  /** Commands a formula can be worked out with. One with a sum, an integral or a derivative in it is theirs to compare. */
  const KNOWN = new Set(["left", "right", "displaystyle", "quad", "qquad", "text", "mathrm", "mathbf", "mathit", "operatorname", "frac", "dfrac", "tfrac", "sqrt", "sin", "cos", "tan", "log", "ln", "exp", ...Object.keys(COMMANDS)]);
  const DERIVATIVE = /\\[dt]?frac\s*\{\s*(?:d|\\mathrm\s*\{d\})[^{}]*\}\s*\{\s*(?:d|\\mathrm\s*\{d\})\s*[a-zA-Z]\s*\}/;
  const canWorkOut = (tex) => !DERIVATIVE.test(tex) && (tex.match(/\\[a-zA-Z]+/g) ?? []).every((c) => KNOWN.has(c.slice(1)));
  /** A side of a card as plain words, its maths as somebody would type it. */
  const plain = (text) => P.splitText(text).map((p) => (p.kind === "maths" ? untex(p.text) : p.text)).join("").replace(/\s+/g, " ").trim();

  /** Signs as a keyboard has them: × and an x between two things or numbers are *, ÷ is /, every dash is -. */
  const signs = (text) => text.replace(/[×·⋅∙]/g, "*").replace(/(?<=[\p{L}\p{N})]) x (?=[\p{L}\p{N}(])|(?<=\d)x(?=\d)/gu, "*").replace(/[÷⁄∕]/g, "/").replace(/[‐-―−]/g, "-");
  const powers = (text) => text.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (m) => `^${[...m].map((c) => SUPER.indexOf(c)).join("")}`).replace(/[₀-₉]/g, (c) => SUB.indexOf(c));
  /** The same words however they were typed: small letters, one kind of quote and dash, 1,000 as 1000, 3,14 as 3.14, ö as oe. */
  const key = (text) => level(text).replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");
  /** And without any accents, for somebody whose keyboard has none: Löffel is loffel. */
  const bare = (text) => level(text).normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC").replace(/ß/g, "ss");
  function level(text) {
    return signs(powers(text).normalize("NFKC")).toLowerCase()
      .replace(/[‘’`´]/g, "'").replace(/[“”„«»]/g, '"')
      .replace(/(?<![\d.,])([1-9]\d{0,2})((?:[, ]\d{3})+|(?:\.\d{3}){2,})(?![\d])/g, (_, a, b) => a + b.replace(/\D/g, ""))
      .replace(/(\d),(?=\d)/g, "$1.")
      .replace(/\p{L}+/gu, (w) => GREEK[w] ?? w)
      .replace(/\s+/g, " ").trim();
  }
  /** What is left once spaces, brackets and punctuation don't count: "100 °C" is "100°C". */
  const squeeze = (k) =>
    k.replace(/(?<=\p{L})-(?=\p{L})/gu, "").replace(/(?<!\d)[.,]|[.,](?!\d)/g, "").replace(/(?<!\d)\^/g, "").replace(/[\s_(){}[\]*"'!?;:…。，、；：！？（）「」]/gu, "");
  const numbersIn = (k) => k.match(/\d+(?:\.\d+)?/g) ?? [];

  /**
   * How two words line up, letter by letter: the number of slips (a letter wrong, extra, missing, or two swapped), and which
   * letters of `a` they are, with "" where one is missing.
   */
  function slips(a, b) {
    const x = [...a], y = [...b];
    const d = Array.from({ length: x.length + 1 }, (_, i) => Array.from({ length: y.length + 1 }, (_, j) => (i && j ? 0 : i + j)));
    for (let i = 1; i <= x.length; i++) {
      for (let j = 1; j <= y.length; j++) {
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && x[i - 1] === y[j - 2] && x[i - 2] === y[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
    const letters = [];
    for (let i = x.length, j = y.length; i || j; ) {
      // Of two equal letters where there should be one, the second is the slip.
      if (i > 1 && x[i - 1] === x[i - 2] && x[i - 2] === y[j - 1] && d[i][j] === d[i - 1][j] + 1) { letters.unshift({ at: i - 1, off: true }); i--; }
      else if (i && j && x[i - 1] === y[j - 1] && d[i][j] === d[i - 1][j - 1]) { letters.unshift({ at: i - 1, off: false }); i--; j--; }
      else if (i > 1 && j > 1 && x[i - 1] === y[j - 2] && x[i - 2] === y[j - 1] && d[i][j] === d[i - 2][j - 2] + 1) {
        letters.unshift({ at: i - 2, off: true }, { at: i - 1, off: true }); i -= 2; j -= 2;
      }
      else if (i && j && d[i][j] === d[i - 1][j - 1] + 1) { letters.unshift({ at: i - 1, off: true }); i--; j--; }
      else if (i && d[i][j] === d[i - 1][j] + 1) { letters.unshift({ at: i - 1, off: true }); i--; }
      else { letters.unshift({ at: null, off: true }); j--; }
    }
    return { count: d[x.length][y.length], letters };
  }

  /* A formula is judged by what it works out to, so v = d/t, d/t and d = v·t are all right on a card that says v = d/t. */
  const FUNCTIONS = { sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, log: Math.log10, ln: Math.log, exp: Math.exp };
  const NAMED = "sqrt|sin|cos|tan|log|ln|exp";
  /**
   * One side of a formula: `at(values)` works it out, `names` are its letters. null when it isn't one. `tight` reads "b/2a" as
   * b over all of 2a, which is what somebody who types it usually means.
   */
  function side(text, tight) {
    const src = text.replace(/√/g, "sqrt");
    const names = new Set();
    const tokens = src.match(new RegExp(`\\d+(?:\\.\\d+)?|${NAMED}|\\p{L}(?:_[\\p{L}\\p{N}]+|\\p{N}+)?|[-+*/^()]`, "gu")) ?? [];
    if (!tokens.length || tokens.join("") !== src.replace(/\s/g, "")) return null;
    let i = 0;
    const eat = (t) => tokens[i] === t && ++i;
    const times = (a, b) => (v) => a(v) * b(v);
    function sum() {
      let left = product();
      for (;;) {
        const op = tokens[i];
        if (op !== "+" && op !== "-") return left;
        i++;
        const a = left, b = product();
        left = op === "+" ? (v) => a(v) + b(v) : (v) => a(v) - b(v);
      }
    }
    function product() {
      let left = power();
      while (i < tokens.length && !/^[-+)]$/.test(tokens[i])) {
        const by = eat("/");
        if (!by) eat("*");
        const a = left;
        let b = power();
        while (by && tight && i < tokens.length && !/^[-+*/)]$/.test(tokens[i])) b = times(b, power());
        left = by ? (v) => a(v) / b(v) : times(a, b);
      }
      return left;
    }
    function power() {
      if (eat("-")) { const a = power(); return (v) => -a(v); }
      const base = atom();
      if (!eat("^")) return base;
      const up = power();
      return (v) => base(v) ** up(v);
    }
    function atom() {
      const t = tokens[i++];
      if (t === "(") {
        const inner = sum();
        if (!eat(")")) throw new SyntaxError("a bracket isn't closed");
        return inner;
      }
      if (FUNCTIONS[t]) {
        const f = FUNCTIONS[t];
        const up = eat("^") ? atom() : () => 1; // sin²x
        const of = power();
        return (v) => f(of(v)) ** up(v);
      }
      if (/^\d/.test(t ?? "")) return () => Number(t);
      if (!t || !/^\p{L}/u.test(t)) throw new SyntaxError("something is missing");
      names.add(t);
      return t === "π" ? () => Math.PI : (v) => v(t);
    }
    try {
      const at = sum();
      return i === tokens.length ? { at, names, uses: new Set(tokens.filter((t) => FUNCTIONS[t])), alone: tokens.length === 1 && names.size === 1 ? tokens[0] : null } : null;
    } catch {
      return null;
    }
  }

  /** The words a formula is made of, "speed = distance / time": each stands for one thing, as a letter does. */
  function namesIn(text, maths) {
    const list = [];
    const take = (part, least) => {
      for (const [run] of part.matchAll(new RegExp(`(?<![\\p{L}_])(?!(?:${NAMED})(?!\\p{L}))\\p{L}{2,}(?: (?!(?:${NAMED})(?!\\p{L}))\\p{L}{2,})*`, "gu"))) {
        if (!GREEK[run] && (run.includes(" ") || (run.length >= least && /[aeiouyäöü]/i.test(run) && /^.\p{Ll}+$/u.test(run)))) list.push(run);
      }
    };
    if (maths) {
      for (const [, said] of text.matchAll(/(?<!_\{?\s*)\\(?:text|mathrm|operatorname)\s*\{([^{}]*)\}/g)) for (const [run] of said.matchAll(/\p{L}{2,}(?: \p{L}{2,})*/gu)) list.push(run);
      // Letters side by side are a product, "mgh", until there are too many of them.
      const bare = untex(text).replace(/\\?[a-zA-Z]+\{/g, " ");
      if (new RegExp(`(?<!\\p{L})(?!${NAMED})\\p{L}{5,}`, "u").test(bare.replace(/\p{L}+/gu, (w) => (GREEK[w] || list.includes(w) ? " " : w)))) take(bare, 4);
    } else take(text, 3);
    return [...new Set(list)].sort((a, b) => b.length - a.length);
  }
  const stands = (i) => String.fromCodePoint(0xa000 + i); // one letter for a word, from a script nobody types here

  /**
   * One or two sides, or null. `card` says how the card writes it: {keepCase} when it tells V from v, its {words}, and for what
   * they typed its {letters}: "pir^2" has a π in it, and four letters in a row the card doesn't have are a word, not a product.
   */
  function formula(text, { keepCase, words = [], letters }, tight) {
    let s = signs(letters?.has("x") ? text.replace(/ x /g, "  x  ") : text);
    for (const [i, w] of words.entries()) s = s.replace(new RegExp(`(?<![\\p{L}_])${w.replace(/ /g, "\\s+")}(?!\\p{L})`, "giu"), stands(i));
    s = powers(keepCase ? s : s.toLowerCase()).replace(/(\d),(?=\d)/g, "$1.").replace(/\p{L}+/gu, (w) => GREEK[w] ?? GREEK[w.toLowerCase()] ?? w)
      .replace(/^\s*(\p{L})['′]*\(\p{L}(?:,\s*\p{L})*\)\s*=/u, "$1 ="); // f(x) = … is called f
    if (letters) {
      const greek = Object.entries(GREEK).filter(([, g]) => letters.has(g) || letters.has(g.toLowerCase())).sort(([a], [b]) => b.length - a.length);
      s = s.replace(/\p{L}{3,}/gu, (run) => greek.reduce((r, [name, g]) => r.replace(new RegExp(name, "g"), keepCase ? g : g.toLowerCase()), run));
    }
    const runs = s.replace(new RegExp(NAMED, "g"), " ").match(/\p{L}{4,}/gu) ?? [];
    if (letters ? runs.some((r) => [...r].some((c) => !letters.has(c))) : runs.some((r) => r.length > 4)) return null;
    const sides = s.split("=").map((x) => side(x, tight));
    return sides.length > 2 || sides.some((x) => !x) ? null : sides;
  }
  const close = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
  const SALTS = [0.37, 0.61, 0.83, 0.19, 0.53, 0.71, 0.97, 0.29];
  const isNumber = (sides) => sides.length === 1 && [...sides[0].names].every((n) => n === "π");

  /**
   * null when either isn't a formula. Otherwise `same`: whether they say the same (null when nobody but them can tell), and the
   * letters only one of them has.
   */
  function sameFormula(typed, answer, words = []) {
    const all = [...new Set(answer.match(/\p{L}/gu) ?? [])];
    const card = { words, keepCase: all.some((c) => c !== c.toLowerCase() && all.includes(c.toLowerCase())) };
    const a = formula(answer, card);
    if (!a) return null;
    const names = (sides) => new Set(sides.flatMap((s) => [...s.names]));
    card.letters = new Set([...names(a)].flatMap((n) => [...n]));
    const t = formula(typed, card);
    if (!t) {
      // "area = pi r^2": what they call it doesn't matter when the rest is right.
      const rest = /^\s*\p{L}[\p{L}\s]{2,}=([^=]+)$/u.exec(typed)?.[1];
      const named = rest && formula(rest, card);
      return named && says(named, a) ? { same: true } : null;
    }
    if (says(t, a) || says(formula(typed, card, true), a)) return { same: true };
    // Another letter for the same thing, s = vt for d = vt, and a number that's as good as the card's: theirs to compare.
    const own = (sides) => (sides.length < 2 ? null : sides[0].alone ? sides : sides[1].alone ? [sides[1], sides[0]] : null);
    const [x, y] = [own(t), own(a)];
    const otherName = x && y && x[0].alone !== y[0].alone && !y[1].names.has(x[0].alone) && says([x[1]], [y[1]]);
    const none = () => 0;
    const nearby = isNumber(t) && isNumber(a) && Math.abs(t[0].at(none) - a[0].at(none)) <= 0.01 * Math.abs(a[0].at(none));
    const [has, needs] = [names(t), names(t.length === 1 && y && !y[1].names.has(y[0].alone) ? [y[1]] : a)];
    // As the card writes it: m and not M, whatever they typed; and a word as the word it is.
    const written = new Map([...names(formula(answer, { words, keepCase: true }) ?? [])].map((n) => [n.toLowerCase(), n]));
    const back = (n) => words[n.codePointAt(0) - 0xa000] ?? written.get(n) ?? n;
    return { same: otherName || nearby ? null : false, missing: [...needs].filter((n) => !has.has(n)).map(back), extra: [...has].filter((n) => !needs.has(n)).map(back), letters: needs.size };
  }

  /** Whether what they typed (one or two sides) is true whenever the card's formula is, tried with several sets of numbers. */
  function says(t, a) {
    if (!t) return false;
    const letters = [...new Set(a.flatMap((s) => [...s.names]))];
    let tried = 0;
    for (const salt of SALTS) {
      const known = new Map();
      const values = (n) => {
        if (!known.has(n)) known.set(n, 1 + 2 * ((([...n].reduce((h, c) => (h * 31 + c.codePointAt(0)) % 9973, 7) * salt) % 1 + 1) % 1));
        return known.get(n);
      };
      const off = (sides) => sides[0].at(values) - sides[1].at(values);
      const fits = (sides) => close(sides[0].at(values), sides[1].at(values));
      if (a.length < 2) {
        // Only one side on the card: "A = pi r^2" is right on a card that says πr².
        const one = t.length < 2 ? t[0] : t[0].alone && !a[0].names.has(t[0].alone) ? t[1] : t[1].alone && !a[0].names.has(t[1].alone) ? t[0] : null;
        if (!one || (!!one.alone !== !!a[0].alone)) return false;
        const want = a[0].at(values);
        if (!Number.isFinite(want)) continue; // a root of something below zero
        if (!close(one.at(values), want)) return false;
        tried++;
        continue;
      }
      // Always true, whatever the letters are, as (a+b)² = a² + 2ab + b² is: what they typed has to be that too, from the same things.
      if (fits(a)) {
        const uses = (sides) => [...new Set(sides.flatMap((s) => [...s.uses]))].sort().join();
        if (t.length < 2 ? !close(t[0].at(values), a[1].at(values)) || t[0].names.size < a[1].names.size : !fits(t) || uses(t) !== uses(a)) return false;
        tried++;
        continue;
      }
      // The letter that stands alone is worked out from the rest, v on v = d/t. Without one, some letter is looked for: a² + b² = c².
      const [name, rest] = a[0].alone && !a[1].names.has(a[0].alone) ? [a[0].alone, a[1]] : a[1].alone && !a[0].names.has(a[1].alone) ? [a[1].alone, a[0]] : [null, null];
      if (t.length < 2) {
        if (!rest || !!t[0].alone !== !!rest.alone) return false;
        const want = rest.at(values);
        if (!Number.isFinite(want)) continue;
        if (!close(t[0].at(values), want)) return false;
        tried++;
        continue;
      }
      let free = name;
      if (name) known.set(name, rest.at(values));
      else free = letters.find((n) => n !== "π" && root(n, () => off(a), known, values));
      if (!free || !Number.isFinite(known.get(free))) continue;
      const scale = Math.max(1, Math.abs(t[0].at(values)), Math.abs(t[1].at(values)));
      if (!(Math.abs(off(t)) <= 1e-7 * scale)) return false;
      known.set(free, known.get(free) * 1.37); // and it isn't true whatever the letters are
      if (Math.abs(off(t)) <= 1e-7 * scale) return false;
      tried++;
    }
    return tried > 1;
  }
  /** Sets the letter `n` to a number between 1/100 and 100 at which `off()` is 0, if there is one. */
  function root(n, off, known, values) {
    const kept = values(n);
    const at = (x) => { known.set(n, x); return off(); };
    for (let k = -27, lo = 0, before = NaN; k <= 27; k++) {
      const x = 2 ** (k / 4);
      const now = at(x);
      if (before * now <= 0) {
        let [a, b] = [lo, x];
        for (let i = 0; i < 80; i++) {
          const m = (a + b) / 2;
          if (before * at(m) <= 0) b = m;
          else a = m;
        }
        if (Math.abs(at(b)) < 1e-6 * Math.max(1, Math.abs(before))) return true; // and not a jump, as of 1/x
      }
      lo = x;
      before = now;
    }
    known.set(n, kept);
    return false;
  }

  /** The gap in a front, and what's around it: "The {{yeast}} makes it rise". null without one. Maths is stepped over. */
  function gapIn(front) {
    for (const m of front.matchAll(/\{\{((?:\$[^$]+\$|[^{}$])+)\}\}|\$(?:\\.|[^$\\])+?\$/g)) {
      if (m[1] !== undefined) return { before: front.slice(0, m.index), word: m[1].trim(), after: front.slice(m.index + m[0].length) };
    }
    return null;
  }

  /**
   * What counts as the answer of a side, for judging what they type: what it says before anything that explains it (a colon,
   * a bracket, a dash, a new sentence), each of "car / automobile", a formula it opens with, and the other answers it was
   * given. Empty for a side too long to be typed word for word: that one they compare themselves.
   */
  function answersOf(text, more = []) {
    let core = "";
    let early = null; // "No" in "No. It melts." and "St" in "St. Petersburg": both ways of reading it count
    for (const p of P.splitText(text)) {
      if (p.kind === "maths") { core += `$${p.text}$`; continue; }
      let cut = -1;
      // Not in "3:1", "Ca(OH)2" or "60 - 100".
      for (const m of p.text.matchAll(/[:;：；](?!\d)|\s\(|(?<=[\u3400-\u9fff])\(|（|(?<!\d)\s[–—-]\s|\s[–—-]\s(?!\d)|\.(?=\s|$)|。/g)) {
        if (m[0] === "." && /(?<!\p{L})\p{L}{1,3}$/u.test(p.text.slice(0, m.index)) && p.text.slice(m.index + 1).trim()) { early ??= core + p.text.slice(0, m.index); continue; }
        cut = m.index;
        break;
      }
      core += cut < 0 ? p.text : p.text.slice(0, cut);
      if (cut >= 0 && core.trim()) break;
    }
    const first = P.splitText(text.trim())[0];
    const list = [...core.split(/[=×÷*·]/.test(core) ? /$^/ : /\s\/\s/), ...(early ? [early] : []), ...(first?.kind === "maths" ? [`$${first.text}$`] : []), ...more].flatMap((t) => {
      const maths = /^\s*\$[^$]*\$\s*$/.test(t);
      const says = plain(t);
      if (!maths) {
        const words = /[=×÷*·]/.test(says) ? namesIn(says, false) : [];
        return [{ text: says, maths, calc: /[=×÷*·]/.test(says) && !!formula(says, { words }), words }];
      }
      const words = namesIn(t, true);
      if (canWorkOut(t) && formula(says, { words })) return [{ text: says, maths, calc: true, words }];
      // What it comes to can still be checked: 2x on a card that says d/dx x² = 2x.
      const last = t.replace(/\$/g, "").split(/=(?![^{]*\})/).slice(1).at(-1);
      const comes = last && canWorkOut(last) && plain(`$${last}$`);
      return [{ text: says, maths, calc: false, words }, ...(comes && formula(comes, { words }) ? [{ text: comes, maths, calc: true, words, last: true }] : [])];
    });
    for (const a of list) {
      const range = more.some((m) => plain(m) === a.text) && rangeIn(a.text);
      if (range) a.range = range;
    }
    const seen = new Set();
    return list.filter(({ text: t }) => {
      const fits = t && [...t].length <= (CJK.test(t) ? 24 : 60) && t.split(" ").length <= 8 && !seen.has(t);
      seen.add(t);
      return fits;
    });
  }

  const sameWords = (a, b) => squeeze(key(a)) === squeeze(key(b));

  /* "About 1,000 m" is an amount: a number and its unit. What only says that it's rough doesn't have to be typed. */
  const NAME = /^\p{L}(?:_?[\p{L}\d]{1,3})?\s*[=≈]\s*(?=[-+~≈]?\s*\d)/u;
  const ROUGH = /^(?:(?:about|around|approximately|approx|roughly|circa|ca|etwa|ungefaehr|rund|zirka|environ|unos|unas|aproximadamente|cerca de|omkring|ongeveer)\.?\s+|(?:大约|大概|约|約|およそ|약|[≈~])\s*)+(?=[-+]?\d)/;
  function amount(text) {
    const t = key(text).replace(NAME, "").replace(ROUGH, "");
    const m = /^([-+]?)\s*(?:(\d+) (?=\d+\/\d))?(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+)|\^\(?(-?\d+)\)?)?(?:\s*\*\s*10\^\(?(-?\d+)\)?)?(.*)$/.exec(t);
    if (!m) return null;
    const rest = m[7].replace(/[()[\].,;!?'"]/g, " ").replace(/°\s*(?=[cf]\b)/, "").replace(/\s*([/^*])\s*/g, "$1").replace(/\s+/g, " ").trim();
    if (/\d/.test(rest.replace(/\p{L}\d|\^-?\d+/gu, "")) || /^[-+*/:=<>^]/.test(rest)) return null; // 60-100 and 3:1 are no single number
    const value = (m[1] === "-" ? -1 : 1) * (Number(m[2] ?? 0) + Number(m[3]) ** Number(m[5] ?? 1) / Number(m[4] ?? 1)) * 10 ** Number(m[6] ?? 0);
    // 1.500 is a thousand and a half in half of Europe.
    return { value, rest, or: /^[1-9]\d{0,2}\.\d{3}$/.test(m[3]) ? value * 1000 : null };
  }
  /** An answer beside the card's own that is a range, "60 to 100 ml": whatever lies in it is right. */
  function rangeIn(text) {
    const [, from, to] = /^(.*?\d)\s*(?:-|to|bis|a|à|至|到|~)\s*([-+]?\d.*)$/.exec(key(text)) ?? [];
    const [a, b] = [from && amount(from), to && amount(to)];
    return a && b && a.value < b.value && (!a.rest || a.rest === b.rest) ? [a.value, b.value, b.rest] : null;
  }
  const inRange = (t, [lo, hi, rest]) => !!t && t.value >= lo && t.value <= hi && (!t.rest || t.rest === rest);
  /** What they typed against the card, as amounts: "right", "part" (the unit is missing), "unsure" (another unit), {more}, or null. */
  function weigh(t, a) {
    if (!t || !a) return null;
    const same = [t.value, t.or].some((x) => x !== null && [a.value, a.or].some((y) => y !== null && close(x, y)));
    if (t.rest === a.rest) return same ? "right" : t.or || a.or ? null : { more: a.value > t.value };
    const short = !t.rest || a.rest.startsWith(`${t.rest} `);
    if (same) return short ? "part" : "unsure";
    return (short || !a.rest) && !t.or && !a.or && t.rest !== "%" ? { more: a.value > t.value } : "unsure";
  }

  /** The small word before a noun or a verb. In English it doesn't matter; in the others it's half of what they learn. */
  const FREE = /^(?:the|an?|to)\s+(?=\S{2})/;
  const ARTICLE = /^(?:(?:der|die|das|den|dem|ein|eine|einen|el|la|los|las|un|una|le|les|une|il|lo|gli|i|o|os|as|um|uma|de|het|een|en|ett)\s+|l'\s*)(?=\S{2})/;
  const JOINS = new Set(["and", "und", "et", "y", "och", "og"]);
  const SCRIPTS = ["Latin", "Cyrillic", "Greek", "Han", "Hiragana", "Katakana", "Hangul", "Arabic", "Hebrew", "Devanagari", "Thai"].map((s) => new RegExp(`\\p{Script=${s}}`, "u"));

  const allowedIn = (word) => { const n = (word.match(/\p{L}/gu) ?? []).length; return CJK.test(word) ? (n < 4 ? 0 : 1) : n < 4 ? 0 : n < 12 ? 1 : 2; };
  /* A letter or two can turn a word into its opposite, and those are the pairs a deck is made for. The beginnings are Greek and
     Latin, so they hold in most languages; the ones after "" turn the word they stand before round. */
  const OPPOSITES = [["hypo", "hyper"], ["endo", "exo"], ["endo", "ecto"], ["intra", "inter"], ["micro", "macro"], ["mikro", "makro"], ["ab", "ad"], ["af", "ef"], ["in", "ex"], ["en", "ex"], ["in", "de"], ["im", "ex"], ["ana", "cata"], ["ana", "kata"], ["pre", "post"], ["pro", "anti"], ["homo", "hetero"], ["mono", "poly"], ["sub", "super"],
    ...["a", "an", "in", "im", "ir", "il", "un", "non", "dis", "de", "anti"].map((x) => ["", x])];
  const opposed = (a, b) => OPPOSITES.some(([x, y]) => [[a, b], [b, a]].some(([v, w]) => {
    const [p, q] = [v.slice(x.length), w.slice(y.length)];
    return v.startsWith(x) && w.startsWith(y) && p.length > 3 && (p === q || (x !== "" && slips(p, q).count < 2));
  }));
  /** One word for another: a slip, or another ending (chloroplast, chloroplasts). */
  const kin = (a, b) => a === b || (!opposed(a, b) && Math.min(a.length, b.length) >= 4 && !/\d/.test(a + b) && (slips(a, b).count <= Math.min(allowedIn(a), allowedIn(b)) || (Math.min(a.length, b.length) >= 5 && Math.abs(a.length - b.length) <= 3 && (a.startsWith(b) || b.startsWith(a)))));

  const wordsIn = (text) => key(text).replace(FREE, "").replace(ARTICLE, "").split(/[^\p{L}\p{N}°%^']+/u).filter((w) => w && !JOINS.has(w));
  /** "valve" is no part of the answer when the question already says it: "Which valve …" */
  const onlyAsked = (typed, asked) => {
    const said = wordsIn(asked);
    const long = wordsIn(typed).filter((w) => w.length >= 4);
    return !CJK.test(typed) && long.length > 0 && long.every((w) => said.some((x) => kin(w, x)));
  };

  /**
   * An answer of several words, compared word by word, since it can be said in many ways: "right", "part", "unsure", or null when
   * it's clearly something else. The page says "not that one" only of a name or a term, never of a sentence put differently.
   */
  function meaning(typed, answer) {
    const [T, A] = [wordsIn(typed), wordsIn(answer)];
    if (CJK.test(answer) && A.length < 3) return squeeze(key(answer)).length > 6 ? "unsure" : null;
    if (T.join(" ") === A.join(" ")) return "right";
    const initials = (list, least) => list.filter((w) => w.length >= least).map((w) => w[0]).join("");
    for (const [short, long] of [[T, A], [A, T]]) if (short.length === 1 && long.length > 1 && [1, 3, 4].some((n) => initials(long, n) === short[0])) return "unsure";
    // "Mt." is Mount, and "J. S. Bach" is Johann Sebastian.
    const cutShort = new Set([...`${key(typed)} ${key(answer)}`.matchAll(/(?<!\p{L})(\p{L}{1,3})\.(?=\s)/gu)].map((m) => m[1]));
    const free = [...A];
    const at = T.map((w) => { const i = free.findIndex((x) => x && (kin(w, x) || ((cutShort.has(w) || cutShort.has(x)) && w[0] === x[0]))); if (i >= 0) free[i] = null; return i; });
    const found = at.filter((i) => i >= 0);
    const long = (w) => w.length >= 4 || /\d/.test(w);
    if (found.length === T.length && T.some(long)) {
      const inOrder = found.every((x, i) => !i || x > found[i - 1]);
      return inOrder && free.some(Boolean) && T.join("").length * 6 >= A.join("").length ? "part" : "unsure";
    }
    if (A.length > 3) return "unsure";
    if (!found.some((i) => long(A[i]))) return null;
    // Each has a word the other hasn't: "left ventricle" and "right ventricle", vitamin C and vitamin D.
    const [more, less] = [T.filter((_, i) => at[i] < 0), free.filter(Boolean)];
    return more.length && less.length && [...more, ...less].some((w) => long(w) || w.length === 1) ? null : "unsure";
  }

  /** The same thing, said the same way. */
  function matches(typed, a) {
    if (a.range && inRange(amount(typed), a.range)) return true;
    if (sameWords(typed, a.text) || squeeze(key(typed).replace(FREE, "")) === squeeze(key(a.text).replace(FREE, ""))) return true;
    const f = a.calc ? sameFormula(a.last ? typed.split("=").at(-1) : typed, a.text, a.words) : null;
    return f ? f.same === true : weigh(amount(typed), amount(a.text)) === "right";
  }
  const matchesBare = (typed, text) => squeeze(bare(typed).replace(FREE, "")) === squeeze(bare(text).replace(FREE, ""));

  /**
   * What they typed, judged. verdict: "right" (with `accents` when only those differ), "nearly" (a slip or two, `letters` says
   * where), "part", "unsure" (nobody but them can tell), "other" (it answers the card `other`) or "different", with a clue in
   * `clue`: {starts}, {more: true | false}, {has} or {hasNo} a letter, or {built: true}.
   * A right answer called wrong costs more than a wrong one they have to look at themselves, so "different" is only for what
   * the page can tell. `others`: the answers of the deck's other cards, [{n, answers}]; `asked`: the question.
   */
  function judge(typed, answers, full, others = [], asked = "") {
    const t = key(typed);
    const s = squeeze(t);
    if (!s) return null;
    const whole = plain(full);
    if (sameWords(typed, whole) || answers.some((a) => matches(typed, a))) return { verdict: "right" };
    const other = others.find((o) => o.answers.some((a) => matches(typed, a) || matchesBare(typed, a.text)));
    if (other) return { verdict: "other", other: other.n };
    if (answers.some((a) => matchesBare(typed, a.text))) return { verdict: "right", accents: true };
    const raw = typed.trim().toLowerCase();
    /** Which letters are off, against the way of writing it that's nearest to theirs: Löffel, Loeffel, Loffel. */
    const marked = (text) => ({ verdict: "nearly", letters: [text.toLowerCase(), key(text), bare(text)].map((x) => slips(raw, x)).reduce((a, b) => (b.count < a.count ? b : a)).letters });
    let doubtful = false;
    for (const a of answers) {
      if (a.maths) continue;
      const [mine, own] = [ARTICLE.exec(t)?.[0], ARTICLE.exec(key(a.text))?.[0]];
      if (own && matchesBare(t.slice(mine?.length ?? 0), key(a.text).slice(own.length))) return mine ? marked(a.text) : { verdict: "part" };
      // With and without a short first word: the article of "der Löffel".
      for (const text of [a.text, a.text.replace(/^\p{L}{1,4}[\s']\s*/u, "")]) {
        const k = key(text);
        const off = Math.min(slips(s, squeeze(k)).count, slips(squeeze(bare(typed)), squeeze(bare(text))).count);
        // A word more is no slip, and a short one has no letter to spare: vitamin C isn't nearly vitamin D.
        const [T, A] = [t.split(" "), k.split(" ")];
        if (T.length !== A.length || T.some((w, i) => opposed(w, A[i]) || (w !== A[i] && !allowedIn(A[i]) && bare(w) !== bare(A[i])))) continue;
        // Two letters off in a word of ten: accommodate with one c and one m, or a stalactite for a stalagmite.
        if (off === 2 && !CJK.test(k) && !/\d/.test(k) && allowedIn(squeeze(k)) === 1 && [...squeeze(k)].length > 9) doubtful = true;
        if (off && off <= allowedIn(squeeze(k)) && numbersIn(t).join() === numbersIn(k).join()) return marked(text);
      }
    }
    const formulas = answers.filter((a) => a.calc).map((a) => sameFormula(a.last ? typed.split("=").at(-1) : typed, a.text, a.words)).filter(Boolean);
    const spaced = (k) => ` ${k.replace(/(?<=[\p{L}\d])-|[/,;:.()]/gu, " ").replace(/\s+/g, " ").trim()} `;
    const holds = (long, short) => (CJK.test(short) ? long.includes(short) : spaced(long).includes(spaced(short)));
    const core = answers[0] ? squeeze(key(answers[0].text)).length : Infinity;
    if (answers.length && !formulas.length && (holds(key(whole), t) || holds(bare(whole), bare(typed))) && s.length * 6 >= Math.min(core, squeeze(key(whole)).length) && (s.length > 2 || CJK.test(s) || /\d/.test(s)) && !onlyAsked(typed, asked)) return { verdict: "part" };
    if (!answers.length || doubtful || answers.some((a) => holds(t, key(a.text)))) return { verdict: "unsure" };
    // Not it. What the page can say about why, without giving it away.
    const f = formulas[0];
    if (f) return f.same === null ? { verdict: "unsure" } : { verdict: "different", clue: f.letters < 2 ? null : f.missing.length ? { has: f.missing[0] } : f.extra.length ? { hasNo: f.extra[0] } : { built: true } };
    // A formula it can't work out is theirs to compare.
    if (answers[0].maths) return { verdict: "unsure" };
    const mineIs = amount(typed);
    if (mineIs && answers.some((a) => { const r = a.range ?? rangeIn(a.text); return r && mineIs.value >= r[0] && mineIs.value <= r[1]; })) return { verdict: "unsure" };
    const weighed = answers.map((a) => weigh(amount(typed), amount(a.text))).filter(Boolean);
    for (const verdict of ["part", "unsure"]) if (weighed.includes(verdict)) return { verdict };
    if (weighed.length) return { verdict: "different", clue: weighed[0] };
    // "four" for 4, and another alphabet: they know what it means, the page doesn't.
    const scripts = (text) => SCRIPTS.filter((r) => r.test(text));
    const [mine, theirs] = [scripts(t), scripts(key(answers[0].text))];
    if (/\d/.test(t) !== /\d/.test(answers[0].text) && (amount(typed) || amount(answers[0].text))) return { verdict: "unsure" };
    if (mine.length && theirs.length && !mine.some((r) => theirs.includes(r))) return { verdict: "unsure" };
    const meant = answers.filter((a) => !a.maths).map((a) => meaning(typed, a.text));
    for (const verdict of ["right", "part", "unsure"]) if (meant.includes(verdict) && !(verdict === "part" && onlyAsked(typed, asked))) return { verdict };
    const letters = [...answers[0].text];
    const typedLetters = [...typed.trim()];
    const small = answers[0].text.toLowerCase();
    const lead = (FREE.exec(small) ?? ARTICLE.exec(small))?.[0].length ?? 0; // the letters of a small word give nothing away
    let shared = 0;
    while (shared < Math.min(letters.length, typedLetters.length) && level(letters[shared]) === level(typedLetters[shared])) shared++;
    const shown = Math.max(shared, lead) + 1;
    return { verdict: "different", clue: letters.length - lead > 3 && shown - lead <= (letters.length - lead) / 2 && !/\d/.test(answers[0].text) ? { starts: letters.slice(0, shown).join("") } : null };
  }

  /** How big a side's words stand: a word or a formula fills the card, a paragraph reads like one. */
  function sizeOf(text) {
    const t = plain(text);
    const wide = [...t].reduce((n, c) => n + (CJK.test(c) ? 1.8 : 1), 0);
    const longest = Math.max(...t.split(/\s+/).map((w) => (CJK.test(w) ? 1 : [...w].length)));
    if (wide <= 16 && longest <= 12) return "huge";
    if (wide <= 40 && longest <= 18) return "big";
    return wide <= 120 && longest <= 26 ? "middle" : "small";
  }

  /* ---------- the deck ---------- */

  function build(host, spec) {
    const { make, tex } = host;
    host.marks(MARKS);
    const cards = spec.data.cards.map((c, n) => ({ ...c, n, gap: gapIn(c.front) }));
    const twoSided = cards.filter((c) => !c.gap);
    const both = spec.data.both === true && twoSided.length > 1;
    const longestGap = Math.max(0, ...cards.filter((c) => c.gap).map((c) => [...plain(c.gap.word)].length * (CJK.test(c.gap.word) ? 1.7 : 1)));

    const button = (className, text, press) => {
      const b = make("button", className, text);
      b.type = "button";
      if (press) b.addEventListener("click", (e) => { e.stopPropagation(); press(e); });
      return b;
    };
    const words = (text, className = "words", size = sizeOf(text)) => {
      const el = make("div", `${className} ${size}`);
      tex(el, text);
      return el;
    };
    const bit = (text) => { const el = make("span"); tex(el, text); return el; };
    /** A sentence with its gap: `inside` is what stands in it. */
    const sentence = (c, inside, className = "words") =>
      make("div", `${className} ${sizeOf(`${c.gap.before}${c.gap.word}${c.gap.after}`)}`, bit(c.gap.before), inside, bit(c.gap.after));
    const filled = (c) => { const w = bit(c.gap.word); w.className = "filled"; return w; };

    /* The run: one way through the cards that are in it. */
    let way = 0; // 0: from front to back, 1: from back to front
    let ids = []; // the cards of this run
    let deck = []; // to do, the top one first
    let boxes = { forgot: [], hard: [], knew: [] };
    let first = new Map(); // card → its first grade in this run
    let misses = new Map(); // card → what they typed that wasn't it
    let round = 1;
    let runs = 0;
    let turned = false;
    let missedOnce = false; // a first try at typing this card didn't fit
    let typed = "";
    let judged = null;
    let shown = null; // "example" or "hook"
    let over = false;
    let typing = false; // they typed the last answer, so the next card has the cursor in its line
    let stuckOn = "";
    /** Every grade of every card since the deck was opened, for each way: the record a schedule reads. */
    const record = [cards.map(() => ""), cards.map(() => "")];

    const askOf = (c) => (way ? c.back : c.front);
    const answerOf = (c) => (c.gap ? c.gap.word : way ? c.front : c.back);
    const answers = (c) => answersOf(answerOf(c), way ? [] : c.answers ?? []);
    /** A card's name in a line of text: its question, short. */
    const nameOf = (c, max = 40) => {
      const t = c.gap ? plain(`${c.gap.before}…${c.gap.after}`) : plain(askOf(c));
      return [...t].length > max ? `${[...t].slice(0, max - 1).join("").trimEnd()}…` : t;
    };

    /** The question of the card they gave the answer to. Nothing when it's asked in the same words, as under two pictures. */
    const otherName = (n) => (nameOf(cards[n]) === nameOf(up.card) ? "" : nameOf(cards[n]));

    /* ---------- one card's two sides ---------- */

    const picture = (c) => {
      if (!c.picture) return null;
      const img = make("img", "picture");
      img.src = c.picture.src;
      img.alt = c.picture.alt;
      return img;
    };
    /** A side that says a paragraph stands on the left with everything it has; one with a word or a formula is centred. */
    const asParagraph = (face) => face.classList.toggle("reads", !!face.querySelector(":is(.asks, .says) > .words.small"));
    /** A fade at the lower edge while there's more of it further down. Measured without the way things move in. */
    const fade = (el) => el.classList.toggle("goes-on", el.lastElementChild.offsetTop + el.lastElementChild.offsetHeight > el.scrollTop + el.clientHeight + 4);
    function frontSide(c) {
      const input = make("input", "typed");
      Object.assign(input, { type: "text", maxLength: 160, autocomplete: "off", spellcheck: false, placeholder: c.gap ? "" : WORDS.type });
      input.setAttribute("autocapitalize", "off");
      input.setAttribute("enterkeyhint", "go");
      input.setAttribute("aria-label", WORDS.type);
      const turn = button("btn turn-over", WORDS.turn, (e) => answer(e.isTrusted));
      const clue = make("p", "clue");
      clue.setAttribute("aria-live", "polite");
      if (c.gap) input.style.width = `${P.clamp(longestGap * 0.62 + 1.6, 4.5, 13)}em`;
      const el = make(
        "div", "face front",
        make("div", "asks", way ? null : picture(c), c.gap ? sentence(c, input) : words(askOf(c), "words", c.picture && !way && sizeOf(askOf(c)) !== "small" ? "middle" : undefined)),
        make("div", `reply${c.gap ? " alone" : ""}`, c.gap ? null : input, turn),
        clue,
      );
      asParagraph(el);
      input.addEventListener("input", () => { turn.textContent = input.value.trim() ? WORDS.check : WORDS.turn; });
      input.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.isComposing) return;
        e.preventDefault();
        answer(e.isTrusted);
      });
      return { el, input, turn, clue };
    }
    function backSide(c) {
      const wrote = make("div", "wrote");
      const more = make("div", "more");
      const answerEl = c.gap ? sentence(c, filled(c)) : words(answerOf(c));
      const note = c.gap && c.back ? words(c.back, "note") : null;
      const el = make("div", "face back", c.gap ? null : words(askOf(c), "asked"), make("div", "says", answerEl, note), wrote, more);
      asParagraph(el);
      el.tabIndex = -1; // it takes the focus when no box is any likelier than the others
      return { el, wrote, more, answer: answerEl };
    }
    /** The buttons for more, or what they asked for in their place. */
    function fillMore(more, c, which) {
      const extras = ["example", "hook"].filter((k) => c[k]);
      if (which) {
        const said = make("p", "said");
        tex(said, c[which]);
        more.replaceChildren(said, ...extras.filter((k) => k !== which).map((k) => button("btn quiet", WORDS[k], () => showMore(k))));
      } else more.replaceChildren(...extras.map((k) => button("btn quiet", WORDS[k], () => showMore(k))));
    }
    const LINE_OF = { nearly: WORDS.nearly, part: WORDS.part, unsure: WORDS.unsure, different: WORDS.different };
    function fillWrote(wrote, text, verdict) {
      if (!text) return wrote.replaceChildren();
      const chip = make("span", "chip");
      const chars = [...text.trim()];
      if (verdict?.letters) {
        for (const l of verdict.letters) chip.append(l.off ? make("mark", l.at === null ? "missing" : null, l.at === null ? "" : chars[l.at]) : chars[l.at] ?? "");
      } else chip.append(text.trim());
      const good = verdict?.verdict === "right";
      const line = good ? (verdict.accents ? WORDS.accents : WORDS.right) : verdict?.verdict === "other" ? WORDS.other(otherName(verdict.other)) : LINE_OF[verdict?.verdict];
      const says = make("span", `line${good ? " good" : ""}`);
      tex(says, line);
      wrote.replaceChildren(make("span", "who", WORDS.wrote), chip, says);
    }

    /* ---------- the page ---------- */

    const lineText = make("p", "how-far");
    lineText.setAttribute("aria-live", "polite");
    const lineButton = button("plain", "", (e) => (canTurnDeck() ? otherWay(e.isTrusted) : stop()));
    const sizer = make("div", "sizer");
    sizer.inert = true;
    const els = cards.map((c) => {
      const inner = make("div", "turn");
      const el = make("div", "card", inner);
      return Object.assign(el, { inner, n: c.n });
    });
    const table = make("div", "deck", sizer, ...els);
    const trays = Object.fromEntries(GRADES.map((g) => {
      const pile = make("span", "pile");
      const t = button("tray", null, (e) => { if (turned) grade(g, e.isTrusted); });
      t.dataset.grade = g;
      t.append(pile, make("span", "panel", WORDS[g]));
      return [g, Object.assign(t, { pile, panel: t.lastChild })];
    }));
    const box = make("div", "trays", ...GRADES.map((g) => trays[g]));
    const play = make("div", "play", make("div", "top", lineText, lineButton), table, box);
    const end = make("section", "end");
    const main = make("main", "cards", play, end);
    main.style.setProperty("--n", cards.length);
    document.body.append(main);

    const hasKeys = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    let up = null; // the sides of the card on top
    let pending = null; // what happens once the last card has landed
    let timer = 0;
    function afterLanding(then) {
      pending = then;
      timer = window.setTimeout(settle, LANDED_MS);
    }
    /** Whatever waits for a card to land happens now: he or they are already going on. */
    function settle() {
      if (!pending) return;
      window.clearTimeout(timer);
      const then = pending;
      pending = null;
      then();
    }

    /** The room every side of this way's cards needs, so nothing changes size from one card to the next. */
    function measure() {
      sizer.replaceChildren(...ids.flatMap((n) => {
        const c = cards[n];
        const f = frontSide(c);
        f.clue.textContent = `${WORDS.starts("Mmmm")} ${WORDS.turn}`;
        const b = backSide(c);
        fillWrote(b.wrote, answerOf(c).length > 24 ? "Mm" : plain(answerOf(c)), { verdict: "nearly" });
        const longest = ["example", "hook"].filter((k) => c[k]).sort((x, y) => c[y].length - c[x].length)[0];
        fillMore(b.more, c, longest);
        for (const el of [f.el, b.el]) el.classList.add("tight");
        return [f.el, b.el];
      }));
    }
    /** How small a side may set its own words, in steps down from the deck's size. The deck is fitted at the last one (.sizer in cards.css). */
    const STEPS = [1, 0.92, 0.84, 0.76, 0.68, 0.62, 0.56];
    /**
     * The card in view: each side takes the biggest step at which what it holds now fits. When none does (a long answer of
     * theirs over a long example), the question over it takes one line, and after that what the card says scrolls.
     */
    function squeezed() {
      for (const el of up ? [up.frontEl, up.back.el] : []) {
        const says = el.querySelector(".asks, .says");
        const fits = () => {
          const last = [...el.children].findLast((x) => x.offsetHeight);
          const room = el.clientHeight - parseFloat(getComputedStyle(el).paddingBottom);
          return (!last || last.offsetTop + last.offsetHeight <= room + 1) && says.scrollWidth <= says.clientWidth + 1;
        };
        el.classList.remove("tight", "scrolls");
        says.classList.remove("goes-on");
        says.onscroll = null;
        const step = STEPS.some((z) => { el.style.setProperty("--z", z); return fits(); });
        if (step) continue;
        el.classList.add("tight");
        if (fits()) continue;
        el.classList.add("scrolls");
        fade(says);
        says.onscroll = () => fade(says);
      }
    }

    const canTurnDeck = () => both && !over && !first.size && deck.length === ids.length;
    const top = () => (over ? undefined : deck[0]);

    /** Puts every card where it is: on top, waiting under it, or in its box. */
    function lay() {
      const cell = sizer.getBoundingClientRect();
      const inBox = new Map(GRADES.flatMap((g) => boxes[g].map((n) => [n, g])));
      for (const el of els) {
        const at = deck.indexOf(el.n);
        const g = inBox.get(el.n);
        el.hidden = at < 0 && !g;
        el.classList.toggle("up", at === 0);
        el.classList.toggle("waiting", at > 0);
        el.classList.toggle("gone", !!g);
        el.style.setProperty("--k", Math.max(0, at));
        el.style.zIndex = g ? cards.length + 1 : cards.length - at;
        if (g) {
          const p = trays[g].panel.getBoundingClientRect();
          const x = p.left + p.width / 2 - (cell.left + cell.width / 2);
          const y = p.top + p.height / 2 - (cell.top + cell.height / 2);
          el.style.translate = `${x}px ${y}px`;
          el.style.scale = cell.width ? `${(p.width * 0.86) / cell.width} ${(p.height * 0.8) / cell.height}` : "1";
          el.style.rotate = "0deg";
        } else {
          for (const k of ["translate", "scale", "rotate"]) el.style[k] = "";
          // Back in the deck it lies front up again; in a box it stays as it went in.
          el.classList.remove("flipped");
        }
      }
      for (const g of GRADES) {
        const t = trays[g];
        const n = boxes[g].length;
        while (t.pile.children.length > n) t.pile.lastChild.remove();
        while (t.pile.children.length < n) t.pile.append(make("i"));
        [...t.pile.children].forEach((edge, i) => edge.style.setProperty("--k", n - 1 - i));
        t.setAttribute("aria-label", WORDS.inBox(WORDS[g], n));
      }
    }

    /** A new card is on top: its two sides are written, front up. */
    function deal(byHand) {
      turned = false;
      missedOnce = false;
      typed = "";
      judged = null;
      shown = null;
      const n = top();
      up = null;
      if (n !== undefined) {
        const f = frontSide(cards[n]);
        const b = backSide(cards[n]);
        up = { ...f, back: b, card: cards[n], el: els[n], frontEl: f.el };
        els[n].inner.replaceChildren(f.el, b.el);
        b.el.inert = true;
        if (!record[way].some(Boolean) && !first.size) f.clue.textContent = WORDS.firstAsk;
        fillMore(b.more, cards[n], null);
      }
      lay();
      squeezed(); // once it lies on top: under another card its sides aren't drawn
      refresh();
      if (byHand && up) (typing ? up.input : up.turn).focus({ preventScroll: true });
    }

    function refresh() {
      const on = !!up && turned;
      up?.el.classList.toggle("flipped", turned);
      if (up) {
        up.frontEl.inert = turned;
        up.back.el.inert = !turned;
      }
      box.classList.toggle("open", on);
      const hint = on ? suggested() : null;
      for (const g of GRADES) {
        trays[g].setAttribute("aria-disabled", String(!on));
        trays[g].tabIndex = on ? 0 : -1;
        trays[g].classList.toggle("likely", g === hint);
      }
      lineText.textContent = on && !first.size && !record[way].some(Boolean) ? (hasKeys ? WORDS.firstBackKeys : WORDS.firstBack) : round > 1 ? WORDS.backAgain(deck.length) : WORDS.left(deck.length);
      lineButton.hidden = !up || !(canTurnDeck() ? !turned : first.size > 0);
      lineButton.textContent = canTurnDeck() ? WORDS.otherWay : WORDS.stop;
      parts();
    }

    /** The box their typing points to. They decide; it only stands a little higher. */
    function suggested() {
      const v = judged?.verdict;
      if (!v || v === "unsure") return null;
      if (v === "right") return missedOnce ? "hard" : "knew";
      return v === "nearly" || v === "part" ? "hard" : "forgot";
    }

    /* ---------- what happens ---------- */

    function judgeIt() {
      const c = up.card;
      const others = everyCard().filter((n) => n !== c.n).map((n) => ({ n, answers: answers(cards[n]) }));
      judged = judge(typed, answers(c), answerOf(c), others, c.gap ? `${c.gap.before} ${c.gap.after}` : askOf(c));
    }

    /** The button, Enter or a tap on the card: what they typed is checked first, and a first miss gets a clue and another try. */
    function answer(byHand) {
      settle();
      if (!up || turned) return;
      typed = up.input.value.trim();
      typing = !!typed;
      const c = up.card;
      if (typed) {
        judgeIt();
        if (judged && (judged.verdict === "different" || judged.verdict === "other")) {
          if (!misses.has(c.n)) misses.set(c.n, typed);
          if (!missedOnce) {
            missedOnce = true;
            const k = judged.clue;
            const named = (x) => (/^\p{L}{2,}$/u.test(x.replace(/ /g, "")) ? `**${x}**` : `$${x}$`);
            const line = judged.verdict === "other" ? WORDS.other(otherName(judged.other))
              : !k ? WORDS.notThat : k.starts ? WORDS.starts(k.starts) : k.more !== undefined ? (k.more ? WORDS.more : WORDS.less)
                : k.has ? WORDS.alsoHas(named(k.has)) : k.hasNo ? WORDS.hasNo(named(k.hasNo)) : WORDS.builtOther;
            tex(up.clue, line);
            up.clue.classList.add("miss");
            up.clue.append(" ", button("plain", WORDS.turn, (e) => turnOver(e.isTrusted)));
            up.input.classList.add("miss");
            squeezed();
            up.input.addEventListener("input", () => up?.input.classList.remove("miss"), { once: true });
            if (byHand) up.input.select();
            tell();
            parts();
            return;
          }
        }
      } else if (missedOnce) typed = misses.get(c.n) ?? "";
      turnOver(byHand);
    }

    function turnOver(byHand) {
      settle();
      if (!up || turned) return;
      const now = up.input.value.trim();
      if (now && now !== typed) {
        typed = now;
        judgeIt();
      }
      turned = true;
      fillWrote(up.back.wrote, typed, judged);
      squeezed();
      if (judged && judged.verdict !== "right" && judged.verdict !== "unsure" && !misses.has(up.card.n)) misses.set(up.card.n, typed);
      refresh();
      // Enter puts it into the box their typing points to. Without one no box is ready: they have to say how it went.
      if (byHand) (trays[suggested()] ?? up.back.el).focus({ preventScroll: true });
      tell();
    }

    function showMore(which) {
      settle();
      if (!up || !up.card[which]) return;
      if (!turned) turnOver(false);
      shown = which;
      fillMore(up.back.more, up.card, which);
      up.back.more.firstChild.classList.add("come");
      squeezed();
      parts();
    }

    function grade(g, byHand) {
      settle();
      if (!up) return;
      const n = deck.shift();
      const value = GRADES.indexOf(g) + 1;
      if (!first.has(n)) first.set(n, value);
      const tries = record[way][n] + value;
      record[way][n] = tries.length > TRIES_KEPT ? tries[0] + tries.slice(1 - TRIES_KEPT) : tries;
      boxes[g].push(n);
      const forgotten = [...record[way][n]].filter((x) => x === "1").length;
      const wrote = misses.get(n);
      // They say themselves how it went. What they typed first is what they answered; a clue after that was help.
      host.tried(`${way ? "back" : "card"}${n + 1}`, { picked: wrote ?? (typed || null), right: g !== "forgot", helped: missedOnce });
      const stuck = g === "forgot" && forgotten > 1;
      if (stuck) stuckOn = `card ${n + 1}, "${nameOf(cards[n], 60)}"${wrote ? ` (they wrote "${wrote.slice(0, 40)}")` : ""}`;
      if (deck.length) deal(byHand);
      else {
        // The last one is on its way: once it has landed, the forgotten ones come back up, or it's the end.
        up = null;
        turned = false;
        lay();
        refresh();
        lineText.textContent = "";
        afterLanding(() => {
          if (!boxes.forgot.length) return finish(byHand);
          deck = boxes.forgot;
          boxes.forgot = [];
          round++;
          deal(byHand);
          tell();
        });
      }
      tell();
      if (stuck) host.mark("stuck");
    }

    function start(list, byHand) {
      over = false;
      ids = list;
      // The first time in the order he wrote them; after that in another one, so that the order isn't what they learn.
      deck = runs++ ? P.shuffled(list, (n) => `${runs} ${cards[n].front}`) : [...list];
      boxes = { forgot: [], hard: [], knew: [] };
      first = new Map();
      misses = new Map();
      round = 1;
      main.classList.remove("over");
      end.replaceChildren();
      measure();
      host.fit([]);
      deal(byHand);
      tell();
    }
    const everyCard = () => (way ? twoSided : cards).map((c) => c.n);
    function otherWay(byHand) {
      settle();
      if (!both) return;
      way = 1 - way;
      start(everyCard(), byHand);
    }
    function stop() {
      settle();
      if (!over) finish(true);
    }

    /* ---------- the end: which ones to see again ---------- */

    /** Cards of this run they didn't know straight away, forgotten ones first; the ones they never got to come last. */
    const toSeeAgain = () => ids.filter((n) => first.get(n) !== 3).sort((a, b) => (first.get(a) ?? 9) - (first.get(b) ?? 9) || a - b);

    function finish(byHand) {
      over = true;
      up = null;
      const again = toSeeAgain();
      const unseen = again.filter((n) => !first.has(n)).length;
      const missed = again.length - unseen;
      const known = ids.length - again.length;
      const row = (n) => {
        const c = cards[n];
        const g = first.has(n) ? GRADES[first.get(n) - 1] : "unseen";
        const el = make("li", null, make("span", "grade", WORDS[g]));
        el.dataset.grade = g;
        // A card they haven't turned keeps its answer to itself.
        if (c.gap) el.append(sentence(c, g === "unseen" ? make("span", "blank") : filled(c), "whole"));
        else {
          const [q, a] = [make("span", "q"), make("span", "a")];
          tex(q, askOf(c));
          if (g !== "unseen") tex(a, answerOf(c));
          el.append(!way && c.picture ? make("span", "pictured", picture(c), q) : q, a); // two cards may ask the same of two pictures
        }
        if (misses.has(n)) el.append(make("span", "typed-then", `${WORDS.wrote} `, make("span", "chip", misses.get(n))));
        return el;
      };
      const title = make("h2", null, missed ? WORDS.seeAgain(missed) : !unseen ? WORDS.allKnown(ids.length) : known ? WORDS.soFar(known) : WORDS.notStarted);
      const under = !again.length ? "" : unseen ? (known || missed ? WORDS.stopped(unseen) : "") : known ? WORDS.otherKnown(known) : WORDS.none;
      const list = make("ul", null, ...again.map(row), ...ids.filter((n) => first.get(n) === 3).map(row));
      [...list.children].forEach((li, i) => li.style.setProperty("--i", Math.min(i, 8)));
      const practise = again.length > 0 && button("btn", (unseen ? WORDS.goOn : WORDS.practise)(again.length), (e) => start(again.slice().sort((a, b) => a - b), e.isTrusted));
      const other = both && button(practise ? "btn quiet" : "btn", WORDS.otherWay, (e) => otherWay(e.isTrusted));
      const all = again.length < ids.length || !practise ? button("btn quiet", WORDS.again, (e) => start(everyCard(), e.isTrusted)) : null;
      const below = () => { fade(list); parts(); };
      list.addEventListener("scroll", below);
      end.replaceChildren(make("header", null, title, under && make("p", null, under)), list, make("footer", null, practise, other, all));
      main.classList.add("over");
      // The list is to see at a glance which ones: a long text shows its first lines, and the rest when they ask.
      for (const li of list.children) {
        // Open and closed are compared: a fraction is taller than its line, and nothing of it is missing.
        const texts = [...li.querySelectorAll(".q, .a, .whole")];
        const closed = texts.map((x) => x.offsetHeight);
        li.classList.add("open");
        const cut = texts.some((x, i) => x.offsetHeight > closed[i] + 2);
        li.classList.remove("open");
        if (!cut) continue;
        const open = button("plain", WORDS.whole, (e) => {
          li.classList.add("open");
          open.remove();
          if (e.isTrusted) list.focus({ preventScroll: true });
          below();
        });
        li.append(open);
      }
      list.tabIndex = -1;
      below();
      if (byHand) end.querySelector("footer button").focus({ preventScroll: true });
      tell();
      parts();
      host.mark("done");
    }

    /* ---------- what he knows and can point at ---------- */

    /** The cards to see again by number and name, and what they wrote instead, in at most 200 characters, whole names only. */
    function seeAgainText() {
      const list = toSeeAgain().filter((n) => first.has(n));
      let text = "";
      for (const [i, n] of list.entries()) {
        const g = GRADES[first.get(n) - 1];
        const wrote = misses.get(n);
        const next = `${text && ", "}${g} card ${n + 1} "${nameOf(cards[n], 32)}"${wrote ? ` (wrote "${[...wrote].slice(0, 28).join("")}")` : ""}`;
        if (text.length + next.length > 180) return `${text} and ${list.length - i} more`;
        text += next;
      }
      return text || "none";
    }
    const gradesText = (w) => record[w].map((r) => r || "-").join(" ");
    function tell() {
      const count = (g) => [...first.values()].filter((x) => x === g).length;
      host.state({
        card: top() === undefined ? 0 : top() + 1, cards: ids.length, side: turned ? "back" : "front",
        typed, judged: judged?.verdict ?? "",
        known: boxes.hard.length + boxes.knew.length, again: round > 1 ? deck.length + boxes.forgot.length : boxes.forgot.length,
        missed: count(1), hard: count(2), see_again: seeAgainText(), grades: gradesText(way), done: over,
        way: way ? "back to front" : "front to back", seen: first.size, stuck_on: stuckOn,
        ...(both && { grades_front: gradesText(0), grades_back: gradesText(1) }),
      });
    }

    function parts() {
      const at = (el) => {
        const r = el?.getBoundingClientRect();
        return r?.width ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
      };
      const out = {};
      if (over) {
        const order = [...toSeeAgain(), ...ids.filter((n) => first.get(n) === 3)];
        const list = end.querySelector("ul").getBoundingClientRect();
        // Only the rows in view: the list scrolls when it's long.
        [...end.querySelectorAll("li")].forEach((li, i) => {
          const r = at(li);
          if (r && r.y + r.h / 2 > list.top && r.y + r.h / 2 < list.bottom) out[`card${order[i] + 1}`] = r;
        });
      } else {
        out.card = at(sizer);
        if (up && turned) Object.assign(out, { answer: at(up.back.answer), typed: typed ? at(up.back.wrote) : null, more: shown ? at(up.back.more) : null });
        for (const g of GRADES) out[g] = at(trays[g].panel);
      }
      host.parts(out);
    }

    host.onSet((v) => {
      const n = Number(v.card) - 1;
      if (!Number.isInteger(n) || !cards[n]) return;
      settle();
      if (way && cards[n].gap) way = 0; // a sentence with a gap has only the one way
      if (over || !ids.includes(n)) start(everyCard(), false);
      // It comes to the top from wherever it is, a box as well.
      for (const g of GRADES) boxes[g] = boxes[g].filter((x) => x !== n);
      deck = [n, ...deck.filter((x) => x !== n)];
      deal(false);
      tell();
    });
    host.action("turn", () => turnOver(false));
    for (const g of GRADES) host.action(g, () => grade(g, false));
    if (cards.some((c) => c.example)) host.action("example", () => showMore("example"));
    if (cards.some((c) => c.hook)) host.action("hook", () => showMore("hook"));
    if (both) host.action("other_way", () => otherWay(false));
    host.action("stop", () => { settle(); if (!over) finish(false); });
    host.action("start_again", () => { settle(); start(everyCard(), false); });

    /* ---------- by hand: a tap turns it, a drag or a swipe takes it to a box, and so do the arrow keys ---------- */

    let held = null;
    // How far from where they took hold it's clear which box they mean.
    function aimAt(dx, dy) {
      const AIM = 2.6 * host.rem();
      if (Math.hypot(dx, dy) < AIM || dy < -Math.abs(dx)) return null;
      if (Math.abs(dx) < Math.max(AIM, dy * 0.45)) return dy > AIM ? "hard" : null;
      return dx < 0 ? "forgot" : "knew";
    }
    function letGo(dropped) {
      if (!held) return;
      const { el, aim } = held;
      held = null;
      el.classList.remove("held");
      for (const g of GRADES) trays[g].classList.remove("aimed");
      el.style.transformOrigin = "";
      if (dropped && aim) grade(aim, true);
      else for (const k of ["translate", "scale", "rotate"]) el.style[k] = "";
    }
    table.addEventListener("pointerdown", (e) => {
      const el = e.target.closest?.(".card.up");
      if (!el || !turned || !e.isPrimary || e.button || e.target.closest("button")) return;
      held = { el, id: e.pointerId, x: e.clientX, y: e.clientY, aim: null };
      const r = el.getBoundingClientRect();
      el.style.transformOrigin = `${e.clientX - r.left}px ${e.clientY - r.top}px`;
      el.setPointerCapture(e.pointerId);
    });
    table.addEventListener("pointermove", (e) => {
      if (!held || e.pointerId !== held.id) return;
      const [dx, dy] = [e.clientX - held.x, e.clientY - held.y];
      if (!held.el.classList.contains("held") && Math.hypot(dx, dy) < 5) return;
      held.el.classList.add("held");
      held.aim = aimAt(dx, dy);
      held.el.style.translate = `${dx}px ${dy}px`;
      held.el.style.rotate = `${P.clamp(dx / 40, -7, 7)}deg`;
      // Over a box it gets small enough to go in, around the point where they hold it.
      held.el.style.scale = held.aim ? "0.45" : "1";
      for (const g of GRADES) trays[g].classList.toggle("aimed", g === held.aim);
    });
    table.addEventListener("pointerup", (e) => { if (e.pointerId === held?.id) letGo(true); });
    table.addEventListener("pointercancel", (e) => { if (e.pointerId === held?.id) letGo(false); });
    table.addEventListener("click", (e) => {
      if (turned || !e.target.closest?.(".card.up") || e.target.closest("input, button")) return;
      answer(e.isTrusted);
    });

    const KEYS = { ArrowLeft: "forgot", 1: "forgot", ArrowDown: "hard", 2: "hard", ArrowRight: "knew", 3: "knew" };
    const ours = new Set(); // keys pressed here, whose release isn't the page's either
    document.addEventListener("keydown", (e) => {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey || over || e.target.closest?.("input")) return;
      const g = turned ? KEYS[e.key] : null;
      const turn = !turned && up && (e.key === " " || e.key === "Enter") && !e.target.closest?.("button");
      if (!g && !turn) return;
      e.preventDefault();
      ours.add(e.code);
      if (e.repeat) return;
      if (g) grade(g, e.isTrusted);
      else answer(e.isTrusted);
    });
    document.addEventListener("keyup", (e) => { if (ours.delete(e.code)) e.stopPropagation(); });

    table.addEventListener("transitionend", (e) => { if (e.propertyName === "transform" || e.propertyName === "translate") parts(); });
    host.onSize(() => {
      squeezed();
      if (over) fade(end.querySelector("ul"));
      lay();
      parts();
    });

    host.fit([main, sizer]);
    start(everyCard(), false);
    host.ready();
  }

  (window.widgetKinds ??= {}).flashcards = Object.assign(build, { judge, answersOf, gapIn, sameFormula, plain, slips, sizeOf });
})();
