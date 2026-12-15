// Places the boxes of a flow drawing and routes its arrows. The model only says which boxes there are and what leads to
// what: it can't see how wide a word is, so every position is worked out here, from sizes the browser measured.
// Pure geometry, no DOM: runtime.js measures and draws, and tests/frame/flow.test.ts runs this on random drawings.
//
// Boxes stand in ranks, and an arrow leads from one rank to a later one. What keeps things apart is where each may be:
//   - boxes only in ranks, arrows between ranks only in the gaps, or in a lane of their own through a rank
//   - every gap is [labels of the boxes before | turns | labels of the boxes after], and as wide as its widest label
//   - arrows that lead back run outside everything, each in its own lane
// Inside, m runs along the arrows and c across them, so one piece of code draws both directions.
(() => {
  "use strict";

  const NEAR = 7; // from a line to its label
  const sum = (list) => list.reduce((s, x) => s + x, 0);
  const mean = (list) => sum(list) / list.length;
  const permutations = (list) => (list.length < 2 ? [list] : list.flatMap((x, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((p) => [x, ...p])));

  /** The centres closest to the wished ones that keep their order and distances (isotonic regression). */
  function settle(items, gapOf) {
    let reach = 0;
    const blocks = [];
    items.forEach((it, i) => {
      if (i) reach += items[i - 1].after + it.before + gapOf(items[i - 1], it);
      it.reach = reach;
      blocks.push({ sum: (it.wish - reach) * it.weight, weight: it.weight, items: [it] });
      while (blocks.length > 1 && blocks.at(-2).sum / blocks.at(-2).weight > blocks.at(-1).sum / blocks.at(-1).weight) {
        const last = blocks.pop(), to = blocks.at(-1);
        to.sum += last.sum;
        to.weight += last.weight;
        to.items.push(...last.items);
      }
    });
    for (const b of blocks) for (const it of b.items) it.c = b.sum / b.weight + it.reach;
  }

  /** Ranks: every arrow leads to a later one. Arrows that close a circle are marked as `back` instead. */
  function rank(cells, edges) {
    const out = cells.map(() => []);
    edges.forEach((e) => out[e.a].push(e));
    const entered = new Set(edges.map((e) => e.b));
    const state = cells.map(() => 0);
    const order = [];
    const visit = (i) => {
      state[i] = 1;
      order.push(i);
      for (const e of out[i]) {
        if (state[e.b] === 1) e.back = true;
        else if (!state[e.b]) visit(e.b);
      }
      state[i] = 2;
    };
    const starts = cells.map((_, i) => i);
    for (const i of [...starts.filter((s) => !entered.has(s)), ...starts]) if (!state[i]) visit(i);
    const ahead = edges.filter((e) => !e.back);
    const ranks = cells.map(() => 0);
    for (let turn = 0; turn < cells.length; turn++) for (const e of ahead) ranks[e.b] = Math.max(ranks[e.b], ranks[e.a] + 1);
    // A box that nothing leads to stands right before the one it leads to, not at the very beginning.
    for (const i of starts) if (out[i].some((e) => !e.back) && !ahead.some((e) => e.b === i)) ranks[i] = Math.min(...out[i].filter((e) => !e.back).map((e) => ranks[e.b])) - 1;
    const used = [...new Set(ranks)].sort((a, b) => a - b);
    return { ranks: ranks.map((r) => used.indexOf(r)), order };
  }

  /**
   * Two boxes that lead to each other: one arrow with two heads, or two side by side when they say different things. The one
   * that leads to the earlier box is turned round for the layout, so that both run in the same gap.
   */
  function pairUp(links) {
    const out = links.map((l) => ({ ...l, flip: false, both: false, gone: false, paired: false }));
    out.forEach((e, i) => {
      const twin = out.find((f, j) => j < i && !f.paired && f.a === e.b && f.b === e.a);
      if (!twin) return;
      twin.paired = e.paired = true;
      if (!twin.label && !e.label) {
        twin.both = true;
        e.gone = true;
        return;
      }
      const later = e.a > e.b ? e : twin;
      [later.a, later.b, later.from, later.to, later.flip] = [later.b, later.a, later.to, later.from, true];
    });
    return out;
  }

  /**
   * One level of boxes. `cells`: {m, c, title?}. `edges`: {a, b, label: {m, c} | null, oa, ob}, where oa and ob say how far from
   * the middle of its cell an arrow has to leave or arrive (for a box inside a frame), or null.
   */
  function layer(cells, given, { side, unit, loose }) {
    const u = (n) => n * unit;
    const edges = given.map((e) => ({ ...e, back: false, points: [] }));
    const live = edges.filter((e) => !e.gone);
    const { ranks, order } = rank(cells, live);
    const last = Math.max(0, ...ranks);

    /* ----- who stands where in each rank ----- */

    const items = cells.map((cell, i) => ({ cell: i, rank: ranks[i], m: cell.m, half: cell.c / 2, weight: 1, seq: order.indexOf(i) }));
    // Boxes of nearly the same size look like a mistake, so they get the same one. A much bigger one stays as it is.
    const plain = items.filter((it) => !cells[it.cell].fixed);
    const even = (list, key) => {
      const most = Math.max(...list.map((it) => it[key]));
      if (most <= 1.9 * Math.min(...list.map((it) => it[key]))) for (const it of list) it[key] = most;
    };
    if (plain.length) even(plain, "half");
    for (let r = 0; r <= last; r++) if (plain.some((it) => it.rank === r)) even(plain.filter((it) => it.rank === r), "m");
    const rows = Array.from({ length: last + 1 }, () => []);
    for (const it of items) rows[it.rank].push(it);
    const steps = [];
    for (const e of live.filter((f) => !f.back)) {
      let from = items[e.a];
      for (let r = ranks[e.a] + 1; r <= ranks[e.b]; r++) {
        const to = r === ranks[e.b] ? items[e.b] : { cell: -1, rank: r, m: 0, half: u(5), weight: 6, seq: items[e.b].seq - 0.5 };
        if (to.cell < 0) rows[r].push(to);
        steps.push({ e, from, to, gap: r - 1, offA: 0, offB: 0 });
        from = to;
      }
    }
    for (const row of rows) row.sort((a, b) => a.seq - b.seq);
    const place = () => rows.forEach((row) => row.forEach((it, i) => (it.at = i)));
    const crossings = () => {
      let n = 0;
      for (let i = 0; i < steps.length; i++) for (let j = i + 1; j < steps.length; j++) {
        const [p, q] = [steps[i], steps[j]];
        if (p.gap === q.gap && (p.from.at - q.from.at) * (p.to.at - q.to.at) < 0) n++;
      }
      return n;
    };
    place();
    let best = { n: crossings(), rows: rows.map((row) => [...row]) };
    for (let turn = 0; turn < 8 && best.n; turn++) {
      const down = turn % 2 === 0;
      for (const row of down ? rows : [...rows].reverse()) {
        for (const it of row) {
          const near = steps.filter((s) => (down ? s.to : s.from) === it).map((s) => (down ? s.from : s.to).at);
          it.pull = near.length ? mean(near) : it.at;
        }
        row.sort((a, b) => a.pull - b.pull || a.at - b.at);
        row.forEach((it, i) => (it.at = i));
      }
      const n = crossings();
      if (n < best.n) best = { n, rows: rows.map((row) => [...row]) };
    }
    best.rows.forEach((row, r) => (rows[r] = row));
    place();

    /* ----- arrows that lead back: straight out of the box if nothing is in the way, or else out of its side ----- */

    const backs = live.filter((e) => e.back);
    const beyond = (it, way) => rows[it.rank].some((o) => o.cell >= 0 && (way > 0 ? o.at > it.at : o.at < it.at));
    for (const e of backs) {
      [e.from, e.to] = [items[e.a], items[e.b]];
      const direct = (way) => (e.oa == null && !beyond(e.from, way) ? 1 : 0) + (e.ob == null && !beyond(e.to, way) ? 1 : 0);
      e.way = direct(1) >= direct(-1) ? 1 : -1;
      e.directA = e.oa == null && !beyond(e.from, e.way);
      e.directB = e.ob == null && !beyond(e.to, e.way);
      e.side = { e, lane: true, from: e.from, to: e.to, offA: 0, offB: 0 };
    }

    /* ----- where each arrow touches its boxes, and which end its label is at ----- */

    const ends = new Map();
    const touch = (s, end) => {
      const it = end === "A" ? s.from : s.to;
      const base = it.cell < 0 ? 0 : (end === "A" ? s.e.oa : s.e.ob) ?? 0;
      const key = `${end}${it.rank}/${it.at}/${Math.round(base)}`;
      if (!ends.has(key)) ends.set(key, { it, base, end, steps: [] });
      ends.get(key).steps.push(s);
      return ends.get(key);
    };
    for (const s of steps) {
      s.endA = touch(s, "A");
      s.endB = touch(s, "B");
    }
    for (const e of backs) {
      if (!e.directA) e.side.endA = touch(e.side, "A");
      if (!e.directB) e.side.endB = touch(e.side, "B");
    }
    for (const e of live.filter((f) => !f.back && f.label)) {
      const mine = steps.filter((s) => s.e === e);
      const [first, final] = [mine[0], mine.at(-1)];
      if (final.endB.steps.length === 1) final.zone = "B";
      else if (first.endA.steps.length === 1) first.zone = "A";
      else {
        final.zone = "B";
        final.endB.spread = true;
      }
    }
    for (const s of steps) if (s.e.paired && !s.e.both) s.endA.spread = s.endB.spread = true;
    for (const end of ends.values()) {
      if (!end.spread || end.it.cell < 0) continue;
      const far = (s) => (s.lane ? s.e.way * 1e3 : end.end === "A" ? s.to.at : s.from.at);
      const door = (s) => (end.end === "A" ? s.e.ob : s.e.oa) ?? 0; // for two that lead to the same frame
      end.steps.sort((a, b) => far(a) - far(b) || door(a) - door(b) || live.indexOf(a.e) - live.indexOf(b.e));
      const step = Math.max(u(26), ...end.steps.map((s) => (s.zone ? s.e.label.c + NEAR + u(12) : 0)));
      end.steps.forEach((s, i) => (s[end.end === "A" ? "offA" : "offB"] = (i - (end.steps.length - 1) / 2) * step));
      const need = (end.steps.length - 1) * step + u(36);
      const { it } = end;
      if (!cells[it.cell].fixed) it.half = Math.max(it.half, need / 2);
    }
    for (const s of [...steps, ...backs.map((e) => e.side)]) {
      s.offA += s.endA?.base ?? 0;
      s.offB += s.endB?.base ?? 0;
    }
    // The places on the side of a frame are given by the boxes in it, so they can be too close together for their labels.
    cells.forEach((cell, i) => {
      if (!cell.fixed) return;
      for (const name of ["A", "B"]) {
        const off = `off${name}`;
        const places = [];
        for (const end of ends.values()) {
          if (end.it !== items[i] || end.end !== name) continue;
          for (const list of end.spread ? end.steps.map((s) => [s]) : [end.steps]) {
            const tall = Math.max(0, ...list.map((s) => (s.zone === name ? s.e.label.c + NEAR : 0)));
            places.push({ list, wish: list[0][off], weight: 1, before: side < 0 ? tall : 0, after: side < 0 ? 0 : tall });
          }
        }
        places.sort((a, b) => a.wish - b.wish || live.indexOf(a.list[0].e) - live.indexOf(b.list[0].e));
        if (!places.length) continue;
        settle(places, () => u(12));
        for (const place of places) for (const s of place.list) s[off] = place.c;
        items[i].half = Math.max(items[i].half, ...places.map((place) => Math.abs(place.c) + u(12)));
      }
    });
    for (const it of rows.flat()) it.before = it.after = it.half;
    for (const s of steps.filter((t) => t.zone)) {
      const [it, off] = s.zone === "A" ? [s.from, s.offA] : [s.to, s.offB];
      if (side < 0) it.before = Math.max(it.before, NEAR + s.e.label.c - off);
      else it.after = Math.max(it.after, NEAR + s.e.label.c + off);
    }

    /* ----- across: as straight as it gets ----- */

    const gapOf = (a, b) => (a.cell < 0 || b.cell < 0 ? u(22) : u(34) * loose);
    for (const row of rows) {
      for (const it of row) it.wish = 0;
      settle(row, gapOf);
      const middle = (row[0].c - row[0].before + row.at(-1).c + row.at(-1).after) / 2;
      for (const it of row) it.c -= middle;
    }
    for (let turn = 0; turn < 14; turn++) {
      const down = turn % 2 === 0;
      for (const row of down ? rows : [...rows].reverse()) {
        for (const it of row) {
          const wishes = [];
          if (down || turn > 9) for (const s of steps) if (s.to === it) wishes.push(s.from.c + s.offA - s.offB);
          if (!down || turn > 9) for (const s of steps) if (s.from === it) wishes.push(s.to.c + s.offB - s.offA);
          it.wish = wishes.length ? mean(wishes) : it.c;
        }
        settle(row, gapOf);
      }
    }
    // Arrows side by side become straight together, if the box they touch has the room for it.
    for (const end of ends.values()) {
      const { it, steps: mine } = end;
      const off = `off${end.end}`;
      if (it.cell < 0 || cells[it.cell].fixed || !end.spread || mine.some((s) => s.lane)) continue;
      const places = mine.map((s) => {
        const tall = s.zone === end.end ? s.e.label.c + NEAR : 0;
        return { s, wish: (end.end === "A" ? s.to.c + s.offB : s.from.c + s.offA) - it.c, weight: 1, before: side < 0 ? tall : 0, after: side < 0 ? 0 : tall };
      });
      settle(places, () => u(12));
      const fits = places.every((p) => p.c - p.before >= -it.before - 0.5 && p.c + p.after <= it.after + 0.5 && Math.abs(p.c) <= it.half - u(12));
      if (fits) for (const p of places) p.s[off] = p.c;
    }
    // An arrow that is nearly straight becomes straight: where it touches the box moves a little instead.
    for (const s of steps) {
      const jog = s.from.c + s.offA - s.to.c - s.offB;
      if (!jog || Math.abs(jog) > u(16)) continue;
      const free = (end, it, off) => it.cell >= 0 && !cells[it.cell].fixed && end.steps.length === 1 && Math.abs(off) < it.half - u(14);
      const roomB = s.zone !== "B" || (side < 0 ? jog > 0 : jog < 0);
      const roomA = s.zone !== "A" || (side < 0 ? jog < 0 : jog > 0);
      if (free(s.endB, s.to, s.offB + jog) && roomB) s.offB += jog;
      else if (free(s.endA, s.from, s.offA - jog) && roomA) s.offA -= jog;
    }

    /* ----- turning lines ----- */

    const turns = Array.from({ length: last + 2 }, () => []); // turns[g + 1]: the turning lines in gap g
    for (const s of steps) {
      [s.ca, s.cb] = [s.from.c + s.offA, s.to.c + s.offB];
      if (Math.abs(s.ca - s.cb) < 0.5) {
        s.cb = s.ca;
        continue;
      }
      const list = turns[s.gap + 1];
      const bends = (end) => end.steps.filter((t) => !t.lane && Math.abs(t.from.c + t.offA - t.to.c - t.offB) >= 0.5).length;
      const key = !s.endA.spread && bends(s.endA) > 1 ? s.endA : !s.endB.spread && bends(s.endB) > 1 ? s.endB : s;
      let turn = list.find((t) => t.key === key);
      if (!turn) list.push((turn = { key, left: new Set(), right: new Set(), lo: Infinity, hi: -Infinity }));
      turn.left.add(s.ca);
      turn.right.add(s.cb);
      turn.lo = Math.min(turn.lo, s.ca, s.cb);
      turn.hi = Math.max(turn.hi, s.ca, s.cb);
      s.turn = turn;
    }
    const FAR = 1e6;
    const toLane = (gap, c, e, where) => {
      const turn = { key: e, left: new Set(where === "from" ? [c] : []), right: new Set(where === "to" ? [c] : []), lo: e.way > 0 ? c : -FAR, hi: e.way > 0 ? FAR : c };
      turns[gap + 1].push(turn);
      return turn;
    };
    for (const e of backs) {
      if (!e.directA) e.turnA = toLane(e.from.rank, e.from.c + e.side.offA, e, "from");
      if (!e.directB) e.turnB = toLane(e.to.rank - 1, e.to.c + e.side.offB, e, "to");
    }
    // Their order in a gap: first no line lying on another, then as few crossings as possible.
    const cost = (list) => {
      let n = 0;
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const [p, q] = [list[i], list[j]];
        for (const c of p.right) {
          if (c > q.lo && c < q.hi) n += q.right.has(c) ? 60 : 1;
          if (q.left.has(c)) n += 100;
        }
        for (const c of q.left) if (c > p.lo && c < p.hi) n += p.left.has(c) ? 0 : 1;
      }
      return n;
    };
    turns.forEach((list, g) => {
      if (list.length < 2) return;
      const tries = list.length <= 6 ? permutations(list) : [[...list].sort((a, b) => a.lo - b.lo)];
      turns[g] = tries.reduce((a, b) => (cost(b) < cost(a) ? b : a));
    });

    /* ----- along: how wide the gaps are ----- */

    const width = rows.map((row) => Math.max(...row.map((it) => it.m)));
    const START = u(14), HEAD = u(24), TRACK = u(24), AIR = u(10);
    const start = [];
    let m = 0;
    const gapAt = (g) => {
      const list = turns[g + 1];
      const mine = steps.filter((s) => s.gap === g);
      const zone = (z) => {
        const wide = Math.max(0, ...mine.filter((s) => s.zone === z).map((s) => s.e.label.m));
        return wide && wide + 2 * AIR;
      };
      const [a, b] = [zone("A"), zone("B")];
      const tracks = list.length ? (list.length - 1) * TRACK : 0;
      const outer = g < 0 || g === last;
      const need = START + a + tracks + b + HEAD;
      const size = outer ? (list.length ? need : 0) : Math.max(need, u(58)) * (a || b ? 1 + (loose - 1) * 0.3 : loose);
      const spare = size - need;
      const from = m + START + a + (g < 0 ? spare : spare / 2);
      list.forEach((t, i) => (t.m = from + i * TRACK));
      const labelA = m + START + a / 2 + spare / 4;
      const labelB = m + size - HEAD - b / 2 - spare / 4;
      for (const s of mine.filter((t) => t.zone)) s.labelM = list.length || (a && b) ? (s.zone === "A" ? labelA : labelB) : m + (size - HEAD + START) / 2;
      m += size;
    };
    gapAt(-1);
    rows.forEach((_, r) => {
      start[r] = m;
      m += width[r];
      gapAt(r);
    });
    const middleOf = (it) => start[it.rank] + width[it.rank] / 2;
    const edgeOf = (it, way) => (it.cell < 0 ? middleOf(it) : middleOf(it) + (way * it.m) / 2);

    for (const e of live.filter((f) => !f.back)) {
      for (const s of steps.filter((t) => t.e === e)) {
        e.points.push([edgeOf(s.from, 1), s.ca]);
        if (s.turn) e.points.push([s.turn.m, s.ca], [s.turn.m, s.cb]);
        e.points.push([edgeOf(s.to, -1), s.cb]);
        if (s.zone) e.at = [s.labelM - e.label.m / 2, side < 0 ? (s.zone === "A" ? s.ca : s.cb) - NEAR - e.label.c : (s.zone === "A" ? s.ca : s.cb) + NEAR];
      }
    }

    /* ----- lanes outside everything ----- */

    let lo = Math.min(...rows.flat().map((it) => it.c - it.before));
    let hi = Math.max(...rows.flat().map((it) => it.c + it.after));
    for (const way of [1, -1]) {
      const mine = backs.filter((e) => e.way === way).sort((p, q) => p.from.rank - p.to.rank - (q.from.rank - q.to.rank));
      const doors = new Map();
      for (const e of mine) for (const [end, it] of [["A", e.from], ["B", e.to]]) if (e[`direct${end}`]) doors.set(it, [...(doors.get(it) ?? []), { e, end }]);
      for (const [it, list] of doors) {
        // Outgoing on the side the lane leads to, so that a box with both has no crossing in front of it.
        list.sort((p, q) => (p.end === q.end ? mine.indexOf(p.e) - mine.indexOf(q.e) : p.end === "A" ? -1 : 1));
        const step = Math.min(u(28), it.m / (list.length + 1));
        list.forEach(({ e, end }, i) => (e[`m${end}`] = middleOf(it) + (i - (list.length - 1) / 2) * step));
      }
      for (const e of mine) {
        e.mA ??= e.turnA.m;
        e.mB ??= e.turnB.m;
      }
      mine.forEach((e, i) => {
        const tall = e.label ? e.label.c + NEAR : 0;
        const inside = side * way < 0 ? tall : 0; // the label is between this lane and what came before it
        const c = way > 0 ? hi + u(26) + inside : lo - u(26) - inside;
        if (way > 0) hi = c + tall - inside;
        else lo = c - tall + inside;
        const [p, q] = [Math.min(e.mA, e.mB), Math.max(e.mA, e.mB)];
        if (e.directA) e.points.push([e.mA, e.from.c + way * e.from.half]);
        else e.points.push([edgeOf(e.from, 1), e.from.c + e.side.offA], [e.mA, e.from.c + e.side.offA]);
        e.points.push([e.mA, c], [e.mB, c]);
        if (e.directB) e.points.push([e.mB, e.to.c + way * e.to.half]);
        else e.points.push([e.mB, e.to.c + e.side.offB], [edgeOf(e.to, -1), e.to.c + e.side.offB]);
        if (!e.label) return;
        // The lanes further out cross this one's height. The label goes into the widest part between them.
        const cuts = [p, ...mine.slice(side * way < 0 ? i : i + 1).flatMap((f) => [f.mA, f.mB]).filter((x) => x > p && x < q).sort((x, y) => x - y), q];
        let room = [p, q];
        cuts.forEach((x, k) => {
          if (k && (k === 1 || x - cuts[k - 1] > room[1] - room[0])) room = [cuts[k - 1], x];
        });
        e.tight = room[1] - room[0] < e.label.m + 2 * NEAR;
        e.at = [mean(room) - e.label.m / 2, side < 0 ? c - NEAR - e.label.c : c + NEAR];
      });
    }

    /* ----- everything from 0 ----- */

    const ms = [0, m];
    for (const e of live) if (e.at) ms.push(e.at[0], e.at[0] + e.label.m);
    const m0 = Math.min(...ms);
    for (const e of live) {
      e.points = e.points.map(([x, y]) => [x - m0, y - lo]).filter(([x, y], i, list) => !i || Math.abs(x - list[i - 1][0]) + Math.abs(y - list[i - 1][1]) > 0.01);
      if (e.at) e.at = [e.at[0] - m0, e.at[1] - lo];
    }
    return {
      m: Math.max(...ms) - m0, c: hi - lo, edges,
      cells: items.map((it) => ({ m: middleOf(it) - it.m / 2 - m0, c: it.c - it.half - lo, mSize: it.m, cSize: it.half * 2 })),
      turns: sum(live.map((e) => Math.max(0, e.points.length - 2))), tight: live.some((e) => e.tight),
    };
  }

  const turned = (across) => ({
    size: ({ w, h }) => (across ? { m: w, c: h } : { m: h, c: w }),
    rect: (r) => (across ? { x: r.m, y: r.c, w: r.mSize, h: r.cSize } : { x: r.c, y: r.m, w: r.cSize, h: r.mSize }),
    point: ([m, c]) => (across ? [m, c] : [c, m]),
  });
  const move = (r, x, y) => ({ ...r, x: r.x + x, y: r.y + y });
  const overlap = (a, b, air = 0) => a.x < b.x + b.w + air && b.x < a.x + a.w + air && a.y < b.y + b.h + air && b.y < a.y + a.h + air;

  /** One level in pixels, in the given direction. */
  function level(cells, links, across, options) {
    const t = turned(across);
    const laid = layer(
      cells.map((c) => ({ ...t.size(c), fixed: c.fixed })),
      links.map((l) => ({ a: l.a, b: l.b, oa: l.oa ?? null, ob: l.ob ?? null, label: l.label ? t.size(l.label) : null, paired: l.paired, both: l.both, gone: l.gone })),
      { ...options, side: across ? -1 : 1 },
    );
    const { w, h } = across ? { w: laid.m, h: laid.c } : { w: laid.c, h: laid.m };
    return {
      w, h, turns: laid.turns, tight: laid.tight, cells: laid.cells.map(t.rect),
      arrows: laid.edges.map((e, i) => ({
        points: e.points.map(t.point),
        label: e.at ? { x: t.point(e.at)[0], y: t.point(e.at)[1], ...links[i].label } : null,
      })),
    };
  }

  /**
   * A long chain in two rows, where one arrow leads from the end of the first to the start of the second. null if it isn't
   * long, or if there is no place where a single arrow holds two halves of at least two ranks together.
   */
  function folded(cells, links, across, options) {
    const t = turned(across);
    const live = links.filter((l) => !l.gone).map((l) => ({ ...l, back: false }));
    const { ranks } = rank(cells, live);
    const last = Math.max(...ranks);
    let best = null;
    for (let cut = 1; cut < last - 1 && last > 3; cut++) {
      const over = live.filter((l) => (ranks[l.a] <= cut) !== (ranks[l.b] <= cut));
      if (over.length !== 1 || over[0].back || over[0].flip || ranks[over[0].a] !== cut || ranks[over[0].b] !== cut + 1) continue;
      const half = (first) => {
        const mine = cells.map((_, i) => i).filter((i) => (ranks[i] <= cut) === first);
        const own = links.map((l, i) => ({ ...l, i })).filter((l) => mine.includes(l.a) && mine.includes(l.b)).map((l) => ({ ...l, a: mine.indexOf(l.a), b: mine.indexOf(l.b) }));
        return { mine, own, laid: level(mine.map((i) => cells[i]), own, across, options) };
      };
      const halves = [half(true), half(false)];
      const long = Math.max(...halves.map(({ laid }) => t.size(laid).m));
      if (!best || long < best.long) best = { long, halves, bridge: over[0] };
    }
    if (!best) return null;
    const { halves: [one, two], bridge } = best;
    const u = options.unit;
    const [p, q] = [t.size(one.laid), t.size(two.laid)];
    const label = bridge.label && t.size(bridge.label);
    const tall = label ? label.c + NEAR : 0;
    const turn = 30 * u;
    const lane = p.c + 26 * u + (across ? tall : 0);
    const starts = [[turn, 0], [turn, lane + 26 * u + (across ? 0 : tall)]];
    const out = { turns: one.laid.turns + two.laid.turns + 4, tight: one.laid.tight || two.laid.tight, cells: [], arrows: links.map(() => ({ points: [], label: null })) };
    [one, two].forEach(({ mine, own, laid }, n) => {
      const [x, y] = t.point(starts[n]);
      mine.forEach((i, k) => (out.cells[i] = move(laid.cells[k], x, y)));
      own.forEach((l, k) => {
        const a = laid.arrows[k];
        out.arrows[l.i] = { points: a.points.map((pt) => [pt[0] + x, pt[1] + y]), label: a.label && move(a.label, x, y) };
      });
    });
    const along = (r) => (across ? { m: r.x, c: r.y, mSize: r.w, cSize: r.h } : { m: r.y, c: r.x, mSize: r.h, cSize: r.w });
    const [from, to] = [along(out.cells[bridge.a]), along(out.cells[bridge.b])];
    const [c1, c2] = [from.c + from.cSize / 2 + (bridge.oa ?? 0), to.c + to.cSize / 2 + (bridge.ob ?? 0)];
    const end = turn + p.m + turn;
    const points = [[from.m + from.mSize, c1], [end, c1], [end, lane], [0, lane], [0, c2], [to.m, c2]];
    const size = { m: Math.max(end, turn + q.m, label ? label.m : 0), c: starts[1][1] + q.c };
    const i = links.findIndex((l) => l.a === bridge.a && l.b === bridge.b && !l.gone);
    const [lx, ly] = label ? t.point([Math.max(0, (end - label.m) / 2), across ? lane - NEAR - label.c : lane + NEAR]) : [];
    out.arrows[i] = { points: points.map(t.point), label: label && { x: lx, y: ly, ...bridge.label } };
    const drawn = out.arrows[i].points;
    const runs = drawn.slice(1).map((b, k) => ({ x: Math.min(b[0], drawn[k][0]), y: Math.min(b[1], drawn[k][1]), w: Math.abs(b[0] - drawn[k][0]), h: Math.abs(b[1] - drawn[k][1]) }));
    const things = [...out.cells, ...out.arrows.map((a) => a.label).filter(Boolean)];
    if (runs.some((r) => things.some((o) => overlap(r, o, -0.5)))) return null;
    return { ...out, w: across ? size.m : size.c, h: across ? size.c : size.m };
  }

  /**
   * boxes: [{w, h, group: index | null}], groups: [{title: {w, h}}], links: [{from, to, label: {w, h} | null}], where from and to
   * are indexes of boxes, or of groups counted on after the boxes. `across`: the arrows lead to the right, not down.
   * `fold`: in two rows; gives null when the drawing can't be folded.
   * Gives every box and frame a place, every arrow its corners and every label its corner, all in pixels from 0, 0.
   */
  function arrange({ boxes, groups, links, across, unit = 1, loose = 1, fold = false }) {
    const options = { unit, loose };
    const pad = 22 * unit;
    const isGroup = (i) => i >= boxes.length;
    const groupOf = (i) => (isGroup(i) ? i - boxes.length : boxes[i].group);
    // The cells of the outer level: every box that stands alone and every frame, in the order they were written.
    const outer = [];
    const cellOf = new Map();
    boxes.forEach((b, i) => {
      if (b.group === null) cellOf.set(i, outer.push({ box: i }) - 1);
      else if (!outer.some((o) => o.frame === b.group)) outer.push({ frame: b.group });
    });
    const seen = new Set();
    const usable = links.map((l, i) => ({ ...l, i })).filter(({ from, to }) => {
      const key = `${from}>${to}`;
      const [f, t] = [groupOf(from), groupOf(to)];
      const ok = from !== to && !seen.has(key) && !(f !== null && f === t && (isGroup(from) || isGroup(to)));
      seen.add(key);
      return ok;
    });
    const outerCell = (i) => (groupOf(i) === null ? cellOf.get(i) : outer.findIndex((o) => o.frame === groupOf(i)));
    const inner = (l) => groupOf(l.from) !== null && groupOf(l.from) === groupOf(l.to);
    const crossing = pairUp(usable.filter((l) => !inner(l)).map((l) => ({ ...l, a: outerCell(l.from), b: outerCell(l.to) })));

    const frames = groups.map((group, g) => {
      const members = boxes.map((_, i) => i).filter((i) => boxes[i].group === g);
      if (!members.length) return null;
      const own = pairUp(usable.filter(inner).filter((l) => groupOf(l.from) === g).map((l) => ({ ...l, a: members.indexOf(l.from), b: members.indexOf(l.to) })));
      const doors = crossing.flatMap((l) => [{ i: l.from, out: true }, { i: l.to, out: false }]).filter((d) => !isGroup(d.i) && boxes[d.i].group === g);
      const make = (dir) => {
        const laid = level(members.map((i) => boxes[i]), own, dir, options);
        const top = pad * 0.7 + group.title.h + pad * 0.5;
        let w = Math.max(laid.w + 2 * pad, group.title.w + 2 * pad);
        const h = top + laid.h + pad;
        let [x, y] = [(w - laid.w) / 2, top];
        // From above, an arrow reaches its box next to the name of the frame, not through it.
        if (!across) {
          const middles = doors.filter((d) => !d.out).map((d) => laid.cells[members.indexOf(d.i)]).map((r) => r.x + r.w / 2);
          if (middles.length) x = Math.max(x, pad + group.title.w + pad * 0.8 - Math.min(...middles));
          w = Math.max(w, x + laid.w + pad);
        }
        const title = { x: pad, y: pad * 0.7, ...group.title };
        const cells = laid.cells.map((r) => move(r, x, y));
        const arrows = laid.arrows.map((a) => ({ ...a, points: a.points.map((p) => [p[0] + x, p[1] + y]), label: a.label && move(a.label, x, y) }));
        // Can an arrow from outside get straight to this box?
        const reach = ({ i, out }, off = 0) => {
          const r = cells[members.indexOf(i)];
          if (Math.abs(off) > (across ? r.h : r.w) / 2 - 8 * unit) return false;
          const way = across
            ? { x: out ? r.x + r.w : 0, y: r.y + r.h / 2 + off - 2, w: out ? w - r.x - r.w : r.x, h: 4 }
            : { x: r.x + r.w / 2 + off - 2, y: out ? r.y + r.h : 0, w: 4, h: out ? h - r.y - r.h : r.y };
          const lines = arrows.flatMap((a) => a.points.slice(1).map((p, k) => [a.points[k], p])).filter(([p, q]) => (across ? p[1] === q[1] : p[0] === q[0]));
          return ![title, ...cells.filter((c) => c !== r), ...arrows.map((a) => a.label).filter(Boolean)].some((o) => overlap(way, o, 4)) &&
            !lines.some(([p, q]) => overlap(way, { x: Math.min(p[0], q[0]), y: Math.min(p[1], q[1]), w: Math.abs(p[0] - q[0]), h: Math.abs(p[1] - q[1]) }, 4));
        };
        return { w, h, title, cells, arrows, members, own, turns: laid.turns, tight: laid.tight, reach, missed: doors.filter((d) => !reach(d)).length };
      };
      const [same, other] = [make(across), make(!across)];
      return other.missed < same.missed ? other : same;
    });

    const door = (i, out) => {
      const g = groupOf(i);
      if (g === null || isGroup(i) || !frames[g].reach({ i, out })) return null;
      const r = frames[g].cells[frames[g].members.indexOf(i)];
      return across ? r.y + r.h / 2 - frames[g].h / 2 : r.x + r.w / 2 - frames[g].w / 2;
    };
    const ways = crossing.map((l) => ({ ...l, oa: door(l.from, true), ob: door(l.to, false) }));
    const top = (fold ? folded : level)(outer.map((o) => (o.frame === undefined ? boxes[o.box] : { w: frames[o.frame].w, h: frames[o.frame].h, fixed: true })), ways, across, options);
    if (!top) return null;

    const result = { w: top.w, h: top.h, turns: top.turns, tight: top.tight, boxes: [], frames: groups.map(() => null), arrows: links.map(() => null) };
    outer.forEach((o, k) => {
      const place = top.cells[k];
      if (o.frame === undefined) return (result.boxes[o.box] = place);
      const f = frames[o.frame];
      const at = { x: place.x + (place.w - f.w) / 2, y: place.y + (place.h - f.h) / 2 }; // it can have grown for its arrows
      result.frames[o.frame] = { ...place, title: move(f.title, at.x, at.y) };
      f.members.forEach((i, n) => (result.boxes[i] = move(f.cells[n], at.x, at.y)));
      f.own.forEach((l, n) => {
        const a = f.arrows[n];
        result.arrows[l.i] = { ...a, points: a.points.map((p) => [p[0] + at.x, p[1] + at.y]), label: a.label && move(a.label, at.x, at.y) };
      });
      result.turns += f.turns;
      result.tight ||= f.tight;
    });
    // The last piece, from the edge of a frame to the box inside it.
    ways.forEach((l, n) => {
      const points = [...top.arrows[n].points];
      const extend = (i, out) => {
        const r = result.boxes[i];
        const [x, y] = points.at(out ? 0 : -1);
        if (!frames[groupOf(i)].reach({ i, out }, across ? y - r.y - r.h / 2 : x - r.x - r.w / 2)) return;
        points[out ? "unshift" : "push"](across ? [out ? r.x + r.w : r.x, y] : [x, out ? r.y + r.h : r.y]);
      };
      if (points.length && l.oa !== null) extend(l.from, true);
      if (points.length && l.ob !== null) extend(l.to, false);
      result.arrows[l.i] = { points, label: top.arrows[n].label };
    });
    for (const l of [...ways, ...frames.flatMap((f) => f?.own ?? [])]) {
      const a = result.arrows[l.i];
      if (l.gone || a.points.length < 2) result.arrows[l.i] = null;
      else result.arrows[l.i] = { ...a, both: l.both, points: l.flip ? [...a.points].reverse() : a.points };
    }
    return result;
  }

  globalThis.slideFlow = { arrange };
})();
