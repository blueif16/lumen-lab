// Scenes: drawings where the model says what is there and how it relates, and this works out where everything goes. It does
// for pictures what flow.js does for boxes and arrows: no coordinate comes from the model, so light bends the right way and
// the lit half of a moon faces its sun. The subjects are in scene-science.js and scene-maths.js, which add their kinds here.
//
// The first half is pure: from a scene and a size to shapes, labels and numbers. lib/slide-kit/scenes.ts runs the same code
// on the server to check what the model wrote, and tests/frame/scenes.test.ts measures the shapes. The second half is the
// page: it draws them, lists the steps beside the drawing and moves from one to the next.
(() => {
  "use strict";

  const RAD = Math.PI / 180;

  /* ---------- plane geometry, in pixels, y down ---------- */

  const g = {
    RAD,
    add: (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1]],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1],
    cross: (a, b) => a[0] * b[1] - a[1] * b[0],
    len: (a) => Math.hypot(a[0], a[1]),
    far: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]),
    unit: (a) => { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l]; },
    mix: (a, b, t = 0.5) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
    /** The direction at so many degrees, counterclockwise from the right, as on paper. */
    way: (deg) => [Math.cos(deg * RAD), -Math.sin(deg * RAD)],
    at: (c, r, deg) => [c[0] + r * Math.cos(deg * RAD), c[1] - r * Math.sin(deg * RAD)],
    /** The other way round: the degrees of a direction, from 0 to 360. */
    deg: (v) => (Math.atan2(-v[1], v[0]) / RAD + 360) % 360,
    arc: (c, r, from, to, step = 4) => {
      const n = Math.max(2, Math.ceil(Math.abs(to - from) / step));
      return Array.from({ length: n + 1 }, (_, i) => g.at(c, r, from + ((to - from) * i) / n));
    },
    /** Where the lines through a in direction u and through b in direction v meet. null if they're parallel. */
    meet: (a, u, b, v) => {
      const d = g.cross(u, v);
      return Math.abs(d) < 1e-9 ? null : g.add(a, u, g.cross(g.sub(b, a), v) / d);
    },
    /** From p in direction d to the edge of the rectangle. */
    toEdge: (p, d, [x0, y0, x1, y1]) => {
      const tx = d[0] > 1e-9 ? (x1 - p[0]) / d[0] : d[0] < -1e-9 ? (x0 - p[0]) / d[0] : Infinity;
      const ty = d[1] > 1e-9 ? (y1 - p[1]) / d[1] : d[1] < -1e-9 ? (y0 - p[1]) / d[1] : Infinity;
      return g.add(p, d, Math.max(0, Math.min(tx, ty)));
    },
    inside: (p, poly) => {
      let is = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [a, b] = [poly[i], poly[j]];
        if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) is = !is;
      }
      return is;
    },
  };
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const list = (x) => (Array.isArray(x) ? x : x === undefined || x === null ? [] : [x]);
  const isObject = (x) => typeof x === "object" && x !== null && !Array.isArray(x);

  /* ---------- numbers and formulas ---------- */

  /** The ways to write a number, kept: making one takes longer than using it, and a drawing on the move writes hundreds. */
  const writers = new Map();
  function writer(lang, options) {
    const key = lang + JSON.stringify(options);
    if (!writers.has(key)) {
      let made = null;
      try { made = new Intl.NumberFormat(lang, options); } catch { /* not a language it knows */ }
      writers.set(key, made ?? new Intl.NumberFormat("en", options));
    }
    return writers.get(key);
  }
  const decimalsOf = (n, digits) => (Math.abs(n) >= 1000 ? 0 : clamp(digits - 1 - Math.floor(Math.log10(Math.abs(n) || 1)), 0, 6));

  /** A number as it's printed: three figures are enough for a drawing, and whole numbers stay whole. A year isn't 1,945. */
  function show(x, lang = "en", digits = 3, isMark = false) {
    if (!Number.isFinite(x)) return "∞";
    const n = Math.abs(x) < 1e-9 ? 0 : x;
    // The length of a light wave in metres isn't 0.
    if (n && Math.abs(n) < 1e-6) { const e = Math.floor(Math.log10(Math.abs(n))); return `${show(n / 10 ** e, lang, digits)} × 10⁻${[...String(-e)].map((d) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[d]).join("")}`; }
    return writer(lang, { maximumFractionDigits: decimalsOf(n, digits), useGrouping: Math.abs(n) >= (isMark ? 10000 : 1000) }).format(n).replace("-", "−");
  }
  /** A share of 100, written as the language does: 50% in English, 50 % in German. */
  const percent = (x, lang = "en", digits = 3) => (Number.isFinite(x) ? writer(lang, { style: "percent", maximumFractionDigits: decimalsOf(x, digits) }).format(x / 100).replace("-", "−") : "∞");

  /** "3/4", "2.5" or 2.5. */
  function numberOf(x) {
    if (typeof x === "number") return x;
    const m = /^\s*([-−]?[\d.]+)\s*(?:\/\s*([\d.]+))?\s*$/.exec(String(x ?? ""));
    return m ? Number(m[1].replace("−", "-")) / (m[2] === undefined ? 1 : Number(m[2])) : NaN;
  }

  const FUNCTIONS = { sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, exp: Math.exp, ln: Math.log, log: Math.log10, sqrt: Math.sqrt, abs: Math.abs };
  const compiled = new Map();

  /** Reads "2x^2 - 3 sin(x)" and gives a function of its letters. Throws an Error that says where it got lost. */
  function formula(text) {
    if (compiled.has(text)) return compiled.get(text);
    const tokens = String(text).replace(/−|–/g, "-").replace(/·|×/g, "*").replace(/²/g, "^2").replace(/³/g, "^3").replace(/π/g, " pi ").replace(/\*\*/g, "^").match(/\d+\.?\d*|\.\d+|[A-Za-z]+|[-+*/^(),]|\S/g) ?? [];
    let i = 0;
    const names = new Set();
    const lost = () => new Error(`The formula "${text}" can't be read at "${tokens[i] ?? "its end"}". Write it like 2x^2 - 3sin(x) + 1.`);
    const take = (t) => tokens[i] === t && ++i;
    const sum = () => {
      let a = product();
      for (;;) {
        if (take("+")) { const [l, r] = [a, product()]; a = (v) => l(v) + r(v); }
        else if (take("-")) { const [l, r] = [a, product()]; a = (v) => l(v) - r(v); }
        else return a;
      }
    };
    const product = () => {
      let a = signed();
      for (;;) {
        if (take("*")) { const [l, r] = [a, signed()]; a = (v) => l(v) * r(v); }
        else if (take("/")) { const [l, r] = [a, signed()]; a = (v) => l(v) / r(v); }
        else if (/^[\d.A-Za-z(]/.test(tokens[i] ?? "")) { const [l, r] = [a, power()]; a = (v) => l(v) * r(v); }
        else return a;
      }
    };
    const signed = () => {
      if (take("-")) { const a = signed(); return (v) => -a(v); }
      take("+");
      return power();
    };
    const power = () => {
      const a = atom();
      if (!take("^")) return a;
      const b = signed();
      return (v) => a(v) ** b(v);
    };
    /** What a function without brackets is of: "sin 2x" is the sine of 2x, and "sin x cos x" is a product of two. */
    const all = () => {
      let a = power();
      for (;;) {
        const [t, before] = [tokens[i] ?? "", tokens[i - 1]];
        const more = t === "(" ? /^[\d.]|^pi$/.test(before) : /^[\d.A-Za-z]/.test(t) && !Object.keys(FUNCTIONS).some((k) => t.startsWith(k));
        if (!more) return a;
        const [l, r] = [a, power()];
        a = (v) => l(v) * r(v);
      }
    };
    const atom = () => {
      const t = tokens[i];
      if (t === undefined) throw lost();
      if (/^[\d.]/.test(t)) { i++; const n = Number(t); return () => n; }
      if (take("(")) { const a = sum(); if (!take(")")) throw lost(); return a; }
      if (!/^[A-Za-z]/.test(t)) throw lost();
      i++;
      if (Object.hasOwn(FUNCTIONS, t)) {
        const f = FUNCTIONS[t];
        // "sin^2(x)" is the square of the sine.
        let to = 1;
        if (take("^")) { to = Number(tokens[i]); if (!(to > 0)) throw lost(); i++; }
        let a;
        if (take("(")) { a = sum(); if (!take(")")) throw lost(); } else a = all();
        return to === 1 ? (v) => f(a(v)) : (v) => f(a(v)) ** to;
      }
      if (t === "pi") return () => Math.PI;
      if (t === "e") return () => Math.E;
      // "ab" is a times b, as in maths, and "pix" is pi times x.
      if (t.length > 1) {
        const head = ["pi", ...Object.keys(FUNCTIONS)].filter((k) => t.startsWith(k)).sort((a, b) => b.length - a.length)[0] ?? t[0];
        tokens.splice(--i, 1, head, t.slice(head.length));
        return atom();
      }
      names.add(t);
      return (v) => v[t];
    };
    const run = sum();
    if (i < tokens.length) throw lost();
    const made = Object.assign((v) => run(v), { names });
    if (compiled.size > 300) compiled.clear();
    compiled.set(text, made);
    return made;
  }

  /* ---------- a scene in its states ---------- */

  const kinds = {};

  /** JSON, without the one key that would change what every object on the server inherits. */
  const parse = (text) => JSON.parse(text, (key, value) => (key === "__proto__" ? undefined : value));

  /** The part with this id, wherever in the scene it stands. */
  function partCalled(node, id) {
    if (Array.isArray(node)) {
      for (const x of node) { const hit = partCalled(x, id); if (hit) return hit; }
    } else if (isObject(node)) {
      if (node.id === id) return node;
      for (const [k, x] of Object.entries(node)) if (k !== "steps") { const hit = partCalled(x, id); if (hit) return hit; }
    }
    return null;
  }
  function mergeInto(to, changes) {
    for (const [k, v] of Object.entries(changes)) {
      if (k === "__proto__") continue;
      if (isObject(v) && Object.hasOwn(to, k) && isObject(to[k])) mergeInto(to[k], v);
      else to[k] = structuredClone(v);
    }
  }
  /** Where a step's change goes: to the part with that id, or to the field of the scene with that name. */
  function change(scene, set) {
    for (const [name, value] of Object.entries(set ?? {})) {
      if (name === "__proto__") continue;
      const part = partCalled(scene, name) ?? (Object.hasOwn(scene, name) && isObject(scene[name]) ? scene[name] : null);
      if (part && isObject(value)) mergeInto(part, value);
      else scene[name] = structuredClone(value);
    }
    return scene;
  }

  /** The scene as it opens, and as it is at each step. A step changes what the one before it left. */
  function statesOf(scene) {
    const { steps, ...rest } = scene;
    const first = structuredClone(rest);
    const states = [first];
    for (const s of list(steps)) states.push(change(structuredClone(states.at(-1)), isObject(s?.set) ? s.set : {}));
    // What settle trips over, the drawing trips over too, and there it gets its message.
    try { kinds[scene.draw]?.settle?.(states); } catch { /* see drawState */ }
    return states;
  }

  /** Halfway between two states: numbers run, everything else is already the new one. What is hidden in only one of them fades. */
  function between(a, b, t) {
    if (typeof a === "number" && typeof b === "number") return a + (b - a) * t;
    if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) return b.map((x, i) => between(a[i], x, t));
    if (isObject(a) && isObject(b)) {
      const out = {};
      for (const k of Object.keys(b)) out[k] = k in a ? between(a[k], b[k], t) : b[k];
      if (a.hidden || b.hidden) {
        const seen = (a.hidden ? 0 : 1 - t) + (b.hidden ? 0 : t);
        if (seen > 0.001) { out.hidden = false; out.seen = seen; } else out.hidden = true;
      }
      return out;
    }
    return b;
  }

  /* ---------- the pen ---------- */

  /** Far more than anyone can read. It keeps a slip such as 5,000 marks from holding up the server, which draws each scene to check it. */
  const MOST = { shapes: 3000, labels: 90 };
  const ANY = [0, 180, 90, 270, 45, 135, 315, 225, 22, 158, 338, 202, 67, 113, 293, 247];

  /**
   * What a kind draws with. Everything belongs to the part it's drawn in, so that a step can bring out a part and the
   * companion can point at it. Lines and shapes are kept as points, because the labels have to stay clear of them.
   */
  function penFor(size, measure, lang) {
    // Names come from the model, so they are looked up in objects that inherit nothing.
    const shapes = [], labels = [], parts = new Map(), facts = Object.create(null), wrongs = [], absent = [];
    let now = null;
    const part = (id, opts = {}) => {
      if (!parts.has(id)) parts.set(id, { id, kind: "box", ...opts });
      return parts.get(id);
    };
    const full = () => wrong("This is more than one drawing can show. Leave out what the slide's point doesn't need.");
    const put = (shape) => {
      if (shapes.length > MOST.shapes) full();
      if (![...(shape.points ?? []), ...(shape.c ? [shape.c, [shape.r, 0]] : [])].every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))) wrong(`"${now}" can't be drawn with these numbers. One of them is 0, or far too large or small.`);
      shapes.push({ part: now, ...shape });
      return shape;
    };
    const pen = {
      ...size, lang,
      /**
       * opts.kind: "box" or "arrow", what the companion takes it for. opts.back: scenery, which a step never dims. opts.joins:
       * the two parts an arrow runs between. opts.of: the piece of the scene it stands for, which can be hidden, or fading in or
       * out between two steps.
       */
      in(id, draw, { of, ...opts } = {}) {
        if (of?.hidden) return;
        if (of?.seen !== undefined) opts.seen = of.seen;
        const before = now;
        now = part(id, opts).id;
        draw();
        now = before;
      },
      /** cls: a colour and a weight, such as "main w3". opts: arrow, closed, soft (a label may lie on it), solid (it may not). */
      line: (points, cls, opts = {}) => put({ points, cls: `ln ${cls}`, ...opts }),
      area: (points, cls, opts = {}) => put({ points, closed: true, cls: `fl ${cls}`, ...opts }),
      circle: (c, r, cls, opts = {}) => put({ c, r, cls, ...opts }),
      dot: (c, cls = "ink", r = 6) => put({ c, r, cls: `hd ${cls}`, solid: true }),
      /**
       * Where a text may go: beside a point (left or right: it starts or ends there), near one (at, with dir: the sides to try
       * first, in degrees), along a line (along: [a, b]), on the first free one of some spots (spots: the middles), or in a
       * corner of an area (corners: [x0, y0, x1, y1]) or beside a curve (beside: [[point, direction], …]). r keeps it off a
       * round thing. on: it lies on a shape on purpose. lead: a thin line back to its thing, always or (false) never.
       */
      label(text, opts) {
        if (text === undefined || text === null || text === "" || text === false) return;
        if (labels.length > MOST.labels) full();
        const box = measure(String(text), opts.cls ?? "", opts.wide ?? 250);
        labels.push({ part: now, text: String(text), gap: 12, cls: "", ...opts, ...box, key: `${now ?? ""}#${labels.filter((l) => l.part === now).length}` });
      },
      /** What an angle at `corner` is called, between its sides from `a` to `b` degrees and outside its arc. Where it's crowded it goes further out, and never over a side: there it would name another angle. */
      angle(text, corner, r, a, b, opts = {}) { this.label(text, { at: corner, r, dir: [0.5, 0.36, 0.64].map((k) => a + (b - a) * k), only: true, gap: 7, ...opts }); },
      /** Numbers for the names and the steps: "{id.key}". A number and its unit stay on one line. */
      fact(id, values) { facts[id] ??= Object.create(null); for (const [k, v] of Object.entries(values)) facts[id][k] = String(v).replace(/ /g, "\u00a0"); },
      n: (x, digits) => show(x, lang, digits),
      /** 0 to 100, with its sign for percent. */
      percent: (x, digits) => percent(x, lang, digits),
      /** The same for a mark on an axis. */
      mark: (x) => show(x, lang, 5, true),
      /** How much room words take, for a kind that lines things up itself. */
      size: (text, cls = "", wide = 250) => measure(String(text), cls, wide),
      wrong: (message) => { if (!wrongs.includes(message)) wrongs.push(message); },
      /** A named part that can't be there in this state, and why. */
      absent: (id, why) => absent.push({ id, why }),
    };
    return { pen, done: () => ({ ...size, shapes, labels, parts, facts, wrongs, absent }) };
  }

  /** "{ray.inside}" becomes the number that was worked out. */
  const HOLE = /\{([\w. -]+?)\.(\w+)\}/g;
  function filled(text, facts, missing) {
    return String(text ?? "").replace(HOLE, (all, id, name) => {
      const value = facts[id]?.[name];
      if (value === undefined) { missing?.(all); return "…"; }
      return value;
    });
  }

  function drawState(state, all, size, measure, lang) {
    const { pen, done } = penFor(size, measure, lang);
    const kind = kinds[state.draw];
    if (!kind) { pen.wrong(`There is no scene called "${state.draw}". The scenes are: ${Object.keys(kinds).join(", ")}.`); return done(); }
    try {
      kind.draw(pen, state, all);
    } catch (e) {
      pen.wrong(e instanceof Wrong ? e.message : `This ${state.draw} scene can't be drawn as it is written: ${e.message.replace(/\.$/, "")}. Compare it with the instructions for ${state.draw}.`);
    }
    const drawing = done();
    // The numbers are known once everything is drawn, so they go into the names last, and then the names have their real size.
    for (const l of drawing.labels) {
      if (!/\{/.test(l.text)) continue;
      l.text = filled(l.text, drawing.facts, (hole) => pen.wrong(unknownFact(hole, drawing.facts)));
      Object.assign(l, measure(l.text, l.cls, l.wide ?? 250));
    }
    return drawing;
  }
  const unknownFact = (hole, facts) => `${hole} isn't a number this drawing works out. It has: ${Object.entries(facts).flatMap(([id, f]) => Object.keys(f).map((k) => `{${id}.${k}}`)).join(", ").slice(0, 400) || "none"}.`;

  /** Something in the scene that can't be. The message goes back to the model. */
  class Wrong extends Error {}
  const wrong = (message) => { throw new Wrong(message); };

  /* ---------- where the labels go ---------- */

  const boxOf = (s) => {
    if (s.c) return { x: s.c[0] - s.r, y: s.c[1] - s.r, w: s.r * 2, h: s.r * 2 };
    const [xs, ys] = [s.points.map((p) => p[0]), s.points.map((p) => p[1])];
    const [x, y] = [Math.min(...xs), Math.min(...ys)];
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  };
  const union = (boxes) => {
    const [x, y] = [Math.min(...boxes.map((b) => b.x)), Math.min(...boxes.map((b) => b.y))];
    return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
  };

  /** Every line as points a few pixels apart, as far as it is in the picture: with odd numbers one can be a million pixels long. */
  function trail(shapes, w, h) {
    const out = [];
    const walk = (p, q, weight) => {
      let [t0, t1] = [0, 1];
      for (const [k, end] of [w, h].entries()) {
        const d = q[k] - p[k];
        const at = [(-40 - p[k]) / d, (end + 40 - p[k]) / d].sort((x, y) => x - y);
        if (d) [t0, t1] = [Math.max(t0, at[0]), Math.min(t1, at[1])];
        else if (p[k] < -40 || p[k] > end + 40) return;
      }
      if (!(t0 <= t1)) return;
      const [a, b] = [t0 > 0 ? g.mix(p, q, t0) : p, t1 < 1 ? g.mix(p, q, t1) : q];
      const n = Math.max(1, Math.ceil(g.far(a, b) / 9));
      for (let i = 0; i <= n; i++) out.push([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n, weight]);
    };
    for (const s of shapes) {
      if (s.ghost) continue;
      const weight = s.soft ? 2 : 40;
      const points = s.c ? g.arc(s.c, s.r, 0, 360, clamp(500 / s.r, 3, 30)) : s.points;
      // The fill of a large area is fine to write on. Its edge isn't.
      for (let i = 1; i < points.length; i++) walk(points[i - 1], points[i], weight);
      if (s.closed && points.length) walk(points.at(-1), points[0], weight);
      if (s.arrow) { const [a, b] = [points.at(-2), points.at(-1)]; const u = g.unit(g.sub(a, b)); for (const k of [-1, 1]) out.push([b[0] + u[0] * 14 + u[1] * 8 * k, b[1] + u[1] * 14 - u[0] * 8 * k, weight]); }
    }
    return out;
  }

  /** All the places a label could go, each with how much worse it is than the best. */
  function* placesFor(l) {
    const box = (x, y) => ({ x: x - l.w / 2, y: y - l.h / 2 });
    if (l.spots) {
      for (const [i, [x, y]] of l.spots.entries()) yield { ...box(x, y), cost: i * 4 };
    }
    if (l.left) yield { x: l.left[0], y: l.left[1] - l.h / 2, cost: 0 };
    if (l.right) yield { x: l.right[0] - l.w, y: l.right[1] - l.h / 2, cost: 0 };
    if (l.corners) {
      const [x0, y0, x1, y1] = l.corners;
      const [left, right, top, bottom] = [x0 + 18 + l.w / 2, x1 - 18 - l.w / 2, y0 + 12 + l.h / 2, y1 - 12 - l.h / 2];
      const all = { ne: [right, top], nw: [left, top], se: [right, bottom], sw: [left, bottom], n: [(x0 + x1) / 2, top], s: [(x0 + x1) / 2, bottom], c: [(x0 + x1) / 2, (y0 + y1) / 2] };
      for (const [i, k] of (l.order ?? ["ne", "nw", "se", "sw", "n", "s"]).entries()) yield { ...box(...all[k]), cost: i * 4 };
    }
    if (l.along) {
      const [a, b] = l.along;
      const u = g.unit(g.sub(b, a));
      const n = [u[1], -u[0]]; // to the left of the way from a to b, on paper
      const reach = Math.abs(n[0]) * l.w / 2 + Math.abs(n[1]) * l.h / 2 + l.gap;
      for (const [i, t] of (l.end ? [0.94, 0.8, 0.62, 0.45, 0.3] : [0.5, 0.4, 0.6, 0.28, 0.72, 0.16, 0.84]).entries()) {
        for (const [j, side] of (l.side === -1 ? [-1, 1] : [1, -1]).entries()) {
          for (const [m, more] of [0, 14, 34].entries()) {
            const p = g.add(g.mix(a, b, t), n, side * (reach + more));
            yield { ...box(...p), cost: i * 5 + j * (l.side ? 14 : 3) + m * 9 };
          }
        }
      }
    }
    // Beside a curve: at any of these points, on either side of it.
    for (const [i, [at, dir]] of list(l.beside).entries()) for (const [j, more] of [0, 12].entries()) {
      const u = g.way(dir);
      yield { ...box(...g.add(at, u, Math.abs(u[0]) * l.w / 2 + Math.abs(u[1]) * l.h / 2 + l.gap + more)), cost: 3 + i * 1.5 + j * 8 };
    }
    if (l.at) {
      const wished = list(l.dir);
      const dirs = l.only ? wished : [...wished, ...ANY.filter((d) => !wished.includes(d))];
      for (const [i, d] of dirs.entries()) {
        const u = g.way(d);
        const reach = Math.abs(u[0]) * l.w / 2 + Math.abs(u[1]) * l.h / 2 + l.gap + (l.r ?? 0);
        for (const [j, more] of [0, 12, 30, 56, 90, 130].entries()) {
          const p = g.add(l.at, u, reach + more);
          yield { ...box(...p), cost: (i < wished.length ? i * 4 : 14 + i * 2) + j * 8, lead: l.lead !== false && (more >= 30 || l.lead) ? [l.at, l.r ?? 0] : null };
        }
      }
    }
  }

  const overlap = (a, b, air = 0) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) + air) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) + air);
  const BAD = 400;

  /** Puts every label on a free place near what it names, then lets each look again now that the others are down. */
  function placeLabels(drawing) {
    const { labels, shapes, w, h } = drawing;
    const points = trail(shapes, w, h);
    const solids = shapes.filter((s) => s.solid).map((s) => ({ ...boxOf(s), shape: s }));
    const placed = labels.map(() => null);
    const options = labels.map((l) => [...placesFor(l)].map((p) => {
      const b = { x: p.x, y: p.y, w: l.w, h: l.h };
      const out = Math.max(0, -b.x, b.x + b.w - w) + Math.max(0, -b.y, b.y + b.h - h);
      let cost = p.cost + (out > 0.5 ? BAD + out * 4 : 0);
      if (!l.on) {
        const [x0, y0, x1, y1] = [b.x - 5, b.y - 2, b.x + b.w + 5, b.y + b.h + 2];
        let hits = 0;
        for (const q of points) if (q[0] > x0 && q[0] < x1 && q[1] > y0 && q[1] < y1) hits += q[2];
        cost += Math.min(hits, 260);
        for (const s of solids) if (overlap(b, s, 2) > 0 && (!s.shape.c || g.len([Math.max(b.x - s.shape.c[0], 0, s.shape.c[0] - b.x - b.w), Math.max(b.y - s.shape.c[1], 0, s.shape.c[1] - b.y - b.h)]) < s.shape.r + 2)) cost += 150;
      }
      if (l.within && ![[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]].every((c) => g.inside(c, l.within))) cost += 120;
      return { ...b, cost, lead: p.lead ?? null };
    }).sort((a, b) => a.cost - b.cost));
    const best = (i) => {
      let found = null;
      for (const o of options[i]) {
        if (found && o.cost >= found.total) break;
        let total = o.cost;
        for (let j = 0; j < placed.length; j++) if (j !== i && placed[j]) { const by = overlap(o, placed[j], 6); if (by > 0) total += BAD + Math.min(200, by / 10); }
        if (!found || total < found.total) found = { ...o, total };
      }
      return found;
    };
    // Those with the least choice go first, and the quiet ones take what the others leave.
    const quiet = (l) => (/\bquiet\b/.test(l.cls) ? 1 : 0);
    const order = labels.map((_, i) => i).sort((a, b) => quiet(labels[a]) - quiet(labels[b]) || (options[a].length > 6 ? 1 : 0) - (options[b].length > 6 ? 1 : 0) || labels[b].w * labels[b].h - labels[a].w * labels[a].h);
    for (let round = 0; round < 4; round++) {
      let moved = false;
      for (const i of order) {
        const to = best(i);
        moved ||= !placed[i] || to?.x !== placed[i].x || to?.y !== placed[i].y;
        placed[i] = to;
      }
      if (!moved) break;
    }
    return labels.map((l, i) => {
      const p = placed[i];
      const free = p.total < BAD;
      const out = { ...l, lead: null, x: clamp(p.x, 0, Math.max(0, w - l.w)), y: clamp(p.y, 0, Math.max(0, h - l.h)), free };
      if (!p.lead) return out;
      // A thin line from the thing to its name, when the name had to go further away.
      const [from, r] = p.lead;
      const near = [clamp(from[0], out.x, out.x + l.w), clamp(from[1], out.y, out.y + l.h)];
      const u = g.unit(g.sub(near, from));
      return { ...out, lead: g.far(from, near) > r + 18 ? [g.add(from, u, r + 3), g.add(near, u, -5)] : null };
    });
  }

  /* ---------- a whole scene ---------- */

  /** A guess at how much room words take, for the server, which has no fonts. Wider than most, so it errs on the safe side. */
  function guess(text, cls, wide) {
    const size = /small/.test(cls) ? 25 : /big/.test(cls) ? 40 : 30;
    const rows = text.split("\n").map((row) => {
      let w = 0, word = 0, longest = 0;
      for (const c of row.replace(/\$|\\[a-z]+|[{}_^]/gi, "")) {
        const own = /[\u2e80-\uffef]/.test(c) ? size : /[iljt.,:;'|!° ]/.test(c) ? size * 0.34 : /[A-ZÄÖÜmwMW]/.test(c) ? size * 0.74 : size * 0.57;
        w += own;
        word = c === " " || own === size ? 0 : word + own; // Chinese can go on in the next line after any character
        longest = Math.max(longest, word);
      }
      const lines = Math.max(1, Math.ceil(w / wide));
      return { w: Math.max(longest, lines > 1 ? Math.min(wide, (w / lines) * 1.15) : w), lines };
    });
    return { w: Math.ceil(Math.max(...rows.map((r) => r.w))) + 1, h: Math.ceil(size * 1.24 * rows.reduce((n, r) => n + r.lines, 0)) };
  }

  /** The drawing of every state, with its labels placed. */
  function drawAll(scene, size, measure = guess, lang = "en") {
    const states = statesOf(scene);
    return states.map((s) => {
      const drawing = drawState(s, states, size, measure, lang);
      // What can't be drawn needs no places for its names.
      return { ...drawing, labels: drawing.wrongs.length ? drawing.labels : placeLabels(drawing), state: s };
    });
  }

  /** Does this step bring out this part? "ray" brings out all of ray.something. An arrow comes with the two things it joins. */
  const brings = (on, id, part) => on.some((x) => id === x || (!part?.joins && String(id).startsWith(`${x}.`))) || !!part?.joins?.every((x) => on.includes(x));

  /** What is wrong with a scene, in words that say what to change. Empty: it can be drawn, in every step. */
  function check(scene, size = { w: 1100, h: 640 }, lang = "en") {
    const out = new Set();
    const steps = list(scene.steps);
    const drawings = drawAll(scene, size, guess, lang);
    drawings.forEach((d, i) => {
      const where = i ? `Step ${i}: ` : "";
      for (const m of d.wrongs) if (![...out].some((o) => o.endsWith(m))) out.add(`${where}${m}`);
      if (d.wrongs.length) return;
      for (const l of d.labels) if (!l.free) out.add(`${where}There is no free place for the label "${l.text}". Use fewer or shorter names.`);
      if (!i) return;
      const { name, line, on } = steps[i - 1] ?? {};
      for (const text of [name, line]) filled(text, d.facts, (hole) => out.add(`${where}${unknownFact(hole, d.facts)}`));
      const ids = [...d.parts.keys()];
      for (const id of list(on)) if (!ids.some((p) => brings([id], p))) out.add(`${where}"on" names "${id}", and nothing in the drawing is called that. It has: ${ids.join(", ")}.`);
    });
    for (const { id, why } of drawings.flatMap((d) => d.absent)) if (!drawings.some((d) => d.parts.has(id))) out.add(why);
    return [...out];
  }

  /** What a scene says, line by line: for later prompts, which see a slide's words and not its picture. */
  function words(scene, lang = "en", holds = true) {
    const drawings = drawAll(scene, { w: 1100, h: 640 }, guess, lang);
    const steps = list(scene.steps).map((s, i) => {
      let known = true;
      const [name, line] = [s?.name, s?.line].map((t) => filled(t, drawings[i + 1].facts, () => (known = false)));
      return { known, text: `${name}: ${line}` };
    });
    // Of a drawing that can't be drawn only the sentences are left. They become the points of a plain slide, so none has a gap
    // where a number was to stand, and the names of a drawing that nobody sees aren't among them.
    if (!holds || drawings.some((d) => d.wrongs.length)) return steps.filter((s) => s.known).map((s) => s.text);
    const labels = new Set(drawings.flatMap((d) => d.labels.map((l) => l.text)));
    return [scene.title, [...labels].join(" · "), ...steps.map((s, i) => `${i + 1}. ${s.text}`)].filter(Boolean).map(String);
  }

  globalThis.slideScene = { kinds, g, clamp, list, isObject, parse, numberOf, formula, show, wrong, statesOf, between, drawState, placeLabels, drawAll, check, words, filled, guess, boxOf };

  // On the server, and in a bundle, only the half above is wanted.
  if (typeof document === "undefined" || !/\/slide-frame\/scene\.js/.test(document.currentScript?.src ?? "")) return;

  /* ---------- in the page ---------- */

  const page = window.parent;
  /** Can the student operate this slide? A slide of a course map is kept as a still, and then the steps are only a list. */
  let live = document.currentScript.hasAttribute("data-live");
  const scenes = [];
  const goLive = () => { live = true; for (const s of scenes) s.live(); };
  // Before the runtime's own listener, which keeps the page's messages to itself.
  window.addEventListener("message", (e) => {
    if (e.source !== page || typeof e.data !== "object" || !e.data) return;
    if (e.data.type === "interactive" && e.data.value === true && !live) goLive();
    // The page can say what the companion is at. If that is one of the steps, the drawing goes there.
    if (e.data.type === "point" && typeof e.data.text === "string") for (const s of scenes) s.point(e.data.text);
  }, true);
  /** The render check hears of it like of an error in a script. */
  const tell = (message) => window.dispatchEvent(new ErrorEvent("error", { message: `In the scene: ${message}` }));

  const num = (n) => Math.round(n * 10) / 10;
  const make = (tag, cls, parent) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    parent?.append(el);
    return el;
  };
  function write(el, text) {
    const parts = text.split(/\$([^$]+)\$/);
    if (parts.length < 3 || !window.katex) { el.textContent = text; return; }
    parts.forEach((t, i) => {
      if (i % 2 === 0) { if (t) el.append(t); return; }
      const span = make("span", "", el);
      try { window.katex.render(t, span, { strict: "ignore", throwOnError: true }); } catch { span.textContent = t; }
    });
  }

  /** One shape as SVG. Arrowheads are drawn here, so that a tip is exactly where the arrow ends. */
  function svgOf(s) {
    // A ring, so that nothing lies under anything else when a step makes some of them paler.
    if (s.hole) return `<path class="${s.cls}" fill-rule="evenodd" d="${[s.r, s.hole].map(num).map((r) => `M${num(s.c[0] - r)} ${num(s.c[1])}a${r} ${r} 0 1 0 ${num(2 * r)} 0a${r} ${r} 0 1 0 ${num(-2 * r)} 0z`).join("")}"/>`;
    if (s.c) return `<circle class="${s.cls}" cx="${num(s.c[0])}" cy="${num(s.c[1])}" r="${num(s.r)}"/>`;
    let points = s.points;
    if (points.length < 2) return "";
    let head = "";
    if (s.arrow) {
      const [a, b] = [points.at(-2), points.at(-1)];
      const far = g.far(points[0], b);
      if (far < 2) return "";
      const heavy = /w3/.test(s.cls);
      const long = Math.min(heavy ? 20 : 15, far * 0.6);
      const u = g.unit(g.sub(b, a));
      const back = g.add(b, u, -long);
      const n = [u[1] * long * 0.4, -u[0] * long * 0.4];
      head = `<path class="${s.cls.replace("ln", "hd").replace("dash", "")}" d="M${num(b[0])} ${num(b[1])}L${num(back[0] + n[0])} ${num(back[1] + n[1])}L${num(back[0] - n[0])} ${num(back[1] - n[1])}z"/>`;
      points = [...points.slice(0, -1), g.add(b, u, -Math.min(long * 0.8, g.far(a, b)))];
    }
    return `<path class="${s.cls}" d="M${points.map((p) => `${num(p[0])} ${num(p[1])}`).join("L")}${s.closed ? "z" : ""}"/>${head}`;
  }

  const MOVE_MS = 1100;
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

  function open(script) {
    const figure = script.closest("figure") ?? script.parentElement;
    const section = script.closest("section");
    const lang = section?.lang || "en";
    let scene;
    try {
      scene = parse(script.textContent);
      if (!isObject(scene) || !kinds[scene.draw]) throw new Error(`there is no scene called "${scene?.draw}"`);
    } catch (e) {
      return tell(`it can't be read: ${e.message}`);
    }
    const steps = list(scene.steps);
    const view = make("div", "scene-view");
    script.after(view);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    // "wires": placed by the page itself, so the check for hand-drawn labels has nothing to move in it.
    svg.setAttribute("class", "wires");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", String(scene.title ?? ""));
    view.append(svg);
    const over = make("div", "scene-over", view);
    const ruler = make("div", "scene-over scene-ruler", view);
    ruler.setAttribute("aria-hidden", "true");

    const sizes = new Map();
    const measure = (text, cls, wide) => {
      const key = `${cls}|${wide}|${text}`;
      if (!sizes.has(key)) {
        const el = make("span", `scene-label ${cls}`, ruler);
        el.style.maxWidth = `${wide}px`;
        write(el, text);
        sizes.set(key, { w: Math.ceil(el.getBoundingClientRect().width) + 1, h: Math.ceil(el.getBoundingClientRect().height) });
        el.remove();
      }
      return sizes.get(key);
    };

    /* the steps, as a list beside the drawing, or under it when there are points beside it */
    let items = [];
    if (steps.length) {
      const body = section?.querySelector(".body");
      const beside = body && !body.querySelector(".points");
      const ol = make("ol", beside ? "points scene-steps" : "scene-steps below", null);
      if (beside) figure.after(ol); else view.after(ol);
      items = steps.map(() => {
        const li = make("li", "", ol);
        li.append(make("h3"), make("p"));
        return li;
      });
    }

    let size = { w: 0, h: 0 };
    let states = [];
    let drawings = []; // of each state, at this size, once it is needed
    let full = null; // the state with the most in it
    let wrongs = [];
    let early = false; // drawn while a font was still on its way
    let at = 0; // 0: the whole drawing, before any step
    let running = 0;
    let onTheWay = null; // the picture between two steps that is on the screen now

    const drawing = (i) => (drawings[i] ??= { ...drawState(states[i], states, size, measure, lang), state: states[i] });
    const placed = (d) => { if (!d.placed) { d.labels = placeLabels(d); d.placed = true; } return d; };

    /**
     * Places from the one state run to those of the next, so a label goes with its thing. focus: what this step is about, and
     * was: what the one before was about. What the step isn't about gets paler on the way there.
     */
    function paint(d, focus, from, to, t, was = focus) {
      const aside = (id, ids) => (ids.length && id !== null && !d.parts.get(id)?.back && !brings(ids, id, d.parts.get(id)) ? 1 : 0);
      const paler = (id) => g.mix([aside(id, was), 0], [aside(id, focus), 0], t)[0];
      const dim = (id) => (paler(id) === 1 ? " dim" : "");
      /** While it comes or goes, or gets paler. What stays as it is needs no style of its own. */
      const opacity = (id, there = d.parts.get(id)?.seen ?? 1) => {
        const [much, pale] = [there, paler(id)].map((x) => Math.round(x * 100) / 100);
        return much === 1 && (pale === 0 || pale === 1) ? "" : `calc(${much} * (1 - (1 - var(--pale)) * ${pale}))`;
      };
      const seen = (id) => { const o = opacity(id); return o ? ` style="opacity:${o}"` : ""; };
      let svgText = `<title>${svg.getAttribute("aria-label").replace(/[<&]/g, "")}</title>`;
      d.shapes.forEach((s, i) => {
        if (!i || s.part !== d.shapes[i - 1].part) svgText += `${i ? "</g>" : ""}<g class="${dim(s.part).trim()}"${seen(s.part)}>`;
        svgText += svgOf(s);
      });
      if (d.shapes.length) svgText += "</g>";
      const labels = !from ? to.labels : d.labels.map((l) => {
        const [a, b] = [from, to].map((x) => x.labels.find((o) => o.key === l.key));
        const [p, q] = [a ?? b, b ?? a];
        if (!p) return null;
        // Where it stands beside its own part, so it goes along with it.
        const off = (x, o) => { const home = x.homes.get(l.part) ?? { x: 0, y: 0, w: 0, h: 0 }; return [o.x + o.w / 2 - home.x - home.w / 2, o.y + o.h / 2 - home.y - home.h / 2]; };
        const home = homesOf(d).get(l.part) ?? { x: 0, y: 0, w: 0, h: 0 };
        const shift = g.mix(off(a ? from : to, p), off(b ? to : from, q), t);
        return { ...l, lead: null, x: home.x + home.w / 2 + shift[0] - l.w / 2, y: home.y + home.h / 2 + shift[1] - l.h / 2, seen: a && b ? 1 : a ? 1 - t : t };
      }).filter(Boolean);
      for (const l of labels) if (l.lead) svgText += `<g class="${dim(l.part).trim()}"><path class="ln quiet w1" d="M${l.lead.map((p) => p.map(num).join(" ")).join("L")}"/></g>`;
      svg.innerHTML = svgText;

      const homes = homesOf(d);
      const nodes = [];
      const groups = new Map();
      for (const l of labels) {
        const el = document.createElement("span");
        el.className = `scene-label ${l.cls}${dim(l.part)}`;
        el.style.width = `${l.w}px`;
        el.style.opacity = opacity(l.part, l.seen);
        write(el, l.text);
        const home = l.part !== null && homes.get(l.part);
        if (!home) {
          Object.assign(el.style, { left: `${num(l.x)}px`, top: `${num(l.y)}px` });
          el.dataset.target = "label";
          nodes.push(el);
          continue;
        }
        if (!groups.has(l.part)) {
          const box = document.createElement("div");
          box.className = "scene-part";
          box.dataset.target = d.parts.get(l.part).kind;
          Object.assign(box.style, { left: `${num(home.x)}px`, top: `${num(home.y)}px`, width: `${num(home.w)}px`, height: `${num(home.h)}px` });
          groups.set(l.part, box);
          nodes.push(box);
        } else groups.get(l.part).append(" ");
        Object.assign(el.style, { left: `${num(l.x - home.x)}px`, top: `${num(l.y - home.y)}px` });
        groups.get(l.part).append(el);
      }
      over.replaceChildren(...nodes);
    }

    /** Where each part is, for the companion and for its label. Of a long arrow it's the middle, because its box is mostly empty. */
    function homesOf(d) {
      if (d.homes) return d.homes;
      d.homes = new Map();
      for (const [id, p] of d.parts) {
        const own = d.shapes.filter((s) => s.part === id && !s.ghost);
        if (!own.length) continue;
        let box = union(own.map(boxOf));
        if (p.kind === "arrow" && Math.min(box.w, box.h) > 60) {
          const line = own.filter((s) => s.points && !s.closed).sort((a, b) => b.points.length - a.points.length)[0];
          if (line) { const m = line.points.length > 2 ? line.points[line.points.length >> 1] : g.mix(line.points[0], line.points.at(-1)); box = { x: m[0] - 36, y: m[1] - 36, w: 72, h: 72 }; }
        }
        d.homes.set(id, { x: box.x - 6, y: box.y - 6, w: Math.max(24, box.w + 12), h: Math.max(24, box.h + 12) });
      }
      return d.homes;
    }

    const focusOf = (i) => (i ? list(steps[i - 1]?.on).map(String) : []);
    /** A slide that is kept as a still has no steps to go through, so it shows the state with the most in it. */
    const still = () => { onTheWay = null; const d = placed(drawing(live ? at : full)); paint(d, focusOf(at), null, d, 1); };

    function mark() {
      items.forEach((li, i) => {
        li.classList.toggle("on", at === i + 1);
        li.classList.toggle("off", at > 0 && at !== i + 1);
        if (live) li.setAttribute("aria-pressed", String(at === i + 1));
      });
    }

    function go(to) {
      if (to === at || !states[to]) return;
      // Someone who is quick is still on the way to the last step, and goes on from there.
      const [a, b, was, focus] = [placed(onTheWay ?? drawing(at)), placed(drawing(to)), focusOf(at), focusOf(to)];
      for (const d of [a, b]) homesOf(d);
      at = to;
      mark();
      const id = ++running;
      const started = performance.now();
      const frame = () => {
        if (id !== running) return;
        const t = Math.min(1, (performance.now() - started) / MOVE_MS);
        if (t >= 1) return still();
        const state = between(a.state, b.state, ease(t));
        const d = { ...drawState(state, states, size, measure, lang), state };
        // Halfway from 2 molecules to 4 the reaction isn't balanced. What can't be isn't shown: the last picture stays until it can.
        if (!d.wrongs.length) { onTheWay = d; paint(d, focus, a, b, ease(t), was); }
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
      // A frame nobody sees isn't painted, and then this is what gets it to the end.
      setTimeout(() => { if (id === running) { running++; still(); } }, MOVE_MS + 400);
    }

    /** Draws everything again for the room there is now. */
    function lay() {
      const now = { w: view.clientWidth, h: view.clientHeight };
      if (now.w < 50 || now.h < 50 || (now.w === size.w && now.h === size.h && drawings.length)) return;
      size = now;
      running++;
      sizes.clear();
      svg.setAttribute("viewBox", `0 0 ${size.w} ${size.h}`);
      drawings = [];
      // All of them once, for the numbers in the steps and for what is wrong. After that a state is drawn when it's shown,
      // because the size changes a few times while the slide's text is fitted.
      if (full === null) {
        states = statesOf(scene);
        const all = states.map((_, i) => drawing(i));
        full = all.reduce((best, d, i) => (d.parts.size > all[best].parts.size ? i : best), 0);
        wrongs = [...new Set(all.flatMap((d) => d.wrongs))];
        items.forEach((li, i) => [steps[i]?.name, steps[i]?.line].forEach((t, k) => write(li.children[k], filled(t, all[i + 1].facts))));
      }
      still();
      early = document.fonts?.status === "loading"; // asked last: a font only starts to load when something is written in it
    }

    const me = {
      live() {
        items.forEach((li, i) => {
          li.parentElement.classList.add("live");
          li.dataset.target = "control";
          li.tabIndex = 0;
          li.setAttribute("role", "button");
          // A double click is one wish, not there and back.
          li.addEventListener("click", (e) => { if (e.detail < 2) go(at === i + 1 ? 0 : i + 1); });
          // The mouse doesn't leave the keys here: after a click on a step, Space and the arrows still go on in the lesson.
          li.addEventListener("mousedown", (e) => e.preventDefault());
        });
        mark();
        if (size.w) still();
      },
      point(text) {
        // Without spaces: between a step's name and its line the companion's list has one, and the page doesn't.
        const same = (s) => String(s ?? "").replace(/\s+/g, "");
        const i = items.findIndex((li) => { const own = same(li.textContent); return own && same(text) && (own.startsWith(same(text)) || same(text).startsWith(own.slice(0, 160))); });
        if (i >= 0) go(i + 1);
      },
      lay, go,
      /** The letters may be wider or narrower now than when this was drawn. */
      fonts() { if (early) { size = { w: 0, h: 0 }; lay(); } },
      problems: () => wrongs,
    };
    if (live) me.live();
    return me;
  }

  // For all steps at once, and not on each: the runtime leaves every key to a thing that listens for keys itself, so → and the
  // key for talking would stop working on a step.
  document.addEventListener("keydown", (e) => {
    const step = e.target instanceof Element && e.target.closest(".scene-steps.live > li");
    if (!step || (e.key !== "Enter" && e.key !== " ")) return;
    e.preventDefault();
    if (!e.repeat) step.click();
  });

  document.addEventListener("DOMContentLoaded", () => {
    for (const script of document.querySelectorAll("script.scene")) {
      const scene = open(script);
      if (scene) scenes.push(scene);
    }
    if (!scenes.length) return;
    const lay = () => { for (const s of scenes) s.lay(); };
    lay();
    // The runtime fits the slide's text a few times before it checks it, and each time the drawing gets another size. A frame
    // that isn't painted is never told, so for the first moments this looks for itself.
    const clock = setInterval(lay, 30);
    setTimeout(() => clearInterval(clock), 2500);
    new ResizeObserver(lay).observe(document.querySelector(".scene-view"));
    document.fonts?.ready.then(() => { for (const s of scenes) s.fonts(); });
    for (const m of scenes.flatMap((s) => s.problems())) tell(m);
  });
})();
