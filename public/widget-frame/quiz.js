// A quiz: one question at a time, of nine types (pick one, pick all that fit, put in order, match, type, set a value on a
// scale, fill the gaps, point at the place, find the mistake), and at the end a review with their first answers. Whatever
// they do is judged here, in code. The question and what they answer with are above; below is the floor, where it says what
// to do, why a try didn't work and why the answer is right, and where the way on is. It always has room for the longest of
// those lines, so nothing moves when one comes. How they check their answer says how sure they are of it ("Check, I'm sure"
// or "Check, not sure"), so telling it costs no touch of its own.
// The data has passed lib/widgets/kinds/quiz.ts; a quiz from before the types has none and is all "one".
(() => {
  "use strict";
  const P = window.widgetPure;

  // COPY: everything the quiz itself says. The questions, reasons and hints are the writer's.
  const WORDS = {
    sure: "Check, I'm sure",
    unsure: "Check, not sure",
    check: "Check",
    hint: "Hint",
    show: "Show the answer",
    next: "Next question",
    review: "See how it went",
    again: "Start again",
    missed: (n) => (n === 1 ? "Do the missed one again" : `Do the ${n} missed ones again`),
    progress: (n, all) => `Question ${n} of ${all}`,
    task: {
      one: "Pick the answer you think is right.",
      many: "Pick every answer that fits. There can be more than one.",
      order: "Drag the cards into order, with the first one on top.",
      match: "Join each card on the left to the one it belongs with.",
      type: "Type your answer.",
      number: "Drag the marker to where you think it is.",
      gaps: "Put a word into each gap.",
      gap: "Pick the word that goes into the gap.",
      place: "Tap the place in the drawing.",
      line: "Tap the place on the line.",
      mistake: "One of these lines is wrong. Tap it.",
    },
    many: {
      missing: (n) => (n === 1 ? "Those fit, and there is one more." : `Those fit, and there are ${n} more.`),
      some: (n) => (n === 1 ? "The green one is right." : `The ${n} green ones are right.`),
      hint: (n) => (n === 1 ? "Only one of them fits." : `${n} of them fit.`),
    },
    one: { hint: "It isn't the one that's crossed out." },
    order: {
      later: (a) => `“${a}” comes later than that.`,
      earlier: (a) => `“${a}” comes earlier than that.`,
      onlyLater: (a) => `Only “${a}” has to move. It comes later.`,
      onlyEarlier: (a) => `Only “${a}” has to move. It comes earlier.`,
      hint: (a) => `“${a}” comes first.`,
    },
    match: {
      wrong: (a, b) => `“${a}” and “${b}” don't belong together.`,
      hint: (a, b) => `“${a}” goes with “${b}”.`,
    },
    type: {
      placeholder: "Your answer",
      wrong: "That isn't it.",
      spelled: (a) => `That's it. It's spelled “${a}”.`,
      spelling: "Nearly. Look at the spelling once more.",
      unit: "The number is right. Which unit is it in?",
      unitwrong: "The number is right, but the unit isn't.",
      after: "The number is right. Look again at what comes after it.",
      sign: "The number is right, but the sign isn't.",
      scale: "The digits are right, but the number is too big or too small.",
      round: "Very close, but not quite that number.",
      reduce: "That's the same amount. Now write it as simply as you can.",
      form: "That's the same amount. Now write it the way the question asks for it.",
      character: "Nearly. One character isn't right.",
      part: "That's part of it. Something is still missing.",
      more: "It's in there. Give only the answer itself.",
      hint: (first, n) => `It starts with “${first}” and has ${n} ${n === 1 ? "character" : "characters"}.`,
      hintNumber: (n) => `It's a number that starts with ${n}.`,
      hintDigit: "It's a number with only one digit.",
      hintFraction: "It's a fraction or a ratio.",
    },
    number: {
      low: "Too low.",
      high: "Too high.",
      left: "Further to the right.",
      right: "Further to the left.",
      you: "You",
      hint: "It isn't in the shaded part.",
    },
    gaps: {
      swap: "The right words are in there. Try them in another order.",
      wrong: (a) => `“${a}” doesn't go there.`,
      other: (a) => `“${a}” goes into another gap.`,
      hint: (a) => `The first open gap is “${a}”.`,
      out: "One word less: it doesn't go anywhere.",
    },
    place: {
      near: (way) => `Very close. A little further ${way}.`,
      off: (way) => `Not there. Look further ${way}.`,
      up: "up", down: "down", left: "to the left", right: "to the right", and: " and ",
      too: (way) => `too far ${way}`,
      hint: "It isn't in the shaded part.",
    },
    mistake: {
      fine: "That line is right.",
      hint: "The crossed-out line is right, so it isn't that one.",
    },
    end: {
      all: (n) => (n === 1 ? "You got it at the first try" : `You got all ${n} at the first try`),
      some: (right, all) => (right ? `You got ${right} of ${all} at the first try` : "None of them worked at the first try"),
      redone: (right, all) => (right === all ? (all === 1 ? "This time you got it" : `This time you got all ${all}`) : `This time you got ${right} of ${all}`),
      sureMissed: (list) => `You were sure about ${list}, and it turned out differently. Start there.`,
      unsureRight: (list) => `You weren't sure about ${list}, but you had it right.`,
      question: (n) => `question ${n}`,
      questions: (list) => `questions ${list}`,
      plain: "Read through the ones that didn't work, then do them again.",
      redo: "You can go through the missed ones once more.",
      good: "Nothing left to do again.",
      said: "You said",
      pointed: "You pointed",
      pointedAt: "You pointed at",
      wasSure: "and were sure",
      wasNot: "and weren't sure",
      unsure: "and you weren't sure of it",
      shown: "You asked to see the answer",
      fixed: "Right this time",
      is: "It's",
    },
  };

  /* ================================================================================================================
     Judging: no page here, only answers in and a verdict out. tests/widgets/quiz.test.ts takes it from `build.logic`.
     ================================================================================================================ */

  /** The words of a text without its bold and its maths marks, for his states and for comparing. */
  const plain = (text) => P.splitText(String(text ?? "")).map((p) => p.text).join("").replace(/\s+/g, " ").trim();
  const between = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  /** A card's words inside a sentence of ours: only as much as it takes to know which one is meant. */
  const quoted = (text) => clip(plain(text), 48);
  const clip = (s, n) => (s.length > n ? `${s.slice(0, Math.max(1, n - 1)).trimEnd()}…` : s);

  const SUPER = "⁰¹²³⁴⁵⁶⁷⁸⁹";
  /** One way to write what can be written in several: x² as x^2, a real minus as -, full-width signs as plain ones. */
  const written = (s) => String(s).replace(/(\d)\s*(?=[¼-¾⅐-⅞])/g, "$1 ")
    .replace(/[⁺⁻⁰¹²³⁴-⁹]+/g, (m) => `^${[...m].map((c) => (c === "⁻" ? "-" : c === "⁺" ? "" : SUPER.indexOf(c))).join("")}`)
    .replace(/[−–—]/g, "-").replace(/[×·⋅∙]/g, "*").replace(/÷/g, "/").replace(/[’‘`´ʼ]/g, "'")
    .normalize("NFKC").replace(/⁄/g, "/").replace(/\*\*/g, "^").trim();

  const ARTICLE = /^(?:the|an?|der|die|das|den|dem|ein|eine|einen|le|la|les|une?|el|los|las|una|il|lo|gli)\s+(?=\p{L}{3})|^l'(?=\p{L}{3})/u;
  /** The forms a text is compared in: without case, accents, spaces and full stops, and ä as both a and ae. */
  function folds(s) {
    const base = written(s).toLowerCase().replace(/ß/g, "ss").replace(/\s+/g, " ").replace(/[.!?。！？,;:，；]+$/u, "").replace(/^["'“”„«»]+|["'“”„«»]+$/gu, "").replace(ARTICLE, "").replace(/\s+(?:and|und|et|y|&)\s+/g, "&");
    // Between two numbers a space stays: 1 1/2 isn't 11/2. A hyphen goes where one side is a word: X-ray, but not x-y.
    const tight = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC")
      .replace(/(?<=\p{L}{2})[-'](?=\p{L}{2})|(?<=\p{L}{3})-(?=\p{L})|(?<=\p{L})-(?=\p{L}{3})/gu, "").replace(/["“”„«»]/g, "").replace(/(?<!\d)\s+|\s+(?!\d)/g, "").replace(/(\D)[.,;:](?=\D)/g, "$1");
    const spelt = base.replace(/[äæ]/g, "ae").replace(/[öøœ]/g, "oe").replace(/ü/g, "ue");
    return [...new Set([tight(base), tight(spelt)])];
  }

  /* ---- numbers with units: 200 ml, 0.2 litres and 2e-4 m³ are the same ---- */

  const POWERS = { T: 1e12, G: 1e9, M: 1e6, k: 1e3, h: 1e2, d: 0.1, c: 0.01, m: 1e-3, "µ": 1e-6, "μ": 1e-6, u: 1e-6, n: 1e-9, p: 1e-12 };
  const SPOKEN = { tera: 1e12, giga: 1e9, mega: 1e6, kilo: 1e3, hecto: 1e2, hekto: 1e2, deci: 0.1, dezi: 0.1, centi: 0.01, zenti: 0.01, milli: 1e-3, mili: 1e-3, micro: 1e-6, mikro: 1e-6, nano: 1e-9, "千": 1e3, "分": 0.1, "厘": 0.01, "毫": 1e-3, "微": 1e-6, "纳": 1e-9 };
  /** What each is worth in metres, kilograms, seconds and so on; `words` are its names in the languages we teach most in. */
  const UNITS = [
    ["m", 1, { m: 1 }, "met(er|re|ro)s?|米|公尺"], ["g", 1e-3, { kg: 1 }, "gram(m|me|o)?s?|克"], ["l", 1e-3, { m: 3 }, "lit(er|re|ro)s?|升"],
    ["s", 1, { s: 1 }, "secs?|second(e|o)?s?|segundos?|sekunden?|秒"], ["J", 1, { kg: 1, m: 2, s: -2 }, "joules?|焦耳?"], ["N", 1, { kg: 1, m: 1, s: -2 }, "newtons?|牛顿?"],
    ["W", 1, { kg: 1, m: 2, s: -3 }, "watts?|瓦特?"], ["Pa", 1, { kg: 1, m: -1, s: -2 }, "pascals?|帕斯卡?"], ["V", 1, { kg: 1, m: 2, s: -3, A: -1 }, "volts?|伏特?"],
    ["A", 1, { A: 1 }, "amp(ere|ère)?s?|安培?"], ["Hz", 1, { s: -1 }, "hertz|赫兹?"], ["Ω", 1, { kg: 1, m: 2, s: -3, A: -2 }, "ohms?|欧姆?"], ["C", 1, { A: 1, s: 1 }, "coulombs?"],
    ["bar", 1e5, { kg: 1, m: -1, s: -2 }, "bars?"], ["mol", 1, { mol: 1 }, "moles?|摩尔?"], ["cal", 4.184, { kg: 1, m: 2, s: -2 }, "calor(ie|ies|ia|ias)|kalorien?|卡路里?"], ["eV", 1.602176634e-19, { kg: 1, m: 2, s: -2 }, ""],
    ["B", 8, { bit: 1 }, "bytes?|字节"], ["bit", 1, { bit: 1 }, "bits?"], ["K", 1, { K: 1 }, "kelvins?"], ["Wh", 3600, { kg: 1, m: 2, s: -2 }, ""],
  ];
  /** The ones no prefix goes before. */
  const PLAIN_UNITS = [
    ["min", 60, { s: 1 }, "mins?|minut(e|es|en|o|os)|分钟?"], ["h", 3600, { s: 1 }, "hrs?|hours?|heures?|horas?|stunden?|std|小时|时"], ["d", 86400, { s: 1 }, "days?|tagen?|tage|jours?|d[ií]as?|天|日"],
    ["week", 604800, { s: 1 }, "weeks?|wochen?|semaines?|semanas?|周|星期"], ["year", 31557600, { s: 1 }, "yrs?|years?|jahren?|jahre|ans?|années?|años?|年"],
    ["t", 1e3, { kg: 1 }, "tonnes?|tonnen?|tons?|吨"], ["ha", 1e4, { m: 2 }, "hect[aá]reas?|hectares?|hektar|公顷"],
    ["in", 0.0254, { m: 1 }, "inch(es)?"], ["ft", 0.3048, { m: 1 }, "foot|feet"], ["mi", 1609.344, { m: 1 }, "miles?|meilen?"], ["lb", 0.45359237, { kg: 1 }, "lbs|pounds?"], ["oz", 0.028349523125, { kg: 1 }, "ounces?"],
    ["mph", 0.44704, { m: 1, s: -1 }, ""], ["°", 1, { deg: 1 }, "deg|degrees?|grad|degr[eé]s?|grados?|度"], ["°C", 1, { C: 1 }, "(deg|degrees?|grad|degr[eé]s?|grados?)? ?(c|celsius|centigrade)|摄氏度|°c"], ["°F", 1, { F: 1 }, "(deg|degrees?|grad)? ?(f|fahrenheit)|华氏度|°f"],
    ["%", 0.01, {}, "percent|per cent|pct|prozent|pour ?cent|por ?ciento|pro ?cent"], ["€", 1, { eur: 1 }, "euros?|eur|欧元"], ["$", 1, { usd: 1 }, "dollars?|usd|美元"], ["£", 1, { gbp: 1 }, "gbp|quid|pounds? sterling|英镑"], ["¥", 1, { cny: 1 }, "yuan|rmb|cny|yen|jpy|元|人民币|日元"],
    ["斤", 0.5, { kg: 1 }, ""], ["公里", 1e3, { m: 1 }, "公里"], ["公斤", 1, { kg: 1 }, "公斤"],
  ];
  const named = new Map();
  for (const [symbol, factor, dims, names] of [...UNITS, ...PLAIN_UNITS]) named.set(symbol, { factor, dims, names: names ? new RegExp(`^(?:${names})$`, "i") : null });

  function oneUnit(name) {
    if (named.has(name)) return named.get(name);
    if (name === "L") return named.get("l");
    const cased = UNITS.find(([s]) => name.length > s.length && (name.endsWith(s) || (s === "l" && name.endsWith("L"))) && Object.hasOwn(POWERS, name.slice(0, -s.length)));
    if (cased) return { factor: cased[1] * POWERS[name.slice(0, -cased[0].length)], dims: cased[2] };
    for (const u of named.values()) if (u.names?.test(name)) return u;
    for (const [prefix, power] of Object.entries(SPOKEN)) {
      if (!name.toLowerCase().startsWith(prefix)) continue;
      const rest = name.slice(prefix.length);
      const u = UNITS.find(([s]) => named.get(s).names?.test(rest));
      if (u) return { factor: u[1] * power, dims: u[2] };
    }
    // Written in the wrong case, as people do: KG, ML, hz.
    const low = name.toLowerCase();
    if (low !== name) return oneUnit(low);
    const loose = [...named.keys()].find((s) => s.toLowerCase() === low);
    if (loose) return named.get(loose);
    return name.length > 2 && name.endsWith("s") ? oneUnit(name.slice(0, -1)) : null; // 12 kms
  }

  /** "km/h", "m s^-2", "square metres" → {factor, dims: "m:1 s:-1"}, or null for something that is no unit we know. */
  function unitOf(text) {
    let t = written(text).replace(/\.$/, "").replace(/\s*\b(?:per|pro|par|por)\b\s*/gi, "/").replace(/\b(?:kmh|kmph|kph)\b/gi, "km/h").replace(/\bmps\b/gi, "m/s")
      .replace(/\b(?:square|sq)\.?\s*([a-z]+)/gi, "$1^2").replace(/\b(?:cubic|cu)\.?\s*([a-z]+)/gi, "$1^3")
      .replace(/\bquadrat(\w+)/gi, "$1^2").replace(/\bkubik(\w+)/gi, "$1^3").replace(/平方(\p{L}+)/gu, "$1^2").replace(/立方(\p{L}+)/gu, "$1^3").trim();
    if (!t) return { factor: 1, dims: "" };
    const whole = oneUnit(t);
    if (whole) return { factor: whole.factor, dims: dimText(whole.dims) };
    t = t.replace(/\s*([/*])\s*/g, "$1").replace(/\s+/g, "*").replace(/[()]/g, "");
    let factor = 1;
    const dims = {};
    let over = false;
    for (const piece of t.split(/([/*])/)) {
      if (piece === "/") over = true;
      if (piece === "/" || piece === "*" || !piece) continue;
      const m = /^(.*?[^\d^-])\^?(-?\d)?$/u.exec(piece);
      const u = m && oneUnit(m[1]);
      if (!u) return null;
      const n = Number(m[2] ?? 1) * (over ? -1 : 1);
      factor *= u.factor ** n;
      for (const [d, p] of Object.entries(u.dims)) dims[d] = (dims[d] ?? 0) + p * n;
    }
    return { factor, dims: dimText(dims) };
  }
  const dimText = (dims) => Object.entries(dims).filter(([, p]) => p).sort(([a], [b]) => (a < b ? -1 : 1)).map(([d, p]) => `${d}:${p}`).join(" ");

  /**
   * What "1,000" can mean: a thousand, or one. Every reading, with how exact it was written: its decimals and its figures
   * that count (0.050 has two), and `round`, the figures without the zeros at the end of a whole number (300 has one).
   */
  function readings(s) {
    const t = s.replace(/(?<=\d)[ '_](?=\d{3}(?!\d))/g, "");
    if (/[ '_]/.test(t)) return [];
    const signs = t.replace(/[^.,]/g, "");
    const read = (x, decimals) => {
      const figures = x.replace(".", "").replace(/^0+(?=\d)/, "");
      return { value: Number(x), decimals, figures: figures.length, round: decimals ? figures.length : figures.replace(/0+$/, "").length || 1 };
    };
    if (!signs) return [read(t, 0)];
    const last = Math.max(t.lastIndexOf("."), t.lastIndexOf(","));
    const decimal = read(`${t.slice(0, last).replace(/[.,]/g, "")}.${t.slice(last + 1)}`, t.length - last - 1);
    const thousands = read(t.replace(/[.,]/g, ""), 0);
    const grouped = /^\d{1,3}([.,]\d{3})+$/.test(t) && !/^0/.test(t);
    if (signs.length === 1) return grouped ? (signs === "," ? [thousands, decimal] : [decimal, thousands]) : [decimal];
    return new Set(signs).size > 1 ? [decimal] : grouped ? [thousands] : [];
  }

  /** Small numbers written out, from zero to twelve. The ones that are also "a" (ein, un) stay words. */
  const SAID = new Map(["zero null zéro cero 零", "one eins uno 一", "two zwei deux dos 二 两", "three drei trois tres 三", "four vier quatre cuatro 四", "five fünf cinq cinco 五", "six sechs seis 六",
    "seven sieben sept siete 七", "eight acht huit ocho 八", "nine neun neuf nueve 九", "ten zehn dix diez 十", "eleven elf onze 十一", "twelve zwölf douze doce 十二"].flatMap((row, n) => row.split(" ").map((w) => [w, n])));
  const TIMES = [[1e3, "thousand|tausend|mille|mil"], [1e6, "millions?|millionen|millones|mio\\.?|百万"], [1e9, "billions?|milliarden?|milliards?|mrd\\.?|十亿"], [1e4, "万"], [1e8, "亿"]].map(([n, words]) => [n, new RegExp(`^(?:${words})(?!\\p{L})\\s*`, "iu")]);
  const EXACT = { decimals: 0, figures: Infinity, round: Infinity };
  /** Things that stand before a number and say nothing about it. */
  const BEFORE = /^(?:=|≈|~|about|around|approx\.?|ca\.?|circa|etwa|ungefähr|environ|(?:in )?the year|in|im jahre?|im|en|约|大约)(?![\p{L}])\s*/iu;

  /** "v = 3,5 × 10³ m/s" → its readings, the unit as written and as we know it. null when it isn't a number. */
  function quantity(text) {
    let t = written(text).replace(/^\s*\p{L}[\p{L}\d_]{0,5}\s*=\s*/u, "").replace(BEFORE, "").replace(/^(?:minus|negative?|moins|menos|负)\s*(?=\d)/i, "-");
    const word = /^\p{L}+/u.exec(t)?.[0];
    if (word && SAID.has(word.toLowerCase())) t = `${SAID.get(word.toLowerCase())}${t.slice(word.length)}`;
    const parts = summed(t);
    if (parts) return parts;
    const ratio = /^(\d+)\s*:\s*(\d+)$/.exec(t);
    if (ratio) return Number(ratio[2]) ? { values: [{ ...EXACT, value: ratio[1] / ratio[2] }], unit: "", known: unitOf(""), fraction: [Number(ratio[1]), Number(ratio[2])], ratio: true } : null;
    const money = /^([+-]?)\s*([$€£¥])\s*/.exec(t);
    if (money) t = `${money[1]}${t.slice(money[0].length)} ${money[2]}`;
    const of = (values, rest, more) => {
      let times = 1;
      for (const [n, words] of TIMES) if (words.test(rest)) { times = n; rest = rest.replace(words, ""); break; }
      // What only says "the 5th", and a full stop at the end, are no unit, and neither is the dot of 2·x.
      const unit = rest.replace(/^(?:st|nd|rd|th|ter?|tes?|er|ère|e|[ºª.])(?![\p{L}])/iu, "").replace(/^\s*\*\s*/, "").replace(/[.!?,;]+$/, "").trim();
      const known = unitOf(unit);
      // A word with a number in it is no unit: "14 July 1789", "3x + 2".
      return !values.length || (!known && /[\d+=<>]/.test(unit)) ? null : { values: values.map((r) => ({ ...r, value: r.value * times, ...(times > 1 && { decimals: 0 }) })), unit, known, ...more };
    };
    const minus = (sign) => (sign === "-" ? -1 : 1);
    const mixed = /^([+-]?)\s*(\d+)\s+([1-9]\d*)\s*\/\s*(\d+)(?!\d)\s*(.*)$/u.exec(t);
    if (mixed && Number(mixed[3]) < Number(mixed[4])) return of([{ ...EXACT, value: minus(mixed[1]) * (Number(mixed[2]) + mixed[3] / mixed[4]) }], mixed[5], { fraction: [Number(mixed[3]), Number(mixed[4])] });
    const power = /^([+-]?)(\d+(?:[.,]\d+)?)\s*\^\s*\(?([+-]?\d+)\)?(?!\d)\s*(.*)$/u.exec(t);
    if (power) return of([{ ...EXACT, value: minus(power[1]) * Number(power[2].replace(",", ".")) ** Number(power[3]) }], power[4], { power: power[2] !== "10" });
    const m = /^([+-]?)\s*(\d(?:[\d.,'_ ]*\d)?|[.,]\d+)(?:\s*[eE]([+-]?\d+)(?![\p{L}])|\s*[x*]\s*10\s*\^?\s*([+-]?\d+))?(?:\s*\/\s*(\d+(?:[.,]\d+)?)(?![\d]))?\s*(.*)$/u.exec(t);
    if (!m) return null;
    const [, sign, digits, e1, e2, under, rest] = m;
    const read = readings(digits);
    if (under) {
      const [over, below] = [read[0]?.value, Number(under.replace(",", "."))];
      return below ? of(read.map((r) => ({ ...EXACT, value: (minus(sign) * r.value) / below })), rest, { fraction: Number.isInteger(over) && Number.isInteger(below) ? [over, below] : null }) : null;
    }
    const exp = Number(e1 ?? e2 ?? 0);
    return of(read.map((r) => ({ ...r, value: Number(`${minus(sign) * r.value}e${exp}`), decimals: exp ? 1 : r.decimals })), rest);
  }
  /** 1 h 30 min, 5 ft 3 in, 1h30: one amount said in several units. */
  function summed(t) {
    const french = /^(\d+)\s*h\s*(\d\d)$/i.exec(t);
    const parts = [...(french ? `${french[1]} h ${french[2]} min` : t).matchAll(/(\d+(?:[.,]\d+)?)\s*(\p{L}+|["'°])\s*(?:and|und|et|y)?\s*/gu)];
    if (parts.length < 2 || !french && parts.map((p) => p[0]).join("") !== t) return null;
    const units = parts.map((p) => unitOf(p[2]));
    if (units.some((u) => !u?.dims || u.dims !== units[0].dims)) return null;
    return { values: [{ ...EXACT, value: parts.reduce((sum, p, i) => sum + Number(p[1].replace(",", ".")) * units[i].factor, 0) / units[0].factor }], unit: parts[0][2], known: units[0] };
  }

  const alike = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b), 1e-300);
  // A five at the end goes up, as it's taught: 13.45 is stored as a hair less and would go down to 13.4.
  const toFigures = (x, n) => Number((x * (1 + 1e-12)).toPrecision(between(n, 1, 12)));

  /** People write a bare ° or C for °C, and C is also a coulomb. */
  const LOOSE = [["deg:1", "C:1"], ["deg:1", "F:1"], ["A:1 s:1", "C:1"]];
  const sameDims = (a, b) => a === b || LOOSE.some(([p, q]) => (a === p && b === q) || (a === q && b === p));
  const NOUN = /\p{L}{3}|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
  /** "pounds" is money where the other one is, and a weight otherwise. */
  const asMoney = (a, b) => (b.unit === "£" && /^pounds?$/i.test(a.unit) ? { ...a, unit: "£", known: b.known } : a);

  /**
   * How a typed amount stands to the one that's wanted: "same", "round" (very close), "unit" (none given), "after" (another
   * word after it), "unitwrong", "part", "sign", "scale", or null.
   */
  function weigh(typed, wanted) {
    if (!!typed.ratio !== !!wanted.ratio) return null;
    const [got, want] = [asMoney(typed, wanted), asMoney(wanted, typed)];
    const rank = ["same", "round", "unit", "after", "part", "unitwrong", "sign", "scale"];
    let best = null;
    const take = (v) => { if (v && (best === null || rank.indexOf(v) < rank.indexOf(best))) best = v; };
    const both = got.known && want.known;
    const like = both ? sameDims(got.known.dims, want.known.dims)
      : folds(got.unit)[0] === folds(want.unit)[0] || !!slip(got.unit, want.unit) || (!!got.unit && !!want.unit && [[got, want], [want, got]].some(([a, b]) => folds(b.unit)[0].includes(folds(a.unit)[0]) && NOUN.test(a.unit)));
    const measured = !!want.known?.dims;
    for (const g of got.values) for (const w of want.values) {
      if (like) take(against(g, w, both ? got.known.factor / want.known.factor : 1, measured));
      // The number by itself. Where no unit is asked for, what they put after it is their business: 8 legs, 78 %.
      const plainly = against(g, w, 1, measured);
      if (!want.unit) take(got.unit ? (plainly === "same" || plainly === "round" ? plainly : null) : plainly);
      else if (plainly !== "same") continue;
      else if (!got.unit) take(want.known ? "unit" : NOUN.test(want.unit) ? "same" : "part");
      else if (!like) take(both ? "unitwrong" : want.known || NOUN.test(want.unit) ? "after" : null);
    }
    return best;
  }
  /** One number against another, when one of theirs is `factor` of ours. */
  function against(g, w, factor, measured) {
    const [a, b] = [g.value * factor, w.value];
    if (alike(a, b)) return "same";
    if (!a || !b) return null;
    if (alike(a, -b)) return "sign";
    const off = Math.abs(a - b) / Math.abs(b);
    const whole = !g.decimals && !w.decimals && g.figures < Infinity;
    // Rounded: 3.14 for 3.14159 is right, 3.1 is nearly.
    if (g.figures < w.figures && alike(toFigures(b / factor, g.figures), g.value)) return g.figures >= 3 ? "same" : "round";
    // More exact than the answer we have: 13.846 for 13.8, 1/6 for 0.17, 299,792 km/s for 300,000 km/s.
    if (g.figures > w.round && off <= 0.05 && alike(toFigures(a, w.round), b)) {
      if (w.decimals ? w.round >= 2 && (g.figures >= w.round + 2 || off <= 0.01) : measured && w.figures - w.round > 1 && off <= 0.005) return "same";
      if (w.decimals || (!whole && off <= 0.02)) return "round";
    }
    // Close, where being exact isn't the point. A year or a count that is one off is another year.
    if (off <= 0.01 && (!whole || (measured && (w.round < w.figures || g.round < g.figures - 1)))) return "round";
    const ten = Math.log10(Math.abs(a / b));
    // Only when the digits say something: 10 for 100 is just another number.
    return a > 0 === b > 0 && w.round > 1 && Math.abs(ten - Math.round(ten)) < 1e-9 ? "scale" : null;
  }

  /* ---- words: slips of the finger, and what is only nearly the word ---- */

  const KEYS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];
  const neighbours = (a, b) => {
    const at = (c) => { const row = KEYS.findIndex((r) => r.includes(c)); return row < 0 ? null : [row, KEYS[row].indexOf(c) + row * 0.5]; };
    const [p, q] = [at(a), at(b)];
    return !!p && !!q && Math.abs(p[0] - q[0]) <= 1 && Math.abs(p[1] - q[1]) <= 1;
  };
  /** Edits from a to b, two swapped letters counting as one. `sub(a, b)` is what one letter for another costs. */
  function edits(a, b, sub = () => 1) {
    const rows = [Array.from({ length: b.length + 1 }, (_, j) => j)];
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      for (let j = 1; j <= b.length; j++) {
        row[j] = Math.min(rows[i - 1][j] + 1, row[j - 1] + 1, rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : sub(a[i - 1], b[j - 1])));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], rows[i - 2][j - 2] + 1);
      }
      rows.push(row);
    }
    return rows[a.length][b.length];
  }
  /** What no slip explains away: the numbers in it, and the signs between them. */
  const digits = (s) => s.replace(/[^\d+*/^=<>%-]/g, "");
  /** One small prefix turns these words into their opposites, so a letter there is never a slip: hypo- and hyper-, in- and ex-. */
  const TURNS = [["hypo", "hyper"], ["endo", "exo"], ["intra", "inter"], ["micro", "macro"], ["anti", "ante"], ["in", "de"], ["in", "ex"], ["im", "ex"], ["e", "im"], ["a", "de"], ["ab", "ad"], ["af", "ef"], ["", "a"], ["", "un"], ["", "in"], ["", "im"], ["", "ir"], ["", "il"], ["", "non"], ["", "dis"], ["", "anti"]];
  const turned = (a, b) => TURNS.some(([p, q]) => (a.startsWith(p) && b.startsWith(q) && a.slice(p.length) === b.slice(q.length)) || (a.startsWith(q) && b.startsWith(p) && a.slice(q.length) === b.slice(p.length)));
  const pairs = (a, b) => folds(a).flatMap((x) => folds(b).map((y) => [x, y]));
  /** A slip of the finger: one letter too many, too few, swapped, or the key next to it, in a word of five letters or more. */
  const slip = (typed, answer) => pairs(typed, answer).some(([t, a]) => a.length >= 5 && t[0] === a[0] && digits(t) === digits(a) && !turned(t, a) && edits(t, a, (x, y) => (neighbours(x, y) ? 1 : 9)) === 1);
  /** Not a slip, but the same word all the same: "fotosynthesis". */
  const close = (typed, answer) => pairs(typed, answer).some(([t, a]) => a.length >= 4 && digits(t) === digits(a) && !turned(t, a) && edits(t, a) <= (a.length >= 8 ? 2 : 1));
  const far = (typed, answer) => Math.min(...pairs(typed, answer).map(([t, a]) => edits(t, a)));

  /** The same words, but for how they are written. */
  const reads = (a, b) => pairs(a, b).some(([x, y]) => x === y || (y.length >= 3 && x === `${y}s`) || (x.length >= 3 && y === `${x}s`)) || sameDay(a, b);
  const amount = (a, b) => { const [p, q] = [quantity(a), quantity(b)]; return !!p && !!q && weigh(p, q) === "same"; };
  /** 14 July 1789, July 14th, 1789 and 14. Juli are written in either order. */
  function dayOf(s) {
    const t = written(s).toLowerCase();
    const m = /^(\d{1,2})(?:st|nd|rd|th|\.)?\s+(?:of |de )?(\p{L}{3,})\.?,?(?:\s+(?:de )?(\d{3,4}))?$/u.exec(t);
    const n = m ?? /^(\p{L}{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{3,4}))?$/u.exec(t);
    return n && (m ? { day: n[1], month: n[2], year: n[3] } : { day: n[2], month: n[1], year: n[3] });
  }
  function sameDay(a, b) {
    const [p, q] = [dayOf(a), dayOf(b)];
    return !!p && !!q && Number(p.day) === Number(q.day) && p.year === q.year && (p.month.startsWith(q.month) || q.month.startsWith(p.month));
  }
  /** Whether what they typed stands in the question just so: then the same amount again is no answer (2 m for 200 cm). */
  function given(typed, question) {
    const t = [...written(typed).toLowerCase().replace(/\s+/g, "")].map((c) => c.replace(/[\\^$.*+?()[\]{}|/]/, "\\$&")).join("\\s*");
    return new RegExp(`(?<![\\d.,/^])${t}(?![\\d/^\\p{L}])`, "u").test(written(plain(question)).toLowerCase());
  }
  const divisor = (a, b) => (b ? divisor(b, a % b) : a);
  /** The same amount, but not in the form that's asked for: 2/4 for 1/2, 6/8 when 6/8 is what to simplify, 2³ for 8. */
  function unfinished(typed, answer, question) {
    const [p, q] = [quantity(typed), quantity(answer)];
    if (p.fraction && q.fraction && divisor(...p.fraction) > 1 && divisor(...q.fraction) === 1) return "reduce";
    return given(typed, question) || !!p.power !== !!q.power ? "form" : null;
  }

  /** In a script written without spaces every character counts as a word. */
  const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
  const wordsIn = (s) => written(s).toLowerCase().split(/[^\p{L}\p{N}^%°.,'-]+/u).filter(Boolean).flatMap((w) => (UNSPACED.test(w) ? [...w] : [folds(w)[0]]));
  const SMALL = /^(?:the|an?|of|and|or|in|der|die|das|und|oder|le|la|les|et|ou|el|los|las|y|o)$/;
  const longEnough = (w) => w.some((x) => !SMALL.test(x)) && w.join("").length >= (UNSPACED.test(w.join("")) ? 2 : 3);
  const DENIED = /^(?:not?|never|cannot|(?:do|does|did|is|are|was|were|ca|wo|would|could|should|has|have|had)n'?t|nicht|nie|kein\w*|pas|ne|sin|不|没|非)$/;
  /** Whether the words of `few` stand in `many`, in a row. */
  const within = (few, many) => few.length > 0 && many.some((_, i) => few.every((w, j) => many[i + j] === w));

  /**
   * What they typed: {verdict: "right" | "nearly" | "wrong", why, slip, near}. It is held against the answers and against the
   * mistakes the writer named, first as it stands, then however it is written, then as an amount, so a named mistake always
   * wins over our own forgiveness: "adsorption" is never taken for a slip in "absorption" once it is named.
   */
  function judgeTyped(typed, q) {
    const raw = plain(typed);
    const answers = q.answer.map(plain);
    const mistakes = q.mistakes.map((m) => ({ ...m, answer: plain(m.answer) }));
    for (const like of [(a, b) => a === b, reads, amount]) {
      const hit = answers.find((a) => like(raw, a));
      const near = hit !== undefined && like === amount ? unfinished(raw, hit, q.question) : null;
      if (hit !== undefined && !near) return { verdict: "right" };
      const named = mistakes.find((m) => like(raw, m.answer));
      if (named) return { verdict: "wrong", why: named.why };
      if (near) return { verdict: "nearly", near };
    }
    const nearest = Math.min(...answers.map((a) => far(raw, a)));
    const mixed = mistakes.find((m) => far(raw, m.answer) <= nearest && (slip(raw, m.answer) || close(raw, m.answer)));
    if (mixed) return { verdict: "wrong", why: mixed.why };
    const got = quantity(raw);
    if (got) {
      const found = answers.map((a) => { const want = quantity(a); return want && weigh(got, want); }).find(Boolean);
      if (found) return { verdict: /^(?:unit|round|after|part)$/.test(found) ? "nearly" : "wrong", near: found };
      if (answers.some((a) => quantity(a))) return { verdict: "wrong" };
    }
    const slipped = answers.find((a) => slip(raw, a));
    if (slipped) return { verdict: "right", slip: slipped };
    // Another character is often another word (二月 and 十月), so there it says only that.
    if (answers.some((a) => close(raw, a))) return { verdict: "nearly", near: UNSPACED.test(raw) ? "character" : "spelling" };
    const mine = wordsIn(raw);
    if (answers.some((a) => { const w = wordsIn(a); return w.length > mine.length && longEnough(mine) && within(mine, w); })) return { verdict: "nearly", near: "part" };
    if (answers.some((a) => { const w = wordsIn(a); return longEnough(w) && mine.length > w.length && mine.length <= w.length + 5 && within(w, mine) && !mine.some((x) => DENIED.test(x)); })) return { verdict: "nearly", near: "more" };
    return { verdict: "wrong" };
  }

  /**
   * How the cards of an order lie: `now` has the right place of each, from 0. `right` are at their own number. `off` have to
   * move, the first of the order first: they are neither at their number nor among the most that are in order with each other.
   * The rest are only shifted, and come right by themselves once those have moved. With one card wrong there's always one in `off`.
   */
  function standing(now) {
    // The longest run in order that ends with each, and of equally long ones the one with the most at their own number.
    const runs = now.map(() => null);
    const better = (a, b) => !b || a.length > b.length || (a.length === b.length && a.home > b.home);
    now.forEach((v, i) => {
      const home = Number(v === i);
      runs[i] = { length: 1, home, from: null, v };
      for (let j = 0; j < i; j++) {
        const longer = { length: runs[j].length + 1, home: runs[j].home + home, from: runs[j], v };
        if (now[j] < v && better(longer, runs[i])) runs[i] = longer;
      }
    });
    const keep = new Set();
    for (let run = runs.reduce((a, b) => (better(b, a) ? b : a)); run; run = run.from) keep.add(run.v);
    return { right: now.filter((v, i) => v === i), off: now.filter((v, i) => v !== i && !keep.has(v)).sort((a, b) => a - b) };
  }

  /** A step for a scale: about a hundred stops on round numbers, fine enough to get within what counts as right. */
  function scaleStep([lo, hi], answer, within, given) {
    if (given) return given;
    const most = (hi - lo) / 80;
    let power = 10 ** Math.floor(Math.log10(most));
    let step = [5, 2, 1].map((m) => m * power).find((s) => s <= most * 1.001) ?? power;
    const reached = () => Math.abs(P.snap(answer, lo, hi, step) - answer) <= within + 1e-9 * (hi - lo);
    // Never finer than a finger can set.
    while (!reached() && power / 10 >= (hi - lo) / 250) { power /= 10; step = power; }
    return Number(step.toPrecision(6));
  }
  /** How far off counts as right: what the writer says, and always the stop nearest to the answer. */
  const allowed = (q) => Math.max(q.within, scaleStep(q.scale ?? q.line, q.answer, q.within, q.step) / 2);

  /** Where a tap in a drawing fell: in a right spot, in one with a reason of its own, or which way the right one is. */
  function judgePlace([x, y], spots) {
    const off = (s) => Math.hypot(x - s.at[0], y - s.at[1]) / s.r;
    const byNearest = (list) => [...list].sort((a, b) => off(a) - off(b))[0];
    const right = byNearest(spots.filter((s) => s.right));
    if (off(right) <= 1) return { right: true, spot: right };
    const hit = byNearest(spots.filter((s) => !s.right && off(s) <= 1));
    const [dx, dy] = [right.at[0] - x, right.at[1] - y];
    const ways = [];
    if (Math.abs(dx) >= Math.abs(dy) * 0.4) ways.push(dx > 0 ? "right" : "left");
    if (Math.abs(dy) >= Math.abs(dx) * 0.4) ways.push(dy > 0 ? "up" : "down");
    return { right: false, ways, ...(hit ? { spot: hit } : { near: off(right) <= 2 }) };
  }

  /** The right answer in words, for the review. With its bold and maths. */
  function truth(q) {
    switch (q.type) {
      case "many": case "one": return q.options.filter((o) => o.right).map((o) => o.text).join("; ");
      case "order": return q.order.map((o) => o.text).join(" → ");
      case "match": return q.pairs.map((p) => `${p.left} – ${p.right}`).join("; ");
      case "type": return q.answer[0];
      case "number": return valueText(q, q.answer);
      case "place": return q.line ? valueText(q, q.answer) : q.spots.filter((s) => s.right).map((s) => s.name).filter(Boolean).join("; ");
      case "gaps": return holes(q.text).wants.join(", ");
      case "mistake": { const l = q.lines.find((x) => x.wrong); return l.fix ?? l.text; }
      default: return "";
    }
  }
  const GAP = /\[\[([^[\]]+)\]\]/g;
  /** From a script no course writes in (Vai), because KaTeX takes no private characters. */
  const HOLE = 0xa500;
  /** The text with one character that stands for each gap, and what goes into each. A gap inside a formula holds maths too. */
  function holes(text) {
    const wants = [];
    const holed = text.replace(GAP, (_, want) => { wants.push(want.trim()); return String.fromCharCode(HOLE + wants.length - 1); });
    const maths = new Set(P.splitText(holed).filter((p) => p.kind === "maths").flatMap((p) => [...p.text].map((c) => c.charCodeAt(0) - HOLE).filter((i) => i >= 0 && i < wants.length)));
    // A word in a formula stays a word: distance over time, not d·i·s·t·a·n·c·e.
    const wordy = (t) => !/[\\^_{]/.test(t) && /\p{L}{3}|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(t);
    const asMaths = (t) => (t.includes("$") || wordy(t) ? t : `$${t}$`);
    return { holed, wants: wants.map((w, i) => (maths.has(i) ? asMaths(w) : w)), extra: (t) => (maths.size === wants.length ? asMaths(t) : t), rows: rowsOf(holed) };
  }
  /** Which gaps stand in a row with nothing but "," or "and" between them: [[0, 1, 2]] for "[[a]], [[b]] and [[c]] make [[d]]". */
  function rowsOf(holed) {
    const rows = [];
    let before = null;
    for (const m of holed.matchAll(/[\ua500-\ua510]/g)) {
      const joint = before === null ? null : holed.slice(before + 1, m.index);
      if (joint !== null && BETWEEN.test(joint)) rows.at(-1).push(m[0].charCodeAt(0) - HOLE); else rows.push([m[0].charCodeAt(0) - HOLE]);
      before = m.index;
    }
    return rows.filter((r) => r.length > 1);
  }
  const BETWEEN = /^(?:\s|[,;、，；&+·×*$]|\\cdot|\\times|\\,|\b(?:and|or|as well as|und|oder|sowie|et|ou|y|e|o|u)\b|和|与|或|及|以及|还有)*$/i;
  /**
   * What each gap wants, given what is in it: in a row, words that are only swapped each count for the gap they are in.
   * `said` is what's in the gaps now, or null for an empty one.
   */
  function swapped(wants, said, rows, same) {
    const out = [...wants];
    for (const row of rows) {
      const left = row.map((i) => wants[i]);
      const open = [];
      for (const i of row) {
        const at = said[i] === null ? -1 : left.findIndex((w) => same(w, said[i]));
        if (at < 0) open.push(i); else out[i] = left.splice(at, 1)[0];
      }
      for (const i of open) out[i] = left.shift();
    }
    return out;
  }
  /** A number with its unit: 37 °C, 45°, 20%. */
  function valueText(q, value) {
    const step = scaleStep(q.scale ?? q.line, q.answer, q.within, q.step);
    const text = P.fmt(value, Math.max(P.decimalsOf(step), value === q.answer ? P.decimalsOf(Math.abs(value) || 1) : 0));
    const short = text.includes(".") ? text.replace(/\.?0+$/, "") : text;
    return !q.unit ? short : /^[°%′″]($|[^\p{L}])/u.test(q.unit) ? `${short}${q.unit}` : `${short} ${q.unit}`;
  }

  /** One question for his state: "right, sure", "wrong, not sure: “the Sun is closer”", "open". */
  function recordText(r) {
    if (!r.first) return "open";
    const how = r.first.sure === null ? "" : r.first.sure ? ", sure" : ", not sure";
    const help = r.first.hinted ? ", after a hint" : "";
    const end = r.fixed ? "; right when done again" : "";
    if (r.first.right) return `right${how}${help}`;
    if (r.first.shown) return `asked to see the answer${end}`;
    return clip(`wrong${how}${help}: “${clip(r.first.text, 90)}”`, 170 - end.length) + end;
  }

  /**
   * The questions missed at the first try, for the mark's note: number, words, what they answered, how sure they were. The
   * ones they were sure of come first. It gets shorter as there are more, and stays under `most` characters.
   */
  function missedText(records, most = 190) {
    const missed = records.filter((r) => r.first && !r.first.right).sort((a, b) => Number(b.first.sure === true) - Number(a.first.sure === true));
    if (!missed.length) return "nothing";
    const say = (question, answer) => missed.map((r) => {
      const how = r.first.sure === null ? "" : r.first.sure ? ", sure" : ", not sure";
      const asked = question ? ` “${clip(plain(r.q.question), question)}”` : "";
      return `${r.n}${asked}: ${r.first.shown ? "asked to see it" : `said “${clip(r.first.text, answer)}”${how}`}`;
    }).join("; ");
    for (const [question, answer] of [[80, 80], [60, 60], [40, 50], [30, 40], [24, 28], [0, 40], [0, 24], [0, 14]]) {
      const text = say(question, answer);
      if (text.length <= most) return text;
    }
    return clip(say(0, 8), most);
  }

  /** Sentences one after the other. Chinese and Japanese leave no space behind a full stop. */
  const inOne = (sentences) => sentences.filter(Boolean).join(" ").replace(/([。！？；：，]) /g, "$1");

  const logic = { plain, folds, quantity, unitOf, judgeTyped, standing, scaleStep, judgePlace, truth, valueText, allowed, recordText, missedText, holes, swapped, inOne };

  /* ================================================================================================================
     The nine ways to answer. Each takes the question and gives back:
       el        what they answer with
       task      the line that says what to do, on the floor until there is something else to say
       notes     every line it may say later, so the floor keeps room for the longest
       has()     whether there is an answer to check (and a new one, after a try that didn't work)
       text()    that answer in words
       check()   judges it, shows on the thing itself how it went, and gives {right, nearly?, note}, and where it asks several
                 things at once (pairs, gaps, the places of an order) `parts`: how each went, {n, said, right}
       show()    puts the right answer in place
       help()    a hint of our own, when the writer gave none: what gives a little away and says so, or null when there is none
                 (any more)
       focus()   puts the keyboard where they answer
       parts()   what he can point at, by name
       set(v)    his `pick` and `value`, as if they had done it
     `ctx` is the page's side: make and rich for elements, changed() when the answer changed, say() to put a line on the floor,
     salt so that a second round lies in another order.
     ================================================================================================================ */

  const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
  const TRAVEL = 320;

  /** Only while they are in the quiz: when he presses something in it, the keyboard stays where they have it. */
  const focusOn = (el) => { if (el && document.hasFocus()) el.focus({ preventScroll: true }); };

  /** Does something that moves `els`, and lets each go from where it was to where it is now. */
  function flip(els, change, ms = TRAVEL) {
    const before = els.map((e) => e.getBoundingClientRect());
    for (const e of els) for (const a of e.getAnimations()) a.cancel();
    change();
    els.forEach((e, i) => {
      const now = e.getBoundingClientRect();
      const [dx, dy] = [before[i].left - now.left, before[i].top - now.top];
      if (before[i].width && Math.abs(dx) + Math.abs(dy) > 1) e.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: ms, easing: EASE });
    });
  }
  /** What went wrong and why. Where the writer gave this try no reason, the question's hint says what to think of. */
  const because = (q, what, why) => inOne([what, why ?? q.hint]);
  /** It didn't fit: a short push back. */
  const nudge = (el) => el.animate([{ translate: "0" }, { translate: "-6px" }, { translate: "4px" }, { translate: "0" }], { duration: 260, easing: "ease-out" });

  /** What the question scrolls in, and the runtime's clock. Set once by build. */
  let sheet = null;
  /**
   * Takes hold of `el` with a finger or the mouse. A hold that never moved is a tap: end(false). Where the question scrolls, it
   * scrolls along while what's held is near its edge.
   */
  function hold(el, { can = () => true, start, move, end }) {
    el.addEventListener("pointerdown", (down) => {
      if (!down.isPrimary || down.button !== 0 || !can()) return;
      let moved = false;
      let last = null;
      let turning = 0;
      const from = sheet.el.scrollTop;
      el.setPointerCapture(down.pointerId);
      const go = () => move?.(last.clientX - down.clientX, last.clientY - down.clientY + sheet.el.scrollTop - from, last);
      const along = () => {
        const box = sheet.el.getBoundingClientRect();
        const past = Math.max(0, last.clientY - (box.bottom - 32)) - Math.max(0, box.top + 32 - last.clientY);
        const was = sheet.el.scrollTop;
        if (past) sheet.el.scrollTop += Math.sign(past) * Math.min(12, 1 + Math.abs(past) / 4);
        if (sheet.el.scrollTop !== was) go();
        turning = sheet.frame(along);
      };
      const onMove = (e) => {
        if (!moved && Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 5) return;
        last = e;
        if (!moved) { moved = true; start?.(down); turning = sheet.frame(along); }
        go();
      };
      const stop = (e) => {
        el.removeEventListener("pointermove", onMove);
        el.removeEventListener("pointerup", stop);
        el.removeEventListener("pointercancel", stop);
        sheet.unframe(turning);
        // The browser took it over to scroll the page: that is no tap.
        if (moved || e.type === "pointerup") end?.(moved, e);
      };
      el.addEventListener("pointermove", onMove);
      el.addEventListener("pointerup", stop);
      el.addEventListener("pointercancel", stop);
    });
  }
  /** A press by key or by a screen reader. The pointer's own click is what `hold` ended with. */
  const byKey = (el, fn) => el.addEventListener("click", (e) => { if (e.detail === 0) fn(); });
  const ARROWS = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

  /* ---------- pick one, pick all that fit ---------- */

  function options(q, ctx) {
    const many = q.type === "many";
    const items = P.shuffled(q.options.map((o, i) => ({ ...o, n: i + 1 })), (o) => o.text + ctx.salt).map((o) => {
      const el = ctx.make("button", "pick", ctx.make("span", "box"), ctx.rich("span", "words", o.text));
      el.type = "button";
      el.setAttribute("role", many ? "checkbox" : "radio");
      return { ...o, el, on: false, how: null }; // how: got, missed or out (crossed out by the hint)
    });
    const rights = items.filter((o) => o.right);
    const el = ctx.make("div", `picks n${items.length}${items.some((o) => plain(o.text).length > 30) ? " long" : ""}${many ? " many" : ""}`, ...items.map((o) => o.el));
    el.setAttribute("role", many ? "group" : "radiogroup");
    let done = false;
    let fresh = false;
    let counted = false; // they know how many fit

    function draw() {
      const stop = items.find((o) => o.on && !o.how) ?? items.find((o) => !o.how);
      for (const o of items) {
        o.el.className = `pick ${o.how ?? (o.on ? "on" : done ? "aside" : "")}`;
        o.el.setAttribute("aria-checked", String(o.on || o.how === "got"));
        o.el.tabIndex = done || many || o === stop ? 0 : -1;
      }
    }
    function pick(o) {
      // One that has been judged says its reason again.
      if (done || o.how === "missed") return ctx.say(o.right ? "good" : "miss", o.why);
      if (o.how) return;
      if (many) o.on = !o.on;
      else for (const x of items) x.on = x === o;
      fresh = items.some((x) => x.on && !x.how);
      draw();
      ctx.changed();
    }
    for (const o of items) {
      o.el.addEventListener("click", () => pick(o));
      o.el.addEventListener("keydown", (e) => {
        if (many || done || !ARROWS[e.key]) return;
        e.preventDefault();
        const open = items.filter((x) => !x.how);
        const next = open[(open.indexOf(o) + (e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : open.length - 1)) % open.length];
        next.el.focus();
        pick(next);
      });
    }
    /** All their reasons when they are short, or the first. */
    const reason = () => { const all = inOne(rights.map((o) => o.why)); return all.length <= 260 ? all : rights[0].why; };
    const finish = () => {
      done = true;
      for (const o of items) { if (o.right) o.how = "got"; o.on = false; }
      draw();
    };
    draw();
    return {
      el, task: WORDS.task[q.type],
      notes: [reason(), WORDS.one.hint, ...items.map((o) => `${many && !o.right ? `${WORDS.many.some(rights.length)} ` : ""}${o.why}`)],
      has: () => fresh,
      text: () => items.filter((o) => o.on || (many && o.how === "got")).map((o) => o.text).join("; "),
      check() {
        const chosen = items.filter((o) => o.on);
        const wrong = chosen.filter((o) => !o.right);
        fresh = false;
        for (const o of wrong) { o.how = "missed"; o.on = false; nudge(o.el); }
        if (!many) {
          if (!wrong.length) finish(); else draw();
          return { right: !wrong.length, note: chosen[0].why };
        }
        for (const o of chosen) if (o.right) { o.how = "got"; o.on = false; }
        const left = rights.filter((o) => o.how !== "got").length;
        if (!wrong.length && !left) { finish(); return { right: true, note: reason() }; }
        draw();
        const got = rights.length - left;
        // Every right one is there, only a wrong one too: with that one gone the answer stands.
        if (wrong.length && !left) { finish(); for (const o of wrong) o.how = "missed"; draw(); return { right: false, ends: true, note: wrong[0].why }; }
        counted ||= !wrong.length;
        return { right: false, note: wrong.length ? `${got ? `${WORDS.many.some(got)} ` : ""}${wrong[0].why}` : WORDS.many.missing(left) };
      },
      show() { finish(); return reason(); },
      help() {
        if (many) return counted ? null : () => { counted = true; return WORDS.many.hint(rights.length); };
        const open = items.filter((o) => !o.how && !o.right);
        return open.length < 2 ? null : () => {
          open[0].how = "out";
          open[0].on = false;
          fresh = items.some((o) => o.on);
          draw();
          ctx.changed();
          return WORDS.one.hint;
        };
      },
      parts: () => Object.fromEntries(items.map((o) => [`option${o.n}`, o.el])),
      set({ pick: n }) { const o = items.find((x) => x.n === Math.round(n)); if (o && !o.how && !done && !o.on) pick(o); },
      focus: () => focusOn(items.find((o) => o.el.tabIndex === 0 && !o.how)?.el),
    };
  }

  /* ---------- put in order ---------- */

  function ordering(q, ctx) {
    const cards = P.shuffled(q.order.map((o, i) => ({ ...o, i })), (o) => o.text + ctx.salt).map((o) => {
      const n = ctx.make("span", "nth");
      const el = ctx.make("li", "card", n, ctx.rich("span", "words", o.text), ctx.make("span", "grip"));
      el.tabIndex = 0;
      el.setAttribute("role", "button");
      return { ...o, el, n };
    });
    let now = [...cards];
    let held = null; // tapped, and waiting to be told where it goes
    let done = false;
    let fresh = false;
    let begun = false; // they know which one comes first
    const el = ctx.make("ol", "deck", ...now.map((c) => c.el));

    const number = () => now.forEach((c, i) => {
      c.n.textContent = String(i + 1);
      c.el.setAttribute("aria-label", `${plain(c.text)}, ${i + 1} / ${now.length}`);
    });
    const place = () => now.forEach((c) => el.append(c.el));
    function touched() {
      fresh = true;
      for (const c of cards) c.el.classList.remove("ok", "missed");
      number();
      ctx.changed();
    }
    function moveTo(card, at) {
      const from = now.indexOf(card);
      if (from === at || at < 0 || at >= now.length) return;
      const focused = document.activeElement === card.el;
      flip(now.map((c) => c.el), () => { now.splice(from, 1); now.splice(at, 0, card); place(); });
      if (focused) focusOn(card.el);
      touched();
    }
    function tap(card) {
      if (done) return;
      const was = held;
      held?.el.classList.remove("held");
      held = was ? null : card;
      if (!was) card.el.classList.add("held");
      else if (was !== card) moveTo(was, now.indexOf(card));
    }
    for (const c of cards) {
      let top = 0;
      hold(c.el, {
        can: () => !done,
        start() { held?.el.classList.remove("held"); held = null; top = c.el.offsetTop; c.el.classList.add("held", "dragged"); },
        move(_, dy) {
          const want = between(top + dy, -8, el.clientHeight - c.el.offsetHeight + 8);
          for (let i = 0; i < now.length; i++) {
            const at = now.indexOf(c);
            const mid = want + c.el.offsetHeight / 2;
            const [up, down] = [now[at - 1], now[at + 1]];
            // A neighbour makes way once the held card covers half of it.
            const half = c.el.offsetHeight / 2;
            const middle = (x) => x.el.offsetTop + x.el.offsetHeight / 2;
            // The others move past the one that's held: taking that one out of the page would lose the finger.
            if (down && mid + half > middle(down)) { flip([down.el], () => c.el.before(down.el), 180); now.splice(at, 2, down, c); }
            else if (up && mid - half < middle(up)) { flip([up.el], () => c.el.after(up.el), 180); now.splice(at - 1, 2, c, up); }
            else break;
            touched();
          }
          c.el.style.transform = `translateY(${want - c.el.offsetTop}px)`;
        },
        end(moved) {
          if (!moved) return tap(c);
          flip([c.el], () => { c.el.style.transform = ""; }, 200);
          c.el.classList.remove("held", "dragged");
        },
      });
      byKey(c.el, () => tap(c));
      c.el.addEventListener("keydown", (e) => {
        if (done) return;
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); tap(c); }
        if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); moveTo(c, now.indexOf(c) + (e.key === "ArrowUp" ? -1 : 1)); }
      });
    }
    const finish = () => {
      done = true;
      flip(now.map((c) => c.el), () => { now = [...cards].sort((a, b) => a.i - b.i); place(); });
      for (const c of cards) { c.el.classList.remove("missed", "ok", "held"); c.el.classList.add("got"); }
      number();
      return q.why;
    };
    number();
    return {
      el, task: WORDS.task.order,
      notes: [q.why, ...cards.map((c) => because(q, WORDS.order.onlyEarlier(quoted(c.text)), c.why))],
      has: () => fresh,
      text: () => now.map((c) => c.text).join(" → "),
      check() {
        fresh = false;
        const { right, off } = standing(now.map((c) => c.i));
        const parts = now.map((c, i) => ({ n: i + 1, said: c.text, right: c.i === i }));
        if (right.length === now.length) return { right: true, parts, note: finish() };
        for (const c of cards) { if (right.includes(c.i)) c.el.classList.add("ok"); if (off.includes(c.i)) { c.el.classList.add("missed"); nudge(c.el); } }
        begun ||= right.includes(0);
        const c = cards.find((x) => x.i === off[0]);
        const [earlier, later] = off.length > 1 ? ["earlier", "later"] : ["onlyEarlier", "onlyLater"];
        return { right: false, parts, note: because(q, WORDS.order[now.indexOf(c) > c.i ? earlier : later](quoted(c.text)), c.why) };
      },
      show: finish,
      help: () => (begun ? null : () => { begun = true; const first = cards.find((c) => c.i === 0); moveTo(first, 0); return WORDS.order.hint(quoted(first.text)); }),
      parts: () => Object.fromEntries(cards.map((c) => [`card${c.i + 1}`, c.el])),
      set() {},
      focus: () => focusOn(now[0].el),
    };
  }

  /* ---------- match pairs: a line from each card on the left to its partner ---------- */

  const svg = (tag, attrs = {}) => {
    const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  };

  /** How long the partners take to find each other, slow enough to follow one with the eye. */
  const SETTLE = 520;
  function matching(q, ctx) {
    const card = (side, text, i) => {
      const el = ctx.make("button", `card ${side}`, ctx.rich("span", "words", text), ctx.make("span", "plug"));
      el.type = "button";
      return { side, text, i, el };
    };
    const left = q.pairs.map((p, i) => ({ ...card("left", p.left, i), to: null, how: null, line: svg("path"), under: svg("path", { class: "under" }) }));
    const right = P.shuffled(q.pairs.map((p, i) => ({ text: p.right, i })), (r) => r.text + ctx.salt).map((r) => card("right", r.text, r.i));
    const lines = svg("svg", { class: "cables", "aria-hidden": "true" });
    for (const l of left) lines.append(l.under, l.line);
    // The one they are pulling goes over the cards, the plugged ones behind them.
    const loose = svg("path", { class: "loose" });
    const above = svg("svg", { class: "cables above", "aria-hidden": "true" });
    above.append(loose);
    const el = ctx.make("div", "pairs", ...left.flatMap((l, i) => [l.el, right[i].el]), lines, above);
    let held = null;
    let done = false;
    let fresh = false;

    const plugOf = (c) => [c.el.offsetLeft + (c.side === "left" ? c.el.offsetWidth : 0), c.el.offsetTop + c.el.offsetHeight / 2];
    const cable = ([x1, y1], [x2, y2]) => { const bend = (x2 - x1) * 0.5; return `M${x1} ${y1} C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`; };
    function draw() {
      for (const l of left) {
        const d = l.to ? cable(plugOf(l), plugOf(l.to)) : "";
        for (const p of [l.under, l.line]) p.setAttribute("d", d);
        l.line.setAttribute("class", `line ${l.how ?? ""}`);
        l.el.className = `card left ${l.how ?? ""}${l.to ? " plugged" : ""}${held === l ? " held" : ""}`;
        l.el.setAttribute("aria-label", l.to ? `${plain(l.text)} – ${plain(l.to.text)}` : plain(l.text));
      }
      for (const r of right) {
        const l = left.find((x) => x.to === r);
        r.el.className = `card right ${l?.how ?? ""}${l ? " plugged" : ""}${held === r ? " held" : ""}`;
      }
    }
    function link(l, r, quick) {
      for (const x of left) if (x !== l && x.to === r) { x.to = null; x.how = null; }
      l.to = r;
      l.how = null;
      held = null;
      fresh = true;
      draw();
      if (!quick) for (const p of [l.under, l.line]) { const n = p.getTotalLength(); p.animate([{ strokeDasharray: `0 ${n}` }, { strokeDasharray: `${n} ${n}` }], { duration: TRAVEL, easing: EASE }); }
      ctx.changed();
    }
    const locked = (c) => done || (c.side === "left" ? c.how === "got" : left.some((l) => l.to === c && l.how === "got"));
    function tap(c) {
      if (locked(c)) return;
      if (held && held.side !== c.side) return c.side === "left" ? link(c, held) : link(held, c);
      held = held === c ? null : c;
      draw();
    }
    /** The card of the other side that the end of the cable is over. */
    const under = (c, e) => { const el = document.elementFromPoint(e.clientX, e.clientY)?.closest(".card"); return [...left, ...right].find((x) => x.el === el && x.side !== c.side && !locked(x)) ?? null; };
    for (const c of [...left, ...right]) {
      hold(c.el, {
        can: () => !locked(c),
        start() {
          held = c;
          const l = c.side === "left" ? c : left.find((x) => x.to === c);
          if (l?.to) { l.to = null; l.how = null; fresh = false; ctx.changed(); }
          draw();
        },
        move(_, __, e) {
          const box = el.getBoundingClientRect();
          const over = under(c, e);
          for (const x of [...left, ...right]) x.el.classList.toggle("over", x === over);
          const at = over ? plugOf(over) : [e.clientX - box.left, e.clientY - box.top];
          loose.setAttribute("d", c.side === "left" ? cable(plugOf(c), at) : cable(at, plugOf(c)));
        },
        end(moved, e) {
          loose.setAttribute("d", "");
          if (!moved) return tap(c);
          const to = e.type === "pointerup" ? under(c, e) : null;
          for (const x of [...left, ...right]) x.el.classList.remove("over");
          held = null;
          if (to) link(c.side === "left" ? c : to, c.side === "left" ? to : c, true);
          else draw();
        },
      });
      byKey(c.el, () => tap(c));
    }
    const finish = () => {
      done = true;
      held = null;
      for (const l of left) {
        const r = right.find((x) => x.i === l.i);
        const was = l.to;
        l.to = r;
        l.how = "got";
        if (was !== r) l.line.animate([{ opacity: 0 }, { opacity: 1 }], { duration: TRAVEL });
      }
      // Each partner comes next to its card, so it can be read across. The lines go along with them.
      flip(right.map((r) => r.el), () => { for (const l of left) l.el.after(l.to.el); }, SETTLE);
      draw();
      const until = performance.now() + SETTLE;
      const along = () => {
        const { top } = el.getBoundingClientRect();
        const moving = performance.now() < until;
        for (const l of moving ? left : []) {
          const [to, box] = [plugOf(l.to), l.to.el.getBoundingClientRect()];
          for (const p of [l.under, l.line]) p.setAttribute("d", cable(plugOf(l), [to[0], box.top + box.height / 2 - top]));
        }
        if (moving) sheet.frame(along); else draw();
      };
      along();
      return q.why;
    };
    draw();
    return {
      el, task: WORDS.task.match,
      notes: [q.why, ...q.pairs.map((p, i) => because(q, WORDS.match.wrong(quoted(p.left), quoted(q.pairs[(i + 1) % q.pairs.length].right)), p.why))],
      has: () => fresh && left.every((l) => l.to),
      text: () => left.map((l) => `${l.text} – ${l.to?.text ?? "?"}`).join("; "),
      /** Only the pairs that are wrong: that's what he wants to hear. */
      brief: () => { const off = left.filter((l) => l.to && l.to.i !== l.i); return off.map((l) => `${l.text} – ${l.to.text}`).join("; "); },
      check() {
        fresh = false;
        for (const l of left) l.how = l.to.i === l.i ? "got" : "missed";
        const off = left.filter((l) => l.how === "missed");
        const parts = left.map((l) => ({ n: l.i + 1, said: l.to.text, right: l.how === "got" })).sort((a, b) => a.n - b.n);
        draw();
        if (!off.length) return { right: true, parts, note: finish() };
        off.forEach((l) => nudge(l.el));
        const [l] = off;
        return { right: false, parts, note: because(q, WORDS.match.wrong(quoted(l.text), quoted(l.to.text)), q.pairs[l.i].why) };
      },
      show: finish,
      help() {
        const l = left.find((x) => x.how !== "got" && x.to?.i !== x.i);
        // Never so many that the rest follows by itself.
        if (!l || left.filter((x) => x.how !== "got").length < 3) return null;
        return () => {
          const r = right.find((x) => x.i === l.i);
          link(l, r);
          l.how = "got";
          draw();
          return WORDS.match.hint(quoted(l.text), quoted(r.text));
        };
      },
      parts: () => Object.fromEntries([...left.map((c) => [`left${c.i + 1}`, c.el]), ...right.map((c) => [`right${c.i + 1}`, c.el])]),
      set() {},
      sized: draw,
      focus: () => focusOn(left.find((l) => l.how !== "got")?.el),
    };
  }

  /* ---------- type a short answer ---------- */

  function typing(q, ctx) {
    const { make } = ctx;
    const input = make("input", "typed");
    Object.assign(input, { type: "text", placeholder: WORDS.type.placeholder, autocomplete: "off", spellcheck: false, enterKeyHint: "go", maxLength: 80 });
    input.setAttribute("autocapitalize", "off");
    input.setAttribute("autocorrect", "off");
    input.setAttribute("aria-label", WORDS.type.placeholder);
    const tried = ctx.make("p", "tried");
    const el = ctx.make("div", "typing", input, tried);
    let last = null;
    let hinted = false;
    input.addEventListener("input", () => {
      // What didn't work is kept below once they write something else.
      if (input.classList.contains("missed")) tried.append(make("s", null, last));
      input.classList.remove("missed", "nearly");
      ctx.changed();
    });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); ctx.enter(); } });
    const finish = (text) => {
      const words = ctx.rich("p", "typed got", text);
      if (input.isConnected) input.replaceWith(words);
      return q.why;
    };
    return {
      el, task: WORDS.task.type,
      notes: [`${WORDS.type.spelled(q.answer[0])} ${q.why}`, because(q, WORDS.type.wrong), ...q.mistakes.map((m) => m.why), WORDS.type.scale],
      has: () => !!input.value.trim() && input.value.trim() !== last,
      text: () => input.value.trim(),
      check() {
        last = input.value.trim();
        const { verdict, why, slip: spelled, near } = judgeTyped(last, q);
        if (verdict === "right") return { right: true, note: `${spelled ? `${WORDS.type.spelled(spelled)} ` : ""}${finish(spelled ?? last)}` };
        input.classList.add(verdict === "nearly" ? "nearly" : "missed");
        if (verdict === "nearly") return { right: false, nearly: true, note: WORDS.type[near] };
        nudge(input);
        return { right: false, note: why ?? (near ? WORDS.type[near] : because(q, WORDS.type.wrong)) };
      },
      show: () => finish(q.answer[0]),
      help() {
        const answer = plain(q.answer[0]);
        const letters = [...answer];
        const n = quantity(answer) && /\d[\d.,]*/.exec(answer)?.[0].replace(/\D/g, "");
        if (hinted || (!n && letters.length < 2)) return null;
        return () => {
          hinted = true;
          if (!n) return WORDS.type.hint(letters[0], letters.length);
          return /\d\s*[/:]\s*\d/.test(answer) ? WORDS.type.hintFraction : n.length < 2 ? WORDS.type.hintDigit : WORDS.type.hintNumber(n[0]);
        };
      },
      parts: () => ({ answer: el.firstElementChild }),
      set() {},
      focus: () => focusOn(input),
    };
  }

  /* ---------- a number on a scale, and a place on a number line (the same, without telling them the number) ---------- */

  function scale(q, ctx) {
    const { make } = ctx;
    const line = q.type === "place";
    const [lo, hi] = q.scale ?? q.line;
    const step = scaleStep([lo, hi], q.answer, q.within, q.step);
    const reach = allowed(q);
    const pos = (v) => ((v - lo) / (hi - lo)) * 100;
    const text = (v) => valueText(q, v);
    const said = make("span", "says", "?");
    const tag = make("button", "tag", said);
    tag.type = "button";
    tag.setAttribute("role", "slider");
    tag.setAttribute("aria-valuemin", String(lo));
    tag.setAttribute("aria-valuemax", String(hi));
    tag.setAttribute("aria-label", WORDS.task[line ? "line" : "number"]);
    const ticks = make("div", "ticks");
    const band = make("div", "band");
    const real = make("div", "real", make("b", null, text(q.answer)));
    const out = [make("div", "out"), make("div", "out")];
    const el = make("div", `ruler${line ? " line" : ""}`, ...out, band, make("div", "base"), ticks, real, tag);
    let value = null;
    let last = null;
    let done = false;
    let [min, max] = [lo, hi]; // what is still open after the tries so far

    /** Numbers under the line where there is room for them, always at both ends, and small marks between. */
    function rule() {
      const em = parseFloat(getComputedStyle(el).fontSize) || 16;
      const written = (v, big) => P.fmt(v, Math.max(P.decimalsOf(big) > 6 ? 2 : P.decimalsOf(q.every ?? (line ? 1 : big)), P.decimalsOf(Math.abs(v) || 1)));
      const label = Math.max(...[lo, hi].map((v) => written(v, P.niceTicks(lo, hi, 5).step).length));
      const room = between(Math.floor(el.clientWidth / em / (label * 0.56 + 1.4)), 2, 10);
      const { step: big, ticks: at } = q.every ? { step: q.every, ticks: Array.from({ length: Math.min(40, Math.floor((hi - lo) / q.every + 1e-9) + 1) }, (_, i) => Number((lo + i * q.every).toPrecision(12))) }
        : line ? { step: hi - lo, ticks: [] } : P.niceTicks(lo, hi, room);
      const gap = (100 / room) * 0.55;
      const shown = [lo, ...at.filter((v) => pos(v) > gap && pos(v) < 100 - gap), hi];
      const lead = Math.round(big / 10 ** Math.floor(Math.log10(big) + 1e-9));
      const small = big / (lead === 2 ? 4 : 5);
      const minor = line ? [] : P.niceTicks(lo, hi, 1e9).ticks.length ? Array.from({ length: Math.min(120, Math.floor((hi - lo) / small + 1e-9) + 1) }, (_, i) => (Math.ceil(lo / small - 1e-9) + i) * small).filter((v) => v <= hi + small * 1e-6) : [];
      const mark = (v, cls, ...kids) => { const t = make("i", cls, ...kids); t.style.left = `${pos(v)}%`; return t; };
      ticks.replaceChildren(...minor.map((v) => mark(v, "small")), ...shown.map((v) => mark(v, "big", make("span", v === lo ? "lo" : v === hi ? "hi" : null, written(v, big)))));
      clear();
    }
    /** A number that would lie on another one goes: the true value stays before both ends, and they stay before the rest. */
    function clear() {
      const spans = [...ticks.querySelectorAll("span")];
      const kept = done ? [real.firstChild.getBoundingClientRect()] : [];
      const end = (n) => n.matches(".lo, .hi");
      for (const n of [...spans.filter(end), ...spans.filter((x) => !end(x))]) {
        n.classList.remove("hid");
        const b = n.getBoundingClientRect();
        const off = kept.some((k) => b.right + 4 > k.left && b.left - 4 < k.right);
        n.classList.toggle("hid", off);
        if (!off) kept.push(b);
      }
    }
    function draw() {
      const at = value ?? (lo + hi) / 2;
      tag.style.left = `${pos(at)}%`;
      tag.classList.toggle("away", value === null);
      said.textContent = value === null ? "?" : line ? WORDS.number.you : text(value);
      tag.setAttribute("aria-valuenow", String(at));
      tag.setAttribute("aria-valuetext", value === null ? "?" : line ? `${Math.round(pos(at))}%` : text(value));
      tag.style.setProperty("--at", String(pos(at)));
      out[0].style.width = `${pos(min)}%`;
      out[1].style.width = `${100 - pos(max)}%`;
    }
    function put(v) {
      if (done) return;
      value = P.snap(v, lo, hi, step);
      tag.classList.remove("missed");
      draw();
      ctx.changed();
    }
    const fromPointer = (e) => { const box = el.getBoundingClientRect(); put(lo + between((e.clientX - box.left) / box.width, 0, 1) * (hi - lo)); };
    el.addEventListener("pointerdown", (e) => {
      if (done || !e.isPrimary || e.button !== 0) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      el.classList.add("moving");
      focusOn(tag);
      fromPointer(e);
      const stop = () => { el.classList.remove("moving"); el.removeEventListener("pointermove", fromPointer); el.removeEventListener("pointerup", stop); el.removeEventListener("pointercancel", stop); };
      el.addEventListener("pointermove", fromPointer);
      el.addEventListener("pointerup", stop);
      el.addEventListener("pointercancel", stop);
    });
    tag.addEventListener("keydown", (e) => {
      const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[e.key];
      if (by === undefined && e.key !== "Home" && e.key !== "End") return;
      e.preventDefault();
      put(e.key === "Home" ? lo : e.key === "End" ? hi : value === null ? (lo + hi) / 2 : value + by * step);
    });
    /** Their marker stays where it is; the range that counts opens out from the true value, which gets its name. */
    function finish() {
      done = true;
      [min, max] = [lo, hi];
      draw();
      const [a, b] = [Math.max(lo, q.answer - reach), Math.min(hi, q.answer + reach)];
      band.style.left = `${pos(a)}%`;
      band.style.width = `${pos(b) - pos(a)}%`;
      real.style.left = `${pos(q.answer)}%`;
      real.style.setProperty("--at", String(pos(q.answer)));
      el.classList.add("solved");
      clear();
      const origin = b > a ? ((q.answer - a) / (b - a)) * 100 : 50;
      band.animate([{ clipPath: `inset(0 ${100 - origin}% 0 ${origin}%)` }, { clipPath: "inset(0 0 0 0)" }], { duration: 520, easing: EASE });
      return q.why;
    }
    const wrongWay = (low) => (low ? q.low : q.high);
    const lead = (low) => (line ? WORDS.number[low ? "left" : "right"] : WORDS.number[low ? "low" : "high"]);
    draw();
    return {
      el, task: WORDS.task[line ? "line" : "number"],
      notes: [q.why, ...[true, false].map((low) => because(q, lead(low), wrongWay(low))), WORDS.number.hint],
      has: () => value !== null && value !== last,
      text: () => (value === null ? "" : text(value)),
      check() {
        last = value;
        if (Math.abs(value - q.answer) <= reach + 1e-9 * (hi - lo)) return { right: true, note: finish() };
        const low = value < q.answer;
        if (low) min = Math.max(min, value); else max = Math.min(max, value);
        tag.classList.add("missed");
        nudge(tag);
        draw();
        return { right: false, note: because(q, lead(low), wrongWay(low)) };
      },
      show: finish,
      help() {
        // Takes away the bigger part of what can't be right, up to halfway to the answer.
        const [below, above] = [q.answer - reach - min, max - reach - q.answer];
        return Math.max(below, above) < (hi - lo) * 0.08 ? null : () => {
          if (below > above) min += below * 0.6; else max -= above * 0.6;
          draw();
          return WORDS.number.hint;
        };
      },
      parts: () => ({ marker: tag, ...(done && { answer: real }) }),
      set({ value: v }) { if (typeof v === "number") put(between(v, lo, hi)); },
      sized: rule,
      focus: () => focusOn(tag),
    };
  }

  /* ---------- fill the gaps in a sentence or a formula ---------- */

  function filling(q, ctx) {
    const { make } = ctx;
    const { holed, wants, extra, rows } = holes(q.text);
    const same = (a, b) => plain(a).toLowerCase() === plain(b).toLowerCase();
    const tiles = P.shuffled([...wants.map((text) => ({ text })), ...q.extra.map((e) => ({ ...e, text: extra(e.text) }))], (t) => t.text + ctx.salt).map((t) => {
      const el = ctx.rich("button", "tile", t.text);
      el.type = "button";
      const ghost = ctx.rich("span", "tile ghost", t.text);
      ghost.setAttribute("aria-hidden", "true");
      return { ...t, el, nest: make("span", "nest", ghost, el), in: null };
    });
    // Every gap is as wide as the widest word, so its size gives nothing away.
    const gaps = wants.map((want, i) => {
      const el = make("span", "gap", ...tiles.map((t) => { const g = ctx.rich("span", "tile ghost", t.text); g.setAttribute("aria-hidden", "true"); return g; }));
      return { want, i, el, tile: null, got: false };
    });
    const bank = make("div", "bank", ...tiles.map((t) => t.nest));

    // The text is drawn with one character that stands for each gap, which then makes room for the gap itself: that way a gap can
    // stand anywhere in a formula, also above the line of a fraction. The rule keeps the height it needs in there.
    const roomy = P.splitText(holed).map((p) => {
      if (p.kind !== "maths") return p.kind === "bold" ? `**${p.text}**` : p.text;
      return `$\\displaystyle ${p.text.replace(/[\ua500-\ua510]/g, (c) => `{\\rule[-0.62em]{0pt}{1.95em}\\text{${c}}}`)}$`;
    }).join("");
    const sentence = ctx.rich("p", "sentence", roomy);
    for (const k of sentence.querySelectorAll(".katex-mathml")) if (/[\ua500-\ua510]/.test(k.textContent)) k.remove();
    const walker = document.createTreeWalker(sentence, NodeFilter.SHOW_TEXT);
    const texts = [];
    while (walker.nextNode()) texts.push(walker.currentNode);
    for (const node of texts) {
      if (!/[\ua500-\ua510]/.test(node.data)) continue;
      // The comma or the full stop after a gap stays with it, or it would begin the next line.
      node.replaceWith(...[...node.data.matchAll(/([\ua500-\ua510])([.,;:!?…。，、；：！？”’»)」』）]*)|[^\ua500-\ua510]+/g)].map(([text, hole, end]) =>
        (!hole ? text : end ? make("span", "joined", gaps[hole.charCodeAt(0) - HOLE].el, end) : gaps[hole.charCodeAt(0) - HOLE].el)));
    }
    // A sentence and its words share a left edge; a formula stands in the middle.
    const el = make("div", `filling${P.splitText(holed).filter((p) => p.kind !== "maths").map((p) => p.text).join("").trim().length > 16 ? " prose" : ""}`, sentence, bank);
    let active = null; // the gap they tapped, which the next word goes into
    let done = false;
    let fresh = false;

    function draw() {
      const next = active ?? gaps.find((g) => !g.tile);
      for (const g of gaps) {
        g.el.classList.toggle("full", !!g.tile);
        g.el.classList.toggle("open", !done && g === next && !g.tile);
        g.el.classList.toggle("got", g.got);
        if (g.tile) g.el.classList.remove("missed");
      }
      for (const t of tiles) t.el.className = `tile${t.in ? " in" : ""}${t.in?.got ? " got" : ""}${t.out || (done && !t.in) ? " aside" : ""}`;
    }
    const all = () => tiles.map((t) => t.el);
    function put(t, g) {
      if (done || t.in?.got || g?.got) return;
      const focused = document.activeElement === t.el;
      flip(all(), () => {
        const [there, from] = [g?.tile && g.tile !== t ? g.tile : null, t.in];
        if (from) from.tile = null;
        // Dropped on another word, the two change places.
        if (there) { there.in = from; if (from) { from.tile = there; from.el.append(there.el); } else there.nest.append(there.el); }
        t.in = g;
        if (g) { g.tile = t; g.el.append(t.el); } else t.nest.append(t.el);
      });
      active = null;
      fresh = true;
      draw();
      // What moves in the page loses the keyboard: it goes on to the next word, or stays with this one.
      if (focused) focusOn((g && gaps.some((x) => !x.tile) && tiles.find((x) => !x.in && !x.out)?.el) || t.el);
      ctx.changed();
    }
    const tap = (t) => (t.in ? put(t, null) : put(t, active ?? gaps.find((g) => !g.tile) ?? null));
    for (const t of tiles) {
      let grab = [0, 0];
      hold(t.el, {
        can: () => !done && !t.out && !t.in?.got,
        // Off the page while it's held, so nothing that scrolls cuts it off.
        start(down) {
          const b = t.el.getBoundingClientRect();
          grab = [down.clientX, down.clientY];
          t.el.classList.add("held");
          Object.assign(t.el.style, { left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px` });
        },
        move(_, __, e) {
          t.el.style.transform = `translate(${e.clientX - grab[0]}px, ${e.clientY - grab[1]}px)`;
          const over = nearest(e);
          for (const g of gaps) g.el.classList.toggle("over", g === over);
        },
        end(moved, e) {
          if (!moved) return tap(t);
          const over = e.type === "pointerup" ? nearest(e) : null;
          for (const g of gaps) g.el.classList.remove("over");
          // From where it was let go to where it belongs.
          const from = t.el.getBoundingClientRect();
          t.el.removeAttribute("style");
          t.el.classList.remove("held");
          if (over !== t.in) put(t, over);
          for (const a of t.el.getAnimations()) a.cancel();
          const to = t.el.getBoundingClientRect();
          t.el.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` }, { transform: "none" }], { duration: 220, easing: EASE });
        },
      });
      byKey(t.el, () => tap(t));
    }
    const nearest = (e) => gaps.find((g) => { const b = g.el.getBoundingClientRect(); return !g.got && e.clientX > b.left - 14 && e.clientX < b.right + 14 && e.clientY > b.top - 14 && e.clientY < b.bottom + 14; }) ?? null;
    for (const g of gaps) g.el.addEventListener("click", (e) => { if (done || g.tile || e.target.closest("button")) return; active = active === g ? null : g; draw(); });

    const finish = () => {
      flip(all(), () => {
        const free = [...tiles];
        for (const g of gaps) if (g.got) free.splice(free.indexOf(g.tile), 1);
        for (const g of gaps) {
          if (g.got) continue;
          const t = free.splice(free.findIndex((x) => same(x.text, g.want)), 1)[0];
          g.tile = t;
          g.got = true;
          g.el.append(t.el);
        }
        for (const t of tiles) { t.in = gaps.find((g) => g.tile === t) ?? null; if (!t.in) t.nest.append(t.el); }
      });
      done = true;
      active = null;
      draw();
      return q.why;
    };
    draw();
    return {
      el, task: WORDS.task[gaps.length > 1 ? "gaps" : "gap"],
      notes: [q.why, ...(rows.length ? [WORDS.gaps.swap] : []), ...tiles.map((t) => because(q, WORDS.gaps.wrong(plain(t.text)), t.why)), ...tiles.map((t) => because(q, WORDS.gaps.other(plain(t.text))))],
      has: () => fresh && gaps.every((g) => g.tile),
      text: () => gaps.map((g) => g.tile?.text ?? "…").join(", "),
      check() {
        fresh = false;
        const said = gaps.map((g) => g.tile.text);
        const also = swapped(gaps.map((g) => g.want), said, rows, same);
        if (q.any_order) gaps.forEach((g, i) => { g.want = also[i]; });
        // Only the order of words in a row is off. Whether it matters there, only the writer knows, so it's no wrong try.
        else if (gaps.some((g) => !same(g.tile.text, g.want)) && said.every((t, i) => same(t, also[i]))) {
          for (const g of gaps) g.got = same(g.tile.text, g.want);
          draw();
          return { right: false, nearly: true, note: WORDS.gaps.swap };
        }
        const off = gaps.filter((g) => !same(g.tile.text, g.want));
        for (const g of gaps) g.got = !off.includes(g);
        const parts = gaps.map((g, i) => ({ n: i + 1, said: g.tile.text, right: g.got }));
        if (!off.length) return { right: true, parts, note: finish() };
        const t = off[0].tile;
        // What doesn't fit goes back, and its gap stays marked until something else is in it.
        flip(all(), () => { for (const g of off) { g.tile.nest.append(g.tile.el); g.tile.in = null; g.tile = null; } });
        draw();
        for (const g of off) g.el.classList.add("missed");
        const elsewhere = gaps.some((g) => !g.got && same(g.want, t.text));
        return { right: false, parts, note: because(q, WORDS.gaps[elsewhere ? "other" : "wrong"](plain(t.text)), elsewhere ? null : t.why) };
      },
      show: finish,
      help() {
        const g = gaps.find((x) => !x.got && !(x.tile && same(x.tile.text, x.want)));
        if (!g) return null;
        // The last open gap is theirs: there a word goes that fits nowhere.
        if (gaps.filter((x) => !x.got).length < 2) {
          const spare = tiles.filter((x) => !x.out && !x.in && !wants.some((w) => same(w, x.text)));
          return spare.length < 2 ? null : () => {
            spare[0].out = true;
            spare[0].el.disabled = true;
            draw();
            return WORDS.gaps.out;
          };
        }
        return () => {
          const t = tiles.find((x) => same(x.text, g.want) && !x.in?.got && !(x.in && same(x.in.want, x.text)));
          put(t, g);
          g.got = true;
          draw();
          ctx.changed();
          return WORDS.gaps.hint(plain(g.want));
        };
      },
      parts: () => Object.fromEntries([["text", sentence], ...gaps.map((g, i) => [`gap${i + 1}`, g.el])]),
      set() {},
      focus: () => focusOn(tiles.find((t) => !t.in)?.el),
    };
  }

  /* ---------- point at the place in a drawing made from data ---------- */

  function pointing(q, ctx) {
    const { make } = ctx;
    const { x: [x0, x1], y: [y0, y1], shapes } = q.drawing;
    const ratio = (x1 - x0) / (y1 - y0);
    // The drawing is 1000 wide, whatever its own units, and as tall as its shape makes it.
    const k = 1000 / (x1 - x0);
    const at = ([x, y]) => [(x - x0) * k, (y1 - y) * k];
    const list = (points) => points.map((p) => at(p).map((n) => Number(n.toFixed(2))).join(" "));
    const art = svg("svg", { viewBox: `0 0 1000 ${1000 / ratio}`, "aria-hidden": "true" });
    const paper = make("div", "paper", art);
    paper.style.setProperty("--ratio", String(ratio));
    const name = (text, [x, y], cls = "") => {
      const t = ctx.rich("span", `name ${cls}`, text);
      t.style.left = `${((x - x0) / (x1 - x0)) * 100}%`;
      t.style.top = `${((y1 - y) / (y1 - y0)) * 100}%`;
      paper.append(t);
      return t;
    };
    for (const s of shapes) {
      if (s.rect) {
        const [x, y, w, h] = s.rect;
        const [px, py] = at([x, y + h]);
        art.append(svg("rect", { class: "solid", x: px, y: py, width: Math.abs(w) * k, height: Math.abs(h) * k, rx: Math.min(10, Math.abs(w) * k * 0.1, Math.abs(h) * k * 0.1) }));
        if (s.label) name(s.label, [x + w / 2, y + h / 2]);
      } else if (s.circle) {
        const [x, y, r] = s.circle;
        const [cx, cy] = at([x, y]);
        art.append(svg("circle", { class: "solid", cx, cy, r: Math.abs(r) * k }));
        if (s.label) name(s.label, [x, y]);
      } else if (s.area) {
        art.append(svg("path", { class: "solid", d: `M${list(s.area).join("L")}Z` }));
        if (s.label) name(s.label, [0, 1].map((i) => s.area.reduce((sum, p) => sum + p[i], 0) / s.area.length));
      } else if (s.line || s.curve) {
        const points = s.line ?? s.curve;
        art.append(svg("path", { class: "stroke", d: s.line ? `M${list(points).join("L")}` : smooth(points.map(at)) }));
        if (s.label) name(s.label, points.at(-1), points.at(-1)[0] > x0 + (x1 - x0) * 0.75 ? "above left" : "above");
      } else if (s.arrow) {
        const [a, b] = s.arrow.map(at);
        const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const neck = [b[0] - ((b[0] - a[0]) / long) * 20, b[1] - ((b[1] - a[1]) / long) * 20];
        art.append(svg("path", { class: "stroke", d: `M${a.join(" ")}L${neck.join(" ")}` }), svg("polygon", { class: "head", points: P.arrowHead(...a, ...b, 30).map((p) => p.join(",")).join(" ") }));
        if (s.label) name(s.label, [(s.arrow[0][0] + s.arrow[1][0]) / 2, (s.arrow[0][1] + s.arrow[1][1]) / 2], Math.abs(b[1] - a[1]) > Math.abs(b[0] - a[0]) ? "beside" : "above");
      } else if (s.text) name(s.text[2], [s.text[0], s.text[1]]);
    }
    const shade = make("div", "shade");
    const pin = make("button", "pin", make("span"));
    pin.type = "button";
    pin.setAttribute("role", "slider");
    pin.setAttribute("aria-label", WORDS.task.place);
    paper.append(shade, pin);
    const el = make("div", "stage", paper);
    let spot = null; // where the pin stands, in the drawing's own units
    let done = false;
    let fresh = false;

    function draw() {
      const p = spot ?? [(x0 + x1) / 2, (y0 + y1) / 2];
      pin.style.left = `${((p[0] - x0) / (x1 - x0)) * 100}%`;
      pin.style.top = `${((y1 - p[1]) / (y1 - y0)) * 100}%`;
      pin.classList.toggle("away", !spot);
      pin.setAttribute("aria-valuetext", spot ? spot.map((n) => P.fmt(n)).join(", ") : "?");
    }
    function put(p, drop) {
      if (done) return;
      spot = [between(p[0], x0, x1), between(p[1], y0, y1)];
      fresh = true;
      pin.classList.remove("missed");
      draw();
      if (drop) pin.animate([{ translate: "0 -1.1em", opacity: 0.3 }, { translate: "0 0", opacity: 1 }], { duration: 200, easing: "cubic-bezier(0.3, 0, 0.6, 1)" });
      ctx.changed();
    }
    const fromPointer = (e, drop) => { const b = paper.getBoundingClientRect(); put([x0 + ((e.clientX - b.left) / b.width) * (x1 - x0), y1 - ((e.clientY - b.top) / b.height) * (y1 - y0)], drop === true); };
    paper.addEventListener("pointerdown", (e) => {
      if (done || !e.isPrimary || e.button !== 0) return;
      e.preventDefault();
      paper.setPointerCapture(e.pointerId);
      focusOn(pin);
      fromPointer(e, true);
      const stop = () => { paper.removeEventListener("pointermove", fromPointer); paper.removeEventListener("pointerup", stop); paper.removeEventListener("pointercancel", stop); };
      paper.addEventListener("pointermove", fromPointer);
      paper.addEventListener("pointerup", stop);
      paper.addEventListener("pointercancel", stop);
    });
    pin.addEventListener("keydown", (e) => {
      const by = ARROWS[e.key];
      if (!by) return;
      e.preventDefault();
      const [px, py] = spot ?? [(x0 + x1) / 2, (y0 + y1) / 2];
      const step = (x1 - x0) / (e.shiftKey ? 100 : 40);
      put(spot ? [px + by[0] * step, py + by[1] * step] : [px, py]);
    });
    /** The places that count light up where they are, with their names. */
    function finish() {
      done = true;
      shade.style.display = "none";
      for (const s of q.spots.filter((x) => x.right)) {
        const [cx, cy] = at(s.at);
        const ring = svg("circle", { class: "goal", cx, cy, r: s.r * k });
        art.append(ring);
        ring.animate([{ opacity: 0, r: `${s.r * k * 0.3}px` }, { opacity: 1, r: `${s.r * k}px` }], { duration: 420, easing: EASE });
        if (s.name) name(s.name, [s.at[0], s.at[1] - s.r], "goal under");
      }
      pin.classList.add("rest");
      if (!spot) pin.style.display = "none";
      return q.why;
    }
    draw();
    return {
      el, fill: true, task: WORDS.task.place,
      notes: [q.why, because(q, WORDS.place.off(`${WORDS.place.right}${WORDS.place.and}${WORDS.place.down}`)), ...q.spots.map((s) => s.why ?? "")],
      has: () => fresh,
      text() {
        if (!spot) return "";
        const { spot: hit, ways } = judgePlace(spot, q.spots);
        if (hit?.name || !ways) return hit?.name ?? "";
        const back = { up: "down", down: "up", left: "right", right: "left" };
        return WORDS.place.too(ways.map((w) => WORDS.place[back[w]]).join(WORDS.place.and));
      },
      /** How the review leads up to it. */
      lead: () => WORDS.end[judgePlace(spot, q.spots).spot?.name ? "pointedAt" : "pointed"],
      check() {
        fresh = false;
        const { right, spot: hit, near, ways } = judgePlace(spot, q.spots);
        if (right) return { right: true, note: finish() };
        pin.classList.add("missed");
        nudge(pin);
        const way = ways.map((w) => WORDS.place[w]).join(WORDS.place.and);
        return { right: false, note: hit?.why ?? because(q, WORDS.place[near ? "near" : "off"](way)) };
      },
      show: finish,
      help() {
        if (shade.style.width || shade.style.height) return null;
        // The half that holds no right place, across the way it is furthest from the middle.
        const right = q.spots.filter((s) => s.right).map((s) => [(s.at[0] - x0) / (x1 - x0), (y1 - s.at[1]) / (y1 - y0)]);
        const halves = [
          { free: right.every((p) => p[0] > 0.55), style: { left: 0, top: 0, width: "50%", height: "100%" } }, { free: right.every((p) => p[0] < 0.45), style: { right: 0, top: 0, width: "50%", height: "100%" } },
          { free: right.every((p) => p[1] > 0.55), style: { left: 0, top: 0, width: "100%", height: "50%" } }, { free: right.every((p) => p[1] < 0.45), style: { left: 0, bottom: 0, width: "100%", height: "50%" } },
        ];
        const half = halves.find((h) => h.free);
        return half ? () => { Object.assign(shade.style, half.style); return WORDS.place.hint; } : null;
      },
      parts: () => ({ drawing: paper, pin }),
      set() {},
      focus: () => focusOn(pin),
    };
  }
  /** A smooth line through points: each is met going the way from the one before to the one after. */
  function smooth(points) {
    let d = `M${points[0].join(" ")}`;
    for (let i = 0; i < points.length - 1; i++) {
      const [a, b, c, e] = [points[i - 1] ?? points[i], points[i], points[i + 1], points[i + 2] ?? points[i + 1]];
      d += `C${b[0] + (c[0] - a[0]) / 6} ${b[1] + (c[1] - a[1]) / 6} ${c[0] - (e[0] - b[0]) / 6} ${c[1] - (e[1] - b[1]) / 6} ${c[0]} ${c[1]}`;
    }
    return d;
  }

  /* ---------- find the mistake ---------- */

  function spotting(q, ctx) {
    const { make } = ctx;
    const items = q.lines.map((l, i) => {
      const words = make("span", "words", ctx.rich("span", "said-line", l.text), l.wrong && l.fix ? ctx.rich("span", "fix", l.fix) : null);
      const el = make("button", "row", make("span", "nth", String(i + 1)), words);
      el.type = "button";
      return { ...l, n: i + 1, el, how: null };
    });
    const el = make("div", "sheet", ...items.map((l) => l.el));
    const wrong = items.find((l) => l.wrong);
    let on = null;
    let done = false;
    let fresh = false;
    function draw() {
      for (const l of items) {
        l.el.className = `row ${l.how ?? (l === on ? "on" : "")}`;
        l.el.setAttribute("aria-pressed", String(l === on));
      }
    }
    function pick(l) {
      if (done) return l.why && ctx.say(l.wrong ? "good" : "plain", l.why);
      if (l.how) return ctx.say(l.how === "fine" ? "miss" : "plain", l.why ?? WORDS.mistake.fine);
      on = l;
      fresh = true;
      draw();
      ctx.changed();
    }
    for (const l of items) l.el.addEventListener("click", () => pick(l));
    const finish = () => { done = true; on = null; wrong.how = "found"; draw(); return q.why; };
    draw();
    return {
      el, task: WORDS.task.mistake,
      notes: [q.why, WORDS.mistake.hint, ...items.map((l) => l.why ?? because(q, WORDS.mistake.fine))],
      has: () => fresh,
      text: () => (on ? `(${on.n}) ${on.text}` : ""),
      check() {
        fresh = false;
        if (on.wrong) return { right: true, note: finish() };
        const l = on;
        l.how = "fine";
        on = null;
        nudge(l.el);
        draw();
        return { right: false, note: l.why ?? because(q, WORDS.mistake.fine) };
      },
      show: finish,
      help() {
        const open = items.filter((l) => !l.how && !l.wrong && l !== on);
        return open.length < 2 ? null : () => { open[Math.floor(open.length / 2)].how = "out"; draw(); return WORDS.mistake.hint; };
      },
      parts: () => Object.fromEntries(items.map((l) => [`line${l.n}`, l.el])),
      set({ pick: n }) { const l = items[Math.round(n) - 1]; if (l && !l.how && !done) pick(l); },
      focus: () => focusOn(items.find((l) => !l.how)?.el),
    };
  }

  const VIEWS = { one: options, many: options, order: ordering, match: matching, type: typing, number: scale, gaps: filling, place: (q, ctx) => (q.line ? scale : pointing)(q, ctx), mistake: spotting };

  /* ================================================================================================================
     The quiz around them.
     ================================================================================================================ */

  /** Its own mark, which the spec can replace with one of the same id. The note is his, never the student's. */
  const DONE = { id: "done", when: null, note: "They finished the quiz: {outcome}. Missed at the first try: {missed}." };

  function build(host, spec) {
    const { make, tex } = host;
    const rich = (tag, cls, text) => { const e = make(tag, cls); tex(e, text); return e; };
    const button = (cls, words, fn) => { const b = make("button", cls, words); b.type = "button"; b.addEventListener("click", (e) => { if (b.getAttribute("aria-disabled") !== "true") fn(e); }); return b; };
    host.marks([DONE]);

    /** Per question: the first answer of all, and how it went in this round. */
    const records = spec.data.questions.map((q, i) => ({
      n: i + 1, q: { ...q, type: q.type ?? "one" }, first: null, fixed: false, // for good
      done: false, right: false, sure: null, tries: 0, hints: 0, shown: false, // this round
    }));
    let list = records; // the ones this round asks
    let round = 1;
    let now = records[0];
    let view = null;
    let phase = "ask"; // ask, answered, or end (the review)
    let sized = false;

    const far = make("div", "far", ...records.map(() => make("i")));
    far.setAttribute("role", "img");
    const zone = make("div", "zone");
    const asked = make("p", "question");
    asked.tabIndex = -1;
    const body = make("div", "top", make("div", "page", far, asked, zone));
    sheet = { el: body, frame: host.frame, unframe: host.unframe };
    const note = make("p", "note");
    const spare = make("div", "spare");
    spare.setAttribute("aria-hidden", "true");
    const lines = make("div", "lines", spare, note);
    note.setAttribute("aria-live", "polite");
    // "Show the answer" can turn up right under the finger that pressed "Check", and the second half of a double click isn't a wish to see it.
    const [hint, show, again] = [button("btn quiet", WORDS.hint, () => giveHint()), button("btn quiet", WORDS.show, (e) => { if (e.detail < 2) showAnswer(); }), button("btn quiet", WORDS.again, () => restart())];
    const [unsure, sure, check, next, redo] = [
      button("btn half", WORDS.unsure, () => judge(false)), button("btn half", WORDS.sure, () => judge(true)), button("btn", WORDS.check, () => judge(null)),
      button("btn", WORDS.next, () => goOn()), button("btn", "", () => redoMissed()),
    ];
    const floor = make("footer", "floor", make("div", "page", lines, make("div", "ways", make("div", "aside", hint, show, again), make("div", "on", unsure, sure, check, next, redo))));
    const main = make("main", "quiz", body, floor);
    document.body.append(main);

    /* ---------- the floor ---------- */

    function say(tone, text) {
      floor.dataset.tone = tone;
      tex(note, text);
      note.getAnimations().forEach((a) => a.cancel());
      if (sized) note.animate([{ opacity: 0, translate: "0 0.3em" }, { opacity: 1, translate: "0 0" }], { duration: 220, easing: EASE });
    }
    /** Room for the longest line this question can come to. */
    const reserve = (texts) => spare.replaceChildren(...[...new Set(texts.filter(Boolean))].map((t) => rich("p", "note", t)));
    const only = (...shown) => { for (const b of [hint, show, again, unsure, sure, check, next, redo]) b.hidden = !shown.includes(b); };
    const canCheck = (yes) => { for (const b of [unsure, sure, check]) b.setAttribute("aria-disabled", String(!yes)); };

    /** Which ways on there are now. */
    function ways() {
      if (phase === "end") {
        const missed = stillMissed();
        redo.textContent = WORDS.missed(missed.length);
        return only(again, ...(missed.length ? [redo] : []));
      }
      if (phase === "answered") {
        next.textContent = list.some((r) => !r.done) ? WORDS.next : WORDS.review;
        return only(next);
      }
      // How sure they are is asked once, with the first answer: after a try they know how it went.
      const first = round === 1 && now.tries === 0 && now.sure === null;
      only(...(now.helps ? [hint] : []), ...(now.tries || now.close ? [show] : []), ...(first ? [unsure, sure] : [check]));
      hint.setAttribute("aria-disabled", String(!nextHint()));
      canCheck(view.has());
    }

    function bars() {
      far.hidden = records.length < 2;
      records.forEach((r, i) => {
        const cls = r.done ? (r.right ? "done" : "missed") : r === now && phase !== "end" ? "now" : !list.includes(r) ? "done" : "";
        far.children[i].className = cls;
      });
      far.setAttribute("aria-label", WORDS.progress(now.n, records.length));
    }

    /* ---------- what he reads, and what he can point at ---------- */

    const stillMissed = () => records.filter((r) => r.first && !r.first.right && !r.fixed);
    function outcome() {
      const right = records.filter((r) => r.first?.right).length;
      if (round === 1) return `${right} of ${records.length} right at the first try`;
      return `they did the missed ones again, ${list.filter((r) => r.right).length} of ${list.length} right this time`;
    }
    function tell() {
      const flat = (s) => clip(plain(s), 180);
      host.state({
        question: now.n, questions: records.length,
        answered: records.filter((r) => r.first).length, right: records.filter((r) => r.first?.right).length,
        done: list.every((r) => r.done),
        answer: phase === "end" ? "" : flat(view?.text() ?? ""), sure: now.sure === null ? "" : now.sure ? "sure" : "not sure",
        ...Object.fromEntries(records.map((r) => [`q${r.n}`, recordText(r)])),
        tries: now.tries, hints: now.hints,
        sure_misses: records.filter((r) => r.first && !r.first.right && r.first.sure === true).length,
        missed: missedText(records), outcome: outcome(),
      });
    }
    function point() {
      const at = { question: asked, note, ...(phase === "end" ? Object.fromEntries([...zone.querySelectorAll("[data-n]")].map((e) => [`q${e.dataset.n}`, e])) : view?.parts()) };
      host.parts(Object.fromEntries(Object.entries(at).map(([name, e]) => { const b = e.getBoundingClientRect(); return [name, { x: b.x, y: b.y, w: b.width, h: b.height }]; })));
    }
    /** After anything changed: the ways on, the bars, his state, and where things are, also once they have come to rest. */
    function refresh() {
      ways();
      bars();
      tell();
      point();
      const moving = zone.getAnimations({ subtree: true });
      if (moving.length) Promise.allSettled(moving.map((a) => a.finished)).then(point);
    }

    /* ---------- the size of the type ---------- */

    // The runtime makes the type as big as lets everything fit, up to its own best size. From there the quiz goes both ways:
    // in a big box its type grows a little more, as far as it all still fits, so the question fills the room it was given;
    // in a box too small for legible type it stops shrinking, and the question scrolls while the floor stays.
    const SMALLEST = 0.8;
    const LEGIBLE = 12; // px: a word that would need smaller type to stay whole breaks instead
    const BIGGEST = 1.22;
    let fitting = false;
    const grow = (k) => main.style.setProperty("--k", String(k));
    const over = () => [main, body].some((e) => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1);
    function fit() {
      if (fitting) return;
      fitting = true;
      // What is still sliding in would count as too wide, and the type would shrink for it and stay small.
      for (const moving of main.getAnimations({ subtree: true })) moving.finish();
      main.classList.add("fitting"); // everything that comes later counts as there
      ways();
      if (phase === "ask") only(...(now.helps ? [hint] : []), ...(round === 1 ? [unsure, sure] : [show, check])); // the longest row to come
      grow(1);
      main.classList.remove("short", "tight");
      const sizeAt = (height) => { main.style.height = height; host.fit(); return host.rem(); };
      let best = sizeAt("99999px");
      if (best < LEGIBLE) { main.classList.add("tight"); best = sizeAt("99999px"); }
      let got = sizeAt("");
      // The review is read from top to bottom anyway, so it keeps the size the questions had.
      const least = best * (phase === "end" ? 1 : SMALLEST);
      if (got < least) { main.classList.add("short"); got = sizeAt(""); }
      if (got < least) grow(least / got);
      else {
        for (let k = Math.min(BIGGEST, window.innerWidth / (40 * got), window.innerHeight / (25 * got)); k > 1.02; k -= 0.04) {
          grow(k);
          if (!over()) break;
          grow(1);
        }
      }
      main.classList.remove("fitting");
      ways();
      view?.sized?.();
      fitting = false;
      goesOn();
      if (sized) point();
    }
    host.onSize(fit);
    /** A shade over the floor's edge says that there is more under it. */
    const goesOn = () => main.classList.toggle("more", body.scrollTop + body.clientHeight < body.scrollHeight - 4);
    body.addEventListener("scroll", () => { goesOn(); point(); }, { passive: true });

    /** Where not everything fits, what was just judged comes into sight above the line that says why. */
    function look() {
      if (!main.classList.contains("short")) return;
      const at = zone.querySelector(phase === "answered" ? ".pick.got, .row.found, .ruler, .paper, .typed, .bank" : ".missed, .fine");
      at?.scrollIntoView({ block: "center", behavior: "smooth" });
    }

    /* ---------- asking ---------- */

    function open(r, { come = true } = {}) {
      now = r;
      phase = r.done ? "answered" : "ask";
      const ctx = {
        make, rich, say: (tone, text) => say(tone, text),
        salt: round > 1 ? `·${round}` : "",
        changed: () => { if (phase === "ask" && view) refresh(); },
        enter: () => judge(null),
      };
      view = null;
      const v = VIEWS[r.q.type](r.q, ctx);
      view = v;
      now.helps ??= !!nextHint(); // some questions have none to give, and then there's no button for it
      asked.hidden = false;
      tex(asked, r.q.question);
      zone.className = `zone ${r.q.type}${v.fill ? " fill" : ""}`;
      zone.replaceChildren(v.el);
      main.classList.remove("ended");
      reserve([v.task, r.q.hint, ...v.notes]);
      if (r.done) say(r.right ? "good" : "plain", v.show());
      else say("idle", v.task);
      fit();
      body.scrollTop = 0;
      if (come) for (const e of [asked, zone]) e.animate([{ opacity: 0, translate: "1.2em 0" }, { opacity: 1, translate: "0 0" }], { duration: TRAVEL, easing: EASE, fill: "backwards" });
      refresh();
      // What had the keyboard is gone, with the question before it.
      if (sized) { if (r.done) focusOn(next); else view.focus(); }
    }

    function judge(isSure) {
      if (phase !== "ask" || !view.has()) return;
      if (round === 1 && now.tries === 0 && now.sure === null) now.sure = isSure;
      const was = { text: view.text(), brief: view.brief?.(), lead: view.lead?.() };
      const result = view.check();
      if (now.q.hint && result.note.includes(now.q.hint)) now.told = true;
      if (result.nearly) {
        now.close = true;
        say("nearly", result.note);
        refresh();
        view.focus();
        return;
      }
      // The first answer that was judged is the one that counts, with how sure they were of it.
      if (!now.first && round === 1) now.first = { text: plain(was.brief || was.text), rich: was.brief || was.text, right: result.right, sure: now.sure, hinted: now.hints > 0, shown: false, lead: was.lead };
      now.tries++;
      keep(result, was.text);
      if (result.right || result.ends) {
        now.right = result.right && now.tries === 1 && !now.shown;
        settle(result.right ? "good" : "miss", result.note);
      } else {
        say("miss", result.note);
        refresh();
        look();
        view.focus();
      }
    }

    /**
     * This try, for what they know (host.tried): the question itself, or where it asks several things at once the first of them
     * they got wrong, and then the same one at every try.
     */
    function keep({ right, parts }, text) {
      const how = { sure: now.sure, helped: now.hints > 0 };
      if (!parts) return host.tried(`q${now.n}`, { picked: text || null, right, ...how });
      now.part ??= (parts.find((p) => !p.right) ?? parts[0]).n;
      const part = parts.find((p) => p.n === now.part);
      host.tried(`q${now.n}.${part.n}`, { picked: part.said, right: part.right, ...how });
    }

    function settle(tone, text) {
      now.done = true;
      phase = "answered";
      if (round > 1 && now.right) now.fixed = true;
      say(tone, text);
      refresh();
      focusOn(next);
      look();
      // Every question has its answer: he hears of it now, while the last reason is still there to talk about.
      if (list.every((r) => r.done)) host.mark("done");
    }

    /** What the next hint is: the writer's own first, two at most. null: there is none left, and "Hint" is off. */
    const nextHint = () => (now.hints > 1 ? null : now.hints === 0 && now.q.hint && !now.told ? () => now.q.hint : view.help());
    function giveHint() {
      const give = phase === "ask" ? nextHint() : null;
      if (!give) return;
      now.hints++;
      say("plain", give());
      refresh();
    }

    function showAnswer(byThem = true) {
      if (phase !== "ask") return;
      if (!now.first && round === 1) now.first = { text: "", rich: "", right: false, sure: null, hinted: now.hints > 0, shown: true };
      now.shown = true;
      // They didn't know it. After a try that's known already, and when he shows it, it says nothing about them.
      if (byThem && !now.tries) keep({ right: false, parts: ["match", "gaps", "order"].includes(now.q.type) ? [{ n: now.part ?? 1, said: null, right: false }] : null }, null);
      settle("plain", view.show());
    }

    function goOn() {
      if (phase !== "answered") return;
      const from = list.indexOf(now);
      const todo = [...list.slice(from + 1), ...list.slice(0, Math.max(0, from))].find((r) => !r.done);
      if (!todo) return end();
      open(todo);
    }

    const fresh = (r) => Object.assign(r, { done: false, right: false, sure: null, tries: 0, hints: 0, shown: false, close: false, told: false });
    function restart() {
      for (const r of records) Object.assign(fresh(r), { first: null, fixed: false });
      round = 1;
      list = records;
      open(records[0]);
    }
    function redoMissed() {
      const missed = stillMissed();
      if (!missed.length) return;
      round++;
      list = missed.map(fresh);
      open(list[0]);
    }

    /* ---------- the end: what they said, what it is, and why ---------- */

    const names = (rs) => { const n = rs.map((r) => r.n); return n.length === 1 ? WORDS.end.question(n[0]) : WORDS.end.questions(`${n.slice(0, -1).join(", ")} & ${n.at(-1)}`); };

    function seen(r) {
      const W = WORDS.end;
      const { first, q } = r;
      const right = first.right;
      const why = q.why ?? inOne((q.options ?? []).filter((o) => o.right).map((o) => o.why));
      const real = truth(q);
      const how = first.sure === null ? "" : first.sure ? W.wasSure : W.wasNot;
      const row = make("li", `seen ${right ? "right" : r.fixed ? "fixed" : "missed"}`, make("span", "sign"), make("div", "about",
        make("p", "ask", records.length > 1 ? make("span", "nth", `${r.n}`) : null, rich("span", null, q.question)),
        right ? null : make("p", "mine", first.shown ? W.shown : make("span", null, first.lead ?? W.said, " ", rich("mark", "you", first.rich), how ? ` ${how}` : "")),
        real ? make("p", "truth", right ? null : make("span", null, W.is, " "), rich("b", null, real), right && first.sure === false ? make("span", null, ` ${W.unsure}`) : null) : null,
        rich("p", "why", why),
        r.fixed ? make("p", "later", W.fixed) : null,
      ));
      row.dataset.n = String(r.n);
      return row;
    }

    function end() {
      const W = WORDS.end;
      phase = "end";
      const all = records.length;
      const right = records.filter((r) => r.first?.right).length;
      const missed = stillMissed();
      view = null;
      main.classList.add("ended");
      tex(asked, round > 1 ? W.redone(list.filter((r) => r.right).length, list.length) : right === all ? W.all(all) : W.some(right, all));
      zone.className = "zone review";
      zone.replaceChildren(make("ol", "seen-all", ...records.filter((r) => r.first).map(seen)));
      const sureMissed = missed.filter((r) => r.first.sure === true);
      const lucky = records.filter((r) => r.first?.right && r.first.sure === false);
      const text = round > 1 ? (missed.length ? W.redo : W.good)
        : sureMissed.length ? W.sureMissed(names(sureMissed)) : missed.length ? W.plain : lucky.length ? W.unsureRight(names(lucky)) : W.good;
      reserve([text]);
      say(round === 1 && right === all ? "good" : "plain", text);
      fit();
      body.scrollTop = 0;
      zone.querySelectorAll(".seen").forEach((e, i) => e.animate([{ opacity: 0, translate: "0 0.5em" }, { opacity: 1, translate: "0 0" }], { duration: TRAVEL, delay: 60 * i, easing: EASE, fill: "backwards" }));
      refresh();
      focusOn(asked); // the arrow keys read on from here
    }

    /* ---------- his hands ---------- */

    host.action("check", () => judge(null));
    host.action("hint", giveHint);
    host.action("show", () => showAnswer(false));
    host.action("next", goOn);
    host.action("again", restart);
    host.action("missed", () => { if (phase === "end" || list.every((r) => r.done)) redoMissed(); });
    host.onSet((v) => {
      if (typeof v.question === "number") {
        const r = records[between(Math.round(v.question), 1, records.length) - 1];
        if (r !== now || phase === "end") open(r);
      }
      if ((typeof v.pick === "number" || typeof v.value === "number") && phase === "ask") view.set(v);
    });

    open(now, { come: false });
    host.fit(main, body);
    sized = true;
    point();
    host.ready();
  }

  build.logic = logic;
  (window.widgetKinds ??= {}).quiz = build;
})();
