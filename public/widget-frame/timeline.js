// The widget kind "timeline" (lib/widgets/kinds/timeline.ts). What happened when, on a line to scale: they walk along it, open
// what happened, and place events themselves.
//
// The line is a ruler: every light or dark piece of it is the same length of time, so a distance on it can be trusted, and a
// long empty stretch that would squeeze the rest is torn out where everyone can see it, with how long it was written in the
// tear. A yellow tape on the ruler measures the way from one event to the next, or how long a period lasted. The names
// stand above it on poles that fan out where events are close, so they never touch; in a narrow box all of it runs downwards
// and an event opens in the list itself.
// Practice: with events still to place, the line only keeps the order, evenly spread, with a gap between any two. They are
// judged by that order; when the last one is in, the line stretches to its true lengths in front of them.
(() => {
  "use strict";
  const P = window.widgetPure;

  /* ======================= what only computes (tests/widgets/timeline.test.ts) ======================= */

  const DAY = 864e5;
  const YEAR = 365.2425 * DAY;
  function utc(y, m = 1, d = 1) {
    const date = new Date(0);
    date.setUTCFullYear(y, m - 1, d);
    return date.getTime();
  }

  const middle = (list) => { const s = [...list].sort((a, b) => a - b); return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2; };

  /**
   * From time to pixels. True to scale, but for empty stretches (no event, no period) that would squeeze everything else:
   * as long as half of the other distances come out smaller than `least`, the longest empty one is torn, and takes `tear`
   * pixels with a `lead` of true length on both sides. `pieces` says which part of the ruler is which, and a torn one the
   * times it lies between (`from`, `to`).
   */
  function makeScale(times, covers, length, { tear = 90, lead = 14, least = 26 } = {}) {
    const ts = [...new Set(times)].sort((a, b) => a - b);
    const gaps = ts.slice(1).map((to, i) => ({ from: ts[i], to, size: to - ts[i], empty: !covers.some(([a, b]) => a < to && b > ts[i]) }));
    const cut = new Set();
    const each = tear + 2 * lead;
    const perTime = () => (length - cut.size * each) / gaps.reduce((s, g) => s + (cut.has(g) ? 0 : g.size), 0);
    for (;;) {
      const k = perTime();
      const left = gaps.filter((g) => !cut.has(g));
      const longest = left.filter((g) => g.empty).sort((a, b) => b.size - a.size)[0];
      const others = left.filter((g) => g !== longest);
      if (!longest || others.length < 2) break;
      if (middle(others.map((g) => g.size)) * k >= least) break;
      if (longest.size * k < each * 1.5 || (cut.size + 1) * each > length * 0.62) break;
      cut.add(longest);
    }
    const k = gaps.length ? perTime() : length / DAY;
    const pieces = [];
    let x = 0;
    const add = (t0, t1, width, gap = null) => {
      const last = pieces.at(-1);
      if (last && !gap && !last.torn) Object.assign(last, { t1, x1: x + width });
      else pieces.push({ t0, t1, x0: x, x1: x + width, torn: gap !== null, ...(gap && { from: gap.from, to: gap.to }) });
      x += width;
    };
    for (const g of gaps) {
      if (!cut.has(g)) { add(g.from, g.to, g.size * k); continue; }
      add(g.from, g.from + lead / k, lead);
      add(g.from + lead / k, g.to - lead / k, tear, g);
      add(g.to - lead / k, g.to, lead);
    }
    if (!pieces.length) pieces.push({ t0: ts[0] ?? 0, t1: ts[0] ?? 0, x0: 0, x1: 0, torn: false });
    const [first, last] = [pieces[0], pieces.at(-1)];
    const at = (t) => {
      if (t <= first.t0) return (t - first.t0) * k;
      const p = pieces.find((q) => t <= q.t1);
      if (!p) return last.x1 + (t - last.t1) * k;
      return p.x0 + ((t - p.t0) / (p.t1 - p.t0)) * (p.x1 - p.x0);
    };
    /** Back from pixels to time. */
    const time = (x) => {
      if (x <= first.x0) return first.t0 + (k ? x / k : 0);
      const p = pieces.find((q) => x <= q.x1);
      if (!p) return last.t1 + (k ? (x - last.x1) / k : 0);
      return p.t0 + ((x - p.x0) / (p.x1 - p.x0 || 1)) * (p.t1 - p.t0);
    };
    return { k, pieces, at, time };
  }

  /**
   * What is going on under the hand at `u` pixels: a moment close by, else the period it stands in (of several the one that
   * began last), else whatever is nearest. `at` is the scale's.
   */
  function goingOn(events, at, u, near) {
    const far = (e) => Math.abs(at(e.t) - u);
    const nearest = (list, d) => list.reduce((a, e) => (a === null || d(e) < d(a) - 0.01 ? e : a), null);
    const moment = nearest(events.filter((e) => e.end === null), far);
    if (moment && far(moment) <= near) return moment;
    const inside = events.filter((e) => e.end !== null && at(e.t) <= u && at(e.end) >= u);
    if (inside.length) return inside.reduce((a, e) => (e.t >= a.t ? e : a));
    return nearest(events, (e) => (e.end === null ? far(e) : Math.min(far(e), Math.abs(at(e.end) - u))));
  }

  const STEPS = [
    ...[1, 2, 5, 10, 15, 30].map((n) => ({ of: "second", n, size: n * 1e3 })),
    ...[1, 2, 5, 10, 15, 30].map((n) => ({ of: "minute", n, size: n * 6e4 })),
    ...[1, 2, 3, 6, 12].map((n) => ({ of: "hour", n, size: n * 36e5 })),
    ...[1, 2, 7, 14].map((n) => ({ of: "day", n, size: n * DAY })),
    ...[1, 2, 3, 6].map((n) => ({ of: "month", n, size: (n * YEAR) / 12 })),
    ...[1, 2, 5].flatMap((m) => [1, 10, 100, 1000, 10000].map((p) => ({ of: "year", n: m * p, size: m * p * YEAR }))).sort((a, b) => a.n - b.n),
  ];
  const FINE = ["second", "minute", "hour", "day", "month", "year"];
  /** Ticks of the calendar: the finest step at least `room` pixels apart, never finer than the dates themselves (`exact`). */
  function calendarStep(k, room, exact) {
    const finest = exact === "minute" ? "minute" : exact ?? "year";
    const can = STEPS.filter((s) => FINE.indexOf(s.of) >= FINE.indexOf(finest));
    return can.find((s) => s.size * k >= room) ?? can.at(-1);
  }
  /** The tick number `i` of a step. A year is counted as it's written: 100 BC, then AD 1, then 100. */
  function calendarTick(step, i) {
    if (step.of === "year") {
      const y = i * step.n;
      if (y === 0) return step.n === 1 ? null : { t: utc(1), year: 1 };
      return { t: utc(y < 0 ? y + 1 : y), year: y };
    }
    if (step.of === "month") return { t: utc(Math.floor((i * step.n) / 12), (((i * step.n) % 12) + 12) % 12 + 1), month: true };
    // Weeks start on a Monday.
    return { t: i * step.size + (step.of === "day" && step.n % 7 === 0 ? 4 * DAY : 0) };
  }
  function calendarTicks(step, t0, t1) {
    const guess = (t) => (step.of === "year" ? new Date(t).getUTCFullYear() / step.n : step.of === "month" ? (new Date(t).getUTCFullYear() * 12 + new Date(t).getUTCMonth()) / step.n : t / step.size);
    const out = [];
    for (let i = Math.floor(guess(t0)) - 2; out.length < 400; i++) {
      const tick = calendarTick(step, i);
      if (!tick || tick.t < t0) continue;
      if (tick.t > t1) break;
      out.push({ i, ...tick });
    }
    return out;
  }

  /**
   * Where labels stand so that none touches another. Each hangs like a flag, from its pole at p to p + its size. Poles keep
   * the order of the events; a pole may pass beside lower flags, never through one. For each number of tiers up to `most` it
   * gives the poles nearest to where the events are: `p`, `tier` (0 is the lowest) and `shift`, the longest way a pole moved.
   */
  function flags(xs, sizes, length, { gap = 10, least = 9, most = 5 } = {}) {
    const n = xs.length;
    const out = [];
    for (let tiers = 1; tiers <= Math.max(1, Math.min(most, n)); tiers++) {
      for (const restart of tiers > 1 ? [true, false] : [true]) {
        // From the right: a flag that would hang over a pole goes above it. Past the top it starts again from the bottom, or stays up.
        const tier = new Array(n).fill(0);
        for (let i = n - 1; i >= 0; i--) {
          let need = 0;
          for (let j = i + 1; j < n && xs[j] < xs[i] + sizes[i] + gap; j++) need = Math.max(need, tier[j] + 1);
          tier[i] = need < tiers ? need : restart ? (tier[i + 1] + 1) % tiers : tiers - 1;
        }
        const next = tier.map((t, i) => tier.findIndex((u, j) => j > i && u >= t));
        const apart = [];
        for (let i = 0; i < n; i++) {
          if (i + 1 < n) apart.push([i, i + 1, least]);
          if (next[i] > 0) apart.push([i, next[i], sizes[i] + gap]);
        }
        const high = sizes.map((s) => length - s);
        for (let i = n - 1; i >= 0; i--) for (const [a, b, d] of apart) if (a === i) high[i] = Math.min(high[i], high[b] - d);
        const low = new Array(n).fill(0);
        for (let i = 0; i < n; i++) for (const [a, b, d] of apart) if (b === i) low[i] = Math.max(low[i], low[a] + d);
        if (n && high.some((h, i) => h < low[i] - 1e-6)) continue;
        const right = new Array(n);
        for (let i = 0; i < n; i++) right[i] = Math.min(high[i], Math.max(xs[i], low[i], ...apart.filter(([, b]) => b === i).map(([a, , d]) => right[a] + d)));
        const left = new Array(n);
        for (let i = n - 1; i >= 0; i--) left[i] = Math.max(low[i], Math.min(xs[i], high[i], ...apart.filter(([a]) => a === i).map(([, b, d]) => left[b] - d)));
        const p = right.map((r, i) => (r + left[i]) / 2);
        out.push({ p, tier, tiers: n ? Math.max(...tier) + 1 : 0, shift: Math.max(0, ...p.map((q, i) => Math.abs(q - xs[i]))) });
      }
    }
    return out;
  }

  /** Bars in rows: each with its name inside it when it fits, else beside it, and nothing over anything else. */
  function rows(bars, length, gap) {
    const ends = [];
    return bars.map(({ x0, x1, w }) => {
      const side = w + gap * 2 <= x1 - x0 ? "in" : x1 + gap + w <= length ? "right" : x0 - gap - w >= 0 ? "left" : "over";
      const from = side === "left" ? x0 - gap - w : side === "over" ? Math.min(x0, length - w) : x0;
      const to = side === "right" ? x1 + gap + w : side === "over" ? Math.max(x1, from + w) : x1;
      let row = ends.findIndex((e) => e <= from + 0.5);
      if (row < 0) row = ends.length;
      ends[row] = to + gap * 0.6;
      return { row, side, x: side === "in" ? x0 + gap : side === "right" ? x1 + gap : from };
    });
  }

  /** Whether a surely came before b. Dates that could be the same ("1969" and "20 July 1969") are in no order. */
  const before = (a, b) => a.t < b.t && a.upto <= b.t;
  const fits = (line, e, j) => line.every((x, i) => (i < j ? !before(e, x) : !before(x, e)));
  const placeOf = (line, e) => { for (let j = 0; j <= line.length; j++) if (fits(line, e, j)) return j; return line.length; };
  /**
   * What is wrong with e at gap j: which way it belongs, the event that says so, whether that is its cause or effect, and
   * whether the earlier of the two was still going on (`during`): then it only began first, and "after" would be untrue.
   */
  function verdict(line, e, j) {
    if (fits(line, e, j)) return null;
    const after = (other, link) => ({ way: "after", other, link, during: other.end !== null && e.t < other.end });
    const earlier = (other, link) => ({ way: "before", other, link, during: e.end !== null && other.t < e.end });
    const cause = line.slice(j).find((x) => e.from.some((f) => f.id === x.id) && before(x, e));
    if (cause) return after(cause, "cause");
    const later = line.slice(j).find((x) => before(x, e));
    if (later) return after(later, null);
    const effect = line.slice(0, j).findLast((x) => x.from.some((f) => f.id === e.id) && before(e, x));
    if (effect) return earlier(effect, "effect");
    return earlier(line.slice(0, j).findLast((x) => before(e, x)), null);
  }

  /* ---------- dates and lengths of time, in the language of the timeline ---------- */

  const SIMPLE = /^(second|minute|hour|day|week|month|year)s?$/i;
  function timeWords(data) {
    // English dates the way most of the world writes them, with a 24-hour clock, unless he says en-US.
    const locale = data.lang === "en" ? "en-GB" : data.lang;
    const made = new Map();
    const format = (options) => {
      const key = JSON.stringify(options);
      if (!made.has(key)) made.set(key, new Intl.DateTimeFormat(locale, { timeZone: "UTC", calendar: "gregory", numberingSystem: "latn", ...options }));
      return made.get(key);
    };
    const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2, numberingSystem: "latn", useGrouping: "min2" });
    const count = (n, unit) => new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "long", maximumFractionDigits: 1, numberingSystem: "latn", useGrouping: "min2" }).format(n);
    const simple = SIMPLE.exec(data.unit ?? "")?.[1].toLowerCase();
    const inUnit = (n) => (simple ? count(n, simple) : `${number.format(n)} ${data.unit}`);
    const all = data.events.flatMap((e) => (e.end === null ? [[e.t, e.exact]] : [[e.t, e.exact], [e.end, e.endExact]]));
    const isDate = data.scale === "dates" || data.scale === "clock";
    const bc = isDate && all.some(([t]) => new Date(t).getUTCFullYear() <= 0);
    const same = (f) => isDate && new Set(all.map(([t]) => f(new Date(t)))).size === 1;
    const fine = (x) => FINE.indexOf(x) < FINE.indexOf("year");
    const oneYear = same((d) => d.getUTCFullYear()) && all.every(([, x]) => fine(x));
    const oneDay = oneYear && same((d) => Math.floor(d / DAY)) && all.every(([, x]) => x === "minute" || x === "second");
    const options = (t, exact, brief) => {
      const clock = exact === "minute" || exact === "second";
      const hours = clock && { hour: "2-digit", minute: "2-digit", ...(exact === "second" && { second: "2-digit" }) };
      if (data.scale === "clock" || (brief && oneDay)) return hours;
      const y = new Date(t).getUTCFullYear();
      return {
        ...(!(brief && oneYear) && { year: "numeric", ...((y <= 0 || (bc && y < 1000)) && { era: "short" }) }),
        ...(exact !== "year" && { month: "short" }), ...((exact === "day" || clock) && { day: "numeric" }), ...hours,
      };
    };
    const one = (t, exact, brief) => format(options(t, exact, brief)).format(new Date(t));
    /** One moment of a unit. "11 hours" would read as how long it took, so it says "after 11 hours", in his words or with an English unit. */
    const moment = (n) => {
      const own = data.ago ?? data.after;
      if (own && (n > 0 || data.ago)) return own.replace("{n}", number.format(n));
      const english = /\b(second|minute|hour|day|week|month|year)s?\b/i.test(data.unit);
      return n > 0 && english && data.lang.startsWith("en") ? `after ${inUnit(n)}` : inUnit(n); // COPY:
    };
    /** "1890–1900" and "16–24 Jul 1969" close together, and "28 Jul 1914 – 11 Nov 1918" with room. */
    const joined = (s) => s.replace(/\s*–\s*/, /^\S+\s*–\s*\S+$|^\d{1,2}\s*–\s*\d{1,2}\b/.test(s) ? "–" : " – ");
    /** When it was: "1863", "20 Jul 1969, 20:17", "1890–1900", "11–19 hours". `brief` leaves out what all of them share. */
    function when(e, brief = false) {
      if (e.when) return e.when;
      if (data.scale === "stages") return "";
      if (data.scale === "unit") {
        const [a, b] = [data.ago ? Math.abs(e.t) : e.t, e.end === null ? null : data.ago ? Math.abs(e.end) : e.end];
        if (b === null) return moment(a);
        if (e.ongoing) return `${moment(a)} –`;
        // The words may stand before the number: "vor 252–201 Millionen Jahren".
        return data.ago ? data.ago.replace("{n}", `${number.format(a)}–${number.format(b)}`) : `${number.format(a)}–${inUnit(b)}`;
      }
      if (e.end === null || e.at === e.to) return one(e.t, e.exact, brief);
      if (e.ongoing) return `${one(e.t, e.exact, brief)} –`;
      if (e.exact === e.endExact) {
        try {
          return joined(format({ ...options(e.t, e.exact, brief), ...options(e.end, e.exact, brief) }).formatRange(new Date(e.t), new Date(e.end)));
        } catch { /* joined below */ }
      }
      return joined(`${one(e.t, e.exact, brief)} – ${one(e.end, e.endExact, brief)}`);
    }
    /** How long from a to b, no finer than the dates allow; "" when that can't be said. */
    function length(a, b, exactA, exactB) {
      const d = Math.abs(b - a);
      if (data.scale === "stages" || !d) return "";
      if (data.scale === "unit") return inUnit(Number(d.toPrecision(12)));
      const coarse = FINE[Math.max(FINE.indexOf(exactA), FINE.indexOf(exactB))];
      const say = (n, unit) => (Math.round(n) >= 1 ? count(Math.round(n), unit) : "");
      if (coarse === "year" || d >= 3 * YEAR) return say(d / YEAR, "year");
      if (coarse === "month" || d >= 100 * DAY) return say(d / (YEAR / 12), "month");
      if (coarse === "day" || d >= 3 * DAY) return say(d / DAY, "day");
      if (d >= 10 * 36e5) return say(d / 36e5, "hour");
      if (d >= 36e5) {
        const m = Math.round(d / 6e4);
        return [count(Math.floor(m / 60), "hour"), m % 60 ? count(m % 60, "minute") : ""].filter(Boolean).join(" ");
      }
      return d >= 6e4 ? say(d / 6e4, "minute") : say(d / 1e3, "second");
    }
    const lengthOf = (e) => (e.end === null ? "" : length(e.t, e.end, e.exact, e.at === e.to ? e.exact : e.endExact));
    function tick(x, step) {
      if (data.scale === "stages") return String(x.t + 1);
      if (data.scale === "unit") return number.format(data.ago ? Math.abs(x.t) : x.t);
      const d = new Date(x.t);
      if (step.of === "year") return format({ year: "numeric", ...((x.year < 0 || (bc && x.year < 1000)) && { era: "short" }) }).format(d);
      if (step.of === "month") return d.getUTCMonth() ? format({ month: "short" }).format(d) : format({ year: "numeric" }).format(d);
      if (step.of === "day" || (data.scale !== "clock" && x.t % DAY === 0)) return format({ day: "numeric", month: "short" }).format(d);
      return format({ hour: "2-digit", minute: "2-digit", ...(step.of === "second" && { second: "2-digit" }) }).format(d);
    }
    const first = data.events[0];
    const last = data.events.reduce((a, e) => ((e.end ?? e.t) > (a.end ?? a.t) ? e : a));
    const [start, stop] = [first.t, last.end ?? last.t];
    /** The whole line: from when to when, with the year the names may have left out, and how long that is. */
    function whole() {
      if (data.scale === "stages") return { date: "", long: "" };
      const lastExact = last.end === null ? last.exact : last.endExact;
      const long = length(start, stop, first.exact, lastExact);
      // "0–24 hours" says no more than "24 hours", nor does "252 million years ago" until now.
      if (data.scale === "unit" && (data.ago ? last.ongoing : start === 0)) return { date: "", long };
      let exact = isDate ? FINE[Math.max(FINE.indexOf(first.exact), FINE.indexOf(lastExact))] : null;
      if (data.scale === "dates" && !oneDay && FINE.indexOf(exact) < FINE.indexOf("day")) exact = "day";
      const span = { t: start, end: stop > start ? stop : null, exact, endExact: exact, ongoing: last.ongoing, at: "", to: null, when: null };
      return { date: when(span), long };
    }
    /** How long from a to b while a hand is on the way there: in a unit no finer than a fiftieth of the line can be told apart. */
    function reached(a, b, exact) {
      if (data.scale !== "unit") return length(a, b, exact, exact);
      const step = 10 ** Math.floor(Math.log10((stop - start || 1) / 50));
      const d = Number((Math.round(Math.abs(b - a) / step) * step).toPrecision(6));
      return d ? inUnit(d) : "";
    }
    return { when, length, lengthOf, tick, whole, reached, stop };
  }

  const pure = { makeScale, goingOn, calendarStep, calendarTicks, flags, rows, before, fits, placeOf, verdict, timeWords, utc };

  /* ======================= the frame ======================= */

  // COPY: the timeline's words.
  const WORDS = {
    line: "The line. Use the arrow keys to walk along it.",
    whole: "The whole line",
    start: "Walk along it",
    next: "Next",
    back: "Back",
    all: "See it all",
    cause: "Came from",
    effect: "Led to",
    ask: "Where does this go?",
    how: "Drag it onto the line, or press the gap where it belongs.",
    show: "Show me",
    card: "Back to the card",
    first: "Before everything else",
    last: "After everything else",
    between: (a, b) => `Between ${a} and ${b}`,
    after: (b) => `It comes after **${b}**.`,
    before: (b) => `It comes before **${b}**.`,
    // When one of the two is a period that was still going on, only their beginnings are in order.
    begun: (b) => `**${b}** had already begun by then.`,
    begins: (b) => `It begins before **${b}**.`,
    causeOf: (b) => `**${b}** led to it, so it comes later than that.`,
    causeBegun: (b) => `**${b}** led to it, so that has to begin first.`,
    effectOf: (b) => `It led to **${b}**, so it comes earlier than that.`,
    effectBegins: (b) => `It led to **${b}**, so it has to begin first.`,
    right: (a, date) => `Yes, **${a}** goes there${date ? ` (${date})` : ""}.`,
    shown: (a, date) => `**${a}** goes here${date ? ` (${date})` : ""}.`,
    allFirst: (n) => (n === 1 ? "You put it in the right place at the first try." : `You put ${n === 2 ? "both" : `all ${n}`} in the right place at the first try.`),
    allDone: (n) => (n === 1 ? "It's in its place now." : `${n === 2 ? "Both" : `All ${n}`} are in their place now.`),
    another: "Worth another look",
    again: "Place them again",
  };
  // For him, never the student.
  const NOTES = {
    walked: "They opened all {events} events of the timeline.",
    placed: "All {placed} events are in place: {first_try} right at the first try, {shown} shown to them. Mistakes: {mistakes}.",
    stuck: "They put {placing} in a wrong place twice. Mistakes so far: {mistakes}.",
  };

  const SVG = "http://www.w3.org/2000/svg";
  const svg = (tag, attrs = {}, ...children) => {
    const el = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.append(...children);
    return el;
  };
  const plain = (s) => P.splitText(s).map((p) => p.text).join("");
  const mix = (a, b, k) => {
    if (typeof b === "number") return typeof a === "number" ? a + (b - a) * k : b;
    if (Array.isArray(b)) return b.map((v, i) => mix(a?.[i], v, k));
    if (b && typeof b === "object") return Object.fromEntries(Object.entries(b).map(([key, v]) => [key, mix(a?.[key], v, k)]));
    return b;
  };

  function build(host, spec) {
    const { make, tex } = host;
    const data = spec.data;
    const say = timeWords(data);
    const events = data.events.map((e, n) => ({ ...e, n }));
    const byId = new Map(events.map((e) => [e.id, e]));
    const loose = events.filter((e) => e.place);
    const practice = loose.length > 0;
    const links = events.flatMap((e) => e.from.map((f) => ({ cause: byId.get(f.id), effect: e, how: f.how })));
    document.documentElement.lang = data.lang;
    host.marks([
      { id: "done", when: null, note: practice ? NOTES.placed : NOTES.walked },
      { id: "stuck", when: null, note: NOTES.stuck },
    ]);

    /* ---------- what they have done ---------- */

    let now = -1; // the event that's open, or -1: the whole line
    let since = -1; // where the tape starts
    let placing = practice;
    // Dealt in an order of its own: in order of time, each card would belong right after the one before.
    let round = 0;
    const deck = () => {
      round++;
      return P.shuffled(loose, (e) => `${round} ${e.id} ${e.name}`);
    };
    let queue = deck();
    let tries = new Map(); // event → the gaps that were wrong
    let mistakes = [];
    let shut = new Set(); // gaps ruled out for the card in hand
    let seen = new Set();
    const known = () => events.filter((e) => !queue.includes(e));

    const tell = () => {
      const first = loose.filter((e) => e.got === "right" && !tries.has(e)).length;
      host.state({
        at: now + 1, event: now < 0 ? "" : events[now].id, events: events.length, seen: seen.size, placing: queue[0] ? plain(queue[0].name) : "",
        to_place: queue.length, placed: loose.length - queue.length, first_try: first, shown: loose.filter((e) => e.got === "shown").length,
        mistakes: mistakes.length ? mistakes.join("; ") : "none", done: practice ? !queue.length : seen.size === events.length,
      });
    };

    /* ---------- the things on the line ---------- */

    const under = svg("svg", { class: "under", "aria-hidden": "true" });
    const gLinks = svg("g", { class: "links" });
    const gPoles = svg("g", { class: "poles" });
    const plumb = svg("path", { class: "plumb" });
    under.append(gLinks, plumb, gPoles);
    const tops = svg("svg", { class: "under", "aria-hidden": "true" });
    const over = svg("svg", { class: "ruler", "aria-hidden": "true" });
    const gFill = svg("g");
    const tape = svg("rect", { class: "tape" });
    const gTicks = svg("g");
    const edge = svg("rect", { class: "edge" });
    const gTears = svg("g");
    const tapeText = svg("text", { class: "tape-text" });
    // Where the length stands beside the tape, a tag under it says that it belongs to the tape and not to the stretch it's on.
    const tag = svg("rect", { class: "tag" });
    over.append(gFill, tape, gTicks, edge, gTears, tag, tapeText);
    const grab = make("div", "grab");
    const marker = make("div", "marker", make("i"), make("i"));
    marker.tabIndex = 0;
    for (const [k, v] of Object.entries({ role: "slider", "aria-label": WORDS.line, "aria-valuemin": 0, "aria-valuemax": events.length })) marker.setAttribute(k, v);

    for (const e of events) {
      e.flag = make("button", "flag");
      e.bar = e.end === null ? null : make("button", "bar");
      e.barName = e.bar && make("span", "bar-name");
      for (const b of [e.flag, e.bar]) if (b) Object.assign(b, { type: "button", tabIndex: -1 });
      // A date may break before its time of day and between a start and an end, and nowhere else.
      const words = say.when(e, true);
      const date = make("span", "date", e.when ? words : words.replace(/(?<![,–]) /g, "\u00a0").replace(/–(?=\S)/g, "–\u2060"));
      const name = make("span", "name");
      tex(name, e.name);
      if (date.textContent) e.flag.append(date, " ");
      e.flag.append(name);
      if (e.bar && e.lane) e.flag.append(" ", make("span", "of", e.lane));
      if (e.bar) {
        tex(e.barName, e.name);
        e.bar.setAttribute("aria-label", plain(e.name));
        e.barName.setAttribute("aria-hidden", "true");
      }
      e.pole = svg("path", { class: "pole" });
      e.bead = svg("circle", { class: "bead" });
      gPoles.append(e.pole);
      tops.append(e.bead);
      for (const b of [e.flag, e.bar, e.barName]) b?.addEventListener("click", () => open(e.n));
    }
    for (const l of links) {
      l.el = svg("path", { class: "link" });
      l.head = svg("path", { class: "head" });
      gLinks.append(l.el, l.head);
    }
    const lanes = [...new Set(events.filter((e) => e.bar && e.lane).map((e) => e.lane))].map((name) => ({ name, el: make("span", "lane", name) }));
    const slots = Array.from({ length: events.length + 1 }, (_, j) => {
      const el = make("button", "slot");
      el.type = "button";
      el.addEventListener("click", () => drop(j));
      return el;
    });
    const strip = make("div", "strip", under, ...lanes.map((l) => l.el), over, tops, ...events.flatMap((e) => [e.bar, e.barName, e.flag].filter(Boolean)), grab, ...slots, marker);
    const stage = make("div", "stage", strip);

    /* ---------- what is said about them ---------- */

    for (const e of events) {
      const head = make("header", null, make("h2", "name"));
      tex(head.firstChild, e.name);
      const date = say.when(e);
      if (date) head.append(make("span", "date", date));
      const long = say.lengthOf(e);
      if (long) head.append(make("span", "long", long));
      if (e.lane) head.append(make("span", "of", e.lane));
      const text = make("p", "text");
      tex(text, e.text);
      const why = e.why ? make("p", "said") : null;
      if (why) tex(why, e.why);
      const more = make("div", "more");
      const way = (word, list) => {
        if (!list.length) return;
        more.append(make("div", "way", make("span", "word", word), make("div", "ways", ...list.map(({ to, how }) => {
          const b = make("button", "to");
          b.type = "button";
          tex(b, to.name);
          b.addEventListener("click", () => open(to.n));
          const row = make("p", null, b);
          if (how) tex(row.appendChild(make("span", "how")), how);
          return row;
        }))));
      };
      way(WORDS.cause, links.filter((l) => l.effect === e).map((l) => ({ to: l.cause, how: l.how })));
      way(WORDS.effect, links.filter((l) => l.cause === e).map((l) => ({ to: l.effect, how: l.how })));
      // What happened and what it hangs together with on one side, why it mattered on the other.
      const led = more.childNodes.length ? more : null;
      e.page = make("article", "page detail", head, make("div", "told", text, why && led), why ?? led);
    }
    const point = () => { const p = make("p", "point"); tex(p, data.point); return p; };
    const whole = say.whole();
    const span = whole.date || whole.long ? make("p", "whole", whole.date ? make("span", "date", whole.date) : null, whole.long ? make("span", "long", whole.long) : null) : null;
    const intro = make("section", "page intro", point(), span);
    const result = make("p", "result");
    const review = make("div", "review");
    const again = make("button", "btn quiet", WORDS.again);
    again.type = "button";
    const finish = make("section", "page finish", point(), make("div", "how-it-went", result, review, again));

    // The card in hand. Every card and every reason lies under it unseen, so the room it takes never changes.
    const cardFace = (e) => { const f = make("span", "face", make("span", "name"), make("span", "text")); tex(f.firstChild, e.name); tex(f.lastChild, e.text); return f; };
    const card = make("button", "card");
    card.type = "button";
    const heap = make("div", "heap", ...loose.map((e) => { const f = cardFace(e); f.classList.add("sizer"); return f; }), card);
    const how = make("p", "how on", WORDS.how);
    const said = make("p", "said");
    said.setAttribute("role", "status");
    const longest = events.reduce((a, e) => (e.name.length > a.length ? e.name : a), "");
    const answers = make("div", "stack answers", how, said, ...loose.map((e) => { const s = make("p", "said"); tex(s, `${WORDS.causeOf(longest)} ${e.clue ?? ""} ${WORDS.show}`); return s; }));
    const far = make("div", loose.length > 6 ? "far many" : "far", ...loose.map(() => make("span")));
    // After two misses the reason ends with a way out.
    const show = make("button", "to", WORDS.show);
    show.type = "button";
    const tray = make("section", "page tray", heap, make("div", "asked", make("div", "top", make("p", "ask", WORDS.ask), far), answers));
    const chip = make("div", "chip");

    const backArrow = () => svg("svg", { viewBox: "0 0 16 16", class: "arrow" }, svg("path", { d: "M10 3 5 8l5 5" }));
    const back = make("button", "btn quiet back", backArrow());
    const next = make("button", "btn next");
    back.setAttribute("aria-label", WORDS.back);
    for (const b of [back, next]) b.type = "button";
    const nav = make("nav", null, back, next);
    const panel = make("div", "panel", nav);
    const main = make("main", "timeline", stage, panel, chip);
    document.body.append(main);

    /* ---------- where everything goes ---------- */

    let L = null; // the layout now
    const root = document.documentElement;
    const pen = document.createElement("canvas").getContext("2d");
    const wide = (text, px, weight = 500) => { pen.font = `${weight} ${px}px Lexend, system-ui, sans-serif`; return pen.measureText(text).width; };

    /** How big the flags are when a name may be `most` wide. All are asked to change first and read after, so it's one reflow. */
    function measureFlags(list, most) {
      for (const e of list) Object.assign(e.flag.style, { display: "", width: "max-content", maxWidth: `${most}px` });
      const range = document.createRange();
      const sizes = list.map((e) => {
        const kids = [...e.flag.children].map((c) => { range.selectNodeContents(c); return range.getBoundingClientRect().width; });
        return { w: Math.ceil(Math.max(...kids)) + 2, h: e.flag.offsetHeight };
      });
      const pads = list.length ? parseFloat(getComputedStyle(list[0].flag).paddingLeft) * 2 : 0;
      list.forEach((e, i) => { sizes[i].w += pads; Object.assign(e.flag.style, { width: `${sizes[i].w}px`, maxWidth: "none" }); });
      return sizes;
    }

    /** The most exact any of the dates is. */
    const finest = events.flatMap((e) => (e.end === null ? [e.exact] : [e.exact, e.endExact])).filter(Boolean).sort((a, b) => FINE.indexOf(a) - FINE.indexOf(b))[0] ?? null;
    /** The scale of the whole line in `length` pixels, and what is written on the ruler. */
    function trueScale(length, r, down) {
      const covers = events.filter((e) => e.end !== null).map((e) => [e.t, e.end]);
      const times = data.scale === "stages" ? events.map((e) => e.t).concat(events.length) : events.flatMap((e) => (e.end === null ? [e.t] : [e.t, e.end]));
      // A tear is as wide as the longest thing that may have to be written in one.
      const ts = [...new Set(times)].sort((a, b) => a - b);
      const words = down ? 0 : Math.max(0, ...ts.slice(1).map((t, i) => wide(say.length(ts[i], t, finest, finest), 0.72 * r)));
      return makeScale(times, covers, length, { tear: down ? 2.6 * r : P.clamp(words + 0.9 * r, 3 * r, 7 * r), lead: 0.6 * r, least: (down ? 1.1 : 1.5) * r });
    }
    function ruled(scale, from, to, r, down) {
      const size = 0.78 * r;
      const isDate = data.scale === "dates" || data.scale === "clock";
      const room = (step) => (down ? 1.7 * r : Math.max(...[events[0].t, events.at(-1).t].map((t) => wide(say.tick({ t, year: new Date(t).getUTCFullYear() }, step), size))) + 0.6 * r);
      let step = null;
      if (isDate) for (const s of STEPS.filter((x) => FINE.indexOf(x.of) >= FINE.indexOf(finest ?? "year"))) { step = s; if (s.size * scale.k >= room(s)) break; }
      const { pieces } = scale;
      const segs = [];
      const ticks = [];
      const tears = [];
      pieces.forEach((p, n) => {
        if (p.torn) {
          tears.push({ a: p.x0, b: p.x1, text: say.length(p.from, p.to, finest, finest) });
          return;
        }
        // The first and the last piece go on to the ends of the ruler.
        const a = n === 0 ? from : p.x0;
        const b = n === pieces.length - 1 ? to : p.x1;
        const [t0, t1] = [p.t0 - (p.x0 - a) / scale.k, p.t1 + (b - p.x1) / scale.k];
        let list;
        if (data.scale === "stages") list = events.map((e, i) => ({ t: i, i }));
        else if (isDate) list = calendarTicks(step, t0, t1);
        else {
          const nice = P.niceTicks(events[0].t, events[0].t + 1, 1).step; // only to have a number
          let s = nice;
          for (let count = Math.max(2, Math.floor((to - from) / (3 * r))); count >= 1; count--) {
            s = P.niceTicks(0, (to - from) / scale.k, count).step;
            const widest = down ? 1.7 * r : Math.max(...[t0, t1].map((t) => wide(say.tick({ t: Math.round(t / s) * s }), size))) + r;
            if (s * scale.k >= widest) break;
          }
          list = [];
          for (let i = Math.ceil(t0 / s - 1e-9); i * s <= t1 + s * 1e-9 && list.length < 200; i++) list.push({ t: Number((i * s).toPrecision(12)), i });
          // A process starts at 0: there is nothing before it to number.
          if (events[0].t >= 0 && !data.ago) list = list.filter((x) => x.t >= 0);
        }
        // What counts back from now, or still goes on, has nothing to number after today.
        if (data.ago || events.some((e) => e.ongoing)) list = list.filter((x) => x.t <= Math.max(say.stop, data.ago ? 0 : say.stop));
        const xs = list.map((x) => p.x0 + (x.t - p.t0) * scale.k);
        const odd = (i) => ((i % 2) + 2) % 2 === 1;
        if (!list.length) segs.push({ a, b, odd: false });
        else if (xs[0] > a) segs.push({ a, b: xs[0], odd: odd(list[0].i - 1) });
        list.forEach((x, i) => {
          const end = xs[i + 1] ?? b;
          segs.push({ a: xs[i], b: end, odd: odd(x.i) });
          const text = say.tick(x, step);
          const w = wide(text, size);
          ticks.push({ x: xs[i], text: (down ? 1.3 * r : w + 0.45 * r) <= end - xs[i] ? text : "", w });
        });
      });
      return { segs, ticks, tears };
    }

    const pole = (...pts) => pts.flat();
    /** Where a link starts and ends on the line. */
    const reach = (l, scale) => [scale.at(l.cause.end !== null && l.cause.end <= l.effect.t ? l.cause.end : l.cause.t), scale.at(l.effect.t)];
    const drawn = ([a, b], r) => Math.abs(b - a) > 0.7 * r;

    /** The line from left to right, names above it, periods and links below. null: the box can't hold it that way. */
    function across(r, W, H, most) {
      const side = 1.1 * r;
      const line = placing ? known() : events;
      const points = placing ? line : line.filter((e) => !e.bar);
      const bars = placing ? [] : line.filter((e) => e.bar);
      const sizes = measureFlags(points, most);
      const ws = sizes.map((s) => s.w);
      let scale = null;
      let xs;
      let gapsAt = [];
      if (placing) {
        const step = W / (line.length + 1);
        if (step < 2.6 * r) return null;
        xs = points.map((_, i) => (i + 1) * step);
        gapsAt = Array.from({ length: line.length + 1 }, (_, j) => (j + 0.5) * step);
      } else {
        // The last name needs its room, so the ruler goes on a little after the last event where it must.
        let after = side;
        for (let i = 0; i < 4; i++) {
          scale = trueScale(W - side - after, r, false);
          xs = points.map((e) => side + scale.at(e.t));
          const past = points.length ? xs.at(-1) + ws.at(-1) - W - 1.2 * r : 0;
          if (past <= 0 || after > W * 0.3) break;
          after += past;
        }
      }
      const rh = 1.75 * r;
      const linked = !placing && links.some((l) => drawn(reach(l, scale), r));
      let arcs = placing ? 0.6 * r : linked ? 2.2 * r : 0.7 * r;
      // Periods, lane by lane.
      const lanesAt = [];
      let y = 0;
      const barAt = new Map();
      const groups = [{ name: null, el: null }, ...lanes].map((l) => ({ ...l, bars: bars.filter((e) => e.lane === l.name) })).filter((g) => g.bars.length);
      for (const e of bars) Object.assign(e.barName.style, { display: "", width: "max-content", maxWidth: `${Math.min(15 * r, W * 0.45)}px` });
      for (const g of groups) {
        if (g.el) { lanesAt.push({ el: g.el, y }); y += 1.2 * r; }
        const boxes = g.bars.map((e) => {
          const x0 = side + scale.at(e.t);
          return { e, x0, x1: Math.max(x0 + 0.45 * r, side + scale.at(e.end)), w: e.barName.offsetWidth, h: e.barName.offsetHeight };
        });
        const at = rows(boxes, W, 0.5 * r);
        const count = Math.max(...at.map((a) => a.row)) + 1;
        const heights = Array.from({ length: count }, (_, i) => Math.max(1.5 * r, ...boxes.filter((_, b) => at[b].row === i).map((b) => b.h + 0.35 * r)));
        boxes.forEach((b, i) => {
          const top = y + heights.slice(0, at[i].row).reduce((s, h) => s + h + 0.3 * r, 0);
          barAt.set(b.e, { x: b.x0, y: top, w: b.x1 - b.x0, h: heights[at[i].row], nx: at[i].x, ny: top + (heights[at[i].row] - b.h) / 2, inside: at[i].side === "in" });
        });
        y += heights.reduce((s, h) => s + h + 0.3 * r, 0) + 0.25 * r;
      }
      const barsH = y;
      const below = rh + arcs + barsH + 0.5 * r;
      // Names: the fewest tiers in which no pole has to lean far, as long as the box holds them.
      const heightOf = (f) => Array.from({ length: f.tiers }, (_, t) => Math.max(0, ...sizes.filter((_, i) => f.tier[i] === t).map((s) => s.h)) + 0.55 * r);
      const fanOf = (f) => (f.shift > 2 ? 1.5 * r : 0.45 * r);
      const can = flags(xs, ws, W, { gap: 0.9 * r, least: 0.75 * r, most: 5 }).filter((f) => heightOf(f).reduce((s, h) => s + h, 0) + fanOf(f) + 0.3 * r + below <= H);
      if (!can.length) return null;
      const f = can.find((c) => c.shift <= 1.6 * r) ?? can.reduce((a, b) => (b.shift < a.shift - r ? b : a));
      if (f.shift > 7 * r) return null;
      const tierH = heightOf(f);
      let fan = fanOf(f);
      // Room that is left over goes to the links, to the poles, and then around it all.
      let spare = H - (tierH.reduce((s, h) => s + h, 0) + fan + 0.3 * r + below);
      if (linked) { const more = Math.min(spare * 0.35, 3 * r); arcs += more; spare -= more; }
      const more = Math.min(spare * 0.5, 4.5 * r);
      fan += more;
      spare -= more;
      const top = 0.3 * r + spare / 2;
      const labelsH = tierH.reduce((s, h) => s + h, 0);
      const ry = top + labelsH + fan;
      const by = ry + rh + arcs;
      const lean = f.shift > 2 ? Math.min(fan - 0.2 * r, 1.3 * r) : 0;
      const items = {};
      points.forEach((e, i) => {
        const ty = top + tierH.slice(f.tier[i] + 1).reduce((s, h) => s + h, 0);
        items[e.id] = {
          pole: pole([xs[i], ry], [xs[i], ry - 0.2 * r], [f.p[i], ry - 0.2 * r - lean], [f.p[i], ty + 0.15 * r]), bead: [xs[i], ry], po: 1,
          flag: [f.p[i], ty], fo: 1, bar: [xs[i], ry + rh / 2, 0, 0], bo: 0, name: [xs[i], ry], no: 0,
        };
      });
      for (const e of bars) {
        const b = barAt.get(e);
        items[e.id] = {
          pole: pole([b.x, ry], [b.x, ry], [b.x, ry], [b.x, ry]), bead: [b.x, ry], po: 0, flag: [b.x, ry - 2 * r], fo: 0,
          bar: [b.x, by + b.y, b.w, b.h], bo: 1, name: [b.nx, by + b.ny], no: 1, inside: b.inside,
        };
      }
      return {
        down: false, r, W, H, height: H, scale, items, slots: gapsAt.map((x) => ({ x, y: ry + rh / 2, w: Math.min(3.4 * r, W / (line.length + 1) - 1.1 * r), h: rh + 0.7 * r })),
        ruler: { x: 0, y: ry, w: W, h: rh }, off: side, arcs, marks: scale ? ruled(scale, -side, W - side, r, false) : null,
        lanes: lanesAt.map((l) => ({ el: l.el, x: 0.1 * r, y: by + l.y })), foot: by + barsH,
      };
    }

    /** The line from top to bottom, for a narrow box: names beside it, and an event opens where it stands. */
    function down(r, W, H, wideAs = null) {
      const line = placing ? known() : events;
      const periods = placing ? [] : line.filter((e) => e.bar);
      // Periods that overlap, and other lanes, stand side by side.
      const columns = [];
      const columnOf = new Map();
      for (const lane of [null, ...lanes.map((l) => l.name)]) {
        const base = columns.length;
        for (const e of periods.filter((p) => p.lane === lane)) {
          let c = columns.findIndex((end, i) => i >= base && end <= e.t);
          if (c < 0) c = columns.length;
          columns[c] = e.end;
          columnOf.set(e, c);
        }
      }
      // Many at once are drawn thinner, so that the names keep their room.
      const colStep = Math.min(1.05 * r, (0.24 * W) / columns.length);
      const colW = colStep * 0.76;
      main.classList.toggle("thin", colW < 8);
      const rx = columns.length ? columns.length * colStep + 0.35 * r : 0.15 * r;
      const pad = 0.9 * r;
      const linked = !placing && links.length > 0;
      const right = linked ? 1.3 * r : 0.2 * r;
      const page = !placing && now < 0 ? (practice ? finish : intro) : null;
      const topPages = placing ? [] : [practice ? finish : intro];
      const introH = topPages.length ? topPages[0].offsetHeight + 0.8 * r : 0;
      // The ruler is as wide as what is written on it.
      const rw = placing ? 1.75 * r : wideAs ?? 2.4 * r;
      const lx = rx + rw + 1.7 * r;
      const lw = W - lx - right;
      for (const e of line) Object.assign(e.flag.style, { display: "", width: `${lw}px`, maxWidth: "none" });
      if (!placing) for (const e of events) e.page.style.width = `${lw}px`;
      const hs = line.map((e) => e.flag.offsetHeight);
      const items = {};
      const slotsAt = [];
      let length;
      let us;
      let scale = null;
      let ps;
      let talkAt = null;
      const half = 0.72 * r; // the middle of a name's first line
      if (placing) {
        // Name, gap, name, gap; what is said about a try stands where it was made, and the list makes room for it.
        said.hidden = !answered;
        said.style.width = `${lw}px`;
        const talk = answered ? said.offsetHeight + 0.5 * r : 0;
        const gap = 2.3 * r;
        const need = hs.reduce((s, h) => s + h, 0) + gap * (line.length + 1) + talk;
        const more = Math.max(0, H - 1.4 * r - need) / (line.length + 1);
        us = [];
        ps = [];
        let y = 0;
        for (let j = 0; j <= line.length; j++) {
          slotsAt.push({ x: rx + rw / 2, y: y + (gap + more) / 2, w: rw + 0.7 * r, h: 1.6 * r });
          if (answered?.gap === j) talkAt = { x: lx, y: y + (gap + more) / 2 - 0.8 * r };
          y += gap + more + (answered?.gap === j ? talk : 0);
          if (j === line.length) break;
          ps.push(y);
          us.push(y + half);
          y += hs[j];
          if (answered?.event === line[j]) { talkAt = { x: lx, y: y + 0.2 * r }; y += talk; }
        }
        length = y;
      } else {
        const open = line.map((e, i) => (e.n === now ? e.page.offsetHeight : hs[i]) + 0.45 * r);
        // As a whole it's as short as its names allow, so that as much of it as can be is seen at once. For walking it is long
        // enough for the longest page, and stays that long.
        const names = hs.reduce((s, h) => s + h + 0.45 * r, 0) + 0.5 * r;
        const extra = Math.max(...line.map((e, i) => e.page.offsetHeight - hs[i]));
        length = now < 0 ? Math.max(H - introH - 1.3 * r, names) : Math.max(H - introH, names + extra);
        scale = trueScale(length - 2 * pad, r, true);
        us = line.map((e) => pad + scale.at(e.t));
        ps = flags(us.map((u) => u - half), open, length, { gap: 0, least: 1, most: 1 })[0].p;
      }
      const ry = introH;
      line.forEach((e, i) => {
        const y = ry + ps[i];
        const isOpen = !placing && e.n === now;
        const mid = y + half + (isOpen ? 0.35 * r : 0);
        const c = columnOf.get(e);
        items[e.id] = {
          pole: pole([rx + rw, ry + us[i]], [rx + rw + 0.25 * r, ry + us[i]], [lx - 0.35 * r, mid], [lx - 0.05 * r, mid]), bead: [rx + rw, ry + us[i]], po: 1,
          flag: [lx, y], fo: isOpen ? 0 : 1,
          bar: c === undefined ? [rx, ry + us[i], 0, 0] : [c * colStep + 0.1 * r, ry + us[i], colW, Math.max(0.45 * r, scale.at(e.end) - scale.at(e.t))], bo: c === undefined ? 0 : 1,
          name: [lx, y], no: 0, page: [lx, y],
        };
      });
      const marks = scale ? ruled(scale, -pad, length - pad, r, true) : null;
      if (marks && wideAs === null) {
        const need = Math.max(...marks.ticks.map((t) => (t.text ? t.w + 0.9 * r : 0)));
        if (need > rw) return down(r, W, H, Math.min(need, 5 * r));
      }
      const height = ry + length;
      // Where the list is scrolled to: what was just said, the event they opened, or where they left it.
      const most = Math.max(0, height + 1.2 * r - H);
      const middle = (y, h, least) => P.clamp(ry + y - Math.max(least, (H - h) / 2), 0, most);
      // What was said, together with the event that speaks against it when both can be seen at once.
      const inSight = () => {
        const [top, bottom] = [talkAt.y, talkAt.y + said.offsetHeight];
        const i = accused ? line.indexOf(accused) : -1;
        if (i < 0) return [top, bottom - top];
        const [a, b] = [Math.min(top, ps[i]), Math.max(bottom, ps[i] + hs[i])];
        return b - a <= H - 1.5 * r ? [a, b - a] : [top, bottom - top];
      };
      const peeked = placing ? line.findIndex((e) => e.n === now) : -1;
      const at = !placing ? (now < 0 ? 0 : middle(ps[now], events[now].page.offsetHeight, 0.6 * r))
        : peeked >= 0 ? middle(ps[peeked], hs[peeked], 0.6 * r)
          : talkAt ? middle(...inSight(), 1.9 * r) : P.clamp(stage.scrollTop, 0, most);
      return {
        down: true, r, W, H, height, scale, items, slots: slotsAt.map((s) => ({ ...s, y: ry + s.y })), ruler: { x: rx, y: ry, w: rw, h: length }, off: pad, arcs: 0,
        marks, lanes: [], talk: talkAt && { x: talkAt.x, y: ry + talkAt.y }, scroll: at, page, right: W - right, lx,
      };
    }

    /** Chooses the layout for the box: across at the biggest type that fits, else down. */
    function fit(r0) {
      const W0 = main.clientWidth;
      const H0 = main.clientHeight;
      panel.style.height = "";
      const typeAt = (px) => { root.style.fontSize = `${px}px`; };
      if (W0 >= 36 * r0) {
        dress(false);
        // An event looked up while placing: the same line in the same type, with as much room for its page as that leaves.
        if (placing && now >= 0 && L && !L.down && L.box[0] === W0 && L.box[1] === H0) {
          typeAt(L.r);
          const got = across(L.r, strip.clientWidth, H0 - panel.offsetHeight, L.most);
          if (got) return Object.assign(got, { panel: panel.offsetHeight, box: L.box, most: L.most });
          panel.style.height = `${L.panel}px`;
          return Object.assign(across(L.r, strip.clientWidth, H0 - L.panel, L.most), { panel: L.panel, box: L.box, most: L.most });
        }
        // The biggest type at which it fits: what fits at one size fits at every smaller one, so half of them are ruled out each time.
        const steps = [1.3, 1.18, 1.08, 1, 0.94, 0.88, 0.82];
        const at = (k, most) => {
          const r = r0 * k;
          typeAt(r);
          const H = H0 - panel.offsetHeight;
          const got = H < 9 * r ? null : across(r, strip.clientWidth, H, most * r);
          return got && Object.assign(got, { panel: panel.offsetHeight, box: [W0, H0], most: most * r });
        };
        // Names on wide lines first, even in smaller type; broken into narrow ones only when that is still too much.
        for (const most of [11, 7.5]) {
          let [lo, hi, best] = [0, steps.length, null];
          while (lo < hi) {
            const mid = (lo + hi) >> 1;
            const got = at(steps[mid], most);
            if (got) { best = { got, k: steps[mid] }; hi = mid; } else lo = mid + 1;
          }
          if (best) return best.k * r0 === parseFloat(root.style.fontSize) ? best.got : at(best.k, most);
        }
      }
      dress(true);
      typeAt(r0);
      return Object.assign(down(r0, strip.clientWidth, H0 - panel.offsetHeight), { panel: panel.offsetHeight, box: [W0, H0] });
    }

    /** Puts the pages where they live: across, all of them in the panel under the line; down, in the list, and the card in the panel. */
    function dress(isDown) {
      if (main.dataset.way !== (isDown ? "down" : "across")) {
        main.dataset.way = isDown ? "down" : "across";
        for (const p of [intro, finish, ...events.map((e) => e.page)]) p.style.width = "";
      }
      const inPanel = isDown ? [tray, ...(placing ? events.map((e) => e.page) : [])] : [intro, tray, finish, ...events.map((e) => e.page)];
      for (const p of [intro, tray, finish, ...events.map((e) => e.page)]) {
        const home = inPanel.includes(p) ? panel : strip;
        if (p.parentElement !== home) home.append(p);
        if (home === panel) Object.assign(p.style, { transform: "", width: "" });
        // The panel is as high as the highest page that can come up in it now, so walking never moves the line. While they
        // place events that is only the card; a page they look up in between is let in when it's asked for.
        const now_ = current();
        p.hidden = p === intro ? practice : p === tray ? !placing || (isDown && now_ !== tray) : p === finish ? !practice || placing : placing && p !== now_;
      }
      const box = isDown ? strip : answers;
      if (said.parentElement !== box) { box.append(said); said.style.cssText = ""; }
      main.classList.toggle("placing", placing);
      nav.hidden = placing && now < 0;
    }

    /** The page that says something now. */
    function current() {
      if (now >= 0) return events[now].page;
      return placing ? tray : practice ? finish : intro;
    }

    /* ---------- the picture now, and how it goes to the next one ---------- */

    function along(t) {
      const { ruler, off, down: v } = L;
      const u = off + L.scale.at(t);
      return v ? { x: ruler.x + ruler.w / 2, y: ruler.y + u } : { x: ruler.x + u, y: ruler.y + ruler.h / 2 };
    }
    /** The tape on the ruler: a period's own length, or the way from the event they came from. In the hand: up to the hand. */
    function taped() {
      if (now < 0 || placing) return { a: 0, b: 0, text: "" };
      if (held()) {
        const [a, b] = [L.off + L.scale.at(hold.start), L.off + hold.u];
        return { a: Math.min(a, b), b: Math.max(a, b), text: say.reached(hold.start, L.scale.time(hold.u), finest) };
      }
      const e = events[now];
      const [t0, t1] = e.bar ? [e.t, e.end] : since >= 0 && since !== now ? [events[since].t, e.t] : [e.t, e.t];
      const from = since >= 0 ? events[since] : e;
      const u = (t) => L.off + L.scale.at(t);
      return { a: Math.min(u(t0), u(t1)), b: Math.max(u(t0), u(t1)), text: e.bar ? say.lengthOf(e) : say.length(t0, t1, from.exact, e.exact) };
    }

    let hold = null; // the hand on the line: `u` is where the marker is under it, `start` the time it set out from
    const held = () => hold !== null && hold.u !== undefined && !hold.wait;
    function posed() {
      const t = taped();
      const m = placing ? { x: 0, y: 0, o: 0 }
        : held() ? { ...along(L.scale.time(hold.u)), o: 1 }
        : now >= 0 ? { ...along(events[now].t), o: 1 } : { ...along(events[0].t), o: 1 };
      const slotsNow = {};
      slots.forEach((_, j) => { const s = L.slots[j]; if (s) slotsNow[j] = { ...s }; });
      const pose = { items: L.items, ruler: L.ruler, tape: { a: t.a, b: t.b }, marker: m, slots: slotsNow, scroll: L.scroll ?? 0, height: L.height, panel: L.panel };
      if (placing && aim !== null) {
        // The line opens where the card would go.
        const d = 0.55 * L.r;
        pose.items = Object.fromEntries(known().map((e, i) => {
          const s = i < aim ? -d : d;
          const move = (list) => list.map((v, n) => (n % 2 === (L.down ? 1 : 0) && n < 8 ? v + s : v));
          const it = L.items[e.id];
          return [e.id, { ...it, pole: move(it.pole), bead: move(it.bead), flag: move(it.flag) }];
        }));
      }
      return pose;
    }

    let pose = null;
    let moving = 0;
    let settle = null; // jumps to the end of a movement nobody can see
    const ease = (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
    const quick = (k) => 1 - (1 - k) ** 3;
    function go(to, ms, then = null, curve = ease) {
      host.unframe(moving);
      // The marker comes in where it belongs, not from where it wasn't.
      const from = pose && !pose.marker.o ? { ...pose, marker: { ...to.marker, o: 0 }, tape: to.tape } : pose;
      const end = () => {
        settle = null;
        pose = to;
        paint();
        if (L.down && ms && !held()) stage.scrollTop = to.scroll;
        report();
        then?.();
      };
      if (!from || !ms || !host.visible) return end();
      settle = end;
      const start = performance.now();
      const step = (t) => {
        const k = P.clamp((t - start) / ms, 0, 1);
        if (k >= 1) return end();
        pose = mix(from, to, curve(k));
        paint();
        moving = host.frame(step);
      };
      moving = host.frame(step);
    }
    /** Waits, in view: what follows starts when there was time to look. */
    function rest(ms, then) {
      if (!host.visible) return then();
      const start = performance.now();
      const step = (t) => (t - start >= ms ? (settle = null, then()) : (moving = host.frame(step)));
      settle = () => { settle = null; then(); };
      moving = host.frame(step);
    }
    host.onVisible((v) => { if (!v && settle) { host.unframe(moving); settle(); } });

    const N = (n) => Math.round(n * 10) / 10;
    const put = (el, x, y) => { el.style.transform = `translate(${N(x)}px, ${N(y)}px)`; };
    const D = (p) => `M${p.map(N).join(" ")}`;

    /** What only changes with the layout: the ruler's pieces, its numbers, its tears. */
    function drawRuler() {
      const { ruler, marks, off, r, down: v } = L;
      const at = (u) => (v ? { x: 0, y: u } : { x: u, y: 0 });
      const box = (a, b) => (v ? { x: 0, y: a, width: ruler.w, height: b - a } : { x: a, y: 0, width: b - a, height: ruler.h });
      gFill.replaceChildren();
      gTicks.replaceChildren();
      gTears.replaceChildren();
      gTicks.setAttribute("class", "ticks");
      if (!marks) return;
      for (const s of marks.segs) gFill.append(svg("rect", { ...box(off + s.a, off + s.b), class: s.odd ? "piece odd" : "piece" }));
      for (const t of marks.ticks) {
        const p = at(off + t.x);
        t.line = svg("path", { d: v ? D([p.x, p.y, ruler.w, p.y]) : D([p.x, 0, p.x, ruler.h]), class: "tick" });
        gTicks.append(t.line);
        if (!t.text) continue;
        t.el = svg("text", { x: v ? ruler.w / 2 : p.x + 0.35 * r, y: v ? p.y + 0.85 * r : ruler.h / 2, class: v ? "tick-text mid" : "tick-text" });
        t.el.textContent = t.text;
        gTicks.append(t.el);
      }
      for (const t of marks.tears) {
        const [a, b] = [off + t.a, off + t.b];
        const teeth = 4;
        const deep = 0.28 * r;
        const zig = (u, back) => Array.from({ length: teeth * 2 + 1 }, (_, i) => {
          const n = back ? teeth * 2 - i : i;
          const c = -2 + ((v ? ruler.w : ruler.h) + 4) * (n / (teeth * 2));
          return v ? [c, u + (n % 2 ? deep : 0)] : [u + (n % 2 ? deep : 0), c];
        });
        gTears.append(svg("path", { d: `${D([...zig(a), ...zig(b, true)].flat())}Z`, class: "tear" }), svg("path", { d: D(zig(a).flat()), class: "zig" }), svg("path", { d: D(zig(b).flat()), class: "zig" }));
        const text = svg("text", { class: "tear-text", ...(v ? { x: ruler.w / 2, y: (a + b + deep) / 2 } : { x: (a + b + deep) / 2, y: ruler.h / 2 }) });
        const parts = v && wide(t.text, 0.72 * r) > ruler.w ? t.text.split(/\s+(?=\S+$)/) : [t.text];
        text.append(...parts.map((line, i) => Object.assign(svg("tspan", { x: text.getAttribute("x"), dy: i ? "1.1em" : `${-(parts.length - 1) * 0.55}em` }), { textContent: line })));
        t.el = svg("g", {}, ...[...gTears.children].slice(-3), text);
        gTears.append(t.el);
      }
    }

    /** Draws `pose`. */
    function paint() {
      const { r, down: v } = L;
      const { ruler } = pose;
      strip.style.height = v ? `${N(pose.height)}px` : "";
      panel.style.height = `${N(pose.panel)}px`;
      // A ruler on its way to another length takes what is drawn on it along; its numbers come back when it's there.
      const stretch = v ? pose.ruler.h / L.ruler.h : 1;
      over.classList.toggle("stretching", Math.abs(stretch - 1) > 0.004);
      for (const g of [gFill, gTicks, gTears]) g.setAttribute("transform", `scale(1 ${stretch.toFixed(4)})`);
      put(over, ruler.x, ruler.y);
      over.style.width = `${N(ruler.w)}px`;
      over.style.height = `${N(ruler.h)}px`;
      const inset = 0;
      for (const [k, val] of Object.entries({ x: inset, y: inset, width: Math.max(0, ruler.w), height: Math.max(0, ruler.h), rx: 0.3 * r })) edge.setAttribute(k, N(val));
      // The tape, and what it measures: written on it where there's room, or just past its end.
      const { text, ...lying } = taped();
      // In the hand both are where the hand is, whatever else is still moving.
      if (held()) Object.assign(pose, { tape: { a: lying.a, b: lying.b }, marker: { ...along(L.scale.time(hold.u)), o: 1 } });
      const { a, b } = pose.tape;
      const m = pose.marker;
      const hand = v ? m.y - ruler.y : m.x - ruler.x;
      const wide_ = wide(text, 0.8 * r, 600);
      const long = v ? 1.2 * r : wide_;
      const span = v ? [0, a, ruler.w, b - a] : [a, 0, b - a, ruler.h];
      ["x", "y", "width", "height"].forEach((k, i) => tape.setAttribute(k, N(Math.max(0, span[i]))));
      const taken = [[a - 2, b + 2]];
      let written = null;
      const torn = (L.marks?.tears ?? []).map((t) => ({ t, from: L.off + t.a, to: L.off + t.b + 0.3 * r }));
      const covered = torn.filter((x) => a <= x.from + 1 && b >= x.to - 0.3 * r - 1);
      let mid = null;
      let beside = false;
      if (text && b - a > 1 && (!v || wide_ <= ruler.w)) {
        // The longest part of the tape with neither a tear nor the marker on it.
        const blocks = [...torn.map((x) => [x.from, x.to]), [hand - 0.65 * r, hand + 0.65 * r], [b, b]].filter(([c, d]) => d >= a && c <= b).sort((x, y) => x[0] - y[0]);
        let from = a + 0.2 * r;
        let best = [0, 0];
        for (const [c, d] of blocks) { if (c - from > best[1] - best[0]) best = [from, c]; from = Math.max(from, d); }
        const total = v ? ruler.h : ruler.w;
        const clear = (c, d) => c >= 0 && d <= total && !torn.some((x) => x.from < d && x.to > c);
        // Over a tear, a piece of the tape is only part of the way in a scale of its own, and the tear says how long it is
        // itself. So the whole stands beside the tape, unless it is what the one tear says already.
        if (!covered.length && best[1] - best[0] >= long + 0.3 * r) mid = (best[0] + best[1]) / 2;
        else if (covered.length !== 1 || covered[0].t.text !== text) beside = (mid = [b + 1.3 * r + long / 2, a - 1.3 * r - long / 2].find((c) => clear(c - long / 2 - 0.2 * r, c + long / 2 + 0.2 * r)) ?? null) !== null;
      }
      for (const x of torn) x.t.el.classList.toggle("taped", covered.includes(x));
      tapeText.textContent = mid === null ? "" : text;
      tag.style.display = beside ? "" : "none";
      if (beside) {
        const [w, h] = v ? [Math.min(ruler.w - 0.3 * r, wide_ + 0.5 * r), 1.2 * r] : [wide_ + 0.6 * r, ruler.h - 0.5 * r];
        const [x, y] = v ? [ruler.w / 2, mid] : [mid, ruler.h / 2];
        for (const [k, val] of Object.entries({ x: x - w / 2, y: y - h / 2, width: w, height: h, rx: 0.3 * r })) tag.setAttribute(k, N(val));
      }
      if (mid !== null) {
        tapeText.setAttribute("x", N(v ? ruler.w / 2 : mid));
        tapeText.setAttribute("y", N(v ? mid : ruler.h / 2));
        written = [mid - long / 2 - 0.25 * r, mid + long / 2 + 0.25 * r];
        taken.push(written);
      }
      if (m.o > 0.5) taken.push([hand - 0.95 * r, hand + 0.95 * r]);
      for (const t of L.marks?.ticks ?? []) {
        const u = L.off + t.x;
        t.line.classList.toggle("off", written !== null && u > written[0] && u < written[1]);
        if (!t.el) continue;
        const [c, d] = v ? [u + 0.35 * r, u + 1.3 * r] : [u + 0.3 * r, u + 0.35 * r + t.w];
        t.el.classList.toggle("off", taken.some(([p, q]) => q - p > 4 && c < q && d > p));
      }
      put(marker, m.x, m.y);
      marker.style.opacity = m.o;
      put(grab, v ? ruler.x - 0.5 * r : 0, v ? ruler.y : ruler.y - 0.5 * r);
      grab.style.width = `${v ? ruler.w + r : ruler.w}px`;
      grab.style.height = `${v ? ruler.h : ruler.h + r}px`;

      for (const e of events) {
        const it = pose.items[e.id];
        for (const el of [e.flag, e.bar, e.barName, e.pole, e.bead]) if (el) el.style.display = it ? "" : "none";
        if (!it) continue;
        e.pole.setAttribute("d", D(it.pole));
        e.bead.setAttribute("cx", N(it.bead[0]));
        e.bead.setAttribute("cy", N(it.bead[1]));
        e.bead.setAttribute("r", N(0.3 * r));
        e.pole.style.opacity = e.bead.style.opacity = it.po;
        put(e.flag, it.flag[0], it.flag[1]);
        e.flag.style.opacity = it.fo;
        e.flag.style.visibility = it.fo < 0.02 ? "hidden" : "";
        if (e.bar) {
          e.barName.classList.toggle("beside", !it.inside);
          put(e.bar, it.bar[0], it.bar[1]);
          Object.assign(e.bar.style, { width: `${N(it.bar[2])}px`, height: `${N(it.bar[3])}px`, opacity: it.bo, visibility: it.bo < 0.02 ? "hidden" : "" });
          put(e.barName, it.name[0], it.name[1]);
          Object.assign(e.barName.style, { opacity: it.no, visibility: it.no < 0.02 ? "hidden" : "" });
        }
        if (v && !placing && it.page) put(e.page, it.page[0], it.page[1]);
      }
      slots.forEach((el, j) => {
        const s = pose.slots[j];
        el.hidden = !s;
        if (!s) return;
        put(el, s.x, s.y);
        Object.assign(el.style, { width: `${N(s.w)}px`, height: `${N(s.h)}px` });
      });
      drawLinks();
      const e = now >= 0 ? events[now] : null;
      plumb.setAttribute("d", !v && e && !placing ? D([m.x, m.y, m.x, L.H]) : "");
      if (v && moving && settle && !held()) stage.scrollTop = pose.scroll;
    }

    /** What led to what: arcs under the ruler, or brackets beside the names when the line runs down. */
    function drawLinks() {
      const { r, down: v } = L;
      links.forEach((l) => {
        const on = now >= 0 && (l.cause.n === now || l.effect.n === now);
        l.el.classList.toggle("on", on);
        l.head.classList.toggle("on", on);
        const none = placing || !pose.items[l.cause.id] || !pose.items[l.effect.id];
        let d = "";
        let head = "";
        if (!none && !v) {
          const y = pose.ruler.y + pose.ruler.h;
          const ends = reach(l, L.scale);
          const [x1, x2] = ends.map((u) => pose.ruler.x + L.off + u);
          if (drawn(ends, r)) {
            const rx = Math.abs(x2 - x1) / 2;
            const ry = Math.min(L.arcs - 0.5 * r, Math.max(0.9 * r, rx * 0.7));
            d = `M${N(x1)} ${N(y)}C${N(x1)} ${N(y + ry * 1.33)} ${N(x2)} ${N(y + ry * 1.33)} ${N(x2)} ${N(y + 0.35 * r)}`;
            head = `M${N(x2 - 0.24 * r)} ${N(y + 0.5 * r)}L${N(x2)} ${N(y + 0.06 * r)}L${N(x2 + 0.24 * r)} ${N(y + 0.5 * r)}Z`;
          }
        } else if (!none && on) {
          const mine = links.filter((x) => x.cause.n === now || x.effect.n === now);
          const x = L.right + (0.35 + (0.75 * mine.indexOf(l)) / Math.max(1, mine.length - 1 || 1)) * r;
          const [y1, y2] = [l.cause, l.effect].map((e) => pose.items[e.id].pole[7] + (e.n === now ? (l.effect === e ? 0.15 : 0.6) * r : 0));
          const c = 0.3 * r;
          const s = Math.sign(y2 - y1) || 1;
          const x0 = L.right + 0.05 * r;
          d = `M${N(x0)} ${N(y1)}L${N(x - c)} ${N(y1)}Q${N(x)} ${N(y1)} ${N(x)} ${N(y1 + c * s)}L${N(x)} ${N(y2 - c * s)}Q${N(x)} ${N(y2)} ${N(x - c)} ${N(y2)}L${N(x0 + 0.3 * r)} ${N(y2)}`;
          head = `M${N(x0 + 0.42 * r)} ${N(y2 - 0.22 * r)}L${N(x0)} ${N(y2)}L${N(x0 + 0.42 * r)} ${N(y2 + 0.22 * r)}Z`;
        }
        l.el.setAttribute("d", d);
        l.head.setAttribute("d", head);
        if (on) gLinks.append(l.el, l.head);
      });
    }

    /** What the classes and the words say about where they are. */
    function refresh() {
      const on = current();
      for (const p of [intro, tray, finish, ...events.map((e) => e.page)]) p.classList.toggle("on", p === on);
      const line = known();
      for (const e of events) {
        const linked = now >= 0 && links.some((l) => (l.cause === e && l.effect.n === now) || (l.effect === e && l.cause.n === now));
        for (const el of [e.flag, e.bar, e.barName, e.pole, e.bead]) {
          if (!el) continue;
          el.classList.toggle("now", e.n === now);
          el.classList.toggle("linked", linked);
          el.classList.toggle("seen", seen.has(e));
          el.classList.toggle("got", e.got === "right");
          el.classList.toggle("shown", e.got === "shown");
          el.classList.toggle("says", e === accused);
          el.classList.toggle("landing", e === flying?.e);
        }
        e.page.querySelectorAll(".way p").forEach((p, i) => {
          const to = [...links.filter((l) => l.effect === e).map((l) => l.cause), ...links.filter((l) => l.cause === e).map((l) => l.effect)][i];
          p.hidden = queue.includes(to);
        });
        e.page.querySelectorAll(".way").forEach((w) => { w.hidden = [...w.querySelectorAll("p")].every((p) => p.hidden); });
      }
      slots.forEach((el, j) => {
        const s = j <= line.length;
        el.classList.toggle("aimed", aim === j);
        el.classList.toggle("shut", shut.has(j));
        el.classList.toggle("missed", missedAt === j);
        el.disabled = shut.has(j);
        el.tabIndex = placing && s && !shut.has(j) ? 0 : -1;
        const [a, b] = [line[j - 1], line[j]].map((e) => e && plain(e.name));
        el.setAttribute("aria-label", !a ? WORDS.first : !b ? WORDS.last : WORDS.between(a, b));
      });
      const last = now === events.length - 1;
      next.textContent = placing ? WORDS.card : now < 0 ? WORDS.start : last ? WORDS.all : WORDS.next;
      back.hidden = placing || now < 0;
      nav.hidden = placing && now < 0;
      marker.setAttribute("aria-valuenow", now + 1);
      marker.setAttribute("aria-valuetext", now < 0 ? WORDS.whole : [plain(events[now].name), say.when(events[now])].filter(Boolean).join(", "));
      marker.tabIndex = placing ? -1 : 0;
      [...far.children].forEach((b, i) => {
        const done = loose.length - queue.length;
        b.className = i < done ? "done" : i === done ? "now" : "";
      });
    }

    /** Lays it all out again and draws it: at once, or going there in `ms`. */
    function layout(ms = 0, then = null, scroll = null) {
      host.unframe(moving);
      settle = null;
      // Whatever comes in between, a press or another size of the box, must not leave a finished line half finished.
      if (ending) complete();
      if (!placing) answered = null;
      if (flying && !flying.now) flying = null;
      if (flying) flying.now = false;
      refresh();
      const lay = stage.scrollTop;
      L = fit(given);
      if (L.down && (scroll !== null || held())) L.scroll = scroll ?? lay;
      if (L.down) { said.hidden = !L.talk || !placing; if (L.talk) put(said, L.talk.x, L.talk.y); } else said.hidden = false;
      main.style.setProperty("--rw", `${L.ruler.w}px`);
      main.style.setProperty("--rh", `${L.ruler.h}px`);
      for (const l of lanes) l.el.style.display = "none";
      for (const l of L.lanes) { l.el.style.display = ""; put(l.el, l.x, l.y); }
      drawRuler();
      if (!ms && L.down) { go(posed(), 0, then); stage.scrollTop = L.scroll; }
      else go(posed(), ms, then);
    }
    let given = host.rem();
    host.onSize(() => {
      given = host.rem();
      hold = null;
      main.classList.remove("holding");
      layout();
    });

    /** Where his cursor can point: every event, the line, and the card in hand. */
    function report() {
      const rect = (el) => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
      const parts = { line: rect(over) };
      if (placing) parts.card = rect(card);
      for (const e of events) {
        if (queue.includes(e)) continue;
        const it = pose.items[e.id];
        parts[e.id] = rect(L.down && e.n === now && !placing ? e.page : it?.bo ? (L.down ? e.flag : e.bar) : e.flag);
      }
      host.parts(parts);
    }

    /* ---------- walking ---------- */

    function look(e) {
      seen.add(e);
      if (!practice && seen.size === events.length && !told) { told = true; return true; }
      return false;
    }
    let told = false;

    /** Opens event n (-1: the whole line). `from`: where the tape starts, the event they were at when left out. */
    function open(n, { from = now, sure = true, scroll = null } = {}) {
      if (n === now) return;
      if (n >= 0 && queue.includes(events[n])) return pick(events[n]);
      const was = now;
      since = n < 0 ? -1 : from;
      now = n;
      const finished = n >= 0 && sure && look(events[n]);
      const far0 = was < 0 || n < 0 || placing ? 0 : Math.abs(events[n].n - was);
      if (L.down || placing) layout(placing || hold ? 160 : 420, hold?.wait ? () => { if (hold) { hold.wait = false; walk(); } } : null, scroll);
      else if (held()) refresh();
      else {
        refresh();
        // The further in time, the longer the marker is on its way.
        const w = far0 ? Math.abs(L.scale.at(events[n].t) - L.scale.at(events[was].t)) / L.W : 0;
        const to = posed();
        // The tape starts where it is laid, not where the last one was.
        if (pose && now >= 0) { const e = events[now]; const u = L.off + L.scale.at(e.bar ? e.t : since >= 0 ? events[since].t : e.t); pose = { ...pose, tape: { a: u, b: u } }; }
        go(to, 260 + 620 * w);
      }
      tell();
      if (finished) host.mark("done");
    }
    const line = () => (placing ? known().map((e) => e.n) : events.map((e) => e.n));
    function step(by) {
      const list = line();
      const i = list.indexOf(now);
      if (by > 0) open(i === list.length - 1 ? -1 : list[i + 1]);
      else if (now >= 0) open(i === 0 ? -1 : list[i - 1]);
    }
    next.addEventListener("click", () => (placing ? open(-1) : step(1)));
    back.addEventListener("click", () => step(-1));

    // Along the ruler: the marker stays under the hand, the tape measures the way from where they set out, and what is going on
    // there opens. Let go, the marker settles on it.
    const handAt = (e) => {
      const box = strip.getBoundingClientRect();
      return (L.down ? e.y - box.top - L.ruler.y : e.x - box.left - L.ruler.x) - L.off;
    };
    const keep = (e) => ({ x: e.clientX, y: e.clientY });
    const beneath = (u) => goingOn(events, L.scale.at, u, 0.8 * L.r);
    function take(e, el, press) {
      if (placing || !e.isPrimary || e.button || hold) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      const u = handAt(keep(e));
      hold = { id: e.pointerId, from: now, at: keep(e), wait: true };
      // Taking hold of the marker doesn't move it; pressing the ruler brings it there.
      hold.shift = press ? 0 : L.scale.at(events[Math.max(0, now)].t) - u;
      const first = beneath(u + hold.shift);
      const t = P.clamp(L.scale.time(u + hold.shift), events[0].t, say.stop);
      hold.start = now >= 0 ? events[now].t : press ? first.t : events[0].t;
      main.classList.add("holding");
      marker.focus({ preventScroll: true });
      if (L.down && now < 0) {
        // The whole line opens out for walking; the place they took hold of stays under the hand.
        now = first.n;
        since = -1;
        refresh();
        L = fit(given);
        now = -1;
        const y = e.clientY - stage.getBoundingClientRect().top;
        const top = L.ruler.y + L.off + L.scale.at(t);
        const scroll = P.clamp(top - y, 0, Math.max(0, L.height + 1.2 * L.r - L.H));
        hold.shift = L.scale.at(t) - (y + scroll - L.ruler.y - L.off - parseFloat(getComputedStyle(stage).paddingTop));
        open(first.n, { sure: false, scroll });
      } else {
        hold.wait = false;
        if (press) walk();
      }
      // It goes on as far as there is line left under the hand, not to the end of the list.
      if (L.down) drift(() => (hold ? (hold.moved ? hold.at.y : null) : undefined), walk, (way) => {
        const u = handAt(hold.at) + hold.shift;
        return way > 0 ? L.scale.at(say.stop) - u : u;
      });
    }
    /** The marker goes where the hand is. */
    function walk() {
      if (!hold || hold.wait) return;
      hold.u = P.clamp(handAt(hold.at) + hold.shift, 0, L.scale.at(say.stop));
      const e = beneath(hold.u);
      if (hold.from < 0) hold.from = e.n;
      if (e.n !== now) open(e.n, { from: hold.from, sure: false });
      paint();
    }
    grab.addEventListener("pointerdown", (e) => take(e, grab, true));
    marker.addEventListener("pointerdown", (e) => take(e, marker, false));
    const letGo = (e) => {
      if (!hold || e.pointerId !== hold.id) return;
      // Pressed and let go before the line was laid out for walking: that is a press on the event.
      const n = hold.u === undefined ? (now < 0 ? beneath(handAt(hold.at) + hold.shift).n : now) : now;
      hold = null;
      main.classList.remove("holding");
      now = n;
      const finished = look(events[now]);
      layout(260);
      tell();
      if (finished) host.mark("done");
    };
    for (const el of [grab, marker]) {
      el.addEventListener("pointermove", (e) => {
        if (!hold || e.pointerId !== hold.id) return;
        hold.moved ||= Math.hypot(e.clientX - hold.at.x, e.clientY - hold.at.y) > 2 || hold.u !== undefined;
        if (!hold.moved) return;
        hold.at = keep(e);
        walk();
      });
      el.addEventListener("pointerup", letGo);
      el.addEventListener("pointercancel", letGo);
    }
    /**
     * Near an end of the box the list goes on under a hand that holds something, also when the hand keeps still. `where` is
     * how far down the hand is: null when it isn't over the line yet, undefined when it has let go. `left` is how far it may
     * still go that way (1 down, -1 up).
     */
    function drift(where, then, left = () => Infinity) {
      const y = where();
      if (y === undefined || !L.down) return;
      const b = stage.getBoundingClientRect();
      const near = 2.4 * L.r;
      const deep = y === null ? 0 : y < b.top + near ? y - b.top - near : y > b.bottom - near ? y - b.bottom + near : 0;
      const was = stage.scrollTop;
      if (deep) stage.scrollTop += Math.sign(deep) * P.clamp(Math.min(1, Math.abs(deep) / near) * 0.55 * L.r, 0, Math.max(0, left(Math.sign(deep))));
      if (stage.scrollTop !== was) then();
      host.frame(() => drift(where, then, left));
    }

    /* ---------- placing ---------- */

    let answered = null; // where the last answer belongs: a gap, or the event that went in
    let aim = null; // the gap the card is over
    let missedAt = null;
    let accused = null; // the event that shows it can't go there
    let carry = null;
    let flying = null; // the event on its way from the hand to its place
    let ending = false; // the last one is in, and the line is about to stretch

    function deal() {
      const e = queue[0];
      if (!e) return;
      card.replaceChildren(...cardFace(e).children);
      card.classList.remove("come");
      void card.offsetWidth;
      card.classList.add("come");
      tex(chip, e.name);
      main.classList.remove("unfolded");
      how.classList.add("on");
    }
    function answer(kind, text, where = null) {
      answered = where;
      how.classList.toggle("on", !kind);
      said.className = `said ${kind ?? ""} ${kind ? "on" : ""}`;
      tex(said, text ?? "");
      if (kind === "miss" && tries.get(queue[0])?.length > 1) said.append(" ", show);
    }
    /** Takes another of the loose ones in hand. */
    function pick(e) {
      now = -1;
      if (queue[0] !== e) {
        queue = [e, ...queue.filter((x) => x !== e)];
        shut = new Set();
        missedAt = accused = aim = null;
        answer(null);
        deal();
      }
      layout(160);
      tell();
    }

    const chipTo = (cx, y) => {
      const w = chip.offsetWidth / 2 + 6;
      const x = P.clamp(cx, w, main.clientWidth - w);
      chip.style.transform = `translate(${N(x)}px, ${N(y)}px) translate(-50%, -100%)`;
    };
    function over_(j) {
      if (aim === j) return;
      aim = j;
      refresh();
      go(posed(), 140, null, quick);
    }
    /** The open gap nearest to the hand, when it is over the line. */
    function gapAt(x, y) {
      const box = stage.getBoundingClientRect();
      if (x < box.left - 20 || x > box.right + 20 || y < box.top - 20 || y > box.bottom) return null;
      const s = strip.getBoundingClientRect();
      const u = L.down ? y - s.top : x - s.left;
      let best = null;
      L.slots.forEach((g, j) => { if (!shut.has(j) && (best === null || Math.abs((L.down ? g.y : g.x) - u) < Math.abs((L.down ? L.slots[best].y : L.slots[best].x) - u))) best = j; });
      return best;
    }
    card.addEventListener("pointerdown", (e) => {
      if (!e.isPrimary || !queue.length) return;
      carry = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false };
      card.setPointerCapture(e.pointerId);
    });
    card.addEventListener("pointermove", (e) => {
      if (!carry || e.pointerId !== carry.id) return;
      if (!carry.on && Math.hypot(e.clientX - carry.x, e.clientY - carry.y) < 5) return;
      if (!carry.on) {
        carry.on = true;
        missedAt = accused = null;
        main.classList.add("carrying");
        if (main.classList.contains("unfolded")) { main.classList.remove("unfolded"); layout(); }
        const height = () => (carry.at?.[1] < stage.getBoundingClientRect().bottom ? carry.at[1] : null);
        if (L.down) drift(() => (carry ? height() : undefined), () => over_(gapAt(...carry.at)));
      }
      chipTo(e.clientX, e.clientY - 1.5 * L.r);
      carry.at = [e.clientX, e.clientY];
      over_(gapAt(e.clientX, e.clientY));
    });
    const release = (e) => {
      if (!carry || e.pointerId !== carry.id) return;
      const was = carry;
      carry = null;
      if (!was.on) return;
      skip = true;
      main.classList.remove("carrying");
      if (e.type === "pointerup" && aim !== null) drop(aim, was.at);
      else over_(null);
    };
    card.addEventListener("pointerup", release);
    card.addEventListener("pointercancel", release);
    let skip = false; // the click that ends a drag isn't a press
    card.addEventListener("click", () => {
      if (skip) { skip = false; return; }
      if (aim !== null) return drop(aim);
      // A text too long for the card in a narrow box opens with a press on it, and closes with the next.
      const text = card.querySelector(".text");
      if (!main.classList.contains("unfolded") && text.scrollHeight <= text.clientHeight + 1) return;
      main.classList.toggle("unfolded");
      layout(160);
    });

    /** Puts the card in gap j: judged by its neighbours. `at`: where the hand let go of it. */
    function drop(j, at = null) {
      const e = queue[0];
      if (!placing || !e || shut.has(j)) return;
      if (now >= 0) now = -1;
      flying = null;
      const line = known();
      const v = verdict(line, e, j);
      // This try, for what they know: between which two they put it.
      host.tried(`event.${e.id}`, { picked: [line[j - 1], e, line[j]].filter(Boolean).map((x) => plain(x.name)).join(" → "), right: !v });
      if (!v) return land(e, j, "right", at);
      const wrong = tries.get(e) ?? [];
      tries.set(e, [...wrong, j]);
      mistakes.push(`${plain(e.name)} put ${v.way === "after" ? "before" : "after"} ${plain(v.other.name)}`);
      // Every gap on that side of the event that says no is out too.
      const edgeAt = line.indexOf(v.other);
      for (let g = 0; g <= line.length; g++) if (v.way === "after" ? g <= edgeAt : g > edgeAt) shut.add(g);
      missedAt = j;
      accused = v.other;
      aim = null;
      const [said_, going] = v.link === "cause" ? ["causeOf", "causeBegun"] : v.link === "effect" ? ["effectOf", "effectBegins"] : v.way === "after" ? ["after", "begun"] : ["before", "begins"];
      const why = WORDS[v.during ? going : said_](v.other.name);
      answer("miss", [why, e.clue].filter(Boolean).join(" "), { gap: j });
      card.classList.remove("come", "no");
      void card.offsetWidth;
      card.classList.add("no");
      refresh();
      if (L.down) layout(160); else go(posed(), 160, null, quick);
      tell();
      if (wrong.length + 1 === 2) host.mark("stuck");
    }

    function land(e, j, how_, at = null) {
      const had = main.contains(document.activeElement) && document.activeElement !== document.body;
      const s = strip.getBoundingClientRect();
      const g = L.slots[j];
      const from = at ? [at[0] - s.left - chip.offsetWidth / 2, at[1] - s.top - 1.5 * L.r - chip.offsetHeight] : [g.x + 0.3 * L.r, g.y - 3 * L.r];
      e.got = how_;
      queue.shift();
      shut = new Set();
      missedAt = accused = aim = null;
      const date = say.when(e);
      answer("good", [(how_ === "right" ? WORDS.right : WORDS.shown)(e.name, date), e.why ?? e.clue].filter(Boolean).join(" "), { event: e });
      // It starts as the card they let go of, and goes to its own place.
      flying = { e, now: true };
      // The gap it went into becomes two.
      const slotsWere = { ...pose.slots };
      for (let g = L.slots.length; g > j; g--) slotsWere[g] = slotsWere[g - 1];
      const foot = L.down ? [L.ruler.x + L.ruler.w, g.y] : [g.x, L.ruler.y];
      pose = { ...pose, slots: slotsWere, items: { ...pose.items, [e.id]: { pole: [...foot, ...foot, ...foot, ...foot], bead: foot, po: 0, flag: from, fo: 1, bar: [...foot, 0, 0], bo: 0, name: foot, no: 0 } } };
      if (queue.length) {
        deal();
        layout(480, () => { flying = null; refresh(); });
        if (had) card.focus({ preventScroll: true });
        tell();
        return;
      }
      // The last one is in: a moment to see it, then the line stretches to its true lengths.
      layout(480, () => rest(700, () => {
        complete();
        over.classList.add("fresh");
        layout(1300, () => over.classList.remove("fresh"));
        if (had) next.focus({ preventScroll: true });
      }));
      ending = placing;
      tell();
      host.mark("done");
    }

    /** All of them are in: from now on they walk. */
    function complete() {
      ending = placing = false;
      flying = null;
      wrapUp();
    }
    function wrapUp() {
      const missed = loose.filter((e) => tries.has(e) || e.got === "shown");
      result.textContent = missed.length ? WORDS.allDone(loose.length) : WORDS.allFirst(loose.length);
      review.replaceChildren(...(missed.length ? [make("span", "word", WORDS.another)] : []), ...missed.map((e) => {
        const b = make("button", "to");
        b.type = "button";
        tex(b, e.name);
        b.addEventListener("click", () => open(e.n));
        return b;
      }));
    }

    function restart() {
      now = since = -1;
      placing = true;
      queue = deck();
      tries = new Map();
      mistakes = [];
      shut = new Set();
      aim = missedAt = accused = null;
      for (const e of loose) e.got = null;
      over.classList.remove("fresh");
      answer(null);
      deal();
      layout(900);
      tell();
    }
    again.addEventListener("click", () => { restart(); card.focus({ preventScroll: true }); });
    const showIt = () => { if (placing && queue.length) { if (now >= 0) now = -1; land(queue[0], placeOf(known(), queue[0]), "shown"); } };
    show.addEventListener("click", () => {
      // They didn't know it. After a try that's known already, and when he shows it, it says nothing about them.
      if (placing && queue.length && !tries.has(queue[0])) host.tried(`event.${queue[0].id}`, { right: false });
      showIt();
    });

    /* ---------- keys ---------- */

    main.addEventListener("keydown", (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (placing && now < 0) {
        if (!queue.length) return;
        const open_ = L.slots.map((_, j) => j).filter((j) => !shut.has(j));
        if (by) {
          const i = open_.indexOf(aim);
          over_(aim === null ? open_[by > 0 ? 0 : open_.length - 1] : open_[P.clamp(i + by, 0, open_.length - 1)]);
          card.focus({ preventScroll: true });
          if (L.down) stage.scrollTop = L.slots[aim].y - L.H / 2;
        } else if (e.key === "Escape" && aim !== null) over_(null);
        else return;
      } else if (by) step(by);
      else if (e.key === "Home") open(placing ? known()[0].n : 0);
      else if (e.key === "End") open(placing ? known().at(-1).n : events.length - 1);
      else if (e.key === "Escape" && now >= 0) open(-1);
      else return;
      e.preventDefault();
    });

    /* ---------- his hand on it ---------- */

    host.onSet((v) => {
      if (typeof v.at === "number") open(P.clamp(Math.round(v.at), 0, events.length) - 1);
    });
    host.action("next", () => step(1));
    host.action("back", () => step(-1));
    if (practice) {
      host.action("place", showIt);
      host.action("again", restart);
    }
    for (const e of events) host.action(e.id, () => open(e.n));

    deal();
    if (!practice) placing = false;
    layout();
    tell();
    host.ready();
  }

  build.pure = pure;
  (window.widgetKinds ??= {}).timeline = build;
})();
