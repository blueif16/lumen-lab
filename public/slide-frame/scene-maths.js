// The scenes of mathematics, and of every subject that plots or measures: see scene.js. A curve is its formula, a triangle its
// sides and angles, a fraction its parts. What is read off a drawing (a slope, an area, a crossing) is worked out here.
(() => {
  "use strict";
  const { kinds, g, clamp, list, isObject, numberOf, formula, wrong } = globalThis.slideScene;
  const { RAD, add, sub, dot, cross, len, unit, mix, at, far } = g;

  const TONES = ["main", "accent", "ink", "quiet"];
  const toneOf = (x, i) => (TONES.includes(x?.colour) ? x.colour : TONES[i % TONES.length]);
  const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  const nice = (span, most) => { const raw = span / most; const p = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 5, 10].map((k) => k * p).find((k) => k >= raw * 0.999); };
  const nameOf = (x) => (isObject(x) ? x.name : x);

  /* ---------- axes ---------- */

  /** A curve as a function of x, with the letters under "let" filled in. */
  function curveOf(s, id) {
    const c = list(s.curves).find((x) => x.id === id) ?? wrong(`Something refers to the curve "${id}", and there is none with that id. The curves are: ${list(s.curves).map((x) => x.id ?? "(no id)").join(", ") || "none"}.`);
    const f = formula(c.y ?? wrong(`The curve "${id}" has no "y", its formula in x.`));
    const known = { ...s.let };
    for (const n of f.names) if (n !== "x" && typeof known[n] !== "number") wrong(`The formula "${c.y}" has the letter "${n}", and only x is known. Give it a number under "let", such as "let": {"${n}": 2}.`);
    return (x) => f({ ...known, x });
  }
  /** The slope of a curve, or a message when it has none there: in a corner, where it breaks off, or where it goes straight up. */
  function slopeAt(f, x, span, id) {
    const sides = (d) => [(f(x + d) - f(x)) / d, (f(x) - f(x - d)) / d];
    const [wide, close] = [span * 1e-5, span * 1e-6].map(sides);
    const slope = (wide[0] + wide[1]) / 2;
    const gap = ([a, b]) => Math.abs(a - b);
    // On a smooth curve the two sides come together as they get closer. In a corner they don't.
    if (!Number.isFinite(slope) || (gap(close) > gap(wide) / 2 && gap(close) > 1e-4 * (1 + Math.abs(slope)))) wrong(`The curve "${id}" has no tangent at x = ${+x.toFixed(4)}: it has a corner there, or it breaks off. Choose another x.`);
    return slope;
  }
  function integral(f, a, b) {
    const n = 400, d = (b - a) / n;
    let sum = f(a) + f(b);
    for (let i = 1; i < n; i++) sum += f(a + i * d) * (i % 2 ? 4 : 2);
    return (sum * d) / 3;
  }
  /** Where f is 0 between a and b, nearest to x. */
  function root(f, a, b, x) {
    const found = [];
    for (let i = 0, n = 600; i < n; i++) {
      let [l, r] = [a + ((b - a) * i) / n, a + ((b - a) * (i + 1)) / n];
      const [fl, fr] = [f(l), f(r)];
      if (!Number.isFinite(fl) || !Number.isFinite(fr) || (fl !== 0 && fl * fr > 0) || Math.abs(fl - fr) > 1e6) continue;
      for (let k = 0; k < 60; k++) { const m = (l + r) / 2; if (f(l) * f(m) <= 0) r = m; else l = m; }
      found.push((l + r) / 2);
    }
    return found.sort((p, q) => Math.abs(p - x) - Math.abs(q - x))[0] ?? null;
  }
  function pointOf(s, p, x0, x1) {
    if (p.on !== undefined) { const f = curveOf(s, p.on); if (typeof p.x !== "number") wrong(`The point "${p.id}" lies on "${p.on}" and needs its x.`); return [p.x, f(p.x)]; }
    if (p.cross) {
      const [f, h] = list(p.cross).map((id) => curveOf(s, id));
      if (!h) wrong(`"cross" of the point "${p.id}" names two curves, such as ["f", "g"].`);
      const x = root((t) => f(t) - h(t), x0, x1, p.near ?? (x0 + x1) / 2);
      return x === null ? wrong(`The curves "${p.cross.join('" and "')}" don't cross between x = ${x0} and ${x1}.`) : [x, f(x)];
    }
    for (const [key, sign] of [["top", 1], ["bottom", -1]]) if (p[key]) {
      const f = curveOf(s, p[key]);
      const high = (x) => sign * f(x);
      const xs = Array.from({ length: 2001 }, (_, i) => x0 + ((x1 - x0) * i) / 2000);
      const best = xs.reduce((b, x, i) => (Number.isFinite(high(x)) && (b < 0 || high(x) > high(xs[b])) ? i : b), -1);
      if (best < 0) wrong(`The curve "${p[key]}" isn't there anywhere between x = ${x0} and ${x1}.`);
      // Closer and closer round it, because it mostly lies between two of the places that were tried.
      let [l, r] = [xs[Math.max(0, best - 1)], xs[Math.min(2000, best + 1)]];
      for (let k = 0; k < 60; k++) { const [m, n] = [l + (r - l) / 3, r - (r - l) / 3]; if (high(m) < high(n)) l = m; else r = n; }
      const x = high((l + r) / 2) >= high(xs[best]) - 1e-12 ? (l + r) / 2 : xs[best];
      return [x, f(x)];
    }
    if (typeof p.x === "number" && typeof p.y === "number") return [p.x, p.y];
    return wrong(`Nothing says where the point "${p.id}" is. Give "on" and "x", or "cross" with two curves, or "x" and "y".`);
  }

  kinds.plot = {
    draw(pen, s, all) {
      const { w, h } = pen;
      const X = { ...s.x };
      if (X.from === undefined || X.to === undefined) {
        // From what the data and the points need, in every step. Years don't start at 0.
        const xs = all.flatMap((o) => [...list(o.data).flatMap((d) => list(d.points).map((p) => p?.[0])), ...list(o.points).map((p) => p.x)]).filter(Number.isFinite);
        const [lo, hi] = xs.length ? [Math.min(...xs), Math.max(...xs)] : [0, 10];
        const step = nice(hi - lo || 1, 8);
        X.from ??= lo >= 0 && lo <= hi - lo ? 0 : Math.floor(lo / step + 1e-9) * step;
        X.to ??= Math.max(X.from + step, Math.ceil(hi / step - 1e-9) * step);
      }
      if (!(X.to > X.from)) wrong(`x goes from ${X.from} to ${X.to}. "to" has to be larger than "from".`);
      const Y = { ...s.y };
      if (Y.from === undefined || Y.to === undefined) {
        const values = all.flatMap((o) => list(o.curves).flatMap((c, i) => { const f = curveOf({ ...o, curves: [{ ...c, id: c.id ?? `#${i}` }] }, c.id ?? `#${i}`); return Array.from({ length: 81 }, (_, k) => f(X.from + ((X.to - X.from) * k) / 80)); })).filter(Number.isFinite).sort((a, b) => a - b);
        // What was measured is always in the picture.
        const measured = all.flatMap((o) => [...list(o.data).flatMap((d) => list(d.points).map((p) => p?.[1])), ...list(o.points).map((p) => p.y)]).filter(Number.isFinite);
        if (!values.length && !measured.length) wrong('Nothing here has a height. Give "curves" with a formula, "data" with points, or y a "from" and a "to".');
        // A curve that shoots off to infinity doesn't squash the rest.
        const most = values.length ? [values[Math.floor(values.length * 0.02)], values[Math.ceil(values.length * 0.98) - 1]] : [];
        const [low, high] = [Math.min(0, ...most, ...measured), Math.max(0, ...most, ...measured)];
        const step = nice(high - low || 1, 6);
        Y.from ??= low < 0 ? Math.floor(low / step - 0.05) * step : 0;
        Y.to ??= Math.ceil(high / step + 0.05) * step;
      }
      if (!(Y.to > Y.from)) wrong(`y goes from ${Y.from} to ${Y.to}. "to" has to be larger than "from".`);
      const ticks = (A) => { const step = A.every ?? nice(A.to - A.from, A === X ? 9 : 6); const out = []; for (let v = Math.ceil(A.from / step - 1e-9) * step; v <= A.to + 1e-9 && out.length < 60; v += step) out.push(Math.abs(v) < step * 1e-6 ? 0 : v); return out; };
      const wide = (v) => pen.size(pen.mark(v), "small quiet").w;
      // Unless both start at 0, the first number of x would run into the lowest one of y, so the numbers under the axis stand lower.
      // Under data that goes below 0 they stand at the foot of the chart, where no line runs through them.
      const atFoot = list(s.data).length > 0 && Y.from < 0;
      const low = X.from >= 0 && ((Y.from >= 0 && X.from + Y.from > 0) || atFoot) ? 14 : 0;
      // Millions need more room on the left than tens.
      const [L, R, T, B] = [X.from >= 0 ? Math.max(88, ...ticks(Y).map((v) => wide(v) + 24)) : 88, w - 34, Y.name ? 58 : 34, h - (X.name ? 96 : 56) - low];
      const px = (x) => L + ((x - X.from) / (X.to - X.from)) * (R - L);
      const py = (y) => B - ((y - Y.from) / (Y.to - Y.from)) * (B - T);
      const to = ([x, y]) => [px(x), py(y)];
      const [ox, oy] = [clamp(0, X.from, X.to), clamp(0, Y.from, Y.to)];
      const under = (atFoot ? B : py(oy)) + low;

      pen.in("axes", () => {
        for (const x of ticks(X)) {
          if (s.grid !== false) pen.line([[px(x), T], [px(x), B]], "grid w1", { ghost: true });
          if (x !== 0 || Y.from >= 0 || atFoot) pen.label(pen.mark(x), { spots: [[px(x) + (x === ox && X.from > 0 && Y.from < 0 && !atFoot ? wide(x) / 2 + 8 : 0), under + 24]], cls: "small quiet", on: true });
        }
        for (const y of ticks(Y)) {
          if (s.grid !== false) pen.line([[L, py(y)], [R, py(y)]], "grid w1", { ghost: true });
          if (y !== 0 || X.from > 0) pen.label(pen.mark(y), { right: [px(ox) - 12, py(y)], cls: "small quiet", on: true });
        }
        pen.line([[L, py(oy)], [R + 22, py(oy)]], "ink w2", { arrow: true });
        pen.line([[px(ox), B], [px(ox), T - 24]], "ink w2", { arrow: true });
        pen.label(X.name, { right: [R + 24, Math.min(h - 14, under + 68)], cls: "quiet", on: true, wide: 420 });
        pen.label(Y.name, { left: [px(ox) + 18, T - 22], cls: "quiet", on: true, wide: 420 });
      }, { back: true });

      const inRange = (v) => v >= Y.from - 1e-9 && v <= Y.to + 1e-9;
      /** The stretches of a curve that are in the picture, cut exactly where it leaves. */
      const runs = (f, a, b) => {
        const out = [[]];
        const n = 260;
        let before = null;
        for (let i = 0; i <= n; i++) {
          const x = a + ((b - a) * i) / n;
          const y = f(x);
          const now = [x, y];
          const ok = Number.isFinite(y) && inRange(y);
          if (before && Number.isFinite(y) && Number.isFinite(before[1]) && ok !== inRange(before[1]) && Math.abs(y - before[1]) < (Y.to - Y.from) * 2) {
            const edge = (ok ? before[1] : y) > Y.to ? Y.to : Y.from;
            out.at(-1).push([before[0] + ((x - before[0]) * (edge - before[1])) / (y - before[1]), edge]);
          }
          if (ok) out.at(-1).push(now); else if (out.at(-1).length) out.push([]);
          before = now;
        }
        return out.filter((r) => r.length > 1);
      };

      for (const [i, a] of list(s.areas).entries()) {
        const id = a.id ?? `area${i + 1}`;
        const f = curveOf(s, a.under ?? wrong(`The area "${id}" needs "under", the id of a curve.`));
        const low = a.above ? curveOf(s, a.above) : () => 0;
        const [x0, x1] = [a.from ?? X.from, a.to ?? X.to];
        if (!(x1 > x0) || x0 < X.from - 1e-9 || x1 > X.to + 1e-9) wrong(`The area "${id}" goes from ${x0} to ${x1}, and x from ${X.from} to ${X.to}. It has to go to the right and lie within the axis.`);
        const blocks = Math.round(a.blocks ?? 0);
        if (blocks < 0 || blocks > 200) wrong(`The area "${id}" has ${a.blocks} blocks. Up to 200 can be drawn, and beyond that they look like the area itself.`);
        const value = integral((x) => f(x) - low(x), x0, x1);
        if (!Number.isFinite(value)) wrong(`The area "${id}" has no size: the curve isn't there everywhere from ${x0} to ${x1}, or goes to infinity. Change "from" and "to".`);
        const wide = (x1 - x0) / (blocks || 1);
        const sum = blocks ? Array.from({ length: blocks }, (_, k) => (f(x0 + k * wide) - low(x0 + k * wide)) * wide).reduce((p, q) => p + q, 0) : value;
        const tallest = Array.from({ length: 81 }, (_, k) => x0 + ((x1 - x0) * k) / 80).flatMap((x) => [f(x), low(x)]);
        const over = Math.max(...tallest.map((y) => Math.max(y - Y.to, Y.from - y)));
        if (over > (Y.to - Y.from) * 0.02 && !a.hidden) wrong(`The area "${id}" reaches from ${pen.n(Math.min(...tallest))} to ${pen.n(Math.max(...tallest))}, and y only goes from ${Y.from} to ${Y.to}, so part of it would be cut off. Make y reach further.`);
        pen.fact(id, { value: pen.n(value), sum: pen.n(sum), off: pen.n(Math.abs(value - sum)) });
        pen.in(id, () => {
          const cut = (y) => clamp(y, Y.from, Y.to);
          if (blocks) for (let k = 0; k < blocks; k++) {
            const x = x0 + k * wide;
            pen.area([[x, low(x)], [x + wide, low(x)], [x + wide, f(x)], [x, f(x)]].map(([p, q]) => to([p, cut(q)])), `accent tint${blocks < 60 ? " edge" : ""}`, { soft: true });
          } else {
            const xs = Array.from({ length: 81 }, (_, k) => x0 + ((x1 - x0) * k) / 80);
            pen.area([...xs.map((x) => to([x, cut(f(x))])), ...xs.reverse().map((x) => to([x, cut(low(x))]))], "accent tint", { soft: true });
          }
          // Where it is highest there is most room for its name.
          const tall = (x) => Math.abs(cut(f(x)) - cut(low(x)));
          const m = [0.5, 0.62, 0.38, 0.75].map((t) => x0 + (x1 - x0) * t).reduce((p, x) => (tall(x) > tall(p) * 1.05 ? x : p));
          const y = (cut(f(m)) + cut(low(m))) / 2;
          pen.label(a.name, { spots: [m, x0 + (x1 - x0) * 0.6, x0 + (x1 - x0) * 0.7, x0 + (x1 - x0) * 0.4].flatMap((x) => [0.5, 0.36, 0.64].map((t) => to([x, cut(low(x)) + (cut(f(x)) - cut(low(x))) * t]))), at: to([m, y]), dir: [90], cls: "accent" });
        }, { of: a });
      }

      list(s.curves).forEach((c, i) => {
        const id = c.id ?? `curve${i + 1}`;
        const f = curveOf({ ...s, curves: [{ ...c, id }] }, id);
        const parts = runs(f, Math.max(X.from, c.from ?? X.from), Math.min(X.to, c.to ?? X.to));
        if (!parts.length && !c.hidden) wrong(`The curve "${c.y}" isn't in the picture anywhere: x goes from ${X.from} to ${X.to} and y from ${Y.from} to ${Y.to}. Change those.`);
        pen.in(id, () => {
          for (const run of parts) pen.line(run.map(to), `${toneOf(c, i)} w3${c.dash ? " dash" : ""}`);
          const end = parts.at(-1);
          // At its end if there is room, or else somewhere along it.
          const long = parts.reduce((a, b) => (b.length > a.length ? b : a));
          const beside = [0.86, 0.7, 0.55, 0.4, 0.25, 0.1].flatMap((t) => {
            const [k, last] = [Math.round(t * (long.length - 1)), long.length - 1];
            const d = g.deg(sub(to(long[Math.min(k + 1, last)]), to(long[Math.max(k - 1, 0)])));
            return [[to(long[k]), d + 90], [to(long[k]), d - 90]];
          });
          pen.label(c.name, { at: to(end.at(-1)), dir: [100, 180, 135, 260, 225], beside, gap: 10, lead: false, cls: toneOf(c, i) });
        }, { kind: "arrow", of: c });
      });

      for (const [i, d] of list(s.data).entries()) {
        const id = d.id ?? `data${i + 1}`;
        const points = list(d.points).filter((p) => Array.isArray(p) && p.every(Number.isFinite));
        if (points.length < 2) wrong(`"${id}" needs at least two points, each as [x, y].`);
        const lost = points.filter((p) => p[0] < X.from - 1e-9 || p[0] > X.to + 1e-9 || !inRange(p[1]));
        if (lost.length && !d.hidden) wrong(`${lost.length} of the ${points.length} points of "${id}" lie outside the axes, such as (${lost[0].join(", ")}): x goes from ${X.from} to ${X.to} and y from ${Y.from} to ${Y.to}. Make them reach further.`);
        pen.in(id, () => {
          if (d.join) pen.line(points.map(to), `${toneOf(d, i)} w2`);
          for (const p of points) pen.dot(to(p), toneOf(d, i), 6);
          pen.label(d.name, { at: to(points.at(-1)), dir: [90, 180, 270], gap: 14, cls: toneOf(d, i) });
        }, { of: d });
        const [mx, my] = [0, 1].map((k) => points.reduce((n, p) => n + p[k], 0) / points.length);
        const slope = points.reduce((n, p) => n + (p[0] - mx) * (p[1] - my), 0) / (points.reduce((n, p) => n + (p[0] - mx) ** 2, 0) || 1);
        pen.fact(id, { slope: pen.n(slope), mean: pen.n(my), start: pen.n(my - slope * mx), n: String(points.length) });
        if (d.fit) pen.in(`${id}.fit`, () => {
          for (const run of runs((x) => my + slope * (x - mx), X.from, X.to)) { pen.line(run.map(to), "accent w3"); pen.label(nameOf(d.fit), { at: to(run.at(-1)), dir: [100, 180, 260], gap: 10, cls: "accent" }); }
        }, { kind: "arrow", of: isObject(d.fit) ? d.fit : undefined });
      }

      const spots = Object.create(null);
      for (const [i, p] of list(s.points).entries()) spots[p.id ?? `point${i + 1}`] = pointOf(s, p, X.from, X.to);
      for (const [i, l] of list(s.lines).entries()) {
        const id = l.id ?? `line${i + 1}`;
        let slope, through;
        if (l.tangent) {
          const f = curveOf(s, l.tangent);
          const x = typeof l.x === "number" ? l.x : spots[l.at]?.[0] ?? wrong(`The tangent "${id}" needs "x", where it touches the curve.`);
          [through, slope] = [[x, f(x)], slopeAt(f, x, X.to - X.from, l.tangent)];
        } else {
          const [p, q] = list(l.through).map((k) => spots[k] ?? wrong(`The line "${id}" goes through "${k}", and no point is called that.`));
          if (!q || Math.abs(p[0] - q[0]) < 1e-12) wrong(`The line "${id}" needs two different points in "through".`);
          [through, slope] = [p, (q[1] - p[1]) / (q[0] - p[0])];
          if (l.rise) pen.in(`${id}.rise`, () => {
            const corner = [q[0], p[1]];
            pen.line([p, corner, q].map(to), "ink w1 dash");
            pen.label(l.rise.across ?? pen.n(Math.abs(q[0] - p[0])), { along: [to(p), to(corner)], side: -1, cls: "small" });
            pen.label(l.rise.up ?? pen.n(Math.abs(q[1] - p[1])), { along: [to(corner), to(q)], side: -1, cls: "small" });
          }, { of: l });
        }
        pen.fact(id, { slope: pen.n(slope), start: pen.n(through[1] - slope * through[0]) });
        pen.in(id, () => {
          for (const run of runs((x) => through[1] + slope * (x - through[0]), X.from, X.to)) {
            pen.line([run[0], run.at(-1)].map(to), "accent w2");
            const [a, b] = [to(run[0]), to(run.at(-1))];
            pen.label(l.name, { along: [mix(a, b, 0.5), b], cls: "accent" });
          }
        }, { kind: "arrow", of: l });
      }
      for (const [i, p] of list(s.points).entries()) {
        const id = p.id ?? `point${i + 1}`;
        const v = spots[id];
        pen.fact(id, { x: pen.n(v[0]), y: pen.n(v[1]) });
        if (v[0] < X.from || v[0] > X.to || !inRange(v[1])) { if (!p.hidden) wrong(`The point "${id}" is at (${pen.n(v[0])}, ${pen.n(v[1])}), outside the axes. Make x or y reach further.`); continue; }
        pen.in(id, () => {
          if (p.guides) pen.line([[px(v[0]), py(oy)], to(v), [px(ox), py(v[1])]], "ink w1 dash", { soft: true });
          pen.dot(to(v), "ink", 7);
          pen.label(p.name, { at: to(v), dir: [45, 135, 90, 315, 225], gap: 10 });
        }, { of: p });
      }
    },
  };

  kinds.bars = {
    draw(pen, s, all) {
      const { w, h } = pen;
      const bars = list(s.bars);
      if (bars.length < 2 || bars.length > 14) wrong(`A bar chart takes 2 to 14 bars, and this one has ${bars.length}.`);
      const values = all.flatMap((x) => list(x.bars).map((b) => b.value));
      if (!values.every((v) => typeof v === "number")) wrong('Every bar needs a number as its "value".');
      const [lo, hi] = [Math.min(0, ...values), Math.max(0, ...values)];
      const valueOf = (b) => (s.unit === "%" ? pen.percent(b.value, 4) : `${pen.n(b.value, 4)}${s.unit ? ` ${s.unit}` : ""}`);
      const sizes = bars.map((b) => pen.size(b.name ?? "", "", 210));
      const upright = Math.max(...sizes.map((b) => b.w)) < (w - 60) / bars.length - 14;
      // Upright: the names stand along the bottom, and above them there is room for the number of a bar that hangs down.
      const names = Math.max(...sizes.map((x) => x.h)) + 16;
      const under = lo < 0 ? 40 : 0;
      const y = (v) => h - names - 6 - under - ((v - lo) / (hi - lo || 1)) * (h - names - 56 - under);
      bars.forEach((b, i) => {
        const id = b.id ?? `bar${i + 1}`;
        pen.fact(id, { value: valueOf(b), share: pen.percent((b.value / bars.reduce((n, x) => n + x.value, 0)) * 100) });
        pen.in(id, () => {
          const tone = b.key ? "accent full" : "main full";
          if (upright) {
            const step = (w - 60) / bars.length;
            const wide = Math.min(step * 0.66, 130);
            const x = 30 + step * (i + 0.5);
            pen.area(rect(x - wide / 2, Math.min(y(b.value), y(0)), wide, Math.abs(y(b.value) - y(0))), tone, { solid: true });
            pen.label(valueOf(b), { spots: [[x, b.value < 0 ? y(b.value) + 20 : y(b.value) - 20]], cls: "strong", on: true });
            pen.label(b.name, { spots: [[x, h - names / 2]], on: true, wide: 210 });
          } else {
            const left = Math.min(w * 0.36, Math.max(...sizes.map((x) => x.w)) + 22);
            const step = (h - 12) / bars.length;
            const high = Math.min(step * 0.62, 54);
            const x = (v) => left + 10 + ((v - lo) / (hi - lo || 1)) * (w - left - 150);
            const middle = 6 + step * (i + 0.5);
            pen.area(rect(Math.min(x(0), x(b.value)), middle - high / 2, Math.abs(x(b.value) - x(0)), high), tone, { solid: true });
            pen.label(b.name, { right: [left - 6, middle], on: true, wide: left - 10 });
            pen.label(valueOf(b), { left: [Math.max(x(0), x(b.value)) + 12, middle], cls: "strong", on: true });
          }
        }, { of: b });
      });
      if (upright) pen.line([[20, y(0)], [w - 20, y(0)]], "ink w2");
    },
  };

  /* ---------- geometry ---------- */

  /** A triangle from what is known of it: two letters are a side, one letter is an angle. */
  function triangle(given) {
    const keys = Object.keys(given).filter((k) => k !== "id" && k !== "hidden");
    const strange = keys.find((k) => !/^[A-Z]{1,2}$/.test(k));
    if (strange) wrong(`The triangle has "${strange}", and nothing is drawn for that. A side is two capital letters and an angle is one, such as {"AB": 5, "AC": 4, "A": 60}. A height is a point in "also": {"point": "D", "foot": "C", "on": "AB"}.`);
    const letters = [...new Set(keys.join(""))].sort();
    if (letters.length !== 3) wrong(`A triangle has three corners, and "${keys.join(", ")}" name ${letters.length}. Give sides by two letters and angles by one, such as {"AB": 5, "AC": 4, "A": 60}.`);
    const [A, B, C] = letters;
    const side = {}, angle = {};
    for (const k of keys) {
      if (!(given[k] > 0)) wrong(`${k} of the triangle is ${given[k]}. It has to be above 0.`);
      if (k.length === 1) angle[k] = given[k]; else side[[...k].sort().join("")] = given[k];
    }
    const across = { [A]: B + C, [B]: A + C, [C]: A + B };
    const told = `${Object.entries(side).map(([k, v]) => `${k} = ${v}`).concat(Object.entries(angle).map(([k, v]) => `the angle at ${k} = ${v}°`)).join(", ")}`;
    const known = () => [Object.keys(side).length, Object.keys(angle).length];
    if (known()[1] === 3 && Math.abs(angle[A] + angle[B] + angle[C] - 180) > 0.6) wrong(`The angles of a triangle add up to 180°, and these add up to ${angle[A] + angle[B] + angle[C]}°. Leave one out, and it's worked out.`);
    const cosine = (k) => { const [p, q] = letters.filter((x) => x !== k).map((x) => side[[k, x].sort().join("")]); return Math.acos(clamp((p * p + q * q - side[across[k]] ** 2) / (2 * p * q), -1, 1)) / RAD; };
    for (let turn = 0; turn < 8; turn++) {
      const [ks, ka] = known();
      if (ks === 3) break;
      if (ka === 2) { const [p, q] = Object.values(angle); if (p + q >= 180) wrong(`Two angles of a triangle can't add up to ${p + q}°.`); angle[letters.find((x) => !(x in angle))] = 180 - p - q; continue; }
      if (ka === 3) {
        // Angles alone give the shape and not the size, so any size will do.
        const k = letters.find((x) => across[x] in side) ?? (side[across[C]] = 5, C);
        const ratio = side[across[k]] / Math.sin(angle[k] * RAD);
        for (const x of letters) side[across[x]] ??= ratio * Math.sin(angle[x] * RAD);
        continue;
      }
      if (ks === 2 && ka === 1) {
        const [k] = Object.keys(angle);
        if (!(across[k] in side)) { const [p, q] = Object.values(side); side[across[k]] = Math.sqrt(p * p + q * q - 2 * p * q * Math.cos(angle[k] * RAD)); continue; }
        const other = letters.find((x) => x !== k && across[x] in side);
        const sin = (side[across[other]] * Math.sin(angle[k] * RAD)) / side[across[k]];
        if (sin > 1.0001) wrong(`There is no triangle with ${told}: the side across from ${k} is too short to reach. Change one of them.`);
        angle[other] = Math.asin(Math.min(1, sin)) / RAD;
        continue;
      }
      wrong(`${told || "This"} isn't enough for a triangle. Give three of its sides and angles, with at least one side.`);
    }
    const s = [side[across[A]], side[across[B]], side[across[C]]].sort((p, q) => p - q);
    if (s[0] + s[1] <= s[2] * 1.0001) wrong(`Sides of ${s.join(", ")} don't close to a triangle: the two short ones together have to be longer than the long one.`);
    for (const k of letters) {
      const real = cosine(k);
      if (k in given && Math.abs(given[k] - real) > 0.6) wrong(`With sides ${across[C]} = ${+side[across[C]].toFixed(2)}, ${across[A]} = ${+side[across[A]].toFixed(2)} and ${across[B]} = ${+side[across[B]].toFixed(2)}, the angle at ${k} is ${real.toFixed(1)}°, not ${given[k]}°. Leave it out, and it's worked out.`);
      angle[k] = real;
    }
    const c = side[across[C]], b = side[across[B]];
    return { [A]: [0, 0], [B]: [c, 0], [C]: [b * Math.cos(angle[A] * RAD), b * Math.sin(angle[A] * RAD)] };
  }

  /** All the points of a figure by their letters, y up, and its circles. */
  function figure(s) {
    const p = Object.create(null);
    const outlines = [], circles = [];
    // Without a size any will do for the drawing. Then its lengths and areas aren't numbers anyone gave, and none are told.
    let loose = null;
    const get = (k, where) => p[k] ?? wrong(`${where} uses the point "${k}", and there is none. The points are: ${Object.keys(p).join(", ") || "none yet"}.`);
    const pair = (text, where, n = 2) => { const k = [...String(text ?? "")]; if (k.length !== n) wrong(`${where} is "${text}". Write it as ${n} letters, such as "${"ABC".slice(0, n)}".`); return k.map((x) => get(x, where)); };
    if (s.points) for (const [k, v] of Object.entries(s.points)) p[k] = Array.isArray(v) ? v : wrong(`points.${k} has to be [x, y].`);
    if (s.triangle) { if (!Object.keys(s.triangle).some((k) => /^[A-Z]{2}$/.test(k))) loose = "a side of the triangle"; const t = triangle(s.triangle); Object.assign(p, t); outlines.push({ id: "triangle", of: Object.keys(t) }); }
    if (s.parallelogram) {
      const [A, B, C, D, more] = [...(s.parallelogram.corners ?? "ABCD")];
      if (!D || more || new Set([A, B, C, D]).size < 4) wrong(`parallelogram.corners is "${s.parallelogram.corners}". Write its four corners in the order you'd walk round it, such as "ABCD".`);
      const known = {};
      const set = (what, value, key) => {
        if (known[what] !== undefined && Math.abs(known[what] - value) > 0.01) wrong(`${key} of the parallelogram is ${s.parallelogram[key]}, and that doesn't fit the rest: opposite sides are equal, opposite angles too, and neighbouring angles add up to 180°. Leave it out, and it's worked out.`);
        known[what] = value;
      };
      for (const [key, value] of Object.entries(s.parallelogram)) {
        if (key === "corners" || key === "id" || key === "hidden") continue;
        if (!(value > 0)) wrong(`${key} of the parallelogram is ${value}. It has to be above 0.`);
        const sorted = [...key].sort().join("");
        const is = (...pairs) => pairs.some((x) => [...x].sort().join("") === sorted);
        if (is(A + B, C + D)) set("wide", value, key);
        else if (is(B + C, A + D)) set("high", value, key);
        else if (key === A || key === C) set("angle", value, key);
        else if (key === B || key === D) set("angle", 180 - value, key);
        else wrong(`The parallelogram has "${key}", and nothing is drawn for that. It takes its sides, such as ${A + B} and ${B + C}, and an angle, such as ${A}.`);
      }
      if (known.wide === undefined || known.high === undefined) loose = "two sides of the parallelogram";
      const [wide, high, a] = [known.wide ?? (known.high ?? 3) * 1.6, known.high ?? (known.wide ?? 5) * 0.6, (known.angle ?? 90) * RAD];
      if (!(a > 0 && a < Math.PI)) wrong("An angle of a parallelogram lies between 0 and 180 degrees.");
      Object.assign(p, { [A]: [0, 0], [B]: [wide, 0], [D]: [high * Math.cos(a), high * Math.sin(a)], [C]: [wide + high * Math.cos(a), high * Math.sin(a)] });
      outlines.push({ id: "parallelogram", of: [A, B, C, D] });
    }
    if (s.polygon) {
      const { corners, sides } = s.polygon;
      const k = [...(corners ?? "ABCDEFGHIJKL".slice(0, sides ?? 5))];
      if (k.length < 3 || k.length > 12 || new Set(k).size < k.length || (sides !== undefined && sides !== k.length)) wrong(`The polygon has the corners "${corners ?? ""}" and ${sides ?? k.length} sides. Give 3 to 12 corners, a letter for each, such as "ABCDE", or only "sides".`);
      if (s.polygon.side === undefined) loose = "the side of the polygon"; else if (!(s.polygon.side > 0)) wrong(`polygon.side is ${s.polygon.side}. It has to be above 0.`);
      const R = (s.polygon.side ?? 2) / 2 / Math.sin(Math.PI / k.length);
      k.forEach((x, i) => { const a = (-90 - 180 / k.length + (360 * i) / k.length) * RAD; p[x] = [R * Math.cos(a), R * Math.sin(a)]; });
      outlines.push({ id: "polygon", of: k });
    }
    if (s.circle) {
      const { centre = "O", r = 5 } = s.circle;
      if (s.circle.r === undefined) loose ??= "r of the circle"; else if (!(r > 0)) wrong(`circle.r is ${r}. It has to be above 0.`);
      p[centre] ??= [0, 0];
      circles.push({ id: "circle", c: p[centre], r });
      for (const [k, a] of Object.entries(s.circle.points ?? {})) p[k] = [p[centre][0] + r * Math.cos(a * RAD), p[centre][1] + r * Math.sin(a * RAD)];
    }
    if (s.parallels) {
      const a = s.parallels.angle ?? 60;
      loose = "any length between the parallels";
      if (!(a > 10 && a < 170)) wrong(`parallels.angle is ${a}. It goes from 10 to 170 degrees.`);
      const run = 3 / Math.tan(a * RAD);
      const over = 1.5;
      Object.assign(p, { Q: [0, 0], P: [run, 3], C: [-4.5, 0], D: [4.5 + run, 0], A: [-4.5, 3], B: [4.5 + run, 3], E: [run * (1 + over / 3), 3 + over], F: [(-run * over) / 3, -over] });
      outlines.push({ id: "parallels", lines: ["AB", "CD"], names: false }, { id: "across", lines: ["EF"], names: false });
    }
    for (const x of list(s.also)) {
      const k = x.point ?? wrong('Everything in "also" makes a new point, so it needs "point", a letter.');
      const where = `The point "${k}"`;
      if (x.middle) { const [a, b] = pair(x.middle, where); p[k] = mix(a, b); }
      else if (x.foot) { const [c] = pair(x.foot, where, 1); const [a, b] = pair(x.on, where); p[k] = add(a, sub(b, a), dot(sub(c, a), sub(b, a)) / dot(sub(b, a), sub(b, a))); }
      else if (x.cross) { const [[a, b], [c, d]] = list(x.cross).map((l) => pair(l, where)); p[k] = g.meet(a, sub(b, a), c, sub(d, c)) ?? wrong(`${where} is where ${x.cross.join(" and ")} cross, but they're parallel.`); }
      else if (x.balance) { const t = pair(x.balance, where, 3); p[k] = [0, 1].map((i) => (t[0][i] + t[1][i] + t[2][i]) / 3); }
      else if (x.along) { const [a, b] = pair(x.along, where); p[k] = mix(a, b, numberOf(x.part ?? 0.5)); }
      else wrong(`${where} needs to say where it is: "middle": "AB", or "foot": "C" with "on": "AB", or "cross": ["AC", "BD"], or "balance": "ABC", or "along": "AB" with "part": 0.25.`);
    }
    for (const [i, x] of list(s.circles).entries()) {
      const id = x.id ?? `circle${i + 1}`;
      if (x.around) {
        const [a, b, c] = pair(x.around, `The circle "${id}"`, 3);
        const turn = (v) => [-v[1], v[0]];
        const m = g.meet(mix(a, b), turn(sub(b, a)), mix(a, c), turn(sub(c, a)));
        circles.push({ id, x, c: m, r: far(m, a) });
      } else if (x.within) {
        const [a, b, c] = pair(x.within, `The circle "${id}"`, 3);
        const [la, lb, lc] = [far(b, c), far(a, c), far(a, b)];
        const sum = la + lb + lc;
        circles.push({ id, x, c: [0, 1].map((k) => (la * a[k] + lb * b[k] + lc * c[k]) / sum), r: Math.abs(cross(sub(b, a), sub(c, a))) / sum });
      } else { const [c] = pair(x.centre, `The circle "${id}"`, 1); circles.push({ id, x, c, r: x.r ?? far(c, pair(x.through, `The circle "${id}"`, 1)[0]) }); }
      const { point } = x;
      if (point) p[point] = circles.at(-1).c;
    }
    const whole = outlines.find((o) => o.of)?.of.map((k) => p[k]) ?? Object.values(p);
    const middle = [0, 1].map((i) => whole.reduce((n, q) => n + q[i], 0) / whole.length);
    // A square on a side stands on the outside of the figure.
    const squares = list(s.squares).map((x, i) => {
      const on = isObject(x) ? x.on : x;
      const [a, b] = pair(on, "A square");
      const v = sub(b, a);
      let n = [v[1], -v[0]];
      if (dot(n, sub(middle, a)) > 0) n = [-n[0], -n[1]];
      return { x, id: (isObject(x) && x.id) || `square${i + 1}`, on, corners: [a, b, add(b, n), add(a, n)], area: dot(v, v) };
    });
    return { p, outlines, circles, squares, middle, pair, loose };
  }

  kinds.geometry = {
    draw(pen, s, all) {
      const { w, h } = pen;
      const figures = all.map(figure);
      const ends = figures.flatMap((f) => [...Object.values(f.p), ...f.circles.flatMap(({ c, r }) => [[c[0] - r, c[1] - r], [c[0] + r, c[1] + r]]), ...f.squares.flatMap((q) => q.corners)]);
      if (!ends.length) wrong('This drawing has no points. Give a "triangle", "parallelogram", "polygon", "circle", "parallels" or "points".');
      const [xs, ys] = [ends.map((e) => e[0]), ends.map((e) => e[1])];
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const k = Math.min((w - 170) / (x1 - x0 || 1), (h - (s.squares ? 44 : 104)) / (y1 - y0 || 1));
      const to = (q) => [w / 2 + (q[0] - (x0 + x1) / 2) * k, h / 2 - (q[1] - (y0 + y1) / 2) * k];
      const { p, outlines, circles, squares, middle, pair, loose } = figure(s);
      const measure = (id, values) => { if (!loose) pen.fact(id, values); };
      const needsSize = (what) => { if (loose) wrong(`${what} needs ${loose}, and that isn't given. Give it, or write "value": false (for squares "values": false).`); };
      const u = s.unit ? ` ${s.unit}` : "";
      const areaUnit = s.unit ? ` ${s.unit}²` : "";
      const areaOf = (q) => Math.abs(q.reduce((n, a, i) => n + cross(a, q[(i + 1) % q.length]), 0)) / 2;

      for (const { x, id, on, corners, area } of squares) pen.in(id, () => {
        pen.area(corners.map(to), "accent tint", { soft: true });
        if (s.values !== false) needsSize(`The square on ${on}`);
        pen.label([nameOf(x), s.values === false ? "" : `${pen.n(area)}${areaUnit}`].filter((t) => t && t !== x).join("\n"), {
          // A square that is too small for its number has it outside, on the side away from the figure.
          spots: [to(mix(corners[0], corners[2]))], at: to(mix(corners[0], corners[2])), r: (far(corners[0], corners[1]) * k) / 2, lead: true, gap: 12,
          dir: [0, 25, -25].map((off) => g.deg(sub(to(mix(corners[2], corners[3])), to(mix(corners[0], corners[1])))) + off),
        });
        measure(id, { area: `${pen.n(area)}${areaUnit}` });
      }, { of: isObject(x) ? x : undefined });
      for (const { id, x, c, r } of circles) {
        measure(id, { r: `${pen.n(r)}${u}`, around: `${pen.n(2 * Math.PI * r)}${u}`, area: `${pen.n(Math.PI * r * r)}${areaUnit}` });
        pen.in(id, () => {
          pen.circle(to(c), r * k, id === "circle" ? "ln main w3" : "ln accent w2");
          pen.label(x?.name ?? (id === "circle" ? s.circle.name : ""), { at: at(to(c), r * k, 45), dir: [45, 20, 70], gap: 8 });
        }, { of: x, back: id === "circle" });
      }
      for (const o of outlines) {
        if (o.of) {
          const q = o.of.map((x) => p[x]);
          pen.in(o.id, () => pen.area(q.map(to), "main tint edge3", {}), { back: true });
          measure(o.of.join(""), { area: `${pen.n(areaOf(q))}${areaUnit}`, around: `${pen.n(q.reduce((n, a, i) => n + far(a, q[(i + 1) % q.length]), 0))}${u}` });
        } else pen.in(o.id, () => { for (const l of o.lines) pen.line([...l].map((x) => to(p[x])), o.id === "across" ? "accent w3" : "main w3"); });
      }
      for (const [i, l] of list(s.lines).entries()) {
        const text = isObject(l) ? l.line : l;
        const [a, b] = pair(text, "A line").map(to);
        measure(text, { length: `${pen.n(far(...pair(text, "A line")))}${u}` });
        pen.in((isObject(l) && l.id) || text || `line${i + 1}`, () => {
          pen.line([a, b], `${isObject(l) && l.dash ? "ink w2 dash" : "ink w2"}`);
          pen.label(isObject(l) ? l.name : "", { along: [a, b] });
        }, { kind: "arrow", of: isObject(l) ? l : undefined });
      }
      const perCorner = {};
      for (const [i, x] of list(s.angles).entries()) {
        const text = isObject(x) ? x.at : x;
        const [a, b, c] = pair(text, "An angle", 3);
        const corner = [...text][1];
        const [m, u1, u2] = [to(b), unit(sub(to(a), to(b))), unit(sub(to(c), to(b)))];
        const size = Math.acos(clamp(dot(u1, u2), -1, 1)) / RAD;
        const id = (isObject(x) && x.id) || text;
        pen.fact(id, { angle: `${pen.n(size)}°` });
        pen.fact(text, { angle: `${pen.n(size)}°` });
        const order = (perCorner[corner] = (perCorner[corner] ?? -1) + 1);
        pen.in(id || `angle${i + 1}`, () => {
          const short = Math.min(far(to(a), m), far(to(c), m));
          const r = Math.min(46 + order * 16, short * 0.5);
          const name = isObject(x) ? x.name : "";
          const value = isObject(x) && x.value === false ? "" : `${pen.n(size)}°`;
          const between = g.deg(unit(add(u1, u2)));
          if (Math.abs(size - 90) < 0.05) {
            const e = Math.min(24, r * 0.6);
            pen.line([add(m, u1, e), add(add(m, u1, e), u2, e), add(m, u2, e)], "accent w2");
            if (name) pen.label(name, { at: m, r: e * 1.4, dir: [between], gap: 6, cls: "accent" });
            return;
          }
          let [d1, d2] = [g.deg(u1), g.deg(u2)];
          if (Math.abs(d2 - d1) > 180) { if (d1 < d2) d1 += 360; else d2 += 360; }
          const arc = g.arc(m, r, d1, d2);
          pen.area([m, ...arc], "accent tint", { soft: true, ghost: true });
          pen.line(arc, "accent w2");
          pen.angle([name, value].filter(Boolean).join(" = "), m, r, d1, d2, { cls: "accent" });
        }, { of: isObject(x) ? x : undefined });
      }
      for (const x of list(s.lengths)) {
        const text = isObject(x) ? x.of : x;
        const [a, b] = pair(text, "A length");
        const value = `${pen.n(far(a, b))}${u}`;
        if (!(isObject(x) && x.value === false)) needsSize(`The length ${text}`);
        measure(text, { length: value });
        const [q, r] = [to(a), to(b)];
        // On the outside of the figure, where there is room.
        const n = [sub(r, q)[1], -sub(r, q)[0]];
        const outside = dot(n, sub(to(middle), mix(q, r))) > 0 ? -1 : 1;
        pen.in(`${text}.length`, () => pen.label([isObject(x) ? x.name : "", isObject(x) && x.value === false ? "" : value].filter(Boolean).join(" = "), { along: [q, r], side: outside, gap: 9 }), { of: isObject(x) ? x : undefined });
      }
      const quiet = s.parallels && !s.parallels.names;
      const drawn = new Set(s.letters === false ? [] : Object.keys(p));
      for (const [name, q] of Object.entries(p)) {
        if (quiet && "ABCDEFPQ".includes(name)) continue;
        const also = list(s.also).find((x) => x.point === name);
        pen.in(name, () => {
          pen.dot(to(q), "ink", 5);
          const away = sub(to(q), to(middle));
          if (drawn.has(name)) pen.label(name, { at: to(q), dir: len(away) < 4 ? [45, 135, 315] : [g.deg(away), g.deg(away) + 35, g.deg(away) - 35], gap: 9, cls: "strong" });
        }, { of: also, back: true });
      }
    },
  };

  /* ---------- the number line ---------- */

  kinds.numberline = {
    draw(pen, s) {
      const { w, h } = pen;
      const [from, to] = [numberOf(s.from ?? 0), numberOf(s.to ?? 10)];
      if (!(to > from)) wrong(`The line goes from ${s.from} to ${s.to}. "to" has to be larger than "from".`);
      const every = s.every === undefined ? nice(to - from, 12) : numberOf(s.every);
      if (!(every > 0) || (to - from) / every > 60) wrong(`every is ${s.every}: the distance between two marks, which makes at most 60 of them here.`);
      const cut = /\/\s*(\d+)/.exec(String(s.every ?? ""))?.[1];
      const isWhole = (v) => Math.abs(v - Math.round(v)) < 1e-9;
      // Quarters are counted as quarters: 2/4 stays 2/4, so that each mark is one more. Everything else on the line goes by them too.
      const said = (v, digits) => (cut && !isWhole(v) && isWhole(v * cut) ? `${pen.n(Math.round(v * cut))}/${cut}` : pen.n(v, digits));
      const y = h * (list(s.jumps).length ? 0.64 : 0.54);
      const x = (v) => 60 + ((v - from) / (to - from)) * (w - 120);
      const spot = (v, what) => { const n = numberOf(v); if (!Number.isFinite(n)) wrong(`${what} is "${v}", which isn't a number. Write 0.75 or "3/4".`); if (n < from - 1e-9 || n > to + 1e-9) wrong(`${what} is ${v}, outside the line, which goes from ${pen.n(from)} to ${pen.n(to)}.`); return n; };
      const step = (w - 120) / ((to - from) / every);
      const often = Math.max(1, Math.ceil(64 / step));
      pen.in("line", () => {
        pen.line([[24, y], [w - 24, y]], "ink w2", { arrow: true });
        const marks = Math.floor((to - from) / every + 1e-6);
        for (let i = 0; i <= marks; i++) {
          const v = from + i * every;
          const whole = isWhole(v);
          const tall = cut ? whole : i % often === 0;
          pen.line([[x(v), y - (tall ? 13 : 8)], [x(v), y + (tall ? 13 : 8)]], "ink w2", { ghost: true });
          if (i % often) continue;
          pen.label(cut ? said(v) : pen.mark(v), { spots: [[x(v), y + 36]], on: true, cls: whole || !cut ? "" : "small quiet" });
        }
        pen.label(s.unit, { right: [w - 20, y - 26], on: true, cls: "quiet small" });
      }, { back: true });
      list(s.spans).forEach((a, i) => pen.in(a.id ?? `span${i + 1}`, () => {
        const [p, q] = [spot(a.from, `spans[${i}].from`), spot(a.to, `spans[${i}].to`)];
        pen.area(rect(x(Math.min(p, q)), y - 7, Math.abs(x(q) - x(p)), 14), i % 2 ? "main full" : "accent full", { ghost: true });
        pen.label(a.name, { spots: [[(x(p) + x(q)) / 2, y + 78], [(x(p) + x(q)) / 2, y + 116]], cls: i % 2 ? "main" : "accent" });
        pen.fact(a.id ?? `span${i + 1}`, { size: pen.n(Math.abs(q - p), 4) });
      }, { of: a }));
      list(s.jumps).forEach((j, i) => {
        const id = j.id ?? `jump${i + 1}`;
        const p = spot(j.from, `jumps[${i}].from`);
        const by = numberOf(j.by);
        // Half a pizza more is "+1/2" when it was given like that.
        const step = typeof j.by === "string" ? j.by.replace(/^\s*[+-]?\s*|\s+$/g, "") : said(Math.abs(by));
        const q = spot(p + by, `The end of jump ${i + 1}`);
        pen.in(id, () => {
          const [a, b] = [x(p), x(q)];
          const high = Math.min(h * 0.38, Math.abs(b - a) * 0.42);
          const bow = Array.from({ length: 33 }, (_, k) => { const t = k / 32; return [a + (b - a) * t, y - 16 - high * 4 * t * (1 - t)]; });
          pen.line(bow, "accent w3", { arrow: true });
          pen.label(j.name ?? `${by < 0 ? "−" : "+"}${step}`, { at: [(a + b) / 2, y - 16 - high], dir: [90], gap: 8, cls: "accent" });
        }, { kind: "arrow", of: j });
        pen.fact(id, { to: said(q), by: `${by < 0 ? "−" : ""}${step}` });
      });
      list(s.points).forEach((o, i) => {
        const id = o.id ?? `point${i + 1}`;
        const v = spot(o.at, `points[${i}].at`);
        pen.in(id, () => {
          pen.dot([x(v), y], "main", 11);
          pen.label(o.name, { at: [x(v), y], r: 11, dir: [90, 75, 105, 270], gap: 12, cls: "strong" });
        }, { of: o });
        pen.fact(id, { at: said(v, 4) });
      });
    },
  };

  /* ---------- fractions ---------- */

  kinds.fractions = {
    draw(pen, s) {
      const { w, h } = pen;
      const bars = list(s.bars);
      if (!bars.length || bars.length > 6) wrong(`A drawing of fractions takes 1 to 6 "bars", and this one has ${bars.length}.`);
      for (const [i, b] of bars.entries()) {
        const id = b.id ?? `bar${i + 1}`;
        const [cut, take] = [Math.round(b.cut), b.take];
        if (!(cut >= 1 && cut <= 24) || !(take >= 0 && take <= cut)) wrong(`"${id}" is cut into ${b.cut} and ${b.take} are taken. "cut" goes from 1 to 24, and "take" from 0 to "cut".`);
        const said = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(String(b.name ?? ""));
        if (said && Math.abs(said[1] / said[2] - take / cut) > 1e-6 && Number.isInteger(take)) wrong(`"${id}" is called ${b.name}, but ${take} of ${cut} parts are taken. Correct "cut" and "take", or the name.`);
        pen.fact(id, { value: pen.n(take / cut), percent: pen.percent((take / cut) * 100), fraction: `${pen.n(take)}/${cut}` });
        const cls = i % 2 ? "accent" : "main";
        pen.in(id, () => {
          if (s.shape === "circle") {
            const step = w / bars.length;
            const r = Math.min(step * 0.36, h * 0.36);
            const c = [step * (i + 0.5), h / 2 - 24];
            pen.circle(c, r, `fl ${cls} tint`, { soft: true });
            if (take > 0) pen.area(take >= cut ? g.arc(c, r, 0, 360) : [c, ...g.arc(c, r, 90, 90 - (360 * take) / cut)], `${cls} full`, { ghost: true });
            if (cut > 1) for (let k = 0; k < cut; k++) pen.line([c, at(c, r, 90 - (360 * k) / cut)], "paper w2", { ghost: true });
            pen.circle(c, r, `ln ${cls} w2`);
            pen.label(b.name, { at: c, r, dir: [270], cls: "strong" });
          } else {
            const names = Math.max(...bars.map((x) => pen.size(x.name ?? "", "strong").w)) + 30;
            const step = Math.min((h - 10) / bars.length, 170);
            const high = Math.min(step * 0.62, 92);
            const [x, wide] = [names + 8, w - names - 24];
            const y = h / 2 + (i - (bars.length - 1) / 2) * step - high / 2;
            pen.area(rect(x, y, wide, high), `${cls} tint`);
            if (take > 0) pen.area(rect(x, y, (wide * take) / cut, high), `${cls} full`, { ghost: true });
            for (let k = 1; k < cut; k++) pen.line([[x + (wide * k) / cut, y], [x + (wide * k) / cut, y + high]], k < take ? "paper w2" : `${cls} w1`, { ghost: true });
            pen.label(b.name, { right: [names - 12, y + high / 2], cls: "strong", on: true });
          }
        }, { of: b });
      }
    },
  };

  /* ---------- areas ---------- */

  kinds.area = {
    draw(pen, s, all) {
      const { w, h } = pen;
      const read = (x) => list(x).map((v) => (isObject(v) ? { ...v, size: numberOf(v.size) } : { size: numberOf(v) }));
      const [across, down] = [read(s.across), read(s.down)];
      if (!across.length || !down.length || [...across, ...down].some((v) => !(v.size > 0))) wrong('An area needs "across" and "down", the lengths of its parts, such as [20, 3] and [10, 4], all above 0.');
      if (across.length * down.length > 36) wrong(`This area has ${across.length * down.length} cells, and 36 fit. Cut the sides into fewer parts.`);
      const sum = (l) => l.reduce((n, v) => n + v.size, 0);
      const [W, H] = [Math.max(...all.map((x) => sum(read(x.across)))), Math.max(...all.map((x) => sum(read(x.down))))];
      const k = Math.min((w - 220) / W, (h - 90) / H);
      const [x0, y0] = [(w - sum(across) * k) / 2, (h - sum(down) * k) / 2 + 22];
      const unitOf = s.unit ? ` ${s.unit}` : "";
      const label = (v) => v.name ?? `${pen.n(v.size)}${unitOf}`;
      let y = y0;
      let total = 0;
      down.forEach((d, r) => {
        let x = x0;
        across.forEach((a, c) => {
          const id = `r${r + 1}c${c + 1}`;
          const value = a.size * d.size;
          const given = s.cells?.[r]?.[c];
          // "x" is drawn at some length, but it isn't that number.
          const isLetter = [a, d].some((v) => /^\$?\s*[-+]?\d*[a-z](\s*(\^\s*\d+|[²³]))?\s*\$?$/i.test(v.name ?? ""));
          if (isLetter && given === undefined) wrong(`The cell in row ${r + 1}, column ${c + 1} is ${label(d)} times ${label(a)}, and with a letter that isn't a number. Write what stands in each cell, such as "cells": [["x²", "3x"], ["2x", "6"]].`);
          total += isLetter ? NaN : value;
          if (given !== undefined && a.name === undefined && d.name === undefined && Number.isFinite(numberOf(given)) && Math.abs(numberOf(given) - value) > 1e-6 * value) wrong(`The cell in row ${r + 1}, column ${c + 1} says ${given}, but ${a.size} times ${d.size} is ${pen.n(value, 5)}. Leave "cells" out, and it's worked out.`);
          const [wide, high] = [a.size * k, d.size * k];
          const box = [x, y];
          pen.in(id, () => {
            pen.area(rect(...box, wide, high), `t${((r * across.length + c) % 6) + 1}`);
            if (s.grid && W * H <= 900) {
              for (let i = 1; i < a.size - 1e-9; i++) pen.line([[box[0] + i * k, box[1]], [box[0] + i * k, box[1] + high]], "paper w1", { ghost: true });
              for (let i = 1; i < d.size - 1e-9; i++) pen.line([[box[0], box[1] + i * k], [box[0] + wide, box[1] + i * k]], "paper w1", { ghost: true });
            }
            pen.label(given ?? pen.n(value, 5), { spots: [[box[0] + wide / 2, box[1] + high / 2]], at: [box[0] + wide, box[1] + high / 2], dir: [0], cls: "strong", wide: 260 });
          });
          if (!isLetter) pen.fact(id, { value: pen.n(value, 5) });
          x += wide;
        });
        pen.in("sides", () => { const m = y + (d.size * k) / 2; pen.line([[x0 - 12, y + 3], [x0 - 12, y + d.size * k - 3]], "quiet w2", { ghost: true }); pen.label(label(d), { right: [x0 - 24, m], on: true }); }, { back: true });
        y += d.size * k;
      });
      let x = x0;
      across.forEach((a) => { pen.in("sides", () => { pen.line([[x + 3, y0 - 12], [x + a.size * k - 3, y0 - 12]], "quiet w2", { ghost: true }); pen.label(label(a), { spots: [[x + (a.size * k) / 2, y0 - 34]], on: true }); }, { back: true }); x += a.size * k; });
      if (Number.isFinite(total)) pen.fact("whole", { value: pen.n(total, 5), across: pen.n(sum(across), 5), down: pen.n(sum(down), 5) });
    },
  };

})();
