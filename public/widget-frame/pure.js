// The parts of the widget kit that only compute: no page, no drawing. Loaded first in every widget frame, and imported by
// tests/widgets/kit.test.ts, which is why it only sets one global. runtime.js takes it away before a lab's script runs.
(() => {
  "use strict";

  /** Like game.js: the order on screen follows from the words, so the same quiz always looks the same. */
  function shuffled(list, says) {
    const salt = list.map(says).join("|");
    const rank = (x) => {
      let h = 2166136261;
      for (const c of says(x) + salt) h = Math.imul(h ^ c.codePointAt(0), 16777619);
      h = Math.imul(h ^ (h >>> 15), 2246822507);
      return (h ^ (h >>> 13)) >>> 0;
    };
    const out = list.map((x) => [rank(x), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
    // Never the order it was written in: that is where the right answer would be first more often than not.
    if (out.length > 1 && out.every((x, i) => x === list[i])) out.push(out.shift());
    return out;
  }

  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  /** Ticks at 1, 2 or 5 times a power of ten, about `count` of them between lo and hi. */
  function niceTicks(lo, hi, count) {
    const span = hi - lo;
    if (!(span > 0) || !Number.isFinite(span)) return { step: 1, ticks: [] };
    const rough = span / Math.max(1, count);
    const power = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough * 0.999) ?? 10 * power;
    const ticks = [];
    for (let i = Math.ceil(lo / step - 1e-9); i * step <= hi + step * 1e-9 && ticks.length < 200; i++) {
      ticks.push(Number((i * step).toPrecision(12)));
    }
    return { step, ticks };
  }

  /** How many decimals a step needs: 0.25 → 2, 5 → 0. */
  function decimalsOf(step) {
    if (!Number.isFinite(step) || step <= 0) return 0;
    const s = String(Number(step.toPrecision(10)));
    const e = /e-(\d+)$/.exec(s);
    if (e) return Math.min(10, Number(e[1]) + ((s.split("e")[0].split(".")[1] ?? "").length));
    return Math.min(10, (s.split(".")[1] ?? "").length);
  }

  const SUPER = { "-": "⁻", 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };

  /** A number as a person writes it: three figures unless `digits` says how many decimals, and powers of ten when huge or tiny. */
  function fmt(value, digits) {
    if (typeof value !== "number") return String(value ?? "");
    if (!Number.isFinite(value)) return "—";
    if (Number.isInteger(digits) && digits >= 0) {
      const fixed = value.toFixed(Math.min(10, digits));
      return /^-0(\.0+)?$/.test(fixed) ? fixed.slice(1) : group(fixed);
    }
    if (value === 0) return "0";
    const abs = Math.abs(value);
    if (abs >= 1e6 || abs < 1e-3) {
      const [m, e] = value.toExponential(2).split("e");
      return `${Number(m)} × 10${[...String(Number(e))].map((c) => SUPER[c]).join("")}`;
    }
    return group(String(Number(value.toPrecision(3))));
  }
  /** 12300 → 12,300. Only from five figures, so a year or a 4-digit number stays as it is. */
  function group(s) {
    const [whole, part] = s.split(".");
    const digitsOnly = whole.replace("-", "");
    if (digitsOnly.length < 5) return s;
    const grouped = digitsOnly.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return (whole.startsWith("-") ? "-" : "") + grouped + (part === undefined ? "" : "." + part);
  }

  /** Onto the slider's own steps, counted from min, and inside its range. */
  function snap(value, min, max, step) {
    const n = Math.round((clamp(value, min, max) - min) / step);
    return clamp(Number((min + n * step).toPrecision(12)), min, max);
  }

  /**
   * From the lab's own numbers to the drawing's pixels, and back. `view` is {x: [lo, hi], y: [lo, hi]} with y going up;
   * `box` is where it goes on the drawing, in pixels with y going down.
   */
  function makeScale(view, box) {
    const [x0, x1] = view.x;
    const [y0, y1] = view.y;
    const sx = box.width / (x1 - x0);
    const sy = box.height / (y1 - y0);
    return {
      sx, sy,
      px: (x) => box.left + (x - x0) * sx,
      py: (y) => box.top + (y1 - y) * sy,
      wx: (px) => x0 + (px - box.left) / sx,
      wy: (py) => y1 - (py - box.top) / sy,
    };
  }

  /** A handle stays inside its area: {x: [lo, hi], y: [lo, hi]}. */
  const inside = (area, x, y) => ({ x: clamp(x, area.x[0], area.x[1]), y: clamp(y, area.y[0], area.y[1]) });

  /**
   * A function as lines through `n` points from `from` to `to`. Where it has no value, or jumps past the edges between two
   * points (tan x near π/2), the line breaks. Values far past the edges are pulled in, so the line still leaves the drawing.
   */
  function sample(f, from, to, n, yLo, yHi) {
    const span = yHi - yLo;
    const mid = (yLo + yHi) / 2;
    const far = span * 20;
    const segments = [];
    let run = [];
    let before = null;
    for (let i = 0; i <= n; i++) {
      const x = from + ((to - from) * i) / n;
      const y = f(x);
      const ok = typeof y === "number" && Number.isFinite(y);
      // A leap of several heights of the drawing from one side of it to the other is a pole, not a steep line.
      const jump = ok && before !== null && Math.abs(y - before) > span * 4 && Math.sign(y - mid) !== Math.sign(before - mid);
      if (!ok || jump) {
        if (run.length > 1) segments.push(run);
        run = [];
      }
      if (ok) run.push([x, clamp(y, yLo - far, yHi + far)]);
      before = ok ? y : null;
    }
    if (run.length > 1) segments.push(run);
    return segments;
  }

  /**
   * Fixed steps for a loop: each frame adds the time that passed, and the loop takes as many whole steps as fit. A frame
   * that comes very late (the tab was away) counts as `most` steps at most, so nothing leaps ahead.
   */
  function stepper(step, most) {
    let owed = 0;
    return (seconds) => {
      owed = Math.min(owed + Math.max(0, seconds), step * most);
      const n = Math.floor(owed / step + 1e-9);
      owed -= n * step;
      return n;
    };
  }

  /** Text with maths: $…$ is KaTeX, **…** is bold. Everything else is plain text. A lone $ (a price) stays a $. */
  function splitText(text) {
    const parts = [];
    const re = /\$((?:\\.|[^$\\])+?)\$|\*\*([^*]+)\*\*/g;
    let at = 0;
    for (let m; (m = re.exec(text)); ) {
      if (m.index > at) parts.push({ kind: "text", text: text.slice(at, m.index) });
      parts.push(m[1] !== undefined ? { kind: "maths", text: m[1] } : { kind: "bold", text: m[2] });
      at = re.lastIndex;
    }
    if (at < text.length) parts.push({ kind: "text", text: text.slice(at) });
    return parts;
  }

  /** One line, short enough for the companion to read and for the board's log: at most 300 characters. */
  function oneLine(message) {
    const line = String(message ?? "").replace(/\s+/g, " ").trim() || "Something went wrong.";
    return line.length > 300 ? line.slice(0, 299) + "…" : line;
  }

  /** The line of the lab's script where an error came from, if its stack says so. */
  function lineOf(error) {
    // The script's own frames are named lab.js alone (its sourceURL); the kit's file is …/widget-frame/lab.js.
    const m = /(?:^|[\s(@])lab\.js:(\d+):\d+/m.exec(String(error?.stack ?? ""));
    return m ? Number(m[1]) : null;
  }

  /** An arrow's head: the three corners of a triangle at (x2, y2), in pixels. */
  function arrowHead(x1, y1, x2, y2, size) {
    const a = Math.atan2(y2 - y1, x2 - x1);
    const back = (s) => [x2 - size * Math.cos(a + s), y2 - size * Math.sin(a + s)];
    return [[x2, y2], back(0.45), back(-0.45)];
  }

  globalThis.widgetPure = { shuffled, clamp, niceTicks, decimalsOf, fmt, snap, makeScale, inside, sample, stepper, splitText, oneLine, lineOf, arrowHead };
})();
