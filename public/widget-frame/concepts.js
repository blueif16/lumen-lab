// The widget kind "concepts" (lib/widgets/kinds/concepts.ts): a map of ideas and the named links between them.
//
// Two halves. The first only computes (layout, paths between ideas, judging a link the student drew) and is tested on random
// maps by tests/widgets/concepts.test.ts, which reads it as build.pure. The second is the map on the screen.
//
// The layout. Every link's name has a place of its own, as if it were a small idea between two others, so names never lie on
// anything. Layers run along the links; a ring or a wheel is taken instead where the links make one. Several arrangements and
// line widths are tried for the box there is, and the one with the biggest type and the fewest crossings wins. All ideas have
// their place from the start, shown or not: when one comes, nothing else moves, only the view widens to take it in.
(() => {
  "use strict";
  const P = window.widgetPure;

  /* ================================ what only computes ================================ */

  const sum = (list) => list.reduce((a, b) => a + b, 0);
  const range = (n) => Array.from({ length: n }, (_, i) => i);
  /** All lengths are in em of the map's own type until the very end. */
  const HEAD = 0.62; // an arrowhead
  const APART = { box: 1.3, name: 0.7, line: 0.55 }; // between two things, half of it from each
  const PAD = 0.5; // round the whole map, for the edges and the focus ring

  /* ---------- layers ---------- */

  /** An order in which as many links as possible go forward (Eades, Lin and Smyth). In a cycle, the idea listed first leads. */
  function forwardOrder(n, links) {
    const left = new Set(range(n));
    const head = [];
    const tail = [];
    const count = (v, end) => links.filter((l) => l[end] === v && left.has(l[1 - end])).length;
    while (left.size) {
      const list = [...left];
      const source = list.find((v) => !count(v, 1));
      const sink = source === undefined ? list.findLast((v) => !count(v, 0)) : undefined;
      if (source !== undefined) head.push(source);
      else if (sink !== undefined) tail.unshift(sink);
      else head.push(list.reduce((a, b) => (count(b, 0) - count(b, 1) > count(a, 0) - count(a, 1) ? b : a)));
      left.delete(source ?? sink ?? head.at(-1));
    }
    return [...head, ...tail];
  }

  /**
   * The same ideas by how near they are to where the map starts. Where links lead back, this bends the way round: down one
   * side and up the other, so a cycle is drawn as a loop and not as a long column with one line back.
   */
  function loopOrder(n, links, forward) {
    const place = [];
    forward.forEach((v, i) => (place[v] = i));
    const starts = forward.filter((v) => !links.some((l) => l[1] === v));
    const far = Array(n).fill(Infinity);
    const list = starts.length ? starts : [forward[0]];
    for (const v of list) far[v] = 0;
    for (const v of list) for (const [a, b] of links) for (const [x, y] of [[a, b], [b, a]]) if (x === v && far[y] === Infinity) { far[y] = far[v] + 1; list.push(y); }
    return [...forward].sort((a, b) => far[a] - far[b] || place[a] - place[b]);
  }

  /** The layer of each idea: after everything that leads to it, at most `most` in one layer, and no link longer than need be. */
  function layersOf(n, edges, order, most) {
    const up = range(n).map(() => []);
    const down = range(n).map(() => []);
    for (const [a, b] of edges) { down[a].push(b); up[b].push(a); }
    const at = Array(n).fill(0);
    const held = [];
    for (const v of order) {
      let r = up[v].length ? Math.max(...up[v].map((u) => at[u])) + 1 : 0;
      while ((held[r] ?? 0) >= most) r++;
      at[v] = r;
      held[r] = (held[r] ?? 0) + 1;
    }
    for (let pass = 0; pass < 8; pass++) {
      let moved = false;
      for (const v of pass % 2 ? order : [...order].reverse()) {
        const lo = up[v].length ? Math.max(...up[v].map((u) => at[u])) + 1 : null;
        const hi = down[v].length ? Math.min(...down[v].map((u) => at[u])) - 1 : null;
        const pull = down[v].length - up[v].length;
        let to = lo === null ? hi : hi === null ? lo : pull > 0 ? hi : pull < 0 ? lo : at[v];
        if (to === null) to = at[v];
        const step = Math.sign(at[v] - to);
        while (to !== at[v] && (held[to] ?? 0) >= most) to += step;
        if (to === at[v]) continue;
        held[at[v]]--;
        at[v] = to;
        held[to] = (held[to] ?? 0) + 1;
        moved = true;
      }
      if (!moved) break;
    }
    const levels = [...new Set(at)].sort((a, b) => a - b);
    return at.map((r) => levels.indexOf(r));
  }

  /** How often the lines between two neighbouring layers cross, given each layer's order. */
  function crossingsBetween(upper) {
    let n = 0;
    const ends = [];
    for (const u of upper) for (const d of u.down) ends.push([u.pos, d.pos]);
    for (let i = 0; i < ends.length; i++) {
      for (let j = i + 1; j < ends.length; j++) if ((ends[i][0] - ends[j][0]) * (ends[i][1] - ends[j][1]) < 0) n++;
    }
    return n;
  }

  /**
   * The ideas, the names and the bends of long links, layer by layer, in an order with few crossings. Even layers hold
   * ideas, odd ones the names of the links between them.
   */
  function arrange(n, links, most, order) {
    const place = [];
    order.forEach((v, i) => (place[v] = i));
    const edges = links.map(([a, b]) => (place[a] < place[b] ? [a, b] : [b, a]));
    const at = layersOf(n, edges, order, most);
    const layers = range(Math.max(...at) * 2 + 1).map(() => []);
    const put = (kind, i, layer) => {
      const node = { kind, i, layer, up: [], down: [], pos: 0, x: 0 };
      layers[layer].push(node);
      return node;
    };
    const ideas = [];
    for (const v of order) ideas[v] = put("box", v, at[v] * 2);
    const names = layers.map(() => 0);
    const chains = [];
    const byLength = range(links.length).sort((a, b) => at[edges[a][1]] - at[edges[a][0]] - (at[edges[b][1]] - at[edges[b][0]]));
    for (const e of byLength) {
      const [a, b] = edges[e];
      const from = at[a] * 2;
      const to = at[b] * 2;
      // The name goes where the link is halfway, or to the neighbouring gap that has fewer names.
      const middle = (from + to) / 2;
      const gaps = range((to - from) / 2).map((k) => from + 1 + k * 2);
      const own = gaps.reduce((g, h) => (names[h] + Math.abs(h - middle) * 0.6 < names[g] + Math.abs(g - middle) * 0.6 ? h : g));
      names[own]++;
      const chain = [ideas[a]];
      for (let l = from + 1; l < to; l++) chain.push(put(l === own ? "name" : "bend", e, l));
      chain.push(ideas[b]);
      for (let k = 1; k < chain.length; k++) { chain[k - 1].down.push(chain[k]); chain[k].up.push(chain[k - 1]); }
      chains[e] = chain;
    }
    const number = () => layers.forEach((layer) => layer.forEach((v, i) => (v.pos = i)));
    const crossings = () => sum(layers.slice(0, -1).map(crossingsBetween));
    let best = null;
    const keep = () => {
      const c = crossings();
      if (!best || c < best.c) best = { c, order: layers.map((l) => [...l]) };
    };
    const mean = (list) => sum(list.map((v) => v.pos)) / list.length;
    /** Crossings between the lines of two neighbours when `a` stands before `b`. */
    const against = (a, b) => {
      let c = 0;
      for (const side of ["up", "down"]) for (const u of a[side]) for (const v of b[side]) if (u.pos > v.pos) c++;
      return c;
    };
    /** Swaps neighbours as long as that takes crossings away. */
    const swap = () => {
      for (let again = true, turns = 0; again && turns < 6; turns++) {
        again = false;
        for (const layer of layers) for (let i = 0; i + 1 < layer.length; i++) {
          const [a, b] = [layer[i], layer[i + 1]];
          if (against(a, b) <= against(b, a)) continue;
          layer[i] = b;
          layer[i + 1] = a;
          b.pos = i;
          a.pos = i + 1;
          again = true;
        }
      }
    };
    // From a few starting orders, always the same ones, so a map always looks the same.
    let seed = 7;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const first = layers.map((l) => [...l]);
    for (let start = 0; start < 6 && best?.c !== 0; start++) {
      layers.forEach((l, i) => {
        const list = [...first[i]];
        if (start === 1) list.reverse();
        if (start > 1) for (let k = list.length - 1; k > 0; k--) { const j = Math.floor(random() * (k + 1)); [list[k], list[j]] = [list[j], list[k]]; }
        l.splice(0, l.length, ...list);
      });
      number();
      keep();
      for (let turn = 0; turn < 8 && best.c !== 0; turn++) {
        const down = turn % 2 === 0;
        for (const l of down ? range(layers.length) : range(layers.length).reverse()) {
          const layer = layers[l];
          const key = new Map(layer.map((v) => { const near = down ? v.up : v.down; return [v, near.length ? mean(near) : v.pos]; }));
          layer.sort((a, b) => key.get(a) - key.get(b));
          layer.forEach((v, i) => (v.pos = i));
        }
        swap();
        keep();
      }
    }
    layers.forEach((l, i) => l.splice(0, l.length, ...best.order[i]));
    number();
    return { layers, chains, ideas, crossings: best.c, turned: links.map(([a], e) => edges[e][0] !== a), levels: at };
  }

  const gapOf = (v) => (v.kind === "box" ? APART.box : v.kind === "name" ? APART.name : APART.line);
  /** Moves the things of one layer as near to where they want to be as their order and the room between them allow. */
  function settle(layer, wish, weight, extent) {
    const off = [0];
    for (let i = 1; i < layer.length; i++) off[i] = off[i - 1] + (extent(layer[i - 1]) + extent(layer[i]) + gapOf(layer[i - 1]) + gapOf(layer[i])) / 2;
    // Pool adjacent violators: the least squares answer for a fixed order.
    const pools = [];
    layer.forEach((v, i) => {
      pools.push({ w: weight(v), s: weight(v) * (wish(v) - off[i]), n: 1 });
      while (pools.length > 1 && pools.at(-2).s / pools.at(-2).w >= pools.at(-1).s / pools.at(-1).w) {
        const b = pools.pop();
        const a = pools.at(-1);
        a.w += b.w; a.s += b.s; a.n += b.n;
      }
    });
    let i = 0;
    for (const p of pools) for (let k = 0; k < p.n; k++, i++) layer[i].x = p.s / p.w + off[i];
  }

  /**
   * An arrangement in numbers. `sizes` has each idea's and each name's width and height; `across` lays the layers from left
   * to right instead of from top to bottom; more `turns` pull the lines straighter. The result is centred on 0, 0.
   */
  function layered(arranged, sizes, across, turns) {
    const { layers, chains, ideas, turned } = arranged;
    const wide = (v) => (v.kind === "box" ? sizes.ideas[v.i] : v.kind === "name" ? sizes.names[v.i] : { w: 0, h: 0 });
    const extent = (v) => (across ? wide(v).h : wide(v).w);
    const depth = (v) => (across ? wide(v).w : wide(v).h);
    // Straight long links matter most, then a name straight between its two ideas.
    const pull = (a, b) => (a.kind === "bend" && b.kind === "bend" ? 6 : a.kind === "box" && b.kind === "box" ? 1 : a.kind !== "box" && b.kind !== "box" ? 4 : 1.5);
    for (const layer of layers) settle(layer, () => 0, () => 1, extent);
    const weights = new Map(layers.flat().map((v) => [v, sum([...v.up, ...v.down].map((u) => pull(u, v))) || 0.01]));
    const wish = (v) => { const near = [...v.up, ...v.down]; return near.length ? sum(near.map((u) => u.x * pull(u, v))) / weights.get(v) : v.x; };
    // A link that passes other layers goes straight past them, as far as its neighbours leave room for that.
    const apart = (a, b) => (extent(a) + extent(b) + gapOf(a) + gapOf(b)) / 2;
    const straighten = (chain) => {
      if (chain.length < 4) return;
      let run = [];
      let lo = -Infinity;
      let hi = Infinity;
      const pull = () => {
        const x = P.clamp((chain[0].x + chain.at(-1).x + sum(run.map((v) => v.x))) / (run.length + 2), lo, hi);
        for (const v of run) v.x = x;
      };
      for (const v of chain.slice(1, -1)) {
        const layer = layers[v.layer];
        const from = v.pos > 0 ? layer[v.pos - 1].x + apart(layer[v.pos - 1], v) : -Infinity;
        const to = v.pos + 1 < layer.length ? layer[v.pos + 1].x - apart(v, layer[v.pos + 1]) : Infinity;
        if (Math.max(lo, from) > Math.min(hi, to)) {
          pull();
          [run, lo, hi] = [[], -Infinity, Infinity];
        }
        run.push(v);
        lo = Math.max(lo, from);
        hi = Math.min(hi, to);
      }
      pull();
    };
    for (let turn = 0; turn < turns; turn++) {
      for (const layer of turn % 2 ? [...layers].reverse() : layers) settle(layer, wish, (v) => weights.get(v), extent);
      chains.forEach(straighten);
    }
    // The layers one after the other. Where lines go far sideways, a little more room makes them gentle.
    const thick = layers.map((l) => Math.max(...l.map(depth)));
    let y = 0;
    const mid = layers.map((layer, l) => {
      if (l) {
        const far = Math.max(0, ...layers[l - 1].flatMap((u) => u.down.map((d) => Math.abs(d.x - u.x))));
        const boxes = l % 2 ? l - 1 : l; // the ideas' side of this gap: an arrowhead may stand there
        const tip = layers[boxes].some((v) => chains.some((c, e) => (turned[e] ? c[0] : c.at(-1)) === v && (l % 2 ? turned[e] : !turned[e])));
        y += (tip ? HEAD + 0.55 : 0.6) + Math.min(1.5, far * 0.13);
      }
      y += thick[l];
      return y - thick[l] / 2;
    });
    const all = layers.flat();
    const lo = Math.min(...all.map((v) => v.x - extent(v) / 2));
    const hi = Math.max(...all.map((v) => v.x + extent(v) / 2));
    // The arrangement is used again for other sizes, so this one keeps its own numbers.
    const xs = new Map(all.map((v) => [v, v.x - (lo + hi) / 2]));
    const deep = mid.map((m) => m - y / 2);
    const point = (a, d) => (across ? [d, a] : [a, d]);
    const rect = (v, a, d) => { const [x, yy] = point(a, d); return { x, y: yy, w: wide(v).w, h: wide(v).h }; };

    /** Everything in its place, spread by these factors to use the room of the box. */
    const spread = (sa, sd) => {
      const at = (v) => xs.get(v) * sa;
      const dd = (l) => deep[l] * sd;
      // Each link leaves and reaches an idea at a spot of its own, in the order of where it goes.
      const spot = (v, other, near) => {
        const list = [...near].sort((a, b) => xs.get(a) - xs.get(b) || a.i - b.i);
        const step = Math.min(1.1, Math.max(0, extent(v) - 1) / list.length);
        return at(v) + (list.indexOf(other) - (list.length - 1) / 2) * step;
      };
      const paths = chains.map((chain, e) => {
        const a = chain[0];
        const b = chain.at(-1);
        const x0 = spot(a, chain[1], a.down);
        const x1 = spot(b, chain.at(-2), b.up);
        const y0 = dd(a.layer) + depth(a) / 2;
        const y1 = dd(b.layer) - depth(b) / 2;
        const top = (l) => dd(l) - thick[l] / 2;
        const bottom = (l) => dd(l) + thick[l] / 2;
        // The spots it goes through, each with its slope there: straight on at an idea and past one, and through its own
        // name at a slant, as far as it stays under the name. The line stops where its arrowhead begins.
        const from = y0 + (turned[e] ? HEAD * 0.8 : 0);
        const to = y1 - (turned[e] ? 0 : HEAD * 0.8);
        const pts = [[x0, from, 0], [x0, Math.max(from, bottom(a.layer)), 0]];
        chain.slice(1, -1).forEach((v, k) => {
          if (v.layer % 2 === 0) return pts.push([at(v), top(v.layer), 0], [at(v), bottom(v.layer), 0]);
          const [p, q] = [chain[k], chain[k + 2]];
          const half = thick[v.layer] / 2;
          // Slanted only when it goes on the same way after its name, and gently enough not to swing back (a monotone curve).
          const before = (at(v) - (p === a ? x0 : at(p))) / (dd(v.layer) - dd(p.layer));
          const after = ((q === b ? x1 : at(q)) - at(v)) / (dd(q.layer) - dd(v.layer));
          const slant = before * after > 0 ? (2 * before * after) / (before + after) : 0;
          const most = (v.kind === "name" ? extent(v) * 0.4 : 0.2) / half;
          const m = P.clamp(slant, -most, most);
          pts.push([at(v) - m * half, top(v.layer), m], [at(v) + m * half, bottom(v.layer), m]);
        });
        pts.push([x1, Math.min(to, top(b.layer)), 0], [x1, to, 0]);
        let segments = [];
        for (let k = 1; k < pts.length; k++) {
          const [p, q] = [pts[k - 1], pts[k]];
          const down = q[1] - p[1];
          if (down < 1e-6) continue;
          const reach = down * (k % 2 ? 1 / 3 : 0.5); // odd ones are straight, inside a layer
          segments.push([[p[0], p[1]], [p[0] + p[2] * reach, p[1] + reach], [q[0] - q[2] * reach, q[1] - reach], [q[0], q[1]]].map(([x, y]) => point(x, y)));
        }
        const end = turned[e] ? [x0, y0] : [x1, y1];
        if (turned[e]) segments = segments.reverse().map((s) => [...s].reverse());
        const way = turned[e] ? -1 : 1;
        const name = chain.find((v) => v.kind === "name");
        return { segments, tip: point(...end), dir: point(0, way), name: rect(name, at(name), dd(name.layer)) };
      });
      return { ideas: ideas.map((v) => rect(v, at(v), dd(v.layer))), links: paths };
    };
    return { spread, crossings: arranged.crossings, order: arranged.levels, across, back: turned.filter(Boolean).length };
  }

  /* ---------- a wheel or a ring ---------- */

  /** Where the line from the middle of `r` towards (x, y) leaves it, never right at a corner. */
  function border(r, x, y) {
    const dx = x - r.x;
    const dy = y - r.y;
    const [kx, ky] = [dx ? r.w / 2 / Math.abs(dx) : Infinity, dy ? r.h / 2 / Math.abs(dy) : Infinity];
    const k = Math.min(kx, ky);
    if (k === Infinity) return [r.x, r.y];
    const [w, h] = [Math.max(0, r.w / 2 - (ky < kx ? 0.7 : 0)), Math.max(0, r.h / 2 - (ky < kx ? 0 : 0.45))];
    return [r.x + P.clamp(dx * k, -w, w), r.y + P.clamp(dy * k, -h, h)];
  }
  const overlap = (a, b, room = 0) => Math.min((a.w + b.w) / 2 + room - Math.abs(a.x - b.x), (a.h + b.h) / 2 + room - Math.abs(a.y - b.y));

  /**
   * One idea that the others belong to, with the others round it in an order that keeps linked ones side by side; or ideas
   * that lead to each other in a circle. null when the links make neither.
   */
  function round(n, links) {
    const near = range(n).map(() => new Set());
    for (const [a, b] of links) {
      if (near[a].has(b)) return null; // two links between the same two would lie on each other
      near[a].add(b);
      near[b].add(a);
    }
    const hub = range(n).find((v) => near[v].size === n - 1) ?? null;
    const isRing = hub === null && links.length === n && range(n).every((v) => links.filter((l) => l[0] === v).length === 1 && near[v].size === 2);
    if (n < 4 && !isRing) return null;
    if (hub === null && !isRing) return null;
    const rest = range(n).filter((v) => v !== hub);
    const beside = (v) => [...near[v]].filter((u) => u !== hub);
    if (rest.some((v) => beside(v).length > 2)) return null;
    // Chains of linked ideas, each walked from its end; the whole circle at once when it closes.
    const order = [];
    const seen = new Set();
    const next = (v) => (isRing ? [links.find((l) => l[0] === v)[1]] : beside(v)).find((u) => !seen.has(u));
    const starts = isRing ? rest : [...rest.filter((v) => beside(v).length < 2), ...rest];
    for (const s of starts) {
      for (let v = seen.has(s) ? undefined : s; v !== undefined; v = next(v)) {
        order.push(v);
        seen.add(v);
      }
    }
    if (order.length !== rest.length) return null; // rings of rings
    const stands = (a, b) => { const d = Math.abs(order.indexOf(a) - order.indexOf(b)); return d === 1 || d === order.length - 1; };
    if (links.some(([a, b]) => a !== hub && b !== hub && !stands(a, b))) return null;
    return { hub, order };
  }

  /** The wheel in numbers, for a box `ratio` times as wide as tall: as small as lets nothing touch. */
  function wheel({ hub, order }, links, sizes, ratio) {
    const at = (rx, ry) => {
      const ideas = [];
      if (hub !== null) ideas[hub] = { x: 0, y: 0, ...sizes.ideas[hub] };
      order.forEach((v, i) => {
        const turn = (i / order.length) * 2 * Math.PI - Math.PI / 2;
        ideas[v] = { x: rx * Math.cos(turn), y: ry * Math.sin(turn), ...sizes.ideas[v] };
      });
      const paths = links.map(([a, b], e) => {
        const [A, B] = [ideas[a], ideas[b]];
        const p = border(A, B.x, B.y);
        const tip = border(B, A.x, A.y);
        const long = Math.hypot(tip[0] - p[0], tip[1] - p[1]) || 1e-6;
        const dir = [(tip[0] - p[0]) / long, (tip[1] - p[1]) / long];
        const q = [tip[0] - dir[0] * HEAD * 0.8, tip[1] - dir[1] * HEAD * 0.8];
        const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        const size = sizes.names[e];
        // How much of the line its name covers, so that enough of it shows on both sides.
        const covered = Math.min(size.w / Math.max(1e-6, Math.abs(dir[0])), size.h / Math.max(1e-6, Math.abs(dir[1])));
        return { segments: [[p, p.map((c, k) => c + (q[k] - c) / 3), p.map((c, k) => c + ((q[k] - c) * 2) / 3), q]], tip, dir, name: { x: mid[0], y: mid[1], ...size }, free: long - HEAD - covered, facing: (tip[0] - p[0]) * (B.x - A.x) + (tip[1] - p[1]) * (B.y - A.y) > 0 };
      });
      return { ideas, links: paths };
    };
    const fine = ({ ideas, links: paths }) => {
      const names = paths.map((l) => l.name);
      if (paths.some((l) => !l.facing || l.free < 1.1)) return false;
      for (let i = 0; i < ideas.length; i++) for (let j = i + 1; j < ideas.length; j++) if (overlap(ideas[i], ideas[j], 0.9) > 0) return false;
      for (let i = 0; i < names.length; i++) {
        if (ideas.some((r) => overlap(r, names[i], 0.25) > 0)) return false;
        for (let j = i + 1; j < names.length; j++) if (overlap(names[i], names[j], 0.35) > 0) return false;
      }
      return paths.every((l, e) => {
        const [p, , , q] = l.segments[0];
        for (let k = 0; k <= 30; k++) {
          const dot = { x: p[0] + ((q[0] - p[0]) * k) / 30, y: p[1] + ((q[1] - p[1]) * k) / 30, w: 0, h: 0 };
          if (ideas.some((r, i) => !links[e].includes(i) && overlap(r, dot, 0.3) > 0)) return false;
          if (names.some((r, j) => j !== e && overlap(r, dot, 0.2) > 0)) return false;
        }
        return true;
      });
    };
    let ry = 2;
    while (ry < 60 && !fine(at(ry * ratio, ry))) ry += 0.25;
    if (ry >= 60) return null;
    const turns = [];
    if (hub !== null) turns[hub] = 0;
    order.forEach((v, i) => (turns[v] = hub === null ? i : i + 1));
    /** Spread only as far as everything still stands clear. */
    const spread = (sx, sy) => { const wider = at(ry * ratio * sx, ry * sy); return fine(wider) ? wider : at(ry * ratio, ry); };
    return { spread, crossings: 0, order: turns, hub, round: true };
  }

  /* ---------- the best of them for this box ---------- */

  /** What a drawing takes up: its ideas and names. */
  function reach(drawn) {
    const all = [...drawn.ideas, ...drawn.links.map((l) => l.name)];
    return { w: 2 * Math.max(...all.map((r) => Math.abs(r.x) + r.w / 2)) + 2 * PAD, h: 2 * Math.max(...all.map((r) => Math.abs(r.y) + r.h / 2)) + 2 * PAD };
  }
  /** How far centres can move apart before something leaves a box of this half size. */
  const roomFor = (drawn, side, size, half) =>
    Math.min(...[...drawn.ideas, ...drawn.links.map((l) => l.name)].map((r) => (Math.abs(r[side]) < 1e-6 ? Infinity : (half - PAD - r[size] / 2) / Math.abs(r[side]))));

  /** The arrangements worth trying: from as wide as the links allow to at most two ideas side by side. They don't depend on
   * the box, so while it is being resized they're only worked out once. */
  let kept = { key: "", list: [] };
  function arrangementsOf(n, links) {
    const key = `${n}:${links.join(";")}`;
    if (kept.key === key) return kept.list;
    const found = new Map();
    const forward = forwardOrder(n, links);
    const back = links.some(([a, b]) => forward.indexOf(a) > forward.indexOf(b));
    for (const order of back ? [forward, loopOrder(n, links, forward)] : [forward]) for (const most of [n, ...range(Math.min(n, 7)).filter((k) => k > 1)]) {
      const a = arrange(n, links, most, order);
      const name = a.layers.map((l) => l.map((v) => v.kind[0] + v.i).join()).join("|");
      if (!found.has(name)) found.set(name, a);
    }
    kept = { key, list: [...found.values()] };
    return kept.list;
  }

  /**
   * Lays a map out. `links` are pairs of idea numbers; `variants` are ways to break the words into lines, each with the
   * sizes that gives in em ({ideas: [{w, h}], names: [{w, h}]}); `box` is the room in px, with the biggest type wanted.
   * Gives the type size in px and every place in em, from the middle of the box.
   */
  function layout(n, links, variants, box) {
    const tries = [];
    for (const a of arrangementsOf(n, links)) variants.forEach((sizes, v) => { for (const across of [false, true]) tries.push({ v, make: (turns) => layered(a, sizes, across, turns) }); });
    const circle = round(n, links);
    const ratio = box.w / box.h;
    if (circle) variants.forEach((sizes, v) => { for (const k of [0.75, 1, 1.3, 1.7]) { const w = wheel(circle, links, sizes, P.clamp(ratio * k, 0.6, 3)); if (w) tries.push({ v, make: () => w }); } });
    // Bigger type first. A crossing costs a tenth of it, a link against the reading direction half of that; a wheel or a ring says more than layers do, so it may be smaller.
    const rate = ({ v, make }, turns) => {
      const t = make(turns);
      const plain = t.spread(1, 1);
      const { w, h } = reach(plain);
      const em = Math.min(box.w / w, box.h / h, box.most);
      const filled = Math.min(1, (w * h * em * em) / (box.w * box.h));
      return { t, v, make, em, plain, score: em * 0.9 ** t.crossings * 0.95 ** (t.back ?? 0) * (t.round ? 1.3 : 1) * (1 - 0.02 * v) * (0.88 + 0.12 * filled) };
    };
    // A quick look at all of them, then the best few drawn with care.
    const best = tries.map((t) => rate(t, 6)).sort((a, b) => b.score - a.score).slice(0, 3).map((t) => rate(t, 160)).sort((a, b) => b.score - a.score)[0];
    const { t, v, em, plain } = best;
    const sx = P.clamp(roomFor(plain, "x", "w", box.w / em / 2), 1, 1.6);
    const sy = P.clamp(roomFor(plain, "y", "h", box.h / em / 2), 1, 1.6);
    const drawn = t.round ? t.spread(sx, sy) : t.across ? t.spread(sy, sx) : t.spread(sx, sy);
    return { em, variant: v, ...drawn, crossings: t.crossings, order: t.order, hub: t.hub ?? null, shape: t.round ? (t.hub === null ? "ring" : "wheel") : t.across ? "across" : "down" };
  }

  /* ---------- a link the student draws ---------- */

  const onCurve = ([a, b, c, d], t) => {
    const s = 1 - t;
    return [0, 1].map((k) => s * s * s * a[k] + 3 * s * s * t * b[k] + 3 * s * t * t * c[k] + t * t * t * d[k]);
  };

  /** A curve from one idea to another that passes by the rest as well as it can, with a spot on it for its name. */
  function between(a, b, others, size) {
    let best = null;
    const far = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const side = [-(b.y - a.y) / far, (b.x - a.x) / far];
    for (const bend of [0, 0.14, -0.14, 0.28, -0.28, 0.45, -0.45, 0.65, -0.65]) {
      const m = [(a.x + b.x) / 2 + side[0] * bend * far, (a.y + b.y) / 2 + side[1] * bend * far];
      const p = border(a, m[0], m[1]);
      const tip = border(b, m[0], m[1]);
      const l = Math.hypot(tip[0] - m[0], tip[1] - m[1]) || 1;
      const dir = [(tip[0] - m[0]) / l, (tip[1] - m[1]) / l];
      const q = [tip[0] - dir[0] * HEAD * 0.8, tip[1] - dir[1] * HEAD * 0.8];
      const curve = [p, p.map((c, k) => c + ((m[k] - c) * 2) / 3), q.map((c, k) => c + ((m[k] - c) * 2) / 3), q];
      let cost = Math.abs(bend) * 2;
      for (let k = 1; k < 20; k++) {
        const [x, y] = onCurve(curve, k / 20);
        for (const r of others) cost += Math.max(0, overlap(r, { x, y, w: 0, h: 0 }, 0.4)) * 1.5;
      }
      for (const t of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74]) {
        const [x, y] = onCurve(curve, t);
        const name = { x, y, ...size };
        const hit = sum([a, b, ...others].map((r) => { const o = overlap(r, name, 0.3); return o > 0 ? 2 + o * 4 : 0; }));
        const total = cost + hit + Math.abs(t - 0.5) * 2;
        if (!best || total < best.total) best = { total, segments: [curve], tip, dir, name };
      }
    }
    return best;
  }

  const plainWords = (s) => String(s).normalize("NFKC").toLowerCase().replace(/[\s.,;:!?'"“”‘’…。，！？]+/g, " ").trim();

  /**
   * What the map knows about a link they drew. `links`: {from, to, says, here (on the map now)}.
   * joined: these two have a link already. found: the missing one, or `turned` when it goes the other way round, or `other`
   * when they name it in words of their own, which only a person can judge. own: the map says nothing about these two.
   */
  function judge(links, from, to, says) {
    const about = links.filter((l) => (l.from === from && l.to === to) || (l.from === to && l.to === from));
    const missing = about.find((l) => !l.here);
    if (!missing) return about.length ? { is: "joined", link: about[0] } : { is: "own" };
    if (says === undefined) return { is: "found", link: missing };
    if (plainWords(says) !== plainWords(missing.says)) return { is: "other", link: missing };
    return { is: missing.from === from ? "found" : "turned", link: missing };
  }

  /** The way from one idea to another over the links, along the arrows if there is one, then against them, then either way. */
  function way(n, links, a, b) {
    const walk = (from, to, both) => {
      const came = Array(n).fill(null);
      const list = [from];
      came[from] = [-1, -1];
      for (const v of list) {
        if (v === to) break;
        links.forEach(([p, q], e) => {
          for (const [x, y] of both ? [[p, q], [q, p]] : [[p, q]]) if (x === v && came[y] === null) { came[y] = [v, e]; list.push(y); }
        });
      }
      if (came[to] === null) return null;
      const out = { ideas: [to], links: [] };
      for (let v = to; v !== from; v = came[v][0]) { out.links.unshift(came[v][1]); out.ideas.unshift(came[v][0]); }
      return out;
    };
    const back = () => { const w = walk(b, a, false); return w && { ideas: w.ideas.reverse(), links: w.links.reverse() }; };
    return walk(a, b, false) ?? back() ?? walk(a, b, true) ?? { ideas: [a, b], links: [] };
  }

  const pure = { layout, between, judge, way, forwardOrder, overlap, onCurve };

  /* ================================ the map on the screen ================================ */

  // COPY: everything the kit itself says on a map.
  const WORDS = {
    next: "Next idea",
    some: (n, all) => `${n} of ${all} ideas are on the map.`,
    draw: "Draw a link",
    drawIt: "Draw the link",
    cancel: "Cancel",
    again: "Start again",
    close: "Close",
    fill: (n) => (n === 1 ? "One word is missing. Press the yellow place." : `${n} words are missing. Press a yellow place.`),
    read: "Press an idea to read more about it.",
    penFrom: "Press the idea your link starts from.",
    penTo: "Now press the idea it leads to.",
    find: "Two ideas here belong together, and nobody has joined them yet. Which two?",
    whichIdea: "Which idea belongs here?",
    whichWord: "How do these two go together?",
    nameIt: "What does your link say?",
    ownWords: "In your own words",
    join: "Join them",
    turn: "Turn it around",
    nextPlace: "Next place",
    whole: "See the whole map",
    example: "For example",
    joined: "These two are joined already.",
    turned: "You've got the right two, and the right word. Read it aloud, though: it goes the other way round.",
    ownDone: "This one is yours, so it stays yellow. The map doesn't say anything about these two.",
    notYet: (idea) => `The link the map is missing has to do with “${idea}”.`,
    otherWords: (said, map) => `You've found it. You said “${said}”, and the map says “${map}”.`,
    takeOff: "Take it off",
    complete: "Nothing is missing any more.",
    missing: "a word is missing here",
    far: (n, all) => `${n} of ${all} places filled`,
  };

  /** Its own marks. The notes are his, never the student's. */
  const DONE = { id: "done", when: null, note: "Every open place on the map is filled, {right} of {places} by them at the first try. What they picked wrongly: {mistakes}." };
  const LINK = { id: "link", when: null, note: "They drew a link of their own: {link}. Say whether it holds." };

  /** The ways to break the words into lines: how wide an idea and a link's name may get, in their own em. */
  const WIDTHS = [[12.5, 10], [9.2, 7.5], [6.6, 5.6]];
  /** What a box adds round its words. */
  const ROUND = { idea: [1.7, 1.2], name: [0.62, 0.26] };
  /** How far a box stands off the ground (concepts.css): the dark edge under it belongs to it, so a line stops there. */
  const LIFT = 0.17;
  const NAME_SIZE = 0.82;
  const MAX_OWN = 8;
  const SVG = "http://www.w3.org/2000/svg";

  function build(host, spec) {
    const { make, tex } = host;
    const { start, end } = spec.data;
    host.marks([DONE, LINK]);

    const button = (className, words, press) => {
      const b = make("button", className, words);
      b.type = "button";
      if (press) b.addEventListener("click", press);
      return b;
    };
    const words = (text) => {
      const el = make("span", "words");
      tex(el, text);
      return el;
    };
    const plain = (text) => P.splitText(text).map((p) => p.text).join("");
    const svg = (tag, className) => {
      const el = document.createElementNS(SVG, tag);
      el.setAttribute("class", className);
      return el;
    };

    /* ---------- the things on it ---------- */

    /** A place left open: an idea's name, a link's words, or a link they have to find. */
    const place = (kind, not) => ({ kind, not, filled: null, missed: [], tried: false });
    const ideas = spec.data.ideas.map((it, i) => ({ ...it, i, here: i < start, place: it.not.length ? place("idea", it.not) : null, el: button("idea") }));
    const indexOf = new Map(ideas.map((x) => [x.id, x.i]));
    const links = spec.data.links.map((l, e) => ({
      ...l, e, from: indexOf.get(l.from), to: indexOf.get(l.to), found: l.find === null,
      place: l.find !== null ? place("find", l.not) : l.not.length ? place("link", l.not) : null,
      el: button("name"),
    }));
    for (const t of [...ideas, ...links]) if (t.place) t.place.of = t;
    const pairs = links.map((l) => [l.from, l.to]);
    const places = [...ideas, ...links].map((t) => t.place).filter(Boolean);
    let own = [];

    const lines = svg("svg", "lines");
    lines.setAttribute("aria-hidden", "true");
    const lineOf = () => {
      const g = svg("g", "link");
      const parts = { g, edge: svg("path", "edge"), line: svg("path", "line"), tip: svg("path", "tip") };
      for (const p of [parts.edge, parts.line]) p.setAttribute("pathLength", "1");
      g.append(parts.edge, parts.line, parts.tip);
      lines.append(g);
      return parts;
    };
    for (const l of links) l.line = lineOf();
    const penLine = lineOf();
    penLine.g.classList.add("own", "pen", "near");

    const world = make("div", "world", lines, ...links.map((l) => l.el), ...ideas.map((x) => x.el));
    const sizers = make("div", "sizers");
    sizers.setAttribute("aria-hidden", "true");
    const map = make("div", "map still", world, sizers);
    const bars = make("div", "far", ...places.map(() => make("span")));
    bars.setAttribute("role", "img");
    const said = make("p", "hint");
    const also = make("p", "hint");
    const buttons = make("div", "buttons");
    const foot = make("footer", null, make("div", "how", bars, said, also), buttons);
    document.body.append(make("main", "concepts", map, foot));

    /* ---------- how big everything is ---------- */

    // Every text there can be, in every line width, measured once unseen. An open place is as big as the biggest of its
    // choices, so nothing moves when it's filled, and its size gives nothing away.
    const options = (t, right) => [right, ...(t.place ? t.place.not.map((o) => o.text) : [])];
    const sizer = (text, className, most) => {
      const el = words(text);
      const long = Math.max(...plain(text).split(/\s+/).map((w) => (/[\u2E80-\u9FFF\uAC00-\uD7AF]/.test(w) ? 1 : w.length)));
      // A word is never broken, unless it alone is wider than a map can take.
      if (long > 28) el.classList.add("breaks");
      el.style.maxWidth = `${long > 28 ? Math.max(most, 14) : most}em`;
      sizers.append(make("div", className, el));
      return el;
    };
    const sizerSets = WIDTHS.map(([box, name]) => ({
      ideas: ideas.map((x) => options(x, x.name).map((t) => sizer(t, "idea", box))),
      names: links.map((l) => options(l, l.says).map((t) => sizer(t, "name", name))),
    }));
    const SIZER_PX = 20;
    function measured(els, [padW, padH], factor) {
      let w = 0;
      let h = 0;
      for (const el of els) {
        const r = document.createRange();
        r.selectNodeContents(el);
        const rects = [...r.getClientRects()].filter((q) => q.width);
        w = Math.max(w, rects.length ? Math.max(...rects.map((q) => q.right)) - Math.min(...rects.map((q) => q.left)) : 0);
        h = Math.max(h, el.offsetHeight);
      }
      // An open link shows a question mark on a chip of its own size.
      const chip = els.length > 1 && factor < 1 ? 1 : 0;
      return { w: Math.max(w / SIZER_PX + 0.15 + padW * factor, chip * 2.2), h: Math.max(h / SIZER_PX + padH * factor, chip * 1.62) };
    }

    let L = null; // the layout, in em from the middle
    let W = 0;
    let H = 0;
    // The room the map has now. The line below it may take a little of it away: then the view steps back, and nothing on
    // the map moves against the rest.
    const room = () => ({ x: 0, y: 0, w: map.clientWidth, h: map.clientHeight });
    const px = (r) => ({ x: W / 2 + r.x * L.em, y: H / 2 + r.y * L.em, w: r.w * L.em, h: r.h * L.em });
    const dot = ([x, y]) => `${(W / 2 + x * L.em).toFixed(2)} ${(H / 2 + y * L.em).toFixed(2)}`;
    function stroke({ edge, line, tip }, { segments, tip: end, dir }) {
      const d = `M${dot(segments[0][0])}${segments.map((s) => `C${dot(s[1])} ${dot(s[2])} ${dot(s[3])}`).join("")}`;
      edge.setAttribute("d", d);
      line.setAttribute("d", d);
      const [x, y] = end;
      const [a, b] = dir;
      const [l, half] = [HEAD, HEAD * 0.44];
      tip.setAttribute("d", `M${dot([x, y])}L${dot([x - a * l - b * half, y - b * l + a * half])}L${dot([x - a * l + b * half, y - b * l - a * half])}Z`);
    }
    function put(el, r, lift = 0) {
      const b = px(r);
      Object.assign(el.style, { left: `${b.x - b.w / 2}px`, top: `${b.y - b.h / 2}px`, width: `${b.w}px`, height: `${b.h - lift * L.em}px` });
    }

    /** A line for a link of their own, past the ideas and names that are there. */
    function curveOf(o) {
      const others = [...L.ideas.filter((_, i) => i !== o.from && i !== o.to), ...L.links.filter((_, e) => links[e].found).map((l) => l.name), ...own.filter((x) => x !== o && x.curve).map((x) => x.curve.name)];
      return between(L.ideas[o.from], L.ideas[o.to], others, o.size ?? { w: 2, h: 1.2 });
    }
    function lay() {
      W = map.clientWidth;
      H = map.clientHeight;
      if (!W || !H) return;
      const variants = sizerSets.map((s) => ({ ideas: s.ideas.map((els) => measured(els, ROUND.idea, 1)), names: s.names.map((els) => measured(els, ROUND.name, NAME_SIZE)) }));
      L = layout(ideas.length, pairs, variants, { w: W, h: H, most: host.rem() * 1.08 });
      world.style.fontSize = `${L.em}px`;
      for (const x of ideas) {
        put(x.el, L.ideas[x.i], LIFT);
        x.el.style.setProperty("--most", `${L.ideas[x.i].w - ROUND.idea[0]}em`);
        x.el.classList.toggle("hub", L.hub === x.i);
      }
      for (const l of links) {
        put(l.el, L.links[l.e].name);
        l.el.style.setProperty("--most", `${L.links[l.e].name.w / NAME_SIZE - ROUND.name[0]}em`);
        stroke(l.line, L.links[l.e]);
      }
      for (const o of own) drawOwn(o);
      panel?.redraw?.();
      map.classList.remove("hop");
      look(true);
    }

    /* ---------- what is there ---------- */

    const linkHere = (l) => l.found && ideas[l.from].here && ideas[l.to].here;
    const openPlace = (t) => !!t.place && !t.place.filled;
    const isOpen = (p) => !p.filled && (p.kind === "idea" ? p.of.here : p.kind === "link" || p.of.found ? linkHere(p.of) : ideas.every((x) => x.here));
    /** The open places in the order the map is read. A link to find comes last. */
    const waiting = () => {
      const order = L?.order ?? range(ideas.length);
      const when = (p) => (p.kind === "idea" ? order[p.of.i] : p.kind === "link" ? order[p.of.from] + 0.5 : 99);
      return places.filter(isOpen).sort((a, b) => when(a) - when(b));
    };
    const readable = (x) => !!(x.about || x.example);
    const nameOf = (i) => plain(ideas[i].name);

    let fresh = []; // what came last
    let lit = new Set(); // ideas he put the light on
    let litOrder = new Map(); // idea or link → its turn on the way
    let panel = null; // what's open: {thing, kind, el, ...}
    let pen = null; // {from, at} while they draw a link
    let claim = null; // the last link of their own that he hasn't judged
    let finished = false;
    let lastLink = "none";

    const atOnce = (p) => p.filled === "them" && !p.tried;
    const canDraw = () => ideas.every((x) => x.here) && own.filter((o) => !o.gone).length < MAX_OWN;
    const isDone = () => places.length > 0 && places.every((p) => p.filled) && ideas.every((x) => x.here);
    function tell() {
      const mistakes = places.flatMap((p) => p.missed).join("; ");
      const values = {
        shown: ideas.filter((x) => x.here).length, ideas: ideas.length, places: places.length,
        filled: places.filter((p) => p.filled).length, right: places.filter(atOnce).length,
        mistakes: mistakes || "nothing", looking: panel?.says ?? "nothing", link: lastLink, done: isDone(),
      };
      for (const x of ideas) if (lit.has(x.i) || x.id in host.values()) values[x.id] = lit.has(x.i);
      host.state(values);
    }

    /** What a thing shows now: its words, or a question mark while it's open. */
    function face(t, right) {
      const open = openPlace(t);
      if (t.shows === open) return;
      t.shows = open;
      t.el.replaceChildren(open ? make("span", "words ask", "?") : words(right));
    }

    function sync() {
      const steps = lit.size > 1;
      map.classList.toggle("dim", steps || !!panel?.around);
      map.classList.toggle("drawing", !!pen);
      map.classList.toggle("asks", !pen && !panel && waiting()[0]?.kind === "find" && !waiting()[0].of.found);
      const near = (t) => panel?.around?.has(t) || litOrder.has(t);
      for (const x of ideas) {
        face(x, x.name);
        const c = x.el.classList;
        const open = openPlace(x);
        c.toggle("here", x.here);
        c.toggle("open", open);
        c.toggle("filled", x.place?.filled === "them");
        c.toggle("his", x.place?.filled === "him");
        c.toggle("flat", !open && !readable(x));
        c.toggle("fresh", fresh.includes(x));
        c.toggle("lit", lit.has(x.i) || litOrder.has(x));
        c.toggle("near", near(x));
        c.toggle("on", panel?.thing === x || (!!pen && (pen.from === x.i || pen.to === x.i)));
        x.el.style.setProperty("--turn", litOrder.get(x) ?? 0);
        x.el.tabIndex = x.here && (open || readable(x) || pen) ? 0 : -1;
        x.el.setAttribute("aria-label", open ? WORDS.missing : plain(x.name));
      }
      for (const l of links) {
        face(l, l.says);
        const here = linkHere(l);
        const open = openPlace(l);
        for (const c of [l.el.classList, l.line.g.classList]) {
          c.toggle("here", here);
          c.toggle("open", open);
          c.toggle("filled", l.place?.filled === "them");
          c.toggle("his", l.place?.filled === "him");
          c.toggle("flat", !open && !l.why);
          c.toggle("fresh", fresh.includes(l));
          c.toggle("lit", litOrder.has(l));
          c.toggle("near", near(l));
          c.toggle("on", panel?.thing === l);
        }
        for (const el of [l.el, l.line.g]) el.style.setProperty("--turn", litOrder.get(l) ?? 0);
        l.el.tabIndex = here && !pen && (open || l.why) ? 0 : -1;
        const [a, b] = [ideas[l.from], ideas[l.to]].map((x) => (openPlace(x) ? "…" : plain(x.name)));
        l.el.setAttribute("aria-label", `${a} ${open ? `… (${WORDS.missing})` : plain(l.says)} ${b}`);
      }
      for (const o of own) for (const c of [o.el.classList, o.line.g.classList]) {
        c.toggle("near", near(o));
        c.toggle("on", panel?.thing === o);
        c.toggle("held", o.held === true);
      }
      places.forEach((p, i) => {
        const c = bars.children[i].classList;
        c.toggle("done", atOnce(p));
        c.toggle("missed", p.filled === "them" && p.tried);
        c.toggle("his", p.filled === "him");
        c.toggle("now", !p.filled && panel?.thing === p.of);
      });
      bars.hidden = !places.length || !!pen;
      foot.classList.toggle("busy", !!panel);
      bars.setAttribute("aria-label", WORDS.far(places.filter((p) => p.filled).length, places.length));
      footer();
      if (L) look();
      tell();
    }

    let shownFoot = null;
    function footer() {
      const more = ideas.some((x) => !x.here);
      const list = waiting();
      const find = list.find((p) => p.kind === "find" && !p.of.found);
      const holes = list.filter((p) => p !== find && p.kind !== "find" || p.of.found).length;
      let text = "";
      let kind = "hint";
      let under = "";
      const set = [];
      if (pen) {
        text = pen.from === null ? WORDS.penFrom : WORDS.penTo;
        if (find) [text, under, kind] = [find.of.find || WORDS.find, text, "hint question"];
        set.push(["quiet", WORDS.cancel, () => stopPen()]);
      } else if (more) {
        text = holes ? WORDS.fill(holes) : WORDS.some(ideas.filter((x) => x.here).length, ideas.length);
        set.push(["", WORDS.next, () => next()]);
      } else if (holes) {
        text = WORDS.fill(holes);
        if (canDraw()) set.push(["quiet", WORDS.draw, () => startPen()]);
      } else if (find) {
        text = find.of.find || WORDS.find;
        kind = "hint question";
        set.push(["", WORDS.drawIt, () => startPen()]);
      } else {
        if (isDone()) {
          text = end ?? WORDS.complete;
          kind = "said";
          set.push(["quiet", WORDS.again, () => restart()]);
        } else if (end) { text = end; kind = "said"; } else if (ideas.some(readable)) text = WORDS.read;
        if (canDraw()) set.push(["quiet", WORDS.draw, () => startPen()]);
      }
      const key = JSON.stringify([text, under, kind, set.map((s) => s.slice(0, 2))]);
      if (key === shownFoot) return;
      shownFoot = key;
      const hadFocus = buttons.contains(document.activeElement);
      said.className = kind;
      tex(said, text);
      said.hidden = !text;
      also.textContent = under;
      also.hidden = !under;
      foot.classList.toggle("ended", kind === "said");
      buttons.replaceChildren(...set.map(([c, w, press]) => button(`btn ${c}`, w, press)));
      if (hadFocus) buttons.firstElementChild?.focus({ preventScroll: true });
    }

    /* ---------- where they look from ---------- */

    let cam = { z: 1, x: 0, y: 0 };
    const seen = (r) => { const b = px(r); return { x: b.x * cam.z + cam.x, y: b.y * cam.z + cam.y, w: b.w * cam.z, h: b.h * cam.z }; };
    /** The view that fits these places into `free` (px of the map), no closer than type a little bigger than the text. */
    function viewOf(rects, free, closest = 1.2) {
      const all = rects.map(px);
      const x0 = Math.min(...all.map((r) => r.x - r.w / 2));
      const x1 = Math.max(...all.map((r) => r.x + r.w / 2));
      const y0 = Math.min(...all.map((r) => r.y - r.h / 2));
      const y1 = Math.max(...all.map((r) => r.y + r.h / 2));
      const pad = L.em * PAD * 2;
      const z = Math.min(free.w / (x1 - x0 + pad), free.h / (y1 - y0 + pad), Math.max(1, (closest * host.rem()) / L.em));
      return { z, x: free.x + free.w / 2 - ((x0 + x1) / 2) * z, y: free.y + free.h / 2 - ((y0 + y1) / 2) * z };
    }
    const rectOf = (t) => (t.curve ? t.curve.name : t.el.classList.contains("name") ? L.links[t.e].name : L.ideas[t.i]);
    const whole = () => {
      const rects = [...ideas.filter((x) => x.here).map(rectOf), ...links.filter(linkHere).map(rectOf), ...own.filter((o) => o.curve && !o.gone).map(rectOf)];
      // The first few ideas may stand larger than they will in the whole map.
      return viewOf(rects.length ? rects : L.ideas, room(), ideas.every((x) => x.here) ? 1.2 : 1.5);
    };
    /** Points the view at what matters now, and puts the open panel beside it. */
    function look(still = false) {
      if (!L) return;
      if (still) map.classList.add("still");
      cam = whole();
      if (panel) placePanel();
      world.style.transform = `translate(${cam.x.toFixed(2)}px, ${cam.y.toFixed(2)}px) scale(${cam.z.toFixed(4)})`;
      if (still) {
        void map.offsetWidth;
        map.classList.remove("still");
      }
      parts();
    }
    function parts() {
      const out = {};
      const add = (name, r) => { out[name] = { x: r.x - r.w / 2, y: r.y - r.h / 2, w: r.w, h: r.h }; };
      for (const x of ideas) if (x.here) add(x.id, seen(L.ideas[x.i]));
      for (const l of links) if (linkHere(l)) add(`${ideas[l.from].id}-${ideas[l.to].id}`, seen(L.links[l.e].name));
      host.parts(out);
    }

    /* ---------- the panel beside the thing it's about ---------- */

    const GAP = 10;
    /**
     * Beside the thing, where it hides none of the ideas it speaks of and as few others as can be. Where there is no such
     * spot, or the map is too small to read, the panel takes one side and the view goes to those ideas on the other.
     */
    function placePanel() {
      const { el, about } = panel;
      const { w: W, h: H } = room();
      el.style.maxHeight = `${H - GAP}px`;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const rects = about.map(rectOf);
      const main = seen(rects[0]);
      // The ideas it's joined to stay in sight as well, unless they're too many for that.
      const near = [...panel.around].filter((t) => !about.includes(t));
      const nearby = near.length && near.length <= 9 ? near.map(rectOf) : [];
      const keep = rects.map(seen);
      const rest = [...ideas.filter((x) => x.here && !about.includes(x)), ...links.filter((l) => linkHere(l) && !about.includes(l))].map((t) => seen(rectOf(t)));
      const hit = (r, x, y, room) => Math.max(0, Math.min(r.x + r.w / 2 + room, x + w) - Math.max(r.x - r.w / 2 - room, x)) * Math.max(0, Math.min(r.y + r.h / 2 + room, y + h) - Math.max(r.y - r.h / 2 - room, y));
      const spots = [];
      const box = { l: Math.min(...keep.map((r) => r.x - r.w / 2)), r: Math.max(...keep.map((r) => r.x + r.w / 2)), t: Math.min(...keep.map((r) => r.y - r.h / 2)), b: Math.max(...keep.map((r) => r.y + r.h / 2)) };
      const along = (m, size, all) => P.clamp(m - size / 2, GAP / 2, all - size - GAP / 2);
      for (const x of [main.x + main.w / 2 + GAP, main.x - main.w / 2 - GAP - w, box.r + GAP, box.l - GAP - w]) for (const y of [main.y, box.t + h / 2, box.b - h / 2]) spots.push([x, along(y, h, H)]);
      for (const y of [main.y + main.h / 2 + GAP, main.y - main.h / 2 - GAP - h, box.b + GAP, box.t - GAP - h]) for (const x of [main.x, box.l + w / 2, box.r - w / 2]) spots.push([along(x, w, W), y]);
      // So does the line they are naming, as much of it as possible.
      const line = (panel.line?.()?.segments ?? []).flatMap((s) => range(9).map((k) => { const [x, y] = onCurve(s, k / 8); return seen({ x, y, w: 0, h: 0 }); }));
      const covered = (x, y) => line.filter((p) => p.x > x && p.x < x + w && p.y > y && p.y < y + h).length / (line.length || 1);
      let best = null;
      const hides = nearby.map(seen);
      for (const [x, y] of spots) {
        if (hides.some((r) => hit(r, x, y, 0) > 0)) continue;
        if (x < GAP / 2 - 1 || y < GAP / 2 - 1 || x + w > W - GAP / 2 + 1 || y + h > H - GAP / 2 + 1 || keep.some((r) => hit(r, x, y, 3) > 0)) continue;
        const far = Math.hypot(x + w / 2 - main.x, y + h / 2 - main.y);
        const cost = rest.reduce((a, r) => a + hit(r, x, y, 0) / (r.w * r.h), 0) * 60 + covered(x, y) * 1500 + far * 0.6 + (panel.at ? Math.hypot(x - panel.at[0], y - panel.at[1]) * 0.5 : 0);
        if (!best || cost < best.cost) best = { cost, x, y };
      }
      if (!best || L.em * cam.z < host.rem() * 0.72) {
        const right = { x: 0, y: 0, w: W - w - GAP, h: H };
        const above = { x: 0, y: 0, w: W, h: H - h - GAP };
        const [a, b] = [right, above].map((free) => (free.w > 60 && free.h > 44 ? viewOf([...rects, ...nearby], free, 1) : null));
        const side = a && (!b || a.z >= b.z);
        if (a || b) cam = side ? a : b;
        best = side ? { x: W - w - GAP / 2, y: (H - h) / 2 } : { x: (W - w) / 2, y: H - h - GAP / 2 };
      }
      panel.at = [best.x, best.y];
      Object.assign(el.style, { left: `${best.x}px`, top: `${Math.max(GAP / 2, best.y)}px` });
    }

    /** Opens a panel. `about`: the thing first, then what must stay in sight with it. */
    function open(thing, says, about, content, { around = null, focus = true } = {}) {
      closePanel(false);
      stopPen(false);
      putOut();
      fresh = [];
      const x = button("shut", null, () => closePanel());
      x.setAttribute("aria-label", WORDS.close);
      const el = make("div", "panel come", x, ...content);
      el.setAttribute("role", "group");
      el.setAttribute("aria-label", says);
      map.append(el);
      panel = { thing, says, about, around: new Set(around ?? about), el };
      sync();
      if (focus) (el.querySelector(".choice, input") ?? el.querySelector(".btn") ?? x).focus({ preventScroll: true });
    }
    function closePanel(redraw = true) {
      if (!panel) return;
      const { el, thing, then } = panel;
      const back = el.contains(document.activeElement);
      el.remove();
      panel = null;
      if (redraw) {
        sync();
        if (back && thing.el?.isConnected) thing.el.focus({ preventScroll: true });
      }
      then?.();
    }
    const blank = (text, state = "") => { const b = make("span", `blank ${state}`); if (text) tex(b, text); return b; };
    const bold = (i) => { if (openPlace(ideas[i])) return blank(); const b = make("b"); tex(b, ideas[i].name); return b; };
    /** Two ideas and what's between them, as the sentence they make. */
    const sentence = (from, middle, to) => make("p", "sentence", from, " ", middle, " ", to);
    const reason = (text, how = "") => { const p = make("p", `said ${how} come`); tex(p, text); return p; };
    const around = (x) => [x, ...links.filter((l) => linkHere(l) && (l.from === x.i || l.to === x.i)).flatMap((l) => [l, ideas[l.from], ideas[l.to]])];

    function openIdea(x, o) {
      if (openPlace(x)) return choose(x.place, o);
      if (!readable(x)) return;
      const head = make("h2");
      tex(head, x.name);
      const about = x.about && make("p", "about");
      if (x.about) tex(about, x.about);
      const example = x.example && make("div", "example", make("span", "label", WORDS.example), make("p"));
      if (x.example) tex(example.lastChild, x.example);
      open(x, plain(x.name), [x], [head, about, example], { ...o, around: around(x) });
    }
    function openLink(l, o) {
      if (openPlace(l)) return choose(l.place, o);
      if (!l.why && !o?.joined) return;
      const middle = make("span", "says");
      tex(middle, l.says);
      const text = l.why ? make("p", "about") : null;
      if (l.why) tex(text, l.why);
      open(l, `${nameOf(l.from)} – ${nameOf(l.to)}`, [l, ideas[l.from], ideas[l.to]], [o?.joined ? make("p", "lead", WORDS.joined) : null, sentence(bold(l.from), middle, bold(l.to)), text], o);
    }

    /** An open place: the sentence with a gap in it, and the words that could go there. */
    function choose(p, o) {
      const t = p.of;
      const isIdea = p.kind === "idea";
      const right = isIdea ? t.name : t.says;
      const gaps = [];
      const gap = () => { const b = blank(); gaps.push(b); return b; };
      const told = (l) => { const m = make("span", "says"); tex(m, l.says); return openPlace(l) ? blank() : m; };
      const sentences = isIdea
        ? links.filter((l) => linkHere(l) && (l.from === t.i || l.to === t.i)).slice(0, 2).map((l) => (l.from === t.i ? sentence(gap(), told(l), bold(l.to)) : sentence(bold(l.from), told(l), gap())))
        : [sentence(bold(t.from), gap(), bold(t.to))];
      const list = make("div", "choices");
      const all = P.shuffled([{ text: right, right: true, why: isIdea ? t.about : t.why }, ...p.not], (c) => c.text);
      const fillGaps = (text, state) => gaps.forEach((g) => { g.className = `blank ${state}`; tex(g, text); });
      for (const c of all) {
        const b = button("choice", words(c.text), (e) => {
          // The second half of a double press on the place itself, which the panel has just come under.
          if (e.detail > 1 || p.filled || b.getAttribute("aria-disabled") === "true") return;
          fillGaps(c.text, c.right ? "good" : "miss");
          if (c.right) return got(c);
          b.classList.add("missed");
          b.setAttribute("aria-disabled", "true");
          b.after(reason(c.why, "miss"));
          p.tried = true;
          p.missed.push(isIdea ? `“${plain(c.text)}” for “${plain(right)}”` : `${nameOf(t.from)} “${plain(c.text)}” ${nameOf(t.to)}`);
          b.parentElement.querySelector('.choice:not([aria-disabled="true"])')?.focus({ preventScroll: true });
          sync();
        });
        list.append(b);
      }
      const got = (c) => {
        // The sentence is whole now and says it all, so the choices make room for the reason.
        const why = make("div", "content", c.why ? reason(c.why, "good") : null);
        list.replaceWith(why);
        fill(p, "them");
        goOn(why);
      };
      const about = isIdea ? [t] : [t, ideas[t.from], ideas[t.to]];
      open(t, isIdea ? `the open idea “${plain(t.name)}”` : `the open link ${nameOf(t.from)} – ${nameOf(t.to)}`, about,
        [make("p", "lead", isIdea ? WORDS.whichIdea : WORDS.whichWord), ...sentences, list], { ...o, around: isIdea ? around(t) : null });
    }
    /** The way on from a place that's filled: the next one, or the whole map. */
    function goOn(under) {
      const following = waiting()[0];
      const b = button("btn", !following ? WORDS.whole : following.kind === "find" && !following.of.found ? WORDS.drawIt : WORDS.nextPlace, () => (following ? goTo(following) : closePanel()));
      under.after(b);
      b.focus({ preventScroll: true });
      look();
    }
    function goTo(p, o) {
      if (p.kind === "find" && !p.of.found) { closePanel(false); return startPen(); }
      choose(p, o);
    }
    function fill(p, by) {
      p.filled = by;
      if (p.kind === "find") p.of.found = true;
      p.of.shows = undefined;
      sync();
      if (!isDone() || finished) return;
      finished = true;
      tell();
      host.mark("done");
      // The whole map answers once the panel is out of the way.
      if (panel) panel.then = hop;
      else hop();
    }
    /** Everything lifts once, in the order the map is read. */
    function hop() {
      if (!L) return;
      map.classList.remove("hop");
      void map.offsetWidth;
      for (const x of ideas) x.el.style.setProperty("--order", L.order[x.i]);
      map.classList.add("hop");
    }

    /* ---------- a link of their own ---------- */

    function startPen(from = null) {
      closePanel(false);
      putOut();
      fresh = [];
      pen = { from, to: null };
      sync();
    }
    function stopPen(redraw = true) {
      if (!pen) return;
      pen = null;
      penLine.g.classList.remove("here");
      if (redraw) sync();
    }
    function pick(i) {
      if (openPlace(ideas[i])) return;
      if (pen.from === null || pen.from === i) {
        pen.from = pen.from === i ? null : i;
        return sync();
      }
      joinUp(pen.from, i);
    }
    /** Both ends are chosen: what the map knows about these two decides what comes next. */
    function joinUp(from, to) {
      const known = judge(links.map((l) => ({ ...l, here: l.found })), from, to);
      const before = own.find((o) => !o.gone && ((o.from === from && o.to === to) || (o.from === to && o.to === from)));
      stopPen(false);
      if (before) return openOwn(before);
      if (known.is === "joined") return openLink(links[known.link.e], { joined: true });
      if (known.is === "found" && known.link.not.length) {
        const l = links[known.link.e];
        l.found = true;
        return choose(l.place);
      }
      nameLink(from, to);
    }
    function nameLink(from, to) {
      const probe = { from, to, el: null };
      probe.curve = curveOf(probe);
      const line = () => { probe.curve = curveOf(probe); stroke(penLine, probe.curve); penLine.g.classList.add("here"); };
      // The words the map already uses, the missing one among them, and room for their own.
      const vocabulary = P.shuffled([...new Set([...links.filter((l) => !l.found), ...links.filter((l) => linkHere(l) && !openPlace(l))].map((l) => l.says))].slice(0, 6), (t) => t);
      const gap = blank();
      const head = make("div", "turnable");
      const input = make("input");
      Object.assign(input, { type: "text", maxLength: 40, placeholder: WORDS.ownWords, autocomplete: "off", spellcheck: false });
      input.setAttribute("aria-label", WORDS.ownWords);
      const go = button("btn", WORDS.join, () => submit());
      const chips = vocabulary.map((t) => button("chip", words(t), () => { input.value = plain(t); chosen = t; changed(); go.focus({ preventScroll: true }); }));
      let chosen = null;
      const said = make("div", "answer");
      const tools = make("div", "content", chips.length ? make("div", "chips", ...chips) : null, make("div", "write", input, go));
      const turn = () => { [probe.from, probe.to] = [probe.to, probe.from]; said.replaceChildren(); heading(); changed(); line(); look(); };
      const turnIt = button("turn", null, turn);
      turnIt.title = WORDS.turn;
      turnIt.setAttribute("aria-label", WORDS.turn);
      const heading = () => { const s = sentence(bold(probe.from), gap, bold(probe.to)); s.setAttribute("aria-live", "polite"); head.replaceChildren(s, turnIt); };
      function changed() {
        const text = input.value.trim();
        gap.className = `blank ${text ? "yours" : ""}`;
        tex(gap, chosen && plain(chosen) === text ? chosen : text);
        chips.forEach((c, i) => c.classList.toggle("on", vocabulary[i] === chosen && plain(chosen) === text));
        go.setAttribute("aria-disabled", String(!text));
      }
      input.addEventListener("input", changed);
      input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) submit(); });
      function submit() {
        const text = (chosen && plain(chosen) === input.value.trim() ? chosen : input.value).trim();
        if (!text) return input.focus({ preventScroll: true });
        const { from: a, to: b } = probe;
        const known = judge(links.map((l) => ({ ...l, here: l.found })), a, b, text);
        const spoken = `${nameOf(a)} “${plain(text)}” ${nameOf(b)}`;
        const l = known.link && links[known.link.e];
        if (known.is === "turned") {
          l.place.tried = true;
          l.place.missed.push(spoken);
          // Only the direction is left to put right, so that is all the panel asks for now.
          const now = button("btn", WORDS.turn, () => { turn(); submit(); });
          said.replaceChildren(reason(WORDS.turned, "miss"), now);
          for (const el of [turnIt, tools]) el.hidden = true;
          gap.className = "blank miss";
          now.focus({ preventScroll: true });
          sync();
          return;
        }
        if (known.is === "own") return keepOwn(a, b, text, spoken);
        // Found. In words of their own only he can say how good they are, so he hears of it.
        const middle = make("span", "says");
        tex(middle, l.says);
        const other = known.is === "other";
        fillFound(l, [sentence(bold(l.from), middle, bold(l.to)), other ? reason(WORDS.otherWords(plain(text), plain(l.says)), "good") : null, l.why ? reason(l.why, other ? "" : "good") : null]);
        if (other) {
          lastLink = `${spoken} (the map says “${plain(l.says)}”)`;
          tell();
          host.mark("link");
        }
      }
      open(probe, `a new link ${nameOf(from)} – ${nameOf(to)}`, [probe, ideas[from], ideas[to]], [make("p", "lead", WORDS.nameIt), head, tools, said]);
      Object.assign(panel, { redraw: line, line: () => probe.curve, then: () => penLine.g.classList.remove("here") });
      heading();
      changed();
      line();
      look();
    }
    function fillFound(l, content) {
      const holder = make("div", "content", ...content);
      l.found = true;
      open(l, `the link ${nameOf(l.from)} – ${nameOf(l.to)}`, [l, ideas[l.from], ideas[l.to]], [holder]);
      fill(l.place, "them");
      goOn(holder);
    }
    function drawOwn(o) {
      const [w, h] = ROUND.name;
      const text = o.el.firstElementChild;
      o.size = { w: text.offsetWidth / L.em, h: text.offsetHeight / L.em };
      if (!o.size.w) o.size = { w: w + 4, h: h + 1.2 };
      o.curve = curveOf(o);
      put(o.el, o.curve.name);
      stroke(o.line, o.curve);
    }
    function keepOwn(from, to, text, spoken) {
      const find = places.find((p) => p.kind === "find" && !p.of.found && isOpen(p));
      const o = { from, to, says: text, line: lineOf(), el: button("name own", words(text)), held: null, gone: false };
      o.line.g.classList.add("own");
      o.el.style.setProperty("--most", "9em");
      world.insertBefore(o.el, ideas[0].el);
      o.el.addEventListener("click", () => openOwn(o));
      own.push(o);
      drawOwn(o);
      void o.el.offsetWidth;
      for (const c of [o.el.classList, o.line.g.classList]) c.add("here");
      if (find) find.tried = true;
      claim = o;
      lastLink = spoken;
      openOwn(o, find ? WORDS.notYet(nameOf(from === find.of.from || to === find.of.from ? find.of.to : find.of.from)) : null);
      host.mark("link");
    }
    function openOwn(o, more = null) {
      const middle = make("span", "says yours");
      tex(middle, o.says);
      open(o, `their own link ${nameOf(o.from)} – ${nameOf(o.to)}`, [o, ideas[o.from], ideas[o.to]], [
        sentence(bold(o.from), middle, bold(o.to)),
        o.held ? null : make("p", "about", WORDS.ownDone),
        more ? reason(more, "") : null,
        make("div", "pair", button("btn quiet", WORDS.takeOff, () => takeOff(o)), more ? button("btn", WORDS.drawIt, () => startPen()) : null),
      ]);
    }
    function takeOff(o, slowly = false) {
      if (o.gone) return;
      if (panel?.thing === o) closePanel(false);
      if (claim === o) claim = null;
      o.gone = true;
      const away = () => { o.el.remove(); o.line.g.remove(); own = own.filter((x) => x !== o); sync(); };
      if (!slowly) return away();
      // It turns coral first and then goes back the way it came, so they see which one he means.
      for (const c of [o.el.classList, o.line.g.classList]) c.add("wrong");
      o.el.addEventListener("animationend", away, { once: true });
      sync();
    }

    /* ---------- bringing ideas, and light ---------- */

    function bring(list) {
      const coming = list.filter((x) => !x.here);
      if (!coming.length) return false;
      for (const x of coming) {
        // Its links grow towards it from the ideas that are there already.
        for (const l of links) if (l.from === x.i || l.to === x.i) l.line.g.classList.toggle("back", l.from === x.i && ideas[l.to].here);
        x.here = true;
      }
      fresh = [...coming, ...links.filter((l) => linkHere(l) && coming.some((x) => l.from === x.i || l.to === x.i))];
      return true;
    }
    function next() {
      const x = ideas.find((q) => !q.here);
      closePanel(false);
      stopPen(false);
      putOut();
      if (x) bring([x]);
      sync();
    }
    function putOut() {
      lit = new Set();
      litOrder = new Map();
    }
    /** Light on some ideas; with two or more, on the way from one to the next as well, one step after the other. */
    function light() {
      litOrder = new Map();
      const list = [...lit];
      if (list.length < 2) return;
      const there = links.filter(linkHere);
      let turn = 0;
      for (let k = 1; k < list.length; k++) {
        const w = way(ideas.length, there.map((l) => [l.from, l.to]), list[k - 1], list[k]);
        w.ideas.forEach((i, s) => {
          if (s && w.links.length) litOrder.set(there[w.links[s - 1]], turn++);
          if (!litOrder.has(ideas[i])) litOrder.set(ideas[i], turn);
        });
      }
    }

    function restart() {
      closePanel(false);
      stopPen(false);
      putOut();
      for (const o of own) { o.el.remove(); o.line.g.remove(); }
      own = [];
      claim = null;
      lastLink = "none";
      finished = false;
      fresh = [];
      map.classList.remove("hop");
      for (const p of places) { Object.assign(p, { filled: null, missed: [], tried: false }); }
      for (const l of links) l.found = l.find === null;
      for (const x of ideas) x.here = x.i < start;
      sync();
    }

    /* ---------- hands on it ---------- */

    for (const x of ideas) {
      let hold = null;
      let dragged = false;
      x.el.addEventListener("pointerdown", (e) => {
        dragged = false;
        if (e.isPrimary && e.button === 0 && x.here && !openPlace(x) && canDraw()) hold = { id: e.pointerId, x: e.clientX, y: e.clientY };
      });
      x.el.addEventListener("pointermove", (e) => {
        if (!hold || e.pointerId !== hold.id) return;
        if (!dragged && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) < 8) return;
        if (!dragged) {
          dragged = true;
          startPen(x.i);
          x.el.setPointerCapture(e.pointerId);
        }
        const b = map.getBoundingClientRect();
        const spot = { x: e.clientX - b.left, y: e.clientY - b.top };
        const over = ideas.find((q) => q !== x && !openPlace(q) && overlap(seen(L.ideas[q.i]), { ...spot, w: 0, h: 0 }, 6) > 0);
        const to = over ? over.i : null;
        const at = { x: ((spot.x - cam.x) / cam.z - W / 2) / L.em, y: ((spot.y - cam.y) / cam.z - H / 2) / L.em, w: 0, h: 0 };
        if (overlap(L.ideas[x.i], at, 0.2) > 0) penLine.g.classList.remove("here");
        else {
          stroke(penLine, over ? between(L.ideas[x.i], L.ideas[to], [], { w: 0, h: 0 }) : between(L.ideas[x.i], { ...at, w: 0.1, h: 0.1 }, [], { w: 0, h: 0 }));
          penLine.g.classList.add("here");
        }
        if (pen.to !== to) { pen.to = to; sync(); }
      });
      const drop = (e, cancelled) => {
        if (!hold || e.pointerId !== hold.id) return;
        hold = null;
        if (!dragged || !pen) return;
        const { to } = pen;
        if (to === null || cancelled) stopPen();
        else joinUp(x.i, to);
      };
      x.el.addEventListener("pointerup", (e) => drop(e, false));
      x.el.addEventListener("pointercancel", (e) => drop(e, true));
      x.el.addEventListener("click", () => {
        if (dragged) { dragged = false; return; }
        if (pen) pick(x.i);
        else if (panel?.thing === x) closePanel();
        else openIdea(x);
      });
    }
    for (const l of links) l.el.addEventListener("click", () => (pen ? null : panel?.thing === l ? closePanel() : openLink(l)));
    map.addEventListener("click", (e) => { if (e.target === map || e.target === world || lines.contains(e.target)) { if (panel) closePanel(); else stopPen(); } });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && (panel || pen)) {
        e.preventDefault();
        if (panel) closePanel();
        else stopPen();
        return;
      }
      // The arrow keys go from idea to idea, the way they lie.
      const x = ideas.find((q) => q.el === document.activeElement);
      const go = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
      if (!x || !go) return;
      e.preventDefault();
      const a = L.ideas[x.i];
      const reachable = ideas.filter((q) => q !== x && q.el.tabIndex === 0).map((q) => {
        const [dx, dy] = [L.ideas[q.i].x - a.x, L.ideas[q.i].y - a.y];
        return { q, ahead: dx * go[0] + dy * go[1], aside: Math.abs(dx * go[1]) + Math.abs(dy * go[0]) };
      }).filter((c) => c.ahead > 0.5);
      reachable.sort((p, q) => p.ahead + p.aside * 2 - (q.ahead + q.aside * 2))[0]?.q.el.focus({ preventScroll: true });
    });

    /* ---------- his hands on it ---------- */

    const quietly = { focus: false };
    host.action("next", next);
    host.action("ask", () => { const p = waiting()[0]; if (p) goTo(p, quietly); });
    host.action("fill", () => {
      const p = waiting()[0];
      if (!p) return;
      closePanel(false);
      stopPen(false);
      putOut();
      fresh = [];
      fill(p, "him");
    });
    host.action("clear", () => { closePanel(false); stopPen(false); putOut(); fresh = []; sync(); });
    for (const x of ideas) {
      if (readable(x) || x.place) host.action(`open_${x.id}`, () => { bring([x]); openIdea(x, quietly); });
    }
    host.onSet((values) => {
      closePanel(false);
      stopPen(false);
      fresh = [];
      const wanted = ideas.filter((x) => typeof values[x.id] === "boolean");
      if (values.all === true) bring(ideas);
      bring(wanted.filter((x) => values[x.id]));
      if (wanted.some((x) => values[x.id])) fresh = [];
      for (const x of wanted) { lit.delete(x.i); if (values[x.id]) lit.add(x.i); }
      light();
      if (typeof values.link_holds === "boolean" && claim) {
        const o = claim;
        claim = null;
        if (values.link_holds) o.held = true;
        else takeOff(o, true);
      }
      sync();
    });

    host.onSize(lay);
    if ("ResizeObserver" in window) new ResizeObserver(() => { if (L) look(); else lay(); }).observe(map);
    host.fit(foot);
    if (!L) lay();
    sync();
    host.ready();
  }

  build.pure = pure;
  (window.widgetKinds ??= {}).concepts = build;
})();
