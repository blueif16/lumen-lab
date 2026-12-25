// The lab kit. A lab is controls (sliders, toggles, buttons, handles to drag), a drawing and readouts, and a short script
// of the companion's that says what to draw. lib/widgets/guide.ts tells the model how to write one: change the two together.
// docs/design/lab2d.md says what the 2D lab is and why.
//
// Every control's value and every readout is a state of its own (a handle's are "aim.x" and "aim.y", a button's how often it
// was pressed), every button is an action, and the script can add its own with report(name, value) and action(name, fn), and
// fire a mark with mark(id). He moves the controls with `set` and presses with `call`, as if the student did, and the change
// glides so they can follow it. All of it goes through the host (runtime.js), the same for every kind and for a 3D lab.
//
// The drawing is redrawn whole every time: the script's draw() says what is there now, and the kit makes the SVG match it,
// reusing the elements it already has. So the script never keeps track of shapes, only of numbers. Positions are in the
// lab's own units (metres, seconds, euros) with y going up; sizes of marks and text are the kit's, so they read at any size.
//
// What the kit does by itself in a 2D lab, so no script has to: the clock (run, pause, one step, slow), the curve of the last
// setting left behind in pale, the line that reads the curves under the finger, names that keep off each other, the guess
// they make first, and the goals, judged and told to him.
(() => {
  "use strict";
  const P = window.widgetPure;
  const SVG = "http://www.w3.org/2000/svg";
  const HTML = "http://www.w3.org/1999/xhtml";
  /** The loop's fixed step, in seconds, and the most steps one frame may take after a slow one. */
  const STEP = 1 / 60;
  const MOST_STEPS = 8;
  /** Slow motion runs at a quarter of the speed; one press of "step" is a tenth of a second. */
  const SLOW = 0.25;
  const ONE_STEP = 6;
  const MAX_SHAPES = 3000;
  /** The most points a track keeps: about a minute and a half at 60 a second. */
  const MAX_TRACK = 6000;
  /** A lab whose frames take longer than this on average, over a second of frames, makes the whole page stutter. */
  const SLOW_MS = 40;
  /** How long a change he makes takes to glide, and a hidden curve to draw itself, in ms. */
  const GLIDE_MS = 520;
  const SWEEP_MS = 1300;
  /** Key presses this close together, in ms, are one change: the trace is of what was there before the first of them. */
  const SAME_CHANGE_MS = 1500;
  /** After the last arrow key it stays still this long, in ms, before what they set with the keys counts as a try. */
  const CALM_MS = 900;
  /** The places along the drawing where a drawn guess keeps its height. */
  const GUESS_POINTS = 96;
  const LINE = {
    primary: "var(--primary-line)", accent: "var(--accent-line)", ink: "var(--text)", text: "var(--text)", muted: "var(--muted)",
    blue: "var(--primary-line)", orange: "var(--accent-line)", green: "var(--good-ink)", coral: "var(--miss-ink)",
  };
  const FILL = {
    primary: "var(--primary)", accent: "var(--accent)", ink: "var(--text)", text: "var(--text)", muted: "var(--muted)",
    blue: "var(--primary)", orange: "var(--accent)", green: "var(--good)", coral: "var(--miss)",
  };
  /** Units that go straight after the number: 45°, 30%. Money goes before it: $12. */
  const TIGHT = /^(°|%|′|″|'|")/;
  const MONEY = /^[$€£¥₹₩]$/;
  /** Things a page asks of any object, which aren't a missing control. */
  const ASKED = new Set(["toJSON", "then", "constructor", "valueOf", "toString", "inspect", "nodeType", "$$typeof", "length"]);
  /** The 3D stage (stage3d.js), loaded before this file only into 3D labs, and taken before a lab's script could reach it. */
  const STAGE_3D = window.widgetStage3d ?? null;
  delete window.widgetStage3d;
  /** What only the 2D kit has: a 3D lab has shapes of its own and none of the rest. */
  const ONLY_2D = [
    "line", "arrow", "circle", "rect", "path", "point", "points", "text", "axes", "plot",
    "vector", "area", "field", "heat", "histogram", "coil", "gear", "track", "trail", "world", "start", "stop", "grip", "random", "normal",
  ];

  /* ---------- what only computes (tests/widgets/kit.test.ts reads it from widgetKinds.lab.pure) ---------- */

  const pure = (() => {
    /** A stream of numbers from 0 to 1 that is the same every time for the same text, so a lab's draws can be talked about. */
    function seeded(text) {
      let h = 2166136261;
      for (const c of String(text)) h = Math.imul(h ^ c.codePointAt(0), 16777619);
      let a = h >>> 0;
      return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }
    /** random() from 0 to 1, random(2, 5) between the two, random(list) one of a list; normal(mean, sd) from a bell curve. */
    function chances(next) {
      return {
        random: (a, b) => (Array.isArray(a) ? a[Math.floor(next() * a.length)] : typeof a === "number" && typeof b === "number" ? a + (b - a) * next() : next()),
        normal: (mean = 0, sd = 1) => mean + sd * Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()),
      };
    }

    /**
     * More of the lab's world where the room is wider or taller than the view, at the same scale: a range that starts at 0
     * grows upwards only, one that ends at 0 downwards only, any other both ways. `want` is the room's width over its height.
     */
    function widen(view, want) {
      const dx = view.x[1] - view.x[0];
      const dy = view.y[1] - view.y[0];
      const grow = ([lo, hi], more) => (lo >= 0 ? [lo, hi + more] : hi <= 0 ? [lo - more, hi] : [lo - more / 2, hi + more / 2]);
      if (want > dx / dy) return { x: grow(view.x, dy * want - dx), y: view.y };
      return { x: view.x, y: grow(view.y, dx / want - dy) };
    }

    /** The area between a curve and 0 from a to b (Simpson's rule); a place without a value counts as 0. */
    function integral(f, a, b) {
      const n = 600;
      const h = (b - a) / n;
      let sum = 0;
      for (let i = 0; i <= n; i++) {
        const y = f(a + i * h);
        if (Number.isFinite(y)) sum += y * (i === 0 || i === n ? 1 : i % 2 ? 4 : 2);
      }
      return (sum * h) / 3;
    }

    /** How many of the numbers fall in each of n equal bins from lo to hi. One right at hi is in the last. */
    function bins(list, lo, hi, n) {
      const counts = new Array(n).fill(0);
      for (const x of list) {
        if (!(x >= lo && x <= hi)) continue;
        counts[Math.min(n - 1, Math.floor(((x - lo) / (hi - lo)) * n + 1e-9))]++;
      }
      return counts;
    }

    /** Where a value is of a goal: "low", "high" or "hit". */
    const judge = (value, [lo, hi]) => {
      const slack = Math.max(Math.abs(lo), Math.abs(hi), hi - lo) * 1e-9;
      return value < lo - slack ? "low" : value > hi + slack ? "high" : "hit";
    };

    /** The same for a value as they read it, so 33.96 that shows as 34.0 isn't told to be 0.0 too low for 34 to 36. */
    const judgeSeen = (value, between, digits) => {
      const how = judge(value, between);
      if (how === "hit" || digits === undefined) return how;
      return judge(Number.isInteger(digits) ? Number(value.toFixed(Math.min(10, digits))) : Number(value.toPrecision(3)), between) === "hit" ? "hit" : how;
    };

    /** How far a drawn guess is from what came: the average gap, and the place where they are furthest apart. */
    function compare(guess, truth) {
      let sum = 0;
      let n = 0;
      let worst = null;
      for (const [x, g] of guess) {
        const y = truth(x);
        if (!Number.isFinite(g) || !Number.isFinite(y)) continue;
        const gap = Math.abs(g - y);
        sum += gap;
        n++;
        if (!worst || gap > worst.gap) worst = { x, guess: g, truth: y, gap };
      }
      return n ? { mean: sum / n, worst, n } : null;
    }

    /** The height of a line through points in the order of x, at x. NaN outside it. */
    function along(pts, x) {
      if (!pts.length || x < pts[0][0] || x > pts.at(-1)[0]) return NaN;
      let lo = 0;
      let hi = pts.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (pts[mid][0] <= x) lo = mid;
        else hi = mid;
      }
      const [a, b] = [pts[lo], pts[hi]];
      return b[0] === a[0] ? b[1] : a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
    }

    /** The value of a slider whose place is nearest to `at`: every stop of a short slider, or a coarse search and a finer one. */
    function nearest(place, at, { min, max, step }) {
      const count = Math.round((max - min) / step);
      const value = (i) => P.snap(min + i * step, min, max, step);
      const far = (i) => {
        const p = place(value(i));
        return p && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? Math.hypot(p[0] - at[0], p[1] - at[1]) : Infinity;
      };
      const best = (from, to, by) => {
        let b = from;
        let d = far(from);
        for (let i = from + by; i <= to; i += by) {
          const e = far(i);
          if (e < d) [b, d] = [i, e];
        }
        return [b, d];
      };
      const by = Math.max(1, Math.ceil(count / 120));
      const [rough, d] = best(0, count, by);
      if (d === Infinity) return null;
      return value(by === 1 ? rough : best(Math.max(0, rough - by), Math.min(count, rough + by), 1)[0]);
    }

    /**
     * The best place for a name among `spots` ({box: [left, top, right, bottom], cost}): in the drawing, off the other names,
     * and off the lines (points along them). `keep` is where it was, which it leaves only for a clearly better place, so a
     * name doesn't jump about while things move.
     */
    function pickSpot(spots, { names, dots, room, keep = -1, air = 0 }) {
      const over = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
      let best = 0;
      let least = Infinity;
      spots.forEach((s, i) => {
        const b = s.box;
        const own = Math.max(1, (b[2] - b[0]) * (b[3] - b[1]));
        let cost = s.cost ?? 0;
        cost += 40 * (1 - over(b, room) / own);
        for (const n of names) {
          const part = over(b, n) / own;
          if (part > 0.01) cost += 5 + 12 * part; // words over words can't be read, whatever else is in the way
        }
        let hit = 0;
        for (const [x, y] of dots) if (x > b[0] - air && x < b[2] + air && y > b[1] && y < b[3]) hit++;
        cost += Math.min(6, hit * 0.8);
        if (i === keep) cost -= 1.2;
        if (cost < least - 1e-9) [best, least] = [i, cost];
      });
      return best;
    }

    /**
     * Bodies that move by Newton's laws: gravity, air, springs, rods, ropes, a floor and walls, and one body against another.
     * Velocity Verlet in eighths of the kit's step, with rods and ropes held by SHAKE and RATTLE, which keeps a swing's
     * period right to a thousandth and its energy from drifting.
     */
    function makeWorld(o = {}) {
      /** Small steps inside one: springs, rods and pulls of the script's own need them; things that only fall and bounce don't. */
      const FINE = 8;
      const PLAIN = 3;
      const opt = { gravity: 9.8, drag: 0, bounce: 0.7, floor: null, ceiling: null, left: null, right: null, collide: true, ...o };
      const bodies = [];
      const links = [];
      const forces = [];
      let clock = 0;
      const numbers = (name, list) => {
        for (const n of list) if (!Number.isFinite(n)) throw new TypeError(`${name} needs numbers, and got ${String(n)}.`);
      };
      function body(x, y, b = {}) {
        numbers("body(x, y)", [x, y]);
        const it = { mass: 1, r: 0.15, vx: 0, vy: 0, fixed: false, ...b, x, y, fx: 0, fy: 0 };
        numbers("A body's vx, vy, mass and r", [it.vx, it.vy, it.mass, it.r]);
        if (!(it.mass > 0)) throw new RangeError("A body's mass must be more than 0.");
        if (bodies.length >= 400) throw new Error("A world can have at most 400 bodies.");
        bodies.push(it);
        return it;
      }
      const end = (name, e) => {
        if (Array.isArray(e)) return body(e[0], e[1], { fixed: true, r: 0, pin: true });
        if (e && bodies.includes(e)) return e;
        throw new TypeError(`${name} goes between two bodies of this world, or a body and a point [x, y].`);
      };
      const apart = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
      function link(type, a, b, l = {}) {
        const [p, q] = [end(`${type}()`, a), end(`${type}()`, b)];
        const it = { k: 20, damping: 0, ...l, type, a: p, b: q, length: l.length ?? apart(p, q) };
        numbers(`A ${type}'s length, k and damping`, [it.length, it.k, it.damping]);
        links.push(it);
        return it;
      }
      /** A rope of several parts hangs in a curve: beads along it, a part of its mass each. */
      function rope(a, b, l = {}) {
        const parts = Math.max(1, Math.min(40, Math.round(l.parts ?? 1)));
        const [p, q] = [end("rope()", a), end("rope()", b)];
        if (parts === 1) return link("rope", p, q, l);
        const length = l.length ?? apart(p, q);
        let from = p;
        const beads = [];
        for (let i = 1; i < parts; i++) {
          const k = i / parts;
          const bead = body(p.x + (q.x - p.x) * k, p.y + (q.y - p.y) * k - 1e-3 * Math.sin(Math.PI * k), { mass: (l.mass ?? 0.2) / parts, r: 0, bead: true });
          beads.push(bead);
          link("rope", from, bead, { length: length / parts, hidden: true });
          from = bead;
        }
        link("rope", from, q, { length: length / parts, hidden: true });
        const whole = { type: "chain", a: p, b: q, beads, length, color: l.color };
        links.push(whole);
        return whole;
      }

      const still = (b) => b.fixed || b.held;
      const weight = (b) => (still(b) ? 0 : 1 / b.mass);
      function pull() {
        for (const b of bodies) {
          b.fx = -opt.drag * b.vx;
          b.fy = -opt.drag * b.vy - b.mass * opt.gravity;
          for (const f of forces) {
            const by = f(b, clock);
            if (!by) continue;
            const [x, y] = Array.isArray(by) ? by : [by.x, by.y];
            if (Number.isFinite(x) && Number.isFinite(y)) {
              b.fx += x;
              b.fy += y;
            }
          }
        }
        for (const l of links) {
          if (l.type !== "spring") continue;
          const { a, b } = l;
          const d = apart(a, b) || 1e-9;
          const [ux, uy] = [(b.x - a.x) / d, (b.y - a.y) / d];
          const f = l.k * (d - l.length) + l.damping * ((b.vx - a.vx) * ux + (b.vy - a.vy) * uy);
          a.fx += f * ux;
          a.fy += f * uy;
          b.fx -= f * ux;
          b.fy -= f * uy;
        }
      }
      const holds = (l) => (l.type === "rod" || l.type === "rope") && weight(l.a) + weight(l.b) > 0;
      function hold(h, stiff) {
        const near = stiff.length > 6 ? 1e-4 : 1e-9; // a rope of many parts is a picture of a rope; a rod or two are measured
        for (let turn = 0; turn < (stiff.length > 6 ? 24 : 60); turn++) {
          let off = 0;
          for (const l of stiff) {
            const { a, b } = l;
            const [dx, dy] = [b.x - a.x, b.y - a.y];
            const d2 = dx * dx + dy * dy;
            if (l.type === "rope" && d2 <= l.length * l.length) continue;
            const gap = d2 - l.length * l.length;
            if (Math.abs(gap) <= near * l.length * l.length) continue;
            off = Math.max(off, Math.abs(gap));
            // Along where it was before the step (SHAKE); along where it is when that has turned too far to use.
            let [ox, oy] = [l.ox ?? dx, l.oy ?? dy];
            if (dx * ox + dy * oy < 0.3 * d2) [ox, oy] = [dx, dy];
            const [wa, wb] = [weight(a), weight(b)];
            const s = gap / (2 * (dx * ox + dy * oy) * (wa + wb));
            for (const [p, w] of [[a, wa * s], [b, -wb * s]]) {
              p.x += w * ox;
              p.y += w * oy;
              p.vx += (w * ox) / h;
              p.vy += (w * oy) / h;
            }
          }
          if (!off) break;
        }
      }
      function steady(stiff) {
        const near = stiff.length > 6 ? 1e-3 : 1e-10;
        for (let turn = 0; turn < (stiff.length > 6 ? 12 : 30); turn++) {
          let off = 0;
          for (const l of stiff) {
            const { a, b } = l;
            const [dx, dy] = [b.x - a.x, b.y - a.y];
            const d2 = dx * dx + dy * dy || 1e-9;
            const rate = (b.vx - a.vx) * dx + (b.vy - a.vy) * dy;
            if (l.type === "rope" && (d2 < l.length * l.length * (1 - 1e-6) || rate <= 0)) continue;
            if (Math.abs(rate) < near) continue;
            off = Math.max(off, Math.abs(rate));
            const [wa, wb] = [weight(a), weight(b)];
            const s = rate / (d2 * (wa + wb));
            a.vx += wa * s * dx;
            a.vy += wa * s * dy;
            b.vx -= wb * s * dx;
            b.vy -= wb * s * dy;
          }
          if (off < near * 10) break;
        }
      }
      function edges(b, h) {
        const e = b.bounce ?? opt.bounce;
        const slow = 2.5 * Math.abs(opt.gravity) * h;
        const meet = (at, v, limit, side) => {
          const past = (at - limit) * side;
          if (past >= 0) return [at, v];
          if (v * side >= 0) return [limit, v];
          const back = -v * e;
          return Math.abs(back) <= slow ? [limit, 0] : [limit - past * side * e, back];
        };
        if (opt.floor !== null) [b.y, b.vy] = meet(b.y, b.vy, opt.floor + b.r, 1);
        if (opt.ceiling !== null) [b.y, b.vy] = meet(b.y, b.vy, opt.ceiling - b.r, -1);
        if (opt.left !== null) [b.x, b.vx] = meet(b.x, b.vx, opt.left + b.r, 1);
        if (opt.right !== null) [b.x, b.vx] = meet(b.x, b.vx, opt.right - b.r, -1);
      }
      /** From left to right, so that each only looks at those it can reach: hundreds of particles stay quick. */
      function collide(hard) {
        for (let i = 1; i < hard.length; i++) {
          const it = hard[i];
          let j = i - 1;
          for (; j >= 0 && hard[j].x - hard[j].r > it.x - it.r; j--) hard[j + 1] = hard[j];
          hard[j + 1] = it;
        }
        for (let i = 0; i < hard.length; i++) {
          const a = hard[i];
          for (let j = i + 1; j < hard.length && hard[j].x - hard[j].r < a.x + a.r; j++) {
            const b = hard[j];
            if (Math.abs(b.y - a.y) > a.r + b.r) continue;
            const [wa, wb] = [weight(a), weight(b)];
            if (!(wa + wb)) continue;
            const [dx, dy] = [b.x - a.x, b.y - a.y];
            const d = Math.hypot(dx, dy) || 1e-9;
            const deep = a.r + b.r - d;
            if (deep <= 0) continue;
            const [ux, uy] = [dx / d, dy / d];
            const rate = (b.vx - a.vx) * ux + (b.vy - a.vy) * uy;
            if (rate < 0) {
              const s = (-(1 + Math.min(a.bounce ?? opt.bounce, b.bounce ?? opt.bounce)) * rate) / (wa + wb);
              a.vx -= wa * s * ux;
              a.vy -= wa * s * uy;
              b.vx += wb * s * ux;
              b.vy += wb * s * uy;
            }
            const s = deep / (wa + wb);
            a.x -= wa * s * ux;
            a.y -= wa * s * uy;
            b.x += wb * s * ux;
            b.y += wb * s * uy;
          }
        }
      }
      function step(dt) {
        const sub = links.length || forces.length ? FINE : PLAIN;
        const h = dt / sub;
        const stiff = links.filter(holds);
        const hard = opt.collide ? bodies.filter((b) => b.r > 0) : [];
        for (let s = 0; s < sub; s++) {
          pull();
          for (const l of links) if (l.a) [l.ox, l.oy] = [l.b.x - l.a.x, l.b.y - l.a.y];
          for (const b of bodies) {
            if (still(b)) {
              if (b.held) b.vx = b.vy = 0;
              else [b.x, b.y] = [b.x + b.vx * h, b.y + b.vy * h]; // fixed: moved only by the speed the script gives it
              continue;
            }
            b.vx += (b.fx / b.mass) * (h / 2);
            b.vy += (b.fy / b.mass) * (h / 2);
            b.x += b.vx * h;
            b.y += b.vy * h;
          }
          if (stiff.length) hold(h, stiff);
          clock += h;
          pull();
          for (const b of bodies) {
            if (still(b)) continue;
            b.vx += (b.fx / b.mass) * (h / 2);
            b.vy += (b.fy / b.mass) * (h / 2);
          }
          if (stiff.length) steady(stiff);
          if (hard.length > 1) collide(hard);
          for (const b of bodies) if (!still(b)) edges(b, h);
        }
      }
      function energy() {
        const out = { kinetic: 0, height: 0, spring: 0, total: 0 };
        for (const b of bodies) {
          if (b.fixed) continue;
          out.kinetic += (b.mass * (b.vx * b.vx + b.vy * b.vy)) / 2;
          out.height += b.mass * opt.gravity * (b.y - (opt.floor ?? 0) - (opt.floor === null ? 0 : b.r));
        }
        for (const l of links) if (l.type === "spring") out.spring += (l.k * (apart(l.a, l.b) - l.length) ** 2) / 2;
        out.total = out.kinetic + out.height + out.spring;
        return out;
      }
      const world = {
        body,
        spring: (a, b, l) => link("spring", a, b, l),
        rod: (a, b, l) => link("rod", a, b, l),
        rope,
        force: (fn) => {
          if (typeof fn !== "function") throw new TypeError("force() needs a function of a body that gives [fx, fy].");
          forces.push(fn);
        },
        energy,
      };
      return { world, opt, bodies, links, step };
    }

    return { seeded, chances, widen, integral, bins, judge, judgeSeen, compare, along, nearest, pickSpot, makeWorld };
  })();

  /* COPY: every word the kit itself says to a student. The rest comes from the lab's data. */
  const COPY = {
    start: "Start", pause: "Pause", goOn: "Go on", again: "Again", showMe: "Show me", next: "Next",
    step: "One small step", slow: "Slow motion", reset: "Put everything back",
    guess: "Your guess", drawHere: "Draw your line here", read: "Read the curves", body: "Take hold of it", now: "now", before: "before",
    was: (x) => `was ${x}`,
    aim: (lo, hi) => (lo === hi ? `aim for ${lo}` : `aim for ${lo} to ${hi}`),
    dragFlag: (go) => `Drag the yellow marker to where you think it ends up, then press ${go}.`,
    slideGuess: (go) => `Set your guess, then press ${go}.`,
    drawGuess: (go) => `Draw it with your finger or the mouse, then press ${go}.`,
    guessed: (g, t) => `You said ${g}, and it's ${t}.`,
    came: (t) => `It's ${t}.`,
    drewClose: "Your line stays close to it all the way.",
    drew: (at, g, t) => `You were furthest off at ${at}: you drew ${g}, and it's ${t}.`,
    low: (x, gap, along) => `${x} is ${gap} too ${along === "x" ? "far left" : "low"}.`,
    high: (x, gap, along) => `${x} is ${gap} too ${along === "x" ? "far right" : "high"}.`,
    hit: (x) => `${x}. That's it.`,
  };
  /** The two little pictures on the clock's buttons. */
  const ICON = {
    pause: "M5 3.5v9M11 3.5v9", play: "M5 3.2 12.5 8 5 12.8Z", step: "M3.5 3.5 9 8l-5.5 4.5ZM12 3.5v9",
    back: "M3.2 6.2h6.3a3.6 3.6 0 0 1 0 7.2H5.6M5.9 3.4 3 6.2 5.9 9",
  };

  const r2 = (n) => Math.round(n * 100) / 100;
  const withUnit = (text, unit) => (!unit ? text : MONEY.test(unit) ? (text.startsWith("-") ? `-${unit}${text.slice(1)}` : unit + text) : TIGHT.test(unit) ? text + unit : `${text} ${unit}`);
  /** How far apart two values are: between 43% and 15% there are 28 points, not 28%. */
  const gapOf = (text, unit) => (unit === "%" ? `${text.replace(/%$/, "")} points` : text);
  /** A number as the lab's data has it, to all its decimals: 0.58, 20. */
  const asWritten = (n) => P.fmt(n, P.decimalsOf(Math.abs(n)));
  /** "time (s)" is measured in "s". */
  const unitOf = (name) => /\(([^()]{1,16})\)\s*$/.exec(String(name ?? ""))?.[1] ?? null;

  function build(host, spec) {
    const { make, tex } = host;
    const data = spec.data;
    const deep = data.stage === "3d";
    // The kit's own controls (its clock, the guess) are listed in the data so the server knows them (lib/widgets/schemas.ts);
    // here the kit makes them itself.
    const listOf = (list) => (list ?? []).filter((c) => !c.kit);
    const ownControls = listOf(data.controls);
    const ownReadouts = listOf(data.readouts);
    const clock = !deep && data.clock ? data.clock : null;
    const predict = !deep && data.predict ? data.predict : null;
    const goals = deep ? [] : (data.goals ?? []);
    const taken = new Set([...ownControls, ...ownReadouts].map((c) => c.id));
    /** A state of the kit's own, unless the lab has a control of that name. */
    const kitState = (name, value) => { if (!taken.has(name)) host.state({ [name]: value }); };

    /* ---------- the page ---------- */

    const svgEl = (tag, attrs) => {
      const el = document.createElementNS(SVG, tag);
      if (attrs) apply(el, attrs);
      return el;
    };
    function apply(el, attrs) {
      const had = el.__had ?? (el.__had = Object.create(null));
      for (const k in attrs) {
        const value = attrs[k] === null || attrs[k] === undefined ? null : String(attrs[k]);
        if (had[k] === value) continue;
        if (value === null) el.removeAttribute(k);
        else el.setAttribute(k, value);
        had[k] = value;
      }
    }
    const icon = (name) => {
      const el = svgEl("svg", { class: "icon", viewBox: "0 0 16 16", "aria-hidden": "true" });
      el.append(svgEl("path", { d: ICON[name] }));
      return el;
    };
    const svg = svgEl("svg", { class: "drawing", role: "img", "aria-label": spec.title });
    const defs = svgEl("defs");
    const sheets = svgEl("g", { class: "sheets" });
    const scene = svgEl("g", { class: "scene" });
    const goalLayer = svgEl("g", { class: "goals" });
    const guessLayer = svgEl("g", { class: "guess" });
    const handleLayer = svgEl("g", { class: "handles" });
    const readLayer = svgEl("g", { class: "reading" });
    svg.append(defs, sheets, goalLayer, scene, guessLayer, handleLayer, readLayer);

    /**
     * The drawing, and beside it the graph when the lab has one. A pane is a white sheet with its own scale: `base` is the
     * range the lab asked for, `view` what shows of it now, `box` where the lab's area is and `sheet` the paper around it.
     */
    const pane = (id, base, aspect, axes) => {
      const n = id === "graph" ? 1 : 0;
      const clip = svgEl("clipPath", { id: `kit-sheet-${n}` });
      const sheetRect = svgEl("rect");
      clip.append(sheetRect);
      // Two edges for shapes: shapes may stick out a little (a ball resting on the ground), curves stop at the axes.
      const curveClip = svgEl("clipPath", { id: `kit-curves-${n}` });
      const curveRect = svgEl("rect");
      curveClip.append(curveRect);
      defs.append(clip, curveClip);
      const paper = svgEl("rect", { class: "paper" });
      sheets.append(paper);
      return {
        id, n, base, view: base, aspect, axes, free: aspect !== null, sheetRect, curveRect, paper,
        box: { left: 0, top: 0, width: 1, height: 1 }, sheet: { left: 0, top: 0, width: 1, height: 1 }, scale: P.makeScale(base, { left: 0, top: 0, width: 1, height: 1 }),
      };
    };
    const view = data.view ?? { x: [0, 1], y: [0, 1], aspect: 1 }; // a 3D lab has none
    const mainPane = pane("drawing", { x: view.x, y: view.y }, view.aspect ?? null, null);
    const graphPane = !deep && data.graph ? pane("graph", { x: data.graph.x, y: data.graph.y }, 1.7, { x: data.graph.names?.[0], y: data.graph.names?.[1] }) : null;
    const panes = graphPane ? [mainPane, graphPane] : [mainPane];

    // A 3D lab draws on the 3D stage (stage3d.js) instead of the SVG; everything else here is the same for both.
    const stage = deep ? make("div", "stage deep") : make("div", "stage", svg);
    const panel = make("aside", "panel");
    const task = predict || goals.length ? make("section", "task") : null;
    const main = make("main", deep ? "lab in-3d" : "lab", task, stage, panel);

    /* ---------- controls ---------- */

    const values = Object.create(null);
    const controls = new Map();
    const listeners = new Map();
    const known = (map, what) => (map.size ? `The ${what} are: ${[...map.keys()].join(", ")}.` : `This lab has no ${what}.`);
    /** Sliders that the script puts on the drawing (grip) leave the panel: the control sits on the thing it changes. */
    const gripped = new Set(deep ? [] : [...String(data.script).matchAll(/\bgrip\(\s*(["'`])([^"'`]*)\1/g)].map((m) => m[2]));

    /** One of our sliders: a native range input in our look, a mark where it started and one where it was before the last change. */
    function makeSlider(c, name, hear) {
      const input = make("input");
      Object.assign(input, { type: "range", min: c.min, max: c.max, step: c.step, value: c.value ?? c.min });
      const out = make("output");
      const first = make("i", "tick first");
      const before = make("i", "tick before");
      const rail = make("span", "rail", first, before, input);
      const el = make("label", "control slider", make("span", "head", name, out), rail);
      const digits = P.decimalsOf(c.step);
      const share = (x) => (c.max > c.min ? (x - c.min) / (c.max - c.min) : 0);
      const say = (x) => withUnit(P.fmt(x, digits), c.unit);
      const low = !(c.min < 0 && c.max > 0);
      rail.classList.toggle("low", low);
      rail.style.setProperty("--zero", low ? 0 : share(0));
      if (typeof c.value === "number") first.style.setProperty("--at", share(c.value));
      const show = (x) => {
        input.value = x;
        rail.style.setProperty("--now", share(x));
        out.textContent = say(x);
        input.setAttribute("aria-valuetext", say(x));
        first.classList.toggle("on", typeof c.value === "number" && Math.abs(x - c.value) > c.step / 2);
      };
      // A press ends when the hand lets go, wherever that is, and also when it moved nothing: then no "change" comes.
      let pressed = false;
      const letGo = () => {
        el.classList.remove("held");
        if (pressed) hear.end?.();
        pressed = false;
      };
      input.addEventListener("pointerdown", () => { pressed = true; el.classList.add("held"); hear.start?.(); });
      for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, () => { if (pressed) host.frame(letGo); }, true);
      input.addEventListener("input", () => hear.move(Number(input.value)));
      input.addEventListener("change", () => (pressed ? letGo() : hear.keys?.()));
      // Twice on the knob puts it back where it started.
      input.addEventListener("dblclick", () => { if (typeof c.value === "number") { hear.start?.(); hear.move(c.value); hear.end?.(); } });
      const was = (x) => {
        before.classList.toggle("on", x !== null);
        if (x !== null) before.style.setProperty("--at", share(x));
        first.classList.toggle("covered", x !== null && typeof c.value === "number" && Math.abs(x - c.value) < c.step / 2);
      };
      return { el, input, out, rail, show, say, was, share };
    }

    const buttons = ownControls.filter((c) => c.type === "button");
    for (const c of ownControls) {
      const name = make("span", "name");
      tex(name, c.label);
      if (c.type === "slider") {
        values[c.id] = c.value;
        const say = (x) => withUnit(P.fmt(x, P.decimalsOf(c.step)), c.unit);
        if (gripped.has(c.id)) {
          controls.set(c.id, { c, say, set: (x) => (values[c.id] = P.snap(x, c.min, c.max, c.step)) });
          continue;
        }
        const s = makeSlider(c, name, {
          start: () => begin(c.id),
          move: (x) => { begin(c.id, true); values[c.id] = x; s.show(x); changed(c.id); },
          end: () => release(),
          keys: () => settleSoon(),
        });
        s.show(c.value);
        panel.append(s.el);
        controls.set(c.id, { c, el: s.el, say, slider: s, set: (x) => { values[c.id] = P.snap(x, c.min, c.max, c.step); s.show(values[c.id]); } });
      } else if (c.type === "toggle") {
        const input = make("input");
        Object.assign(input, { type: "checkbox", checked: c.value });
        input.setAttribute("role", "switch");
        values[c.id] = c.value;
        input.addEventListener("change", () => {
          begin(c.id);
          values[c.id] = input.checked;
          changed(c.id);
          release();
        });
        const el = make("label", "control toggle", input, make("span", "track"), name);
        panel.append(el);
        controls.set(c.id, { c, el, set: (x) => (values[c.id] = input.checked = !!x) });
      } else if (c.type === "button") {
        // The first button is the way on, unless the lab's clock has one.
        const button = make("button", `control button${!clock && !predict && c === buttons[0] ? " first" : ""}`, name);
        button.type = "button";
        values[c.id] = 0;
        const press = () => {
          values[c.id]++;
          changed(c.id);
          // What it starts is there to be seen, also when the lab was paused. A lab with a clock has its own way on, "Go on".
          if (!clock && status === "paused") pause(false);
        };
        button.addEventListener("click", () => {
          acted = true;
          press();
          if (!moving()) settle();
        });
        panel.append(button);
        controls.set(c.id, { c, el: button, set: () => { throw new Error(`set("${c.id}"): a button has nothing to set. Keep what it starts in a variable of the script.`); } });
        // Every button is an action: his `call` presses it as the student would.
        host.action(c.id, () => {
          if (dead) return;
          landGlide();
          press();
        });
      } else if (c.type === "handle") {
        values[c.id] = { x: c.x, y: c.y };
        const snapTo = (r, n) => (c.snap ? P.clamp(Number((Math.round(n / c.snap) * c.snap).toPrecision(12)), r[0], r[1]) : n);
        const put = (x, y) => {
          const at = P.inside(c.area, x, y);
          return { x: snapTo(c.area.x, at.x), y: snapTo(c.area.y, at.y) };
        };
        controls.set(c.id, { c, put, set: (x, y) => (values[c.id] = put(...take(`set("${c.id}")`, [x, y], 2).nums)) });
      }
    }
    const handles = ownControls.filter((c) => c.type === "handle");

    /** What the runs of the clock depend on: the controls that start() and loop() read. */
    const readByRun = new Set();
    let inRun = false;
    /** The script reads its controls from here: v.speed. Asking for one that isn't there is an error that says which there are. */
    const v = new Proxy(values, {
      get(target, key) {
        if (inRun && typeof key === "string") readByRun.add(key);
        if (typeof key !== "string" || key in target || ASKED.has(key)) return target[key];
        throw new Error(`v.${key}: there is no control "${key}". ${known(controls, "controls")}`);
      },
      set(_, key, value) {
        set(key, value);
        return true;
      },
    });

    /* ---------- readouts ---------- */

    const readouts = new Map();
    if (ownReadouts.length) {
      const list = make("dl", "readouts");
      for (const r of ownReadouts) {
        const name = make("dt");
        tex(name, r.label);
        const value = make("span", "value", "–");
        const unit = r.unit ? make("span", MONEY.test(r.unit) ? "unit money" : TIGHT.test(r.unit) ? "unit tight" : "unit", r.unit) : null;
        const was = make("span", "was");
        const row = make("div", null, name, MONEY.test(r.unit ?? "") ? make("dd", null, unit, value, was) : make("dd", null, value, unit, was));
        row.className = "empty";
        list.append(row);
        // A readout may share its control's id (v.speed, show("speed")); as a state it is then "speed_shown".
        const state = ownControls.some((c) => c.id === r.id) ? `${r.id}_shown` : r.id;
        readouts.set(r.id, { r, el: value, row, wasEl: was, last: "–", raw: undefined, state, say: (x) => withUnit(P.fmt(x, r.digits ?? undefined), r.unit) });
      }
      panel.append(list);
    }
    /** What a readout says waits for the guess. Without a clock everything the lab works out is there already, so they all wait. */
    const masked = (r) => !!predict && !revealed && (predict.of === r.r.id || !clock);
    const writeReadout = (r) => {
      const text = masked(r) ? "?" : r.last;
      if (r.el.textContent !== text) r.el.textContent = text;
      r.row.classList.toggle("empty", text === "–");
    };
    /** What a readout said before the last change, small beside it, while it says something else now. */
    function writeWas() {
      for (const [id, r] of readouts) {
        const old = trace?.readouts?.[id];
        const text = !masked(r) && old !== undefined && old !== "–" && old !== r.last && !moving() ? COPY.was(old) : "";
        if (r.wasEl.textContent !== text) r.wasEl.textContent = text;
      }
    }

    /** The number behind a name of the data: a readout's as the script gave it, or a slider's. */
    const numberOf = (id) => (readouts.has(id) ? readouts.get(id).raw : values[id]);
    const sayNumber = (id, x) => (readouts.get(id)?.say ?? controls.get(id)?.say ?? ((n) => P.fmt(n)))(x);

    /* ---------- the clock's buttons, and the way back to the start values ---------- */

    const quiet = (name, label, press) => {
      const b = make("button", "tool");
      b.type = "button";
      b.append(icon(name));
      b.title = label;
      b.setAttribute("aria-label", label);
      b.addEventListener("click", press);
      return b;
    };
    const runs = clock || predict;
    const go = runs ? make("button", "control button go first") : null;
    const goWords = new Map();
    if (go) {
      go.type = "button";
      const words = clock ? [["still", clock.label || COPY.start], ["running", COPY.pause], ["paused", COPY.goOn], ["over", COPY.again]] : [["still", predict.label || COPY.showMe]];
      const stack = make("span", "stack");
      for (const [when, text] of words) {
        const el = make("span");
        tex(el, text);
        goWords.set(when, el);
        stack.append(el);
      }
      go.append(stack);
      go.addEventListener("click", () => (status === "running" ? pause(true) : run("student")));
    }
    const runWord = clock ? clock.label || COPY.start : predict?.label || COPY.showMe;
    const pauseTool = clock || deep ? null : quiet("pause", COPY.pause, () => pause(status !== "paused"));
    const stepTool = deep ? null : quiet("step", COPY.step, () => oneStep("student"));
    const slowTool = deep ? null : make("button", "tool words", "¼×");
    if (slowTool) {
      slowTool.type = "button";
      slowTool.title = COPY.slow;
      slowTool.setAttribute("aria-label", COPY.slow);
      slowTool.setAttribute("aria-pressed", "false");
      slowTool.addEventListener("click", () => setSlow(!slow));
    }
    const tools = deep ? null : make("div", "tools", go, pauseTool, stepTool, slowTool);
    if (tools) panel.prepend(tools);
    const resetTool = deep || !ownControls.some((c) => c.type !== "button") ? null : quiet("back", COPY.reset, () => putBack());
    if (resetTool) {
      resetTool.classList.add("reset", "off");
    }

    /* ---------- the guess and the goals ---------- */

    let revealed = !predict;
    /** Which one they are on: "guess", or the goal's number. */
    let asking = predict ? "guess" : goals.length ? 0 : null;
    const guess = { value: null, line: null, ready: false };
    const drawn = predict?.draw ?? null;
    const guessPane = drawn && graphPane && new RegExp(`\\btrack\\(\\s*(["'\`])${drawn.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\1`).test(data.script) ? graphPane : mainPane;
    const guessSlider = predict?.of && !predict.along
      ? makeSlider({ min: predict.range[0], max: predict.range[1], step: predict.step, value: null, unit: null }, make("span", "name", COPY.guess), { move: (x) => setGuess(x), end: () => { if (guess.value === null) setGuess(Number(guessSlider.input.value)); } }) : null;
    if (guessSlider) guessSlider.el.append(make("span", "ends", ...predict.range.map((n) => make("span", null, withUnit(asWritten(n), readouts.get(predict.of)?.r.unit)))));
    let askEls = [];
    /** Where the kit says something: {advice, answer}. */
    let said = null;
    const askWords = () => (drawn ? COPY.drawGuess : predict.along ? COPY.dragFlag : COPY.slideGuess)(runWord);
    let nextButton = null;
    let far = null;
    if (task) {
      const all = [...(predict ? [predict] : []), ...goals];
      askEls = all.map((q) => {
        const p = make("p", "ask");
        tex(p, q.ask);
        return p;
      });
      // Two places for what is said, each with room for its longest text from the start, so the drawing doesn't move when it
      // is said: a line of advice under the question, and the answer, which under the drawing takes the question's place.
      const place = (name) => {
        const el = make("p", "said");
        el.setAttribute("aria-live", "polite");
        return { el, box: make("div", `stack says ${name}`, el), spare: (text) => { const p = make("p", "said"); tex(p, text); return p; } };
      };
      said = { advice: place("advice"), answer: place("answer") };
      const reserve = (where, text) => said[where].box.append(said[where].spare(text));
      if (predict) {
        reserve("advice", askWords());
        reserve("answer", `${drawn ? COPY.drew("0000 000", "0000", "0000") : COPY.guessed("000.0 000", "000.0 000")} ${predict.why}`);
      }
      for (const g of goals) {
        if (g.hint) reserve("advice", g.hint);
        reserve("advice", `${COPY.low("000.0 000", "000.0 000", g.along)} ${g.low ?? ""}`);
        reserve("advice", `${COPY.high("000.0 000", "000.0 000", g.along)} ${g.high ?? ""}`);
        reserve("answer", `${COPY.hit("000.0 000")} ${g.why}`);
      }
      nextButton = goals.length + (predict ? 1 : 0) > 1 ? make("button", "tool words next-one off", COPY.next) : null;
      if (nextButton) {
        nextButton.type = "button";
        nextButton.addEventListener("click", () => nextAsk());
      }
      far = goals.length > 1 ? make("div", "far", ...goals.map(() => make("span"))) : null;
      task.append(...[make("div", "stack asks", ...askEls), far, guessSlider?.el, said.advice.box, said.answer.box, nextButton].filter(Boolean));
      const own = [];
      if (predict) own.push({ id: "guess", when: null, note: "{guess_said}" });
      goals.forEach((_, i) => own.push({ id: i ? `goal${i + 1}` : "goal", when: null, note: "{goal_said}" }));
      if (goals.length) own.push({ id: "stuck", when: null, note: "{goal_said}" });
      host.marks(own);
    }
    /** `answer`: it came out, or they are there. Anything else is advice on the way. */
    const say = (text, how = "", answer = false) => {
      if (!said) return;
      task.classList.toggle("answered", answer);
      for (const [name, { el }] of Object.entries(said)) {
        const on = (name === "answer") === answer;
        el.className = on ? `said on ${how}` : "said";
        tex(el, on ? text : "");
      }
      // Where not everything fits (`tight`), what is said comes into sight.
      if (how !== "hint" && main.classList.contains("tight")) task.scrollIntoView({ block: "nearest", behavior: "smooth" });
    };
    function showAsk() {
      if (!task) return;
      const at = asking === "guess" ? 0 : asking + (predict ? 1 : 0);
      askEls.forEach((el, i) => el.classList.toggle("on", i === at));
      if (asking === "guess") say(askWords(), "hint");
      else {
        const g = goals[asking];
        say(g.hint ?? "", "hint");
        // What to bring it to stands under the number itself, unless it is a place in the drawing.
        for (const [id, r] of readouts) {
          r.aim?.remove();
          r.aim = id === g.of && !g.along ? make("span", "aim", COPY.aim(asWritten(g.between[0]), withUnit(asWritten(g.between[1]), r.r.unit))) : null;
          if (r.aim) r.row.append(r.aim);
        }
        [...(far?.children ?? [])].forEach((el, i) => el.classList.toggle("now", i === asking));
      }
      nextButton?.classList.add("off");
    }
    function nextAsk() {
      asking = asking === "guess" ? 0 : asking + 1;
      tries = [];
      judged = goals[asking] ? numberOf(goals[asking].of) : undefined;
      showAsk();
      tellAsk();
      redraw();
    }
    const tellAsk = () => {
      if (goals.length) {
        kitState("tries", tries.length);
        kitState("reached", goals.filter((g) => g.done).length);
      }
    };

    function setGuess(x) {
      if (revealed) return;
      guess.value = P.snap(x, predict.range[0], predict.range[1], predict.step);
      guess.ready = true;
      guessSlider?.show(guess.value);
      if (guessSlider) guessSlider.out.textContent = sayNumber(predict.of, guess.value);
      guessSlider?.el.classList.remove("unset");
      kitState("guess", guess.value);
      showGo();
      redraw();
    }

    /**
     * The question is about the lab as it was written, and so is the reason they read afterwards: until they have guessed,
     * what would change it waits, grey, and the guess is the one thing to take hold of.
     */
    let locked = false;
    function lock(on) {
      locked = on;
      main.classList.toggle("waiting", on);
      for (const { c, el } of controls.values()) {
        const input = c.type === "button" ? null : el?.querySelector("input");
        if (input) input.disabled = on;
      }
      for (const { g } of knobs.values()) {
        g.setAttribute("aria-disabled", String(on));
        g.setAttribute("tabindex", on ? -1 : 0);
      }
    }

    /** What came, beside what they said: in the drawing, in words, and to him. */
    function reveal() {
      if (revealed) return;
      revealed = true;
      for (const r of readouts.values()) writeReadout(r);
      if (!clock) go.classList.add("off");
      if (drawn && !clock) {
        // The curve draws itself from left to right over their line.
        sweep = { from: performance.now(), k: 0 };
        sweepOn();
      } else tellGuess();
      redraw();
    }
    const clip = (text, n) => (text.length > n ? `${text.slice(0, n - 1)}…` : text);
    /** How the lab stood when it opened: the case its question is about. */
    let opening = "";
    const caseOf = (all) => JSON.stringify(ownControls.filter((c) => c.type !== "button").map((c) => all[c.id]));
    function tellGuess() {
      // Only now: a control moved while the curve still draws itself would change what their line is held against.
      lock(false);
      // The reason was written for that case. After he has set another one it may be false, so then only the numbers are said.
      const why = caseOf((clock && runSettings) || settings()) === opening ? predict.why : "";
      const q = clip(predict.ask, 70);
      let words = "";
      let note = "";
      let close = false;
      if (drawn) {
        const truth = curveNamed(drawn);
        const result = truth && guess.line ? pure.compare(guessPoints(), truth) : null;
        if (result) {
          const span = guessPane.base.y[1] - guessPane.base.y[0];
          close = result.mean / span < 0.05;
          const unit = unitOf(guessPane.axes?.x);
          const tall = unitOf(guessPane.axes?.y);
          const [gx, gy, ty] = [withUnit(P.fmt(result.worst.x), unit), withUnit(P.fmt(result.worst.guess), tall), withUnit(P.fmt(result.worst.truth), tall)];
          guess.worst = result.worst;
          guess.off = result.mean;
          words = close ? COPY.drewClose : COPY.drew(gx, gy, ty);
          const pts = guessPoints();
          const ends = [pts[0], pts.at(-1)];
          note = `They drew "${drawn}": ${close ? "close all the way" : `furthest off at ${gx}, ${gy} where it is ${ty}`}. Theirs goes from ${P.fmt(ends[0][1])} to ${P.fmt(ends[1][1])}, the real one from ${P.fmt(truth(ends[0][0]))} to ${P.fmt(truth(ends[1][0]))}.`;
          kitState("guess_off", result.mean);
        }
      } else {
        const truth = numberOf(predict.of);
        if (typeof truth === "number" && Number.isFinite(truth)) {
          guess.truth = truth;
          const said = sayNumber(predict.of, truth);
          words = COPY.came(said);
          note = `"${q}": it came out at ${said}, and they made no guess.`;
          if (guess.value !== null) {
            const off = guess.value - truth;
            close = Math.abs(off) <= (predict.range[1] - predict.range[0]) * 0.04;
            words = COPY.guessed(sayNumber(predict.of, guess.value), said);
            note = `Their guess for "${q}": ${sayNumber(predict.of, guess.value)}. It came out at ${said}, so ${close ? "they were about right" : `they were ${gapOf(sayNumber(predict.of, Math.abs(off)), readouts.get(predict.of)?.r.unit)} too ${off > 0 ? "high" : "low"}`}.`;
            kitState("guess_off", off);
          }
        }
      }
      say(`${words} ${why}`.trim(), close ? "good come" : "come", true);
      kitState("guess_said", clip(note, 199));
      host.mark("guess");
      if (goals.length) nextButton?.classList.remove("off");
      judged = goals.length ? numberOf(goals[0].of) : undefined;
      if (guessSlider) {
        guessSlider.input.disabled = true;
        if (guess.truth !== undefined) {
          guessSlider.rail.append(make("i", "truth"));
          guessSlider.rail.style.setProperty("--truth", P.clamp(guessSlider.share(guess.truth), 0, 1));
          guessSlider.rail.classList.add("told");
        }
      }
    }

    let tries = [];
    /** Something they did may have changed the goal's number: it is judged once it stands still. */
    let acted = false;
    let judged;
    let steadyFor = 0;
    const settingsNow = () => ownControls.filter((c) => c.type !== "button").map((c) => {
      const x = values[c.id];
      return `${c.id} ${c.type === "handle" ? `(${P.fmt(x.x)}, ${P.fmt(x.y)})` : c.type === "slider" ? controls.get(c.id).say(x) : x ? "on" : "off"}`;
    }).join(", ");
    function settle() {
      if (typeof asking !== "number" || !acted || gesture || goals[asking].done) return;
      const g = goals[asking];
      const x = numberOf(g.of);
      if (typeof x !== "number" || !Number.isFinite(x) || (!clock && x === judged)) return;
      acted = false;
      judged = x;
      const how = pure.judgeSeen(x, g.between, readouts.has(g.of) ? readouts.get(g.of).r.digits : undefined);
      const text = sayNumber(g.of, x);
      tries.push({ x, how, text });
      const list = tries.slice(-6).map((t) => t.text).join(", ");
      const q = clip(g.ask, 80);
      if (how === "hit") {
        g.done = true;
        say(`${COPY.hit(text)} ${g.why}`, "good come", true);
        far?.children[asking]?.classList.add("done");
        kitState("goal_said", clip(`They reached "${q}" on try ${tries.length}: ${list}. With ${settingsNow()}.`, 199));
        if (asking < goals.length - 1) nextButton?.classList.remove("off");
        tellAsk();
        host.mark(asking ? `goal${asking + 1}` : "goal");
      } else {
        const gap = gapOf(sayNumber(g.of, how === "low" ? g.between[0] - x : x - g.between[1]), readouts.get(g.of)?.r.unit ?? controls.get(g.of)?.c.unit);
        say(`${COPY[how](text, gap, g.along)} ${g[how] ?? ""}`.trim(), "miss come");
        tellAsk();
        if (tries.length % 3 === 0) {
          const ways = new Set(tries.map((t) => t.how));
          kitState("goal_said", clip(`${tries.length} tries at "${q}" and not there: ${list}${ways.size === 1 ? `, all too ${how}` : ""}. Now ${settingsNow()}.`, 199));
          host.mark("stuck");
        }
      }
    }

    const hasPanel = panel.childElementCount > 0;
    if (!hasPanel) panel.remove();
    if (resetTool) stage.append(resetTool);
    document.body.append(main);
    if (deep && !STAGE_3D) throw new Error("The 3D kit didn't load.");
    const three = deep ? STAGE_3D(host, spec, { stage, redraw: () => redraw(), loop: () => api.loop(), die: (e) => die(e), guarded: (fn, ...a) => guarded(fn, ...a), phase: () => phase, v }) : null;

    /* ---------- size ---------- */

    let size = { width: 0, height: 0 };
    let rem = 16;
    let lastRem = 16;

    const pen = document.createElement("canvas").getContext("2d");
    const family = getComputedStyle(document.documentElement).getPropertyValue("--font-body").trim() || "sans-serif";
    const widths = new Map();
    /** How wide words are, in the drawing's pixels. */
    function widthOf(words, px, weight = 400) {
      const key = `${weight}|${words}`;
      let w = widths.get(key);
      if (w === undefined) {
        pen.font = `${weight} 100px ${family}`;
        w = pen.measureText(words).width / 100;
        widths.set(key, w);
      }
      return w * px;
    }

    /** The room around a pane's own area for the numbers and names on its axes. A drawing without axes only gets a mat. */
    function marginsOf(p, height) {
      if (!p.axes) {
        // Beside a graph of the same heights it keeps the graph's margins, so a thing and its curve are level.
        const g = linked() ? marginsOf(graphPane, height) : null;
        return { left: 0.7 * rem, right: 0.7 * rem, top: g?.top ?? 0.7 * rem, bottom: g?.bottom ?? 0.7 * rem };
      }
      const o = p.axes;
      if (o.ticks === false) return { left: 1 * rem, right: 1 * rem, top: (o.y ? 1.9 : 0.8) * rem, bottom: (o.x ? 1.7 : 0.8) * rem };
      const ys = P.niceTicks(p.base.y[0], p.base.y[1], ticksFor(height - 3.5 * rem, 2.3));
      const digits = P.decimalsOf(ys.step);
      const widest = Math.max(0, ...ys.ticks.map((t) => widthOf(P.fmt(t, digits), 0.8 * rem)));
      return { left: widest + 1.1 * rem, right: 1.15 * rem, top: (o.y ? 2 : 0.9) * rem, bottom: (o.x ? 2.95 : 1.6) * rem };
    }
    const ticksFor = (px, each) => P.clamp(Math.floor(px / (each * rem)), 2, 10);

    /** A pane in a room: how big its own area comes out, and how much of the world it shows. `tall`: as tall as the room, however narrow. */
    function fitIn(p, w, h, tall = false) {
      const m = marginsOf(p, h);
      let iw = Math.max(10, w - m.left - m.right);
      let ih = Math.max(10, h - m.top - m.bottom);
      const own = p.free ? p.aspect : (p.base.x[1] - p.base.x[0]) / (p.base.y[1] - p.base.y[0]);
      // Axes that scale apart take the room there is; a drawing at one scale shows more of its world beside it when it has axes
      // to say what that is, and is a picture of its own shape when it hasn't.
      const [lo, hi] = p.free ? [own / 2.2, own * (p.id === "graph" ? 3 : 2.6)] : p.axes ? [own / 1.35, own * 1.5] : [own, own];
      if (iw / ih > hi) iw = ih * hi;
      if (iw / ih < lo && !tall) ih = iw / lo;
      const shown = p.free || !p.axes ? p.base : pure.widen(p.base, iw / ih);
      const sx = iw / (shown.x[1] - shown.x[0]);
      const sy = ih / (shown.y[1] - shown.y[0]);
      return { m, iw, ih, view: shown, area: (sx * sy * (p.base.x[1] - p.base.x[0]) * (p.base.y[1] - p.base.y[0])) / (1 + 0.35 * Math.abs(Math.log(iw / ih / own))) };
    }
    const linked = () => graphPane && mainPane.base.y[0] === graphPane.base.y[0] && mainPane.base.y[1] === graphPane.base.y[1];

    /** Where the sheets go in a stage of this size, the best way there is. */
    function arrange(w, h) {
      const place = (fit, left, top) => ({ ...fit, left, top, w: fit.iw + fit.m.left + fit.m.right, h: fit.ih + fit.m.top + fit.m.bottom });
      if (!graphPane) {
        const f = place(fitIn(mainPane, w, h), 0, 0);
        return { score: f.area, spots: [{ ...f, left: (w - f.w) / 2, top: (h - f.h) / 2 }] };
      }
      const gap = 0.6 * rem;
      /** Both have to be seen: one of them very big doesn't make up for the other one tiny. */
      const both = (a, b) => (0.9 * Math.sqrt(a) + Math.sqrt(b)) ** 2 / 2;
      const ways = [];
      for (const part of [0.3, 0.38, 0.46, 0.54, 0.62]) {
        // Beside each other: the drawing takes its shape, the graph the rest, both as tall as each other.
        const a = place(fitIn(mainPane, w * part - gap / 2, h), 0, 0);
        const b = place(fitIn(graphPane, w - Math.min(a.w, w * part) - gap, linked() ? a.h : h, linked()), 0, 0);
        const wide = a.w + gap + b.w;
        const left = Math.max(0, (w - wide) / 2);
        if (b.iw > 7 * rem) ways.push({ score: both(a.area, b.area), spots: [{ ...a, left, top: (h - a.h) / 2 }, { ...b, left: left + a.w + gap, top: (h - b.h) / 2 }] });
        const c = place(fitIn(mainPane, w, h * part - gap / 2), 0, 0);
        const d = place(fitIn(graphPane, w, h - Math.min(c.h, h * part) - gap), 0, 0);
        const top = Math.max(0, (h - c.h - gap - d.h) / 2);
        if (d.ih > 4 * rem) ways.push({ score: both(c.area, d.area) * (linked() ? 0.6 : 1), spots: [{ ...c, left: (w - c.w) / 2, top }, { ...d, left: (w - d.w) / 2, top: top + c.h + gap }] });
      }
      if (!ways.length) {
        const a = place(fitIn(mainPane, w, h / 2 - gap / 2), 0, 0);
        const b = place(fitIn(graphPane, w, h / 2 - gap / 2), 0, 0);
        return { score: 1, spots: [{ ...a, left: (w - a.w) / 2, top: 0 }, { ...b, left: (w - b.w) / 2, top: h / 2 + gap / 2 }] };
      }
      return ways.reduce((a, b) => (b.score > a.score ? b : a));
    }

    /**
     * The type the frame gives this box (runtime.js), and what of it a lab with much to say takes. It never gets smaller than
     * one can read: what doesn't fit then scrolls (`tight`), while the drawing stays where it is.
     */
    let typeSize = 16;
    const LESS = [1, 0.95, 0.9, 0.85, 0.8, 0.76];
    const TIGHT_TYPE = 0.85;
    const setType = (k) => (document.documentElement.style.fontSize = `${typeSize * k}px`);
    const over = () => main.scrollHeight > main.clientHeight + 1 || main.scrollWidth > main.clientWidth + 1;

    /** Whether there is more below, in a box where not everything fits. */
    const tellMore = () => document.body.classList.toggle("more", main.classList.contains("tight") && main.scrollTop + main.clientHeight < main.scrollHeight - 12);
    if (!deep) main.addEventListener("scroll", tellMore, { passive: true });

    /** The drawing takes the room it has. The controls go beside it or under it, whichever leaves the drawing bigger. */
    function layout() {
      rem = host.rem();
      if (three) {
        const area = (side) => {
          main.classList.toggle("side", side);
          const r = stage.getBoundingClientRect();
          return r.width * r.height;
        };
        main.classList.toggle("side", hasPanel && area(true) > area(false) * 1.04);
        return three.layout();
      }
      panel.classList.remove("two-rows");
      const look = (side, tight) => {
        main.classList.toggle("side", side);
        main.classList.toggle("tight", tight);
        const k = tight ? TIGHT_TYPE : LESS.find((n) => { setType(n); return !over(); });
        if (!k) return null;
        setType(k);
        rem = typeSize * k;
        const r = stage.getBoundingClientRect();
        const way = arrange(r.width, r.height);
        // Beside the drawing a question and its answer both stay in sight, so with a task that way counts for more.
        return { side, tight, k, r, way, score: way.score * k * k * (side && task ? 1.15 : 1) };
      };
      const sides = hasPanel || task ? [false, true] : [false];
      let ways = sides.map((side) => look(side, false)).filter(Boolean);
      if (!ways.length) ways = sides.map((side) => look(side, true));
      const best = ways.reduce((a, b) => (b.score > a.score * 1.04 ? b : a));
      main.classList.toggle("side", best.side);
      main.classList.toggle("tight", best.tight);
      setType(best.k);
      if (rem !== typeSize * best.k || lastRem !== rem) measured.clear();
      rem = lastRem = typeSize * best.k;
      kept.clear(); // in another room every name looks for its place again
      const numbers = panel.querySelector(".readouts");
      const above = numbers?.previousElementSibling;
      panel.classList.toggle("two-rows", !!above && !best.side && numbers.getBoundingClientRect().top >= above.getBoundingClientRect().bottom - 1);
      tellMore();
      size = { width: Math.floor(best.r.width), height: Math.floor(best.r.height) };
      apply(svg, { width: size.width, height: size.height, viewBox: `0 0 ${size.width} ${size.height}` });
      panes.forEach((p, i) => {
        const s = best.way.spots[i];
        p.view = s.view;
        p.sheet = { left: s.left, top: s.top, width: s.w, height: s.h };
        p.box = { left: s.left + s.m.left, top: s.top + s.m.top, width: s.iw, height: s.ih };
        p.scale = P.makeScale(p.view, p.box);
      });
      if (resetTool) {
        const { left, top, width } = panes.at(-1).sheet;
        Object.assign(resetTool.style, { left: `${left + width - 2.45 * rem}px`, top: `${top + 0.3 * rem}px` });
      }
      if (linked()) {
        // The graph shares the drawing's heights when they are beside each other, so a thing and its curve are level.
        const [a, b] = [mainPane, graphPane];
        if (b.sheet.left > a.sheet.left + a.sheet.width / 2) {
          const top = Math.max(a.box.top, b.box.top);
          const bottom = Math.min(a.box.top + a.box.height, b.box.top + b.box.height);
          b.view = { x: b.view.x, y: [a.scale.wy(bottom), a.scale.wy(top)] };
          b.box = { ...b.box, top, height: bottom - top };
          b.scale = P.makeScale(b.view, b.box);
        }
      }
      for (const p of panes) {
        const { left, top, width, height } = p.sheet;
        apply(p.paper, { x: r2(left + 0.75), y: r2(top + 0.75), width: r2(width - 1.5), height: r2(height - 1.5), rx: r2(0.6 * rem) });
        apply(p.sheetRect, { x: r2(left + 1.5), y: r2(top + 1.5), width: r2(width - 3), height: r2(height - 3), rx: r2(0.52 * rem) });
        const edge = 0.15 * rem; // half a thick line, so a curve along an edge isn't cut in half
        apply(p.curveRect, { x: r2(p.box.left - edge), y: r2(p.box.top - edge), width: r2(p.box.width + 2 * edge), height: r2(p.box.height + 2 * edge) });
      }
    }

    /* ---------- the drawing ---------- */

    let phase = "top"; // top: the script is running. pass: inside draw(). start: inside start(). idle: anywhere else.
    let fixed = []; // drawn once, at the top of the script
    let shapes = [];
    const draws = [];
    const starts = [];
    let worlds = [];
    /** Curves that grow as things happen: track() against time, trail() where something went. */
    let tracks = new Map();
    /** What the last setting looked like: its curves, its readouts and the settings themselves. */
    let trace = null;
    const chance = pure.chances(pure.seeded(spec.title));

    function record(type, args) {
      if (phase === "idle" || phase === "start") throw new Error(`${type}(): draw shapes inside draw((v, t) => { … }). In loop(), start() and on(), only change numbers.`);
      const list = phase === "top" ? fixed : shapes;
      if (list.length >= MAX_SHAPES) throw new Error(`A drawing can't have more than ${MAX_SHAPES} shapes. Draw fewer, or use points() for many dots.`);
      const s = { type, pane: graphPane && args.o?.on === "graph" ? graphPane : mainPane, ...args };
      if (type === "axes") s.pane.axes = args.o;
      list.push(s);
    }

    /**
     * The numbers a shape starts with, and what comes after them. A point may also come as [x, y] or {x, y}, as handles
     * give them, so line(v.aim, [0, 0]) is line(v.aim.x, v.aim.y, 0, 0).
     */
    function take(name, args, n) {
      const nums = [];
      let i = 0;
      for (; nums.length < n && i < args.length; i++) {
        const a = args[i];
        if (Array.isArray(a)) nums.push(a[0], a[1]);
        else if (a && typeof a === "object" && "x" in a && "y" in a) nums.push(a.x, a.y);
        else if (typeof a === "number") nums.push(a);
        else break;
      }
      if (nums.length < n || nums.some((x) => typeof x !== "number")) {
        const got = args.slice(0, Math.max(1, i + 1)).map((a) => (a === undefined ? "undefined" : (JSON.stringify(a) ?? String(a)))).join(", ");
        throw new TypeError(`${name} needs ${n} numbers to start with, and got ${got.slice(0, 120)}.`);
      }
      return { nums: nums.slice(0, n), rest: args.slice(i) };
    }
    const options = (o) => (o && typeof o === "object" && !Array.isArray(o) ? o : {});
    const named = (o) => o.label !== undefined && o.label !== null && o.label !== "";
    const list = (name, pts) => {
      if (!Array.isArray(pts)) throw new TypeError(`${name} needs a list of points, such as [[0, 0], [1, 2]].`);
      return pts.map((p, i) => take(`${name}, point ${i + 1},`, [p], 2).nums);
    };
    const needs = (name, f, like) => {
      if (typeof f !== "function") throw new TypeError(`${name} needs a function: ${like}.`);
    };

    const api = {
      v,
      draw: (fn) => {
        needs("draw()", fn, "draw((v, t) => { … })");
        draws.push(fn);
      },
      loop: (fn) => {
        if (fn !== undefined) needs("loop()", fn, "loop((dt, t) => { … }), or nothing");
        if (fn) loops.push(fn);
        ticking = true;
        schedule();
      },
      on: (id, fn) => {
        if (!controls.has(id)) throw new Error(`on("${id}"): there is no control "${id}". ${known(controls, "controls")}`);
        if (typeof fn !== "function") throw new TypeError(`on("${id}", …) needs a function.`);
        listeners.set(id, [...(listeners.get(id) ?? []), fn]);
      },
      show: (id, value) => {
        const r = readouts.get(id);
        if (!r) throw new Error(`show("${id}"): there is no readout "${id}". ${known(readouts, "readouts")}`);
        const text = typeof value === "number" ? P.fmt(value, r.r.digits ?? undefined) : String(value ?? "–");
        // Its state is the value as the student sees it: to its decimals, so 4.999e-15 from cos 90° is the 0.0 on the screen.
        const seen = typeof value === "number" && Number.isInteger(r.r.digits) ? Number(value.toFixed(Math.min(10, r.r.digits))) + 0 : value;
        r.raw = value;
        r.fresh = true;
        if (text !== r.last) r.last = text;
        writeReadout(r);
        if (typeof seen === "number" || typeof seen === "boolean" || typeof seen === "string") host.state({ [r.state]: seen });
      },
      /** A state of the script's own, such as report('landed', true): he reads it, and a mark can watch it. */
      report: (name, value) => {
        if (typeof name !== "string") throw new TypeError("report() needs a name and a value: report('range', 12.5).");
        // A control or a readout is a state by itself, with the value the student sees: reporting it again changes nothing.
        if (controls.has(name) || readouts.has(name)) return;
        host.state({ [name]: value });
      },
      /** A moment worth a word to him: one of the spec's marks, by id. */
      mark: (id) => host.mark(id),
      /** Something he can do with call, like pressing a button: action('reset', () => { … }). */
      action: (name, fn) => {
        if (controls.has(name)) throw new Error(`action("${name}"): "${name}" is a control. A button is an action by itself.`);
        if (typeof fn !== "function") throw new TypeError(`action("${name}", …) needs a function.`);
        host.action(name, () => {
          if (!dead && guarded(fn)) redraw();
        });
      },
      set,
      line: (...a) => shape("line", a, 4),
      arrow: (...a) => shape("arrow", a, 4),
      circle: (...a) => shape("circle", a, 3),
      rect: (...a) => shape("rect", a, 4),
      path: (pts, o) => record("path", { pts: list("path()", pts), o: options(o) }),
      point: (...a) => {
        const { nums, rest } = take("point()", a, 2);
        const o = options(rest[0]);
        record("point", { at: nums, o });
        // Its name goes beside it, in the free place nearest to it.
        if (named(o)) record("text", { at: nums, words: String(o.label), o: { size: 0.88, color: "ink", on: o.on, answer: o.answer }, beside: 0.36 * sizeOf(o.size) });
      },
      points: (pts, o) => record("points", { pts: list("points()", pts), o: options(o) }),
      text: (...a) => {
        // As on a canvas, the words may also come first: text("A", x, y).
        const first = typeof a[0] === "string" ? a.shift() : null;
        const { nums, rest } = take("text()", a, 2);
        const words = first ?? rest.shift();
        record("text", { at: nums, words: String(words ?? ""), o: options(rest[0]) });
      },
      axes: (o) => record("axes", { o: options(o) }),
      plot: (f, o) => {
        needs("plot()", f, "plot(x => x * x)");
        let opts = options(o);
        if (opts.fill !== undefined && opts.fill !== false) {
          // Filled: the area between the curve and y = 0, or the bottom edge if 0 isn't in view.
          record("under", { f, from: opts.from, to: opts.to, o: { color: opts.fill === true ? opts.color : opts.fill, opacity: 0.16, on: opts.on, answer: opts.answer, of: opts.label } });
          opts = { ...opts, fill: undefined };
        }
        record("plot", { f, o: opts });
        // Its name goes near the end of the curve, in its colour, where it covers nothing.
        if (named(opts)) record("text", { curve: f, o: { size: 0.88, bold: true, color: opts.color ?? "primary", from: opts.from, to: opts.to, on: opts.on, answer: opts.answer, of: opts.label }, words: String(opts.label) });
      },
      /** An arrow from a point by dx, dy; with parts, its two components as well. */
      vector: (...a) => {
        const { nums: [x, y, dx, dy], rest } = take("vector()", a, 4);
        const o = options(rest[0]);
        if (o.parts && Number.isFinite(dx) && Number.isFinite(dy)) {
          const thin = { color: o.color ?? "accent", width: 2, dash: true, opacity: 0.75, on: o.on, answer: o.answer };
          const names = Array.isArray(o.parts) ? o.parts : [];
          record("arrow", { at: [x, y, x + dx, y], o: thin });
          record("arrow", { at: [x + dx, y, x + dx, y + dy], o: thin });
          if (names[0]) record("text", { at: [x + dx / 2, y], words: String(names[0]), o: { size: 0.82, color: "muted", on: o.on }, beside: 0.1, sides: dy >= 0 ? "down" : "up" });
          if (names[1]) record("text", { at: [x + dx, y + dy / 2], words: String(names[1]), o: { size: 0.82, color: "muted", on: o.on }, beside: 0.1, sides: dx >= 0 ? "right" : "left" });
        }
        record("arrow", { at: [x, y, x + dx, y + dy], o: { color: "accent", width: 3, ...o } });
        if (named(o)) record("text", { at: [x + dx, y + dy], words: String(o.label), o: { size: 0.88, bold: true, color: o.color ?? "accent", on: o.on, answer: o.answer }, beside: 0.35 });
      },
      /** The area under a curve from a to b: shaded, and given back as a number. With strips: n, as n bars from the left. */
      area: (f, a, b, o) => {
        needs("area()", f, "area(x => x * x, 0, 2)");
        const opts = options(o);
        const n = Math.round(opts.strips ?? 0);
        if (n > 0) {
          if (n > 400) throw new Error("area() can have at most 400 strips.");
          const w = (b - a) / n;
          // Where each strip takes its height: its left edge, unless at says 'middle' or 'right'.
          const k = opts.at === "middle" ? 0.5 : opts.at === "right" ? 1 : 0;
          const tops = Array.from({ length: n }, (_, i) => f(a + (i + k) * w));
          record("bars", { from: a, wide: w, tops, o: { color: "primary", ...opts } });
          return tops.reduce((sum, y) => sum + (Number.isFinite(y) ? y * w : 0), 0);
        }
        record("under", { f, from: a, to: b, o: { color: "primary", ...opts } });
        return pure.integral(f, a, b);
      },
      /** Arrows that show which way and how strongly something pushes at each place. */
      field: (f, o) => {
        needs("field()", f, "field((x, y) => [-y, x])");
        record("field", { f, o: options(o) });
      },
      /** A value at every place as colour: orange above zero, blue below, white at zero. */
      heat: (f, o) => {
        needs("heat()", f, "heat((x, y) => x * y)");
        const opts = options(o);
        record("heat", { f, max: typeof opts.max === "number" && opts.max !== 0 ? Math.abs(opts.max) : 1, o: opts });
      },
      /** How many of a list of numbers fall in each part of a range, as bars; while there are few, each is a brick of its own. */
      histogram: (numbers, o) => {
        if (!Array.isArray(numbers)) throw new TypeError("histogram() needs a list of numbers.");
        const opts = { from: view.x[0], to: view.x[1], bins: 20, ...options(o) };
        const n = P.clamp(Math.round(opts.bins), 1, 200);
        const counts = pure.bins(numbers, opts.from, opts.to, n);
        const wide = (opts.to - opts.from) / n;
        const each = opts.as === "share" ? 1 / Math.max(1, numbers.length) : 1;
        const last = numbers.at(-1);
        const at = last >= opts.from && last <= opts.to ? Math.min(n - 1, Math.floor((last - opts.from) / wide + 1e-9)) : -1;
        record("bars", { from: opts.from, wide, tops: counts.map((c) => c * each), brick: each, last: at, o: { color: "primary", ...opts } });
        return counts;
      },
      /** A spring drawn between two points, however long it is. */
      coil: (...a) => shape("coil", a, 4),
      /** A wheel with teeth, turned by o.turn radians. */
      gear: (...a) => shape("gear", a, 3),
      /** A curve of a number against time, drawn as it happens: on the graph when the lab has one. */
      track: (name, value, o) => {
        const { nums: [x, y] } = Array.isArray(value) ? take("track()", [value], 2) : { nums: [time, value] };
        if (typeof y !== "number") throw new TypeError(`track('${name}', …) needs a number, and got ${String(y)}.`);
        follow(String(name), graphPane ?? mainPane, x, y, options(o), !Array.isArray(value));
      },
      /** The path something leaves behind in the drawing. */
      trail: (name, ...a) => {
        const { nums: [x, y], rest } = take("trail()", a, 2);
        follow(String(name), mainPane, x, y, { dash: true, ...options(rest[0]) }, false);
      },
      /** Bodies that move by themselves, with springs, rods and ropes. */
      world: (o) => {
        if (phase === "pass") throw new Error("world(): make it once, in start(() => { … }) or at the top, not inside draw.");
        const opts = { ...options(o) };
        if (opts.walls) Object.assign(opts, { left: view.x[0], right: view.x[1] });
        if (opts.floor === true) opts.floor = view.y[0];
        const w = pure.makeWorld(opts);
        w.top = phase === "top";
        worlds.push(w);
        ticking = true;
        schedule();
        return w.world;
      },
      /** What a run starts from: at the beginning, on Again, and when a control moves while it stands still. */
      start: (fn) => {
        needs("start()", fn, "start((v) => { … })");
        starts.push(fn);
      },
      /** The run is over. */
      stop: () => { ending = true; },
      /** Puts a slider on the drawing: a knob at the place that goes with its value, which they drag. */
      grip: (id, place) => {
        const control = controls.get(id);
        if (!control || control.c.type !== "slider") throw new Error(`grip("${id}"): there is no slider "${id}". ${known(controls, "controls")}`);
        needs(`grip("${id}", …)`, place, `grip('${id}', (${id}) => [${id}, 0])`);
        control.place = place;
      },
      random: chance.random,
      normal: chance.normal,
      deg: (radians) => (radians * 180) / Math.PI,
      rad: (degrees) => (degrees * Math.PI) / 180,
      clamp: P.clamp,
      lerp: (a, b, k) => a + (b - a) * k,
    };
    function shape(type, args, n) {
      const { nums, rest } = take(`${type}()`, args, n);
      record(type, { at: nums, o: options(rest[0]) });
    }
    if (three) {
      for (const n of ONLY_2D) delete api[n];
      Object.assign(api, three.api);
    }

    function set(id, x, y) {
      const control = controls.get(id);
      if (!control) throw new Error(`set("${id}"): there is no control "${id}". ${known(controls, "controls")}`);
      control.set(x, y);
      host.state(stateOf(id));
      redraw();
    }

    /** A control's value as state: its id, or a handle's "id.x" and "id.y". A button's is how often it was pressed. */
    function stateOf(id) {
      const c = controls.get(id)?.c;
      if (!c) return {};
      const value = values[id];
      return c.type === "handle" ? { [`${id}.x`]: value.x, [`${id}.y`]: value.y } : { [id]: value };
    }

    function follow(name, p, x, y, o, overTime) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      let tr = tracks.get(name);
      if (!tr) tracks.set(name, (tr = { name, pane: p, pts: [], o, overTime }));
      tr.o = o;
      const last = tr.pts.at(-1);
      if (last && overTime && x <= last[0]) {
        if (x === last[0]) last[1] = y;
        return;
      }
      if (last && !overTime && last[0] === x && last[1] === y) return;
      tr.pts.push([x, y]);
      if (tr.pts.length > MAX_TRACK) tr.pts.splice(0, 1000);
    }

    /* ---------- turning shapes into SVG ---------- */

    const colour = (c, fallback, table = LINE) => {
      if (c === undefined || c === null || c === true) return table[fallback];
      const name = String(c).toLowerCase();
      return Object.hasOwn(table, name) ? table[name] : String(c);
    };
    const sizeOf = (s) => (typeof s === "number" && s > 0 ? Math.min(s, 6) : s === "small" ? 0.82 : s === "big" ? 1.35 : 1);
    const lineWidth = (o, fallback) => r2(((typeof o.width === "number" && o.width > 0 ? Math.min(o.width, 30) : fallback) * rem) / 16);
    const dashOf = (o, w) => (o.dash ? `${r2(w * (typeof o.dash === "number" ? o.dash : 2.6))} ${r2(w * 2.2)}` : null);
    const see = (o) => (typeof o.opacity === "number" ? P.clamp(o.opacity, 0, 1) : null);
    const stroke = (o, fallback, width) => {
      const w = lineWidth(o, width);
      return { stroke: colour(o.color, fallback), "stroke-width": w, "stroke-dasharray": dashOf(o, w), "stroke-linecap": "round", "stroke-linejoin": "round", opacity: see(o) };
    };
    /** A closed shape's line and fill: filled without a colour of its own it has no line. */
    const closed = (o) => {
      const fill = o.fill === undefined || o.fill === false ? "none" : colour(o.fill === true ? o.color : o.fill, "ink", FILL);
      return { ...stroke(o, "ink", 2.5), ...(fill !== "none" && o.color === undefined ? { stroke: "none" } : {}), fill };
    };
    const ok = (...nums) => nums.every(Number.isFinite);
    const through = (pts, p) => pts.map(([x, y], i) => `${i ? "L" : "M"}${r2(p.scale.px(x))} ${r2(p.scale.py(y))}`).join("");
    const inSheet = (p) => ({ "clip-path": `url(#kit-sheet-${p.n})` });
    const inBox = (p) => ({ "clip-path": `url(#kit-curves-${p.n})` });

    /** Points along the lines of this drawing, in pixels, which names keep off, and the round things in it. */
    let dots = [];
    let discs = [];
    const DOTS = 3000;
    const dotLine = (x1, y1, x2, y2) => {
      const n = Math.min(60, Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / 7)));
      for (let i = 0; i <= n && dots.length < DOTS; i++) dots.push([x1 + ((x2 - x1) * i) / n, y1 + ((y2 - y1) * i) / n]);
    };
    /** Names go around them only while nothing moves: a name that dodged each ball flying by would be restless. */
    const disc = (x, y, r) => { if (discs.length < 200 && !moving()) discs.push([x - r, y - r, x + r, y + r]); };
    const dotPath = (pts, p) => {
      let from = null;
      for (const [x, y] of pts) {
        const to = [p.scale.px(x), p.scale.py(y)];
        if (from && Math.hypot(to[0] - from[0], to[1] - from[1]) < 7) continue;
        if (from) dotLine(from[0], from[1], to[0], to[1]);
        from = to;
      }
    };

    /** The curves the finger can read: {pane, at(x), color, name, pale}. */
    let curves = [];

    /** What one shape becomes: the element's tag and attributes, or null when its numbers can't be drawn (1 / 0). */
    function paint(s) {
      const { o, pane: p } = s;
      const X = (x) => r2(p.scale.px(x));
      const Y = (y) => r2(p.scale.py(y));
      switch (s.type) {
        case "line": {
          const [x1, y1, x2, y2] = s.at;
          if (!ok(x1, y1, x2, y2)) return null;
          dotLine(X(x1), Y(y1), X(x2), Y(y2));
          return { tag: "path", attrs: { d: `M${X(x1)} ${Y(y1)}L${X(x2)} ${Y(y2)}`, fill: "none", ...stroke(o, "ink", 2.5), ...inSheet(p) } };
        }
        case "arrow": {
          const [x1, y1, x2, y2] = s.at;
          if (!ok(x1, y1, x2, y2)) return null;
          const w = lineWidth(o, 2.5);
          const length = Math.hypot(X(x2) - X(x1), Y(y2) - Y(y1));
          if (length < 0.5) return null;
          dotLine(X(x1), Y(y1), X(x2), Y(y2));
          const head = Math.min(Math.max(3.2 * w, 0.55 * rem), length * 0.6);
          const [tip, left, right] = P.arrowHead(X(x1), Y(y1), X(x2), Y(y2), head);
          const back = [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2];
          const d = `M${X(x1)} ${Y(y1)}L${r2(back[0])} ${r2(back[1])}M${r2(tip[0])} ${r2(tip[1])}L${r2(left[0])} ${r2(left[1])}L${r2(right[0])} ${r2(right[1])}Z`;
          const st = stroke(o, "ink", 2.5);
          return { tag: "path", attrs: { d, ...st, fill: st.stroke, ...inSheet(p) } };
        }
        case "circle": {
          const [x, y, r] = s.at;
          if (!ok(x, y, r)) return null;
          return { tag: "ellipse", attrs: { cx: X(x), cy: Y(y), rx: r2(Math.abs(r * p.scale.sx)), ry: r2(Math.abs(r * p.scale.sy)), ...closed(o), ...inSheet(p) } };
        }
        case "rect": {
          const [x, y, w, h] = s.at;
          if (!ok(x, y, w, h)) return null;
          return { tag: "path", attrs: { d: `${through([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], p)}Z`, ...closed(o), ...inSheet(p) } };
        }
        case "path": {
          const pts = s.pts.filter(([x, y]) => ok(x, y));
          if (pts.length < 2) return null;
          dotPath(pts, p);
          const look = o.fill === undefined || o.fill === false ? { ...stroke(o, "ink", 2.5), fill: "none" } : { ...stroke(o, "ink", 2.5), fill: colour(o.fill === true ? o.color : o.fill, "ink", FILL) };
          return { tag: "path", attrs: { d: through(pts, p) + (o.close || look.fill !== "none" ? "Z" : ""), ...look, ...inSheet(p) } };
        }
        case "coil": {
          const [x1, y1, x2, y2] = s.at;
          if (!ok(x1, y1, x2, y2)) return null;
          const [ax, ay, bx, by] = [X(x1), Y(y1), X(x2), Y(y2)];
          const long = Math.hypot(bx - ax, by - ay) || 1;
          const [ux, uy] = [(bx - ax) / long, (by - ay) / long];
          const turns = P.clamp(Math.round(o.turns ?? 9), 2, 40);
          const wide = 0.42 * rem * sizeOf(o.size);
          const lead = Math.min(0.5 * rem, long * 0.12);
          const at = (k, side) => `${r2(ax + ux * k - uy * side)} ${r2(ay + uy * k + ux * side)}`;
          let d = `M${at(0, 0)}L${at(lead, 0)}`;
          for (let i = 0; i < turns * 2; i++) d += `L${at(lead + ((long - 2 * lead) * (i + 0.5)) / (turns * 2), i % 2 ? -wide : wide)}`;
          d += `L${at(long - lead, 0)}L${at(long, 0)}`;
          for (const side of [-wide, 0, wide]) dotLine(ax - uy * side, ay + ux * side, bx - uy * side, by + ux * side);
          return { tag: "path", attrs: { d, fill: "none", ...stroke(o, "ink", 2), ...inSheet(p) } };
        }
        case "gear": {
          const [x, y, r] = s.at;
          if (!ok(x, y, r) || !(r > 0)) return null;
          const teeth = P.clamp(Math.round(o.teeth ?? 12), 4, 120);
          const deepness = Math.min(r * 0.32, (r * 4) / teeth);
          const pts = [];
          for (let i = 0; i < teeth; i++) {
            // A tooth takes half its share of the rim, so two wheels with teeth of one size mesh.
            for (const [k, out] of [[-0.29, -0.5], [-0.17, 0.5], [0.17, 0.5], [0.29, -0.5]]) {
              const a = (o.turn ?? 0) + ((i + k) / teeth) * 2 * Math.PI;
              const q = r + out * deepness;
              pts.push([x + q * Math.cos(a), y + q * Math.sin(a)]);
            }
          }
          const hub = r * 0.16;
          const mark = [[x + r * 0.35 * Math.cos(o.turn ?? 0), y + r * 0.35 * Math.sin(o.turn ?? 0)], [x + r * 0.72 * Math.cos(o.turn ?? 0), y + r * 0.72 * Math.sin(o.turn ?? 0)]];
          const [hx, hy] = [r2(hub * p.scale.sx), r2(hub * p.scale.sy)];
          return { tag: "path", attrs: { d: `${through(pts, p)}ZM${r2(X(x) - hx)} ${Y(y)}a${hx} ${hy} 0 1 0 ${2 * hx} 0a${hx} ${hy} 0 1 0 ${-2 * hx} 0${through(mark, p)}`, ...stroke(o, "primary", 2.2), fill: colour(o.fill === true || o.fill === undefined ? o.color : o.fill, "primary", FILL), "fill-opacity": 0.16, "fill-rule": "evenodd", ...inSheet(p) } };
        }
        case "point": {
          const [x, y] = s.at;
          if (!ok(x, y)) return null;
          disc(X(x), Y(y), 0.36 * rem * sizeOf(o.size));
          return { tag: "circle", attrs: { cx: X(x), cy: Y(y), r: r2(0.36 * rem * sizeOf(o.size)), fill: colour(o.color, "accent", FILL), stroke: "var(--surface)", "stroke-width": r2(rem / 10), opacity: see(o), ...inSheet(p) } };
        }
        case "points": {
          const r = r2(0.28 * rem * sizeOf(o.size));
          const d = s.pts.filter(([x, y]) => ok(x, y)).map(([x, y]) => `M${r2(X(x) - r)} ${Y(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`).join("");
          return d ? { tag: "path", attrs: { d, fill: colour(o.color, "accent", FILL), opacity: see(o), ...inSheet(p) } } : null;
        }
        case "plot": {
          const from = typeof o.from === "number" ? o.from : p.view.x[0];
          let to = typeof o.to === "number" ? o.to : p.view.x[1];
          if (!ok(from, to) || from === to) return null;
          if (sweep && o.label === drawn) to = from + (to - from) * sweep.k;
          const n = Math.min(1200, Math.max(24, Math.round((Math.abs(p.scale.px(to) - p.scale.px(from)) / 2))));
          const parts = P.sample(s.f, from, to, n, p.view.y[0], p.view.y[1]);
          if (!parts.length) return null;
          s.parts = parts;
          for (const part of parts) dotPath(part, p);
          curves.push({ pane: p, at: (x) => (x >= Math.min(from, to) && x <= Math.max(from, to) ? s.f(x) : NaN), color: colour(o.color, "primary"), name: o.label });
          return { tag: "path", attrs: { d: parts.map((q) => through(q, p)).join(""), ...stroke(o, "primary", 3), fill: "none", ...inBox(p) } };
        }
        case "under": {
          const from = typeof s.from === "number" ? s.from : p.view.x[0];
          let to = typeof s.to === "number" ? s.to : p.view.x[1];
          if (!ok(from, to) || from === to) return null;
          if (sweep && o.of === drawn) to = from + (to - from) * sweep.k;
          const n = Math.min(900, Math.max(24, Math.round(Math.abs(p.scale.px(to) - p.scale.px(from)) / 1.5)));
          const parts = P.sample(s.f, from, to, n, p.view.y[0], p.view.y[1]);
          const base = P.clamp(0, p.view.y[0], p.view.y[1]);
          const d = parts.map((q) => `${through([[q[0][0], base], ...q, [q.at(-1)[0], base]], p)}Z`).join("");
          return d ? { tag: "path", attrs: { d, fill: colour(o.color, "primary", FILL), "fill-opacity": see(o) ?? 0.2, stroke: "none", ...inBox(p) } } : null;
        }
        case "bars": {
          // Bars from 0 up (or down). While each one counted is tall enough to see, a bar is a pile of bricks.
          const px = Math.abs(p.scale.sx * s.wide);
          const gap = px > 5 ? Math.min(2, px * 0.12) : 0;
          const brick = s.brick ? Math.abs(p.scale.sy * s.brick) : 0;
          let d = "";
          const zero = Y(P.clamp(0, p.view.y[0], p.view.y[1]));
          s.tops.forEach((top, i) => {
            if (!Number.isFinite(top) || (top === 0 && s.brick)) return; // a strip of no height is still one of the strips: a flat line
            const x = p.scale.px(s.from + i * s.wide) + gap / 2;
            const y = p.scale.py(top);
            const box = (y1, y2) => `M${r2(x)} ${r2(y1)}h${r2(px - gap)}V${r2(y2)}h${r2(gap - px)}Z`;
            if (brick >= 4) for (let k = 0; k < Math.round(top / s.brick); k++) d += box(zero - (k + 1) * brick + 1, zero - k * brick);
            else d += box(y, zero);
          });
          if (!d) return null;
          return { tag: "path", attrs: { d, fill: colour(o.color, "primary", FILL), "fill-opacity": see(o) ?? (s.brick ? 0.85 : 0.28), stroke: s.brick ? "none" : colour(o.color, "primary"), "stroke-width": s.brick ? null : r2(rem / 16), ...inBox(p) } };
        }
        case "field": {
          const every = (typeof o.every === "number" && o.every > 0 ? o.every * p.scale.sx : 2.3 * rem);
          const [nx, ny] = [Math.max(2, Math.min(48, Math.round(p.box.width / every))), Math.max(2, Math.min(36, Math.round(p.box.height / every)))];
          const cell = Math.min(p.box.width / nx, p.box.height / ny);
          const all = [];
          let most = 0;
          for (let i = 0; i < nx; i++) {
            for (let j = 0; j < ny; j++) {
              const [px, py] = [p.box.left + ((i + 0.5) * p.box.width) / nx, p.box.top + ((j + 0.5) * p.box.height) / ny];
              const at = s.f(p.scale.wx(px), p.scale.wy(py));
              const [fx, fy] = Array.isArray(at) ? at : [at?.x, at?.y];
              const long = Math.hypot(fx, fy);
              if (!Number.isFinite(long) || long === 0) continue;
              all.push([px, py, fx / long, fy / long, long]);
              most = Math.max(most, long);
            }
          }
          // Long where it is strong, and by its square root, so weak places still show which way they go.
          const top = typeof o.max === "number" && o.max > 0 ? o.max : most;
          let d = "";
          for (const [px, py, ux, uy, long] of all) {
            const l = cell * 0.86 * Math.min(1, Math.sqrt(long / top));
            if (l < 1.5) continue;
            const [ax, ay, bx, by] = [px - (ux * l) / 2, py + (uy * l) / 2, px + (ux * l) / 2, py - (uy * l) / 2];
            const [, a, b] = P.arrowHead(ax, ay, bx, by, Math.min(l * 0.5, 0.42 * rem));
            d += `M${r2(ax)} ${r2(ay)}L${r2(bx)} ${r2(by)}M${r2(a[0])} ${r2(a[1])}L${r2(bx)} ${r2(by)}L${r2(b[0])} ${r2(b[1])}`;
          }
          return d ? { tag: "path", attrs: { d, fill: "none", ...stroke(o, "muted", 1.6), opacity: see(o) ?? 0.7, ...inBox(p) } } : null;
        }
        case "trace": {
          const parts = s.parts.map((q) => q.filter(([x, y]) => ok(x, y))).filter((q) => q.length > 1);
          if (!parts.length) return null;
          for (const q of parts) dotPath(q, p);
          if (s.reads) curves.push({ pane: p, at: (x) => { for (const q of parts) { const y = pure.along(q, x); if (Number.isFinite(y)) return y; } return NaN; }, color: colour(o.color, "primary"), name: s.name, pale: s.pale });
          return { tag: "path", attrs: { d: parts.map((q) => through(q, p)).join(""), fill: "none", ...stroke(o, "primary", s.pale ? 2.2 : 3), opacity: s.pale ? 0.36 : see(o), ...(s.reads ? inBox(p) : inSheet(p)) } };
        }
        case "ground": {
          const y = Y(s.y);
          return { tag: "path", attrs: { d: `M${r2(p.sheet.left)} ${y}H${r2(p.sheet.left + p.sheet.width)}V${r2(p.sheet.top + p.sheet.height)}H${r2(p.sheet.left)}Z`, fill: "var(--border)", "fill-opacity": 0.45, stroke: "var(--muted)", "stroke-width": r2(rem / 9), ...inSheet(p) } };
        }
        case "pin": {
          const [x, y] = [X(s.at[0]), Y(s.at[1])];
          const w = 0.95 * rem;
          let d = `M${r2(x - w)} ${y}h${r2(2 * w)}`;
          for (let i = 0; i < 5; i++) d += `M${r2(x - w + (i + 0.35) * 0.4 * rem)} ${y}l${r2(0.3 * rem)} ${r2(-0.38 * rem)}`;
          return { tag: "path", attrs: { d, fill: "none", stroke: "var(--muted)", "stroke-width": r2(rem / 8), "stroke-linecap": "round", ...inSheet(p) } };
        }
        case "body": {
          const [x, y, r] = s.at;
          if (!ok(x, y)) return null;
          const held = !!s.grab;
          const size = Math.max(0.34 * rem, r * p.scale.sx);
          disc(X(x), Y(y), size);
          return { tag: "circle", attrs: { cx: X(x), cy: Y(y), r: r2(size), fill: held ? "var(--you)" : colour(o.color, "primary", FILL), stroke: held ? "var(--text)" : "none", "stroke-width": held ? r2(rem / 8) : null, ...inSheet(p) } };
        }
        case "axes":
          return { tag: "g", axes: o };
        default:
          return null;
      }
    }

    /** The shapes of the worlds: the ground, springs, rods and ropes, then the bodies with their names. */
    function drawWorlds() {
      for (const w of worlds) {
        const add = (type, args) => shapes.push({ type, pane: mainPane, o: {}, ...args });
        if (w.opt.floor !== null) add("ground", { y: w.opt.floor });
        for (const l of w.links) {
          if (l.hidden) continue;
          const at = [l.a.x, l.a.y, l.b.x, l.b.y];
          if (l.type === "spring") add("coil", { at, o: { color: l.color ?? "ink", width: 2, turns: l.turns } });
          else if (l.type === "chain") add("path", { pts: [l.a, ...l.beads, l.b].map((b) => [b.x, b.y]), o: { color: l.color ?? "ink", width: 2.5 } });
          else {
            // A rope that isn't taut hangs down between its ends.
            const slack = l.type === "rope" ? Math.max(0, l.length ** 2 - (at[2] - at[0]) ** 2 - (at[3] - at[1]) ** 2) : 0;
            const sag = Math.sqrt(slack) / 2;
            const pts = sag > l.length * 0.02 ? Array.from({ length: 13 }, (_, i) => { const k = i / 12; return [at[0] + (at[2] - at[0]) * k, at[1] + (at[3] - at[1]) * k - 4 * sag * k * (1 - k)]; }) : [[at[0], at[1]], [at[2], at[3]]];
            add("path", { pts, o: { color: l.color ?? "ink", width: l.type === "rod" ? 3 : 2.2 } });
          }
          for (const e of [l.a, l.b]) if (e.pin) add("pin", { at: [e.x, e.y] });
        }
        for (const b of w.bodies) {
          if (b.pin || b.bead || b.hidden) continue;
          add("body", { at: [b.x, b.y, b.r], grab: b.grab, o: { color: b.color, part: b.part } });
          if (named(b)) add("text", { at: [b.x, b.y], words: String(b.label), o: { size: 0.88, color: "ink" }, beside: Math.max(0.34, (b.r * mainPane.scale.sx) / rem) * 0.72 });
          if (b.trail) follow(`trail of ${b.label ?? w.bodies.indexOf(b)}`, mainPane, b.x, b.y, { dash: true, color: b.color }, false);
        }
      }
    }

    /** The tracks as they are now, the last run's under them, and what the last setting's curves were. */
    function drawTraces() {
      const out = [];
      if (trace && !sweep) {
        const words = settingWords();
        const now = new Map(shapes.filter((s) => s.type === "plot").map((s, i) => [i, s]));
        let labelled = false;
        for (const c of trace.curves) {
          // A curve that is where it was says nothing.
          const same = c.plot !== undefined && now.get(c.plot);
          if (c.plot !== undefined && (!same || sameCurve(same, c))) continue;
          const s = { type: "trace", pane: c.pane, parts: c.parts, pale: true, reads: c.reads, name: words, o: { color: c.o.color, dash: c.o.dash } };
          out.push(s);
          if (!labelled && words) {
            labelled = true;
            shapes.push({ type: "text", pane: c.pane, words, old: c.parts, o: { size: 0.8, color: "muted" } });
          }
        }
      }
      for (const tr of tracks.values()) {
        out.push({ type: "trace", pane: tr.pane, parts: [tr.pts], reads: tr.overTime, name: tr.o.label ?? tr.name, o: tr.o });
        const end = tr.pts.at(-1);
        if (tr.overTime && end) out.push({ type: "point", pane: tr.pane, at: end, o: { color: tr.o.color ?? "primary", size: 0.9 } });
        if (named(tr.o) && end) shapes.push({ type: "text", pane: tr.pane, words: String(tr.o.label), curve: (x) => pure.along(tr.pts, x), o: { size: 0.88, bold: true, color: tr.o.color ?? "primary", from: tr.pts[0][0], to: end[0] } });
      }
      return out;
    }
    function sameCurve(s, c) {
      const y = (parts, x) => { for (const q of parts) { const at = pure.along(q, x); if (Number.isFinite(at)) return at; } return NaN; };
      const span = c.pane.base.y[1] - c.pane.base.y[0];
      return c.parts.every((q) => [0, 0.3, 0.6, 1].every((k) => { const [x, at] = q[Math.floor((q.length - 1) * k)]; const now = s.f(x); return Math.abs(now - at) < span * 0.004 || !Number.isFinite(y(c.parts, x)); }));
    }
    /** The settings the trace was made with, where they aren't what they are now: "8 years". */
    function settingWords() {
      const out = [];
      for (const c of ownControls) {
        const [a, b] = [trace.settings[c.id], values[c.id]];
        if (c.type === "slider" && a !== b) {
          const text = controls.get(c.id).say(a);
          out.push(c.unit ? text : `${c.label} ${text}`);
        } else if ((c.type === "toggle" && a !== b) || (c.type === "handle" && (a.x !== b.x || a.y !== b.y))) out.push(COPY.before);
      }
      return clip([...new Set(out)].join(", "), 40);
    }

    /* ---------- names ---------- */

    const ANCHOR = { left: "start", start: "start", center: "middle", middle: "middle", mid: "middle", right: "end", end: "end" };
    const isMaths = (words) => /\$/.test(words) && P.splitText(words).some((p) => p.kind === "maths");
    let occupied = [];
    const kept = new Map();
    let counted = new Map();
    /** A name keeps its place from one drawing to the next, by what it says without its numbers. */
    const keyOf = (type, words) => {
      const key = `${type}|${words.replace(/[\d.,−-]+/g, "#")}`;
      const n = (counted.get(key) ?? 0) + 1;
      counted.set(key, n);
      return `${key}|${n}`;
    };
    const spotFor = (key, spots, room, dotsToo, own = null) => {
      // Its own thing isn't in its way: the places are worked out to be beside it.
      const round = !dotsToo ? [] : own ? discs.filter((d) => own[0] < d[0] || own[0] > d[2] || own[1] < d[1] || own[1] > d[3]) : discs;
      const i = pure.pickSpot(spots, { names: round.length ? occupied.concat(round) : occupied, dots: dotsToo ? dots : [], room, keep: kept.get(key) ?? -1, air: 0.22 * rem });
      kept.set(key, i);
      return spots[i];
    };

    /** Where a name goes, and what its element is. */
    function placeText(s) {
      const { pane: p, o, words } = s;
      if (!words) return null;
      const px = rem * sizeOf(o.size);
      const weight = o.bold ? 600 : 400;
      const known = measured.get(`${r2(px)}|${words}`);
      const w = known && isMaths(words) ? known.w : widthOf(words.replace(/\$|\\[a-z]+|[{}^_]/g, ""), px, weight);
      const h = known && isMaths(words) ? known.h : px * 1.2;
      const room = [p.sheet.left + 0.3 * rem, p.sheet.top + 0.3 * rem, p.sheet.left + p.sheet.width - 0.3 * rem, p.sheet.top + p.sheet.height - 0.3 * rem];
      // The numbers along the edges are left alone by the names that look for a place.
      if (p.axes && !(s.at && s.beside === undefined)) [room[0], room[3]] = [p.box.left + 0.2 * rem, p.box.top + p.box.height];
      const boxAt = (left, mid) => [left, mid - h / 2, left + w, mid + h / 2];
      let spot;
      if (s.curve || s.old) {
        const at = s.curve ? alongCurve(s) : alongOld(s);
        if (!at.length) return null;
        const off = 0.42 * rem + h / 2;
        const spots = at.flatMap(([x, y, k]) => [[0, -off, 0], [0, off, 0.15], [w / 2 + 0.6 * rem, 0, 0.5], [-w / 2 - 0.6 * rem, 0, 0.7]].map(([dx, dy, more]) => {
          const left = P.clamp(x + dx - w / 2, room[0], Math.max(room[0], room[2] - w));
          return { box: boxAt(left, y + dy), cost: k + more };
        }));
        spot = spotFor(keyOf(s.old ? "old" : "curve", words), spots, room, true);
      } else {
        const [x, y] = s.at;
        if (!ok(x, y)) return null;
        const [ax, ay] = [p.scale.px(x) + (typeof o.dx === "number" ? o.dx * rem : 0), p.scale.py(y) - (typeof o.dy === "number" ? o.dy * rem : 0)];
        if (s.beside !== undefined) {
          const off = s.beside * rem + 0.32 * rem;
          const near = off * 0.72;
          const sides = {
            right: [ax + off, ay, 0.25], left: [ax - off - w, ay, 0.4], up: [ax - w / 2, ay - off - h / 2, 0.3], down: [ax - w / 2, ay + off + h / 2, 0.35],
            ne: [ax + near, ay - near - h / 2, 0], se: [ax + near, ay + near + h / 2, 0.1], nw: [ax - near - w, ay - near - h / 2, 0.15], sw: [ax - near - w, ay + near + h / 2, 0.2],
          };
          const spots = Object.entries(sides).map(([name, [left, mid, cost]]) => ({ box: boxAt(left, mid), cost: s.sides ? (name === s.sides ? 0 : 2 + cost) : cost }));
          if (p.axes) {
            // It may hang over the edge of the axes a little, where their numbers leave room, but not stand among them.
            [room[0], room[3]] = [p.sheet.left + 0.3 * rem, p.sheet.top + p.sheet.height - 0.3 * rem];
            for (const q of spots) q.cost += 4 * Math.min(1, Math.max(0, p.box.left - q.box[0]) / w + Math.max(0, q.box[3] - p.box.top - p.box.height) / h);
          }
          spot = spotFor(keyOf("beside", words), spots, room, true, [p.scale.px(x), p.scale.py(y)]);
        } else {
          const anchor = ANCHOR[String(o.align ?? "left").toLowerCase()] ?? "start";
          const left = P.clamp(anchor === "middle" ? ax - w / 2 : anchor === "end" ? ax - w : ax, room[0], Math.max(room[0], room[2] - w));
          // It goes where the script says, and moves a line up or down only when another name is there already.
          spot = spotFor(keyOf("text", words), [0, -1.1, 1.1, -2.2, 2.2].map((n) => ({ box: boxAt(left, ay + n * h), cost: Math.abs(n) * 1.5 })), room, false);
        }
      }
      const box = spot.box;
      occupied.push(box);
      const fill = colour(o.color, "ink");
      const wide = room[2] - room[0];
      const k = w > wide ? Math.max(0.75, wide / w) : 1;
      const left = P.clamp(box[0], room[0], Math.max(room[0], room[2] - w * k));
      const mid = (box[1] + box[3]) / 2;
      if (isMaths(words)) return { tag: "foreignObject", maths: { words, left, mid, fontSize: r2(px), fill } };
      return { tag: "text", text: words, attrs: { x: r2(left), y: r2(mid), "font-size": r2(px * k), "dominant-baseline": "central", fill, "font-weight": weight } };
    }
    /** Places along a curve for its name, in pixels: from its end back, dearer the further from the end. */
    function alongCurve({ curve, o, pane: p }) {
      const lo = typeof o.from === "number" ? Math.max(o.from, p.view.x[0]) : p.view.x[0];
      let hi = typeof o.to === "number" ? Math.min(o.to, p.view.x[1]) : p.view.x[1];
      if (sweep && o.of === drawn) hi = lo + (hi - lo) * sweep.k;
      const out = [];
      const n = 24;
      for (let i = n; i >= 0; i--) {
        const x = lo + ((hi - lo) * i) / n;
        const y = curve(x);
        if (typeof y !== "number" || !Number.isFinite(y) || y < p.view.y[0] || y > p.view.y[1]) continue;
        out.push([p.scale.px(x), p.scale.py(y), out.length * 0.12]);
      }
      return out;
    }
    function alongOld({ old, pane: p }) {
      return old.flatMap((q) => [0.95, 0.8, 0.65, 0.5, 0.35, 0.2].map((k, i) => {
        const [x, y] = q[Math.floor((q.length - 1) * k)];
        return [p.scale.px(x), p.scale.py(y), i * 0.2, y];
      })).filter(([x, y]) => y > p.box.top && y < p.box.top + p.box.height && x > p.box.left);
    }

    /** KaTeX in the drawing sits in a foreignObject the size of the formula, which is measured once for each text and size. */
    const measured = new Map();
    // A font comes in when words first need it, and then they are another width.
    document.fonts?.addEventListener("loadingdone", () => {
      measured.clear();
      widths.clear();
      redraw();
    });
    function placeMaths(el, { words, left, mid, fontSize, fill }) {
      let inner = el.firstChild;
      if (!inner) {
        inner = document.createElementNS(HTML, "div");
        inner.className = "label";
        el.append(inner);
      }
      const key = `${fontSize}|${words}`;
      if (el.__words !== key) {
        el.__words = key;
        inner.style.fontSize = `${fontSize}px`;
        tex(inner, words);
      }
      if (!measured.has(key)) {
        apply(el, { width: 4000, height: 1000 });
        const r = inner.getBoundingClientRect();
        const k = size.width ? svg.getBoundingClientRect().width / size.width || 1 : 1;
        measured.set(key, { w: Math.ceil(r.width / k) + 2, h: Math.ceil(r.height / k) + 2 });
      }
      const { w, h } = measured.get(key);
      const room = 0.2 * rem;
      inner.style.color = fill;
      apply(el, { x: r2(P.clamp(left, room, Math.max(room, size.width - room - w))), y: r2(mid - h / 2), width: w, height: h });
    }

    /** The colours of heat() lie under the drawing, on a canvas: worked out on a coarse grid, and smooth when drawn large. */
    const ground = deep ? null : make("canvas", "ground");
    if (ground) svg.before(ground);
    const coarse = document.createElement("canvas");
    const rgb = new Map();
    function rgbOf(css) {
      if (!rgb.has(css)) {
        const probe = make("i");
        probe.style.color = css;
        document.body.append(probe);
        rgb.set(css, (getComputedStyle(probe).color.match(/[\d.]+/g) ?? [0, 0, 0]).slice(0, 3).map(Number));
        probe.remove();
      }
      return rgb.get(css);
    }
    function drawHeat(list) {
      for (const p of panes) p.paper.classList.toggle("clear", list.some((s) => s.pane === p));
      ground.classList.toggle("on", list.length > 0);
      if (!list.length) return;
      const k = Math.min(2, (window.devicePixelRatio || 1) * (size.width ? svg.getBoundingClientRect().width / size.width || 1 : 1));
      const [w, h] = [Math.round(size.width * k), Math.round(size.height * k)];
      if (ground.width !== w || ground.height !== h) [ground.width, ground.height] = [w, h];
      const g = ground.getContext("2d");
      g.setTransform(k, 0, 0, k, 0, 0);
      g.clearRect(0, 0, size.width, size.height);
      for (const { f, max, o, pane: p } of list) {
        const { left, top, width, height } = p.sheet;
        // With axes the colour stays inside them; without, it runs to the edge of the sheet.
        const at = p.axes ? p.box : { left: left + 1, top: top + 1, width: width - 2, height: height - 2 };
        const step = Math.max(3, Math.sqrt((at.width * at.height) / 5200));
        const [nx, ny] = [Math.max(2, Math.ceil(at.width / step)), Math.max(2, Math.ceil(at.height / step))];
        [coarse.width, coarse.height] = [nx, ny];
        const c = coarse.getContext("2d");
        const img = c.createImageData(nx, ny);
        const [up, down] = [rgbOf(colour(o.color, "accent", FILL)), rgbOf(colour(o.below, "primary", FILL))];
        for (let j = 0; j < ny; j++) {
          for (let i = 0; i < nx; i++) {
            const value = f(p.scale.wx(at.left + ((i + 0.5) * at.width) / nx), p.scale.wy(at.top + ((j + 0.5) * at.height) / ny)) / max;
            const depth = Number.isFinite(value) ? Math.min(1, Math.abs(value)) * 0.66 : 0;
            const tone = value > 0 ? up : down;
            const n = (j * nx + i) * 4;
            for (let q = 0; q < 3; q++) img.data[n + q] = 255 + (tone[q] - 255) * depth;
            img.data[n + 3] = 255;
          }
        }
        c.putImageData(img, 0, 0);
        g.save();
        g.beginPath();
        g.roundRect(left + 0.75, top + 0.75, width - 1.5, height - 1.5, 0.6 * rem);
        g.fillStyle = "#fff";
        g.fill();
        g.clip();
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = "high";
        g.drawImage(coarse, at.left, at.top, at.width, at.height);
        g.restore();
      }
    }

    /** One element for one shape, made again only when it is of another kind than the one that was there. */
    function elementAt(i, tag, axes) {
      let el = scene.children[i];
      if (!el || el.localName !== tag || !!axes !== !!el.__axes) {
        const fresh = svgEl(tag);
        if (el) scene.replaceChild(fresh, el);
        else scene.append(fresh);
        el = fresh;
      }
      return el;
    }
    function render(all) {
      dots = [];
      discs = [];
      curves = [];
      occupied = [];
      counted = new Map();
      let i = 0;
      drawHeat(all.filter((s) => s.type === "heat"));
      for (const s of all) {
        if (s.type === "text" || s.type === "heat") continue;
        const p = paint(s);
        if (!p) continue;
        const el = elementAt(i++, p.tag, p.axes);
        if (p.axes) drawAxes(el, p.axes, s.pane);
        else apply(el, p.attrs);
        apply(el, { "data-part": s.o?.part ?? null });
      }
      keepClear();
      // The names the script put somewhere come first, then those that look for a place of their own.
      const texts = all.filter((s) => s.type === "text");
      for (const s of [...texts.filter((t) => t.at && t.beside === undefined), ...texts.filter((t) => !t.at || t.beside !== undefined)]) {
        const p = placeText(s);
        if (!p) continue;
        const el = elementAt(i++, p.tag, false);
        if (p.maths) placeMaths(el, p.maths);
        else {
          apply(el, p.attrs);
          if (el.textContent !== p.text) el.textContent = p.text;
        }
        apply(el, { "data-part": s.o?.part ?? null });
      }
      while (scene.children.length > i) scene.lastChild.remove();
      return i;
    }

    /* ---------- axes ---------- */

    /** A light grid, the numbers along the edges, where no curve runs, and a darker line at 0. */
    function drawAxes(g, o, p) {
      const key = JSON.stringify([o, p.view, p.box, rem]);
      if (g.__axes === key) return;
      g.__axes = key;
      g.replaceChildren();
      apply(g, { class: "axes" });
      const X = (x) => r2(p.scale.px(x));
      const Y = (y) => r2(p.scale.py(y));
      const [x0, x1] = p.view.x;
      const [y0, y1] = p.view.y;
      const longest = Math.max(...[x0, x1].map((n) => widthOf(P.fmt(n), 0.8 * rem))) / rem;
      const xs = P.niceTicks(x0, x1, ticksFor(p.box.width, longest + 1.7));
      const ys = P.niceTicks(y0, y1, ticksFor(p.box.height, 2.3));
      const small = r2(rem * 0.8);
      const add = (tag, attrs, text) => {
        const el = svgEl(tag, attrs);
        if (text !== undefined) el.textContent = text;
        g.append(el);
        return el;
      };
      const bottom = p.box.top + p.box.height;
      if (o.grid !== false && o.ticks !== false) {
        const d = [...xs.ticks.map((t) => `M${X(t)} ${r2(p.box.top)}V${r2(bottom)}`), ...ys.ticks.map((t) => `M${r2(p.box.left)} ${Y(t)}H${r2(p.box.left + p.box.width)}`)].join("");
        add("path", { d, class: "grid", "stroke-width": r2(rem / 16), fill: "none" });
      }
      const ax = y0 <= 0 && y1 >= 0 ? 0 : y0; // where the x axis runs
      const ay = x0 <= 0 && x1 >= 0 ? 0 : x0; // where the y axis runs
      add("path", { d: `M${r2(p.box.left)} ${Y(ax)}H${r2(p.box.left + p.box.width)}M${X(ay)} ${r2(p.box.top)}V${r2(bottom)}`, class: "zero", "stroke-width": r2(rem / 11), fill: "none" });
      if (o.ticks !== false) {
        const xd = P.decimalsOf(xs.step);
        const yd = P.decimalsOf(ys.step);
        const [tall, wide] = [0.55 * rem, (t, d) => widthOf(P.fmt(t, d), small)];
        p.numbers = [...xs.ticks.map((t) => [X(t) - wide(t, xd) / 2, bottom + 0.85 * rem - tall, X(t) + wide(t, xd) / 2, bottom + 0.85 * rem + tall]),
          ...ys.ticks.map((t) => [p.box.left - 0.45 * rem - wide(t, yd), Y(t) - tall, p.box.left - 0.45 * rem, Y(t) + tall])];
        for (const t of xs.ticks) add("text", { x: X(t), y: r2(bottom + 0.85 * rem), "font-size": small, "text-anchor": "middle", "dominant-baseline": "central", class: "number" }, P.fmt(t, xd));
        for (const t of ys.ticks) add("text", { x: r2(p.box.left - 0.45 * rem), y: Y(t), "font-size": small, "text-anchor": "end", "dominant-baseline": "central", class: "number" }, P.fmt(t, yd));
      }
      // The names go outside the area, where nothing is drawn: x's under the right end, y's over the top of its axis.
      const name = (words, left, mid) => {
        if (isMaths(words)) {
          const el = add("foreignObject", {});
          placeMaths(el, { words, left: left(measured.get(`${r2(0.86 * rem)}|${words}`)?.w ?? widthOf(words, 0.86 * rem)), mid, fontSize: r2(0.86 * rem), fill: "var(--text)" });
          return;
        }
        const w = widthOf(words, 0.86 * rem, 500);
        const wide = p.sheet.width - 0.8 * rem;
        const px = 0.86 * rem * (w > wide ? Math.max(0.7, wide / w) : 1);
        add("text", { x: r2(left(Math.min(w, wide))), y: r2(mid), "font-size": r2(px), "dominant-baseline": "central", class: "axis-name" }, words);
      };
      if (o.x) name(String(o.x), (w) => Math.max(p.sheet.left + 0.4 * rem, p.box.left + p.box.width - w), bottom + (o.ticks === false ? 0.9 : 2.05) * rem);
      if (o.y) name(String(o.y), () => p.sheet.left + 0.75 * rem, p.box.top - 1.05 * rem);
    }

    /* ---------- what they take hold of in the drawing ---------- */

    /** Where the pointer is, in the drawing's pixels. */
    const pointAt = (e) => {
      const r = svg.getBoundingClientRect();
      const k = size.width / (r.width || 1);
      return [(e.clientX - r.left) * k, (e.clientY - r.top) * k];
    };
    const inPane = (p, [x, y], room = 0) => x >= p.box.left - room && x <= p.box.left + p.box.width + room && y >= p.box.top - room && y <= p.box.top + p.box.height + room;
    const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    let holding = 0;
    /** Whether they are at the keys now, which is when a thing in focus shows it. */
    let byKeys = false;
    window.addEventListener("keydown", () => (byKeys = true), true);
    window.addEventListener("pointerdown", () => (byKeys = false), true);

    /**
     * One knob on the drawing, for a handle, a slider's grip or the flag of a guess: yellow with a dark edge, as everything they
     * may take hold of. `where()` is its place in the lab's units, `move(x, y, px, py)` takes it somewhere, `keys(dx, dy, big)`
     * is one press of an arrow key, and `words()` what stands beside it.
     */
    function makeKnob(kind, label, { where, move, keys, words, start, end }) {
      const g = svgEl("g", { class: `handle ${kind}`, tabindex: 0, role: "slider", "aria-label": label });
      const area = svgEl("path", { class: "area" });
      const was = svgEl("circle", { class: "was" });
      const hit = svgEl("circle", { class: "hit" });
      const ring = svgEl("circle", { class: "ring" });
      const name = svgEl("text", { class: "handle-label", "dominant-baseline": "central" });
      g.append(area, was, hit, ring, name);
      handleLayer.append(g);
      let grab = null;
      g.addEventListener("pointerdown", (e) => {
        if (!host.interactive || e.button !== 0 || dead || (locked && kind !== "flag")) return;
        e.preventDefault();
        e.stopPropagation();
        const at = where();
        const [px, py] = pointAt(e);
        grab = { id: e.pointerId, dx: mainPane.scale.px(at[0]) - px, dy: mainPane.scale.py(at[1]) - py, px, py };
        g.setPointerCapture(e.pointerId);
        g.classList.add("held");
        holding++;
        readAt(null);
        g.focus({ preventScroll: true });
        start?.();
      });
      g.addEventListener("pointermove", (e) => {
        if (!grab || e.pointerId !== grab.id) return;
        let [px, py] = pointAt(e);
        // With Shift the knob moves a tenth as far as the hand, for an exact place.
        if (e.shiftKey) {
          const at = where();
          [px, py] = [mainPane.scale.px(at[0]) - grab.dx + (px - grab.px) * 0.1, mainPane.scale.py(at[1]) - grab.dy + (py - grab.py) * 0.1];
        }
        [grab.px, grab.py] = pointAt(e);
        move(mainPane.scale.wx(px + grab.dx), mainPane.scale.wy(py + grab.dy), px + grab.dx, py + grab.dy);
      });
      const drop = (e) => {
        if (!grab || e.pointerId !== grab.id) return;
        grab = null;
        holding--;
        g.classList.remove("held");
        end?.();
        redraw();
      };
      g.addEventListener("pointerup", drop);
      g.addEventListener("pointercancel", drop);
      g.addEventListener("keydown", (e) => {
        const step = ARROWS[e.key];
        if (!step || !host.interactive || (locked && kind !== "flag")) return;
        e.preventDefault();
        g.classList.add("keys");
        keys(step[0], step[1], e.shiftKey);
      });
      g.addEventListener("focus", () => { g.classList.toggle("keys", byKeys); redraw(); });
      g.addEventListener("blur", () => { g.classList.remove("keys"); redraw(); });
      g.addEventListener("keyup", (e) => { if (ARROWS[e.key]) end?.(true); });
      let size2 = 0;
      return {
        g, area, was, words,
        /** The room it takes on the drawing, for the names that look for a place. */
        disc() {
          const at = where();
          if (!at || !ok(at[0], at[1])) return null;
          const [x, y, r] = [mainPane.scale.px(at[0]), mainPane.scale.py(at[1]), 0.7 * rem];
          return [x - r, y - r, x + r, y + r];
        },
        /** Puts it where it belongs now; false when it has no place. */
        place() {
          const at = where();
          const on = !!at && ok(at[0], at[1]);
          g.classList.toggle("off", !on);
          if (!on) return null;
          const [cx, cy] = [r2(mainPane.scale.px(at[0])), r2(mainPane.scale.py(at[1]))];
          apply(hit, { cx, cy, r: r2(1.35 * rem) });
          apply(ring, { cx, cy, r: r2(0.62 * rem), "stroke-width": r2(rem / 8) });
          const text = words();
          if (name.textContent !== text) name.textContent = text;
          if (text) {
            const px = 0.86 * rem;
            const w = widthOf(text, px, 600);
            const h = px * 1.25;
            const p = mainPane;
            const room = [p.sheet.left + 0.3 * rem, p.sheet.top + 0.3 * rem, p.sheet.left + p.sheet.width - 0.3 * rem, p.sheet.top + p.sheet.height - 0.3 * rem];
            const off = 0.95 * rem;
            const spots = [[off, -h * 0.55, 0], [off, h * 0.55, 0.1], [-off - w, -h * 0.55, 0.2], [-off - w, h * 0.55, 0.3], [-w / 2, -off - h / 2, 0.1], [-w / 2, off + h / 2, 0.2]]
              .map(([dx, dy, cost]) => ({ box: [cx + dx, cy + dy - h / 2, cx + dx + w, cy + dy + h / 2], cost }));
            const spot = spotFor(`knob|${label}`, spots, room, true);
            occupied.push(spot.box);
            apply(name, { x: r2(P.clamp(spot.box[0], room[0], Math.max(room[0], room[2] - w))), y: r2((spot.box[1] + spot.box[3]) / 2), "font-size": r2(px) });
          }
          g.setAttribute("aria-valuetext", text || `${P.fmt(at[0])}, ${P.fmt(at[1])}`);
          size2 = r2(0.62 * rem);
          return { cx, cy, r: size2 };
        },
      };
    }

    const knobs = new Map();
    for (const c of handles) {
      const span = (r, all) => (r[1] - r[0] || all[1] - all[0]);
      const digits = (r, all) => (c.snap ? P.decimalsOf(c.snap) : Math.max(0, Math.min(6, 2 - Math.floor(Math.log10(span(r, all))))));
      const knob = makeKnob("free", c.label, {
        where: () => [values[c.id].x, values[c.id].y],
        start: () => begin(c.id),
        end: (key) => (key ? settleSoon() : release()),
        move: (x, y) => { begin(c.id, true); values[c.id] = controls.get(c.id).put(x, y); changed(c.id); },
        keys: (dx, dy, big) => {
          const k = big ? 0.1 : 0.02;
          const at = values[c.id];
          const by = (r, all) => (c.snap ? c.snap * (big ? 5 : 1) : k * span(r, all));
          begin(c.id, true);
          values[c.id] = controls.get(c.id).put(at.x + dx * by(c.area.x, view.x), at.y + dy * by(c.area.y, view.y));
          changed(c.id);
        },
        // While it's held it says where it is, in the directions it can go.
        words: () => {
          const at = values[c.id];
          if (!knob.g.classList.contains("held") && !knob.g.classList.contains("keys")) return c.label;
          const x = c.area.x[1] > c.area.x[0] ? P.fmt(at.x, digits(c.area.x, view.x)) : "";
          const y = c.area.y[1] > c.area.y[0] ? P.fmt(at.y, digits(c.area.y, view.y)) : "";
          return `${c.label} ${[x, y].filter(Boolean).join(", ")}`;
        },
      });
      knobs.set(c.id, knob);
    }
    /** The sliders that sit on the drawing get their knobs once the script has said where (grip). */
    function makeGrips() {
      for (const [id, control] of controls) {
        const { c, place } = control;
        if (!place) continue;
        const at = (x) => {
          const p = place(x);
          return Array.isArray(p) ? p : p && typeof p === "object" ? [p.x, p.y] : null;
        };
        knobs.set(id, makeKnob("grip", c.label, {
          where: () => at(values[id]),
          start: () => begin(id),
          end: (key) => (key ? settleSoon() : release()),
          move: (_x, _y, px, py) => {
            const best = pure.nearest((x) => { const p = at(x); return p && [mainPane.scale.px(p[0]), mainPane.scale.py(p[1])]; }, [px, py], c);
            if (best === null || best === values[id]) return;
            begin(id, true);
            values[id] = best;
            changed(id);
          },
          keys: (dx, dy, big) => {
            begin(id, true);
            values[id] = P.snap(values[id] + (dx || dy) * c.step * (big ? 10 : 1), c.min, c.max, c.step);
            changed(id);
          },
          words: () => `${c.label} ${control.say(values[id])}`,
        }));
      }
      for (const id of gripped) if (controls.has(id) && !controls.get(id).place) throw new Error(`grip("${id}"): call it once, at the top of the script.`);
    }

    /** The flag of a guess in the drawing: a line across it at the value, with what they say on a tag. */
    let flag = null;
    if (predict?.along) {
      const x = predict.along === "x";
      const middle = (predict.range[0] + predict.range[1]) / 2;
      const spot = () => {
        const at = guess.value ?? middle;
        return x ? [at, mainPane.scale.wy(mainPane.box.top + 0.9 * rem)] : [mainPane.scale.wx(mainPane.box.left + mainPane.box.width - 1.6 * rem), at];
      };
      flag = makeKnob("flag", COPY.guess, {
        where: spot,
        move: (px, py) => setGuess(x ? px : py),
        end: () => { if (guess.value === null) setGuess(middle); },
        keys: (dx, dy, big) => setGuess((guess.value ?? middle) + (dx || dy) * predict.step * (big ? 10 : 1)),
        words: () => (guess.value === null ? "?" : sayNumber(predict.of, guess.value)),
      });
    }

    /** Names keep clear of what lies on the drawing: the knobs, and the lines of a guess and of what came. */
    function keepClear() {
      for (const p of panes) occupied.push(...(p.numbers ?? []));
      const guessing = !!flag && asking === "guess";
      for (const knob of [...knobs.values(), ...(guessing ? [flag] : [])]) {
        const box = knob.disc();
        if (box) occupied.push(box);
      }
      if (guessing) {
        const { left, top, width, height } = mainPane.box;
        for (const n of [guess.value, guess.truth]) {
          if (typeof n !== "number") continue;
          if (predict.along === "x") dotLine(mainPane.scale.px(n), top, mainPane.scale.px(n), top + height);
          else dotLine(left, mainPane.scale.py(n), left + width, mainPane.scale.py(n));
        }
      }
      if (drawn) {
        dotPath(guessPoints(), guessPane);
        if (guess.worst) dotPath([[guess.worst.x, guess.worst.guess], [guess.worst.x, guess.worst.truth]], guessPane);
      }
    }

    function placeHandles() {
      for (const [id, knob] of knobs) {
        knob.place();
        const { c } = controls.get(id);
        const old = trace?.settings[id];
        const p = mainPane;
        if (c.type === "handle") {
          const [ax0, ax1] = c.area.x;
          const [ay0, ay1] = c.area.y;
          const [X, Y] = [(n) => r2(p.scale.px(n)), (n) => r2(p.scale.py(n))];
          apply(knob.area, { d: `M${X(ax0)} ${Y(ay0)}H${X(ax1)}V${Y(ay1)}H${X(ax0)}Z`, "stroke-width": r2(rem / 12) });
          const moved = old && (old.x !== values[id].x || old.y !== values[id].y);
          apply(knob.was, { cx: moved ? X(old.x) : 0, cy: moved ? Y(old.y) : 0, r: moved ? r2(0.34 * rem) : 0 });
        } else {
          const place = old !== undefined && old !== values[id] ? controls.get(id).place(old) : null;
          const at = Array.isArray(place) ? place : null;
          apply(knob.was, { cx: at ? r2(p.scale.px(at[0])) : 0, cy: at ? r2(p.scale.py(at[1])) : 0, r: at && ok(at[0], at[1]) ? r2(0.34 * rem) : 0 });
        }
      }
      placeHolds();
      flag?.place();
      flag?.g.classList.toggle("unset", guess.value === null);
      flag?.g.classList.toggle("told", revealed);
      flag?.g.classList.toggle("off", asking !== "guess");
    }

    /* ---------- the guess and the goal in the drawing ---------- */

    /** Their line as points in the lab's units: straight between the places they drew. */
    function guessPoints() {
      const [lo, hi] = guessPane.base.x;
      const pts = [];
      guess.line?.forEach((y, i) => { if (y !== null) pts.push([lo + ((hi - lo) * i) / (GUESS_POINTS - 1), y]); });
      return pts;
    }
    /** The curve with this name: a plot's function, or what a track has recorded. */
    function curveNamed(name) {
      const c = curves.find((q) => q.name === name && !q.pale && q.pane === guessPane) ?? curves.find((q) => q.name === name && !q.pale);
      if (c) return c.at;
      const tr = tracks.get(name);
      return tr ? (x) => pure.along(tr.pts, x) : null;
    }
    if (drawn) {
      guess.line = new Array(GUESS_POINTS).fill(null);
      const pad = svgEl("rect", { class: "pad", tabindex: 0, role: "slider", "aria-label": COPY.drawHere, "aria-valuetext": "" });
      guessLayer.append(pad);
      guess.pad = pad;
      let last = null;
      let at = 0;
      const put = (x, y) => {
        const { box, scale } = guessPane;
        const i = P.clamp(Math.round(((x - box.left) / box.width) * (GUESS_POINTS - 1)), 0, GUESS_POINTS - 1);
        const h = P.clamp(scale.wy(y), guessPane.view.y[0], guessPane.view.y[1]);
        if (last) {
          const n = Math.abs(i - last.i);
          for (let k = 0; k <= n; k++) guess.line[last.i + Math.sign(i - last.i) * k] = n ? last.h + ((h - last.h) * k) / n : h;
        } else guess.line[i] = h;
        last = { i, h };
        at = i;
        drewSome();
      };
      const drewSome = () => {
        const pts = guess.line.filter((y) => y !== null).length;
        const first = guess.line.findIndex((y) => y !== null);
        const end = guess.line.findLastIndex((y) => y !== null);
        guess.ready = pts > 1 && (end - first) / (GUESS_POINTS - 1) > 0.7;
        showGo();
        redraw();
      };
      pad.addEventListener("pointerdown", (e) => {
        if (!host.interactive || e.button !== 0 || dead || revealed || status !== "still" && clock) return;
        e.preventDefault();
        pad.setPointerCapture(e.pointerId);
        last = null;
        holding++;
        guess.drawing = e.pointerId;
        put(...pointAt(e));
      });
      pad.addEventListener("pointermove", (e) => {
        if (guess.drawing !== e.pointerId) return;
        for (const q of e.getCoalescedEvents?.() ?? [e]) put(...pointAt(q));
      });
      const up = (e) => {
        if (guess.drawing !== e.pointerId) return;
        guess.drawing = null;
        holding--;
        // A hand shakes: the line is evened out a little once it is drawn.
        for (let turn = 0; turn < 2; turn++) {
          const from = guess.line;
          guess.line = from.map((y, i) => (y === null || i < 1 || i > GUESS_POINTS - 2 || from[i - 1] === null || from[i + 1] === null ? y : (from[i - 1] + 2 * y + from[i + 1]) / 4));
        }
        redraw();
      };
      pad.addEventListener("pointerup", up);
      pad.addEventListener("pointercancel", up);
      // By keys: left and right along the line, up and down raise and lower it there.
      pad.addEventListener("keydown", (e) => {
        const step = ARROWS[e.key];
        if (!step || revealed || !host.interactive) return;
        e.preventDefault();
        const { y } = guessPane.base;
        const from = guess.line[at] ?? guessStart()?.[1] ?? (y[0] + y[1]) / 2;
        const next = P.clamp(at + step[0] * 4, 0, GUESS_POINTS - 1);
        const h = P.clamp(from + step[1] * (y[1] - y[0]) * 0.04, y[0], y[1]);
        for (let i = Math.min(at, next); i <= Math.max(at, next); i++) if (guess.line[i] === null || step[1]) guess.line[i] = h;
        at = next;
        guess.line[at] ??= h;
        pad.setAttribute("aria-valuetext", `${P.fmt(guessPane.base.x[0] + ((guessPane.base.x[1] - guessPane.base.x[0]) * at) / (GUESS_POINTS - 1))}, ${P.fmt(guess.line[at])}`);
        drewSome();
      });
    }
    /** Where the real curve starts, which their line may start from too. */
    let hiddenCurve = null;
    function guessStart() {
      const x = guessPane.base.x[0];
      const y = hiddenCurve ? hiddenCurve(x) : tracks.get(drawn)?.pts[0]?.[1];
      return Number.isFinite(y) ? [x, y] : null;
    }

    function drawGuess() {
      const add = [];
      const marks = [];
      const p = mainPane;
      const g = typeof asking === "number" ? goals[asking] : null;
      if (g?.along) {
        // The mark to land on: a green strip across the drawing.
        const [a, b] = g.along === "x" ? g.between.map((n) => p.scale.px(n)) : g.between.map((n) => p.scale.py(n)).reverse();
        const wide = Math.max(b - a, 0.35 * rem);
        const from = (a + b) / 2 - wide / 2;
        const { left, top, width, height } = p.box;
        marks.push(["rect", g.along === "x" ? { x: r2(from), y: r2(top), width: r2(wide), height: r2(height), class: "goal" } : { x: r2(left), y: r2(from), width: r2(width), height: r2(wide), class: "goal" }]);
        const base = P.clamp(0, p.view.y[0], p.view.y[1]);
        marks.push(["path", g.along === "x" ? { d: `M${r2(from)} ${r2(p.scale.py(base))}h${r2(wide)}`, class: `goal-edge${g.done ? " done" : ""}`, "stroke-width": r2(0.4 * rem) } : { d: `M${r2(left)} ${r2(from)}v${r2(wide)}`, class: `goal-edge${g.done ? " done" : ""}`, "stroke-width": r2(0.4 * rem) }]);
      }
      // The guess has said what it had to once they go on to the next question.
      if (predict?.along && asking === "guess" && (guess.value !== null || !revealed)) {
        const x = predict.along === "x";
        const { left, top, width, height } = p.box;
        const lineAt = (n) => (x ? `M${r2(p.scale.px(n))} ${r2(top)}V${r2(top + height)}` : `M${r2(left)} ${r2(p.scale.py(n))}H${r2(left + width)}`);
        if (guess.value !== null) add.push(["path", { d: lineAt(guess.value), class: "guess-line", "stroke-width": r2(rem / 5) }], ["path", { d: lineAt(guess.value), class: "guess-core", "stroke-width": r2(rem / 9) }]);
        if (guess.truth !== undefined && guess.value !== null) {
          // The gap between what they said and what came, with an arrow to where it really is.
          add.push(["path", { d: lineAt(guess.truth), class: "truth-line", "stroke-width": r2(rem / 8) }]);
          const [a, b] = x ? [p.scale.px(guess.value), p.scale.px(guess.truth)] : [p.scale.py(guess.value), p.scale.py(guess.truth)];
          const side = x ? top + 2.6 * rem : left + width - 4 * rem;
          if (Math.abs(b - a) > 1.2 * rem) {
            const [t, l, r] = x ? P.arrowHead(a, side, b, side, 0.55 * rem) : P.arrowHead(side, a, side, b, 0.55 * rem);
            add.push(["path", { d: `${x ? `M${r2(a)} ${r2(side)}H${r2(b)}` : `M${r2(side)} ${r2(a)}V${r2(b)}`}M${r2(l[0])} ${r2(l[1])}L${r2(t[0])} ${r2(t[1])}L${r2(r[0])} ${r2(r[1])}`, class: "gap", "stroke-width": r2(rem / 9) }]);
          }
        }
      }
      if (drawn) {
        const q = guessPane;
        const pts = guessPoints();
        const start = !revealed ? guessStart() : null;
        if (guess.worst && !sweep) {
          // Where they were furthest off.
          const [px, a, b] = [q.scale.px(guess.worst.x), q.scale.py(guess.worst.guess), q.scale.py(guess.worst.truth)];
          add.push(["path", { d: `M${r2(px)} ${r2(a)}V${r2(b)}`, class: "gap", "stroke-width": r2(rem / 9), "stroke-dasharray": `${r2(rem / 6)} ${r2(rem / 4)}` }]);
          for (const y of [a, b]) add.push(["circle", { cx: r2(px), cy: r2(y), r: r2(0.24 * rem), class: "gap-end" }]);
        }
        if (pts.length > 1) {
          const d = through(pts, q);
          add.push(["path", { d, class: "guess-line", "stroke-width": r2(rem / 3.4) }], ["path", { d, class: "guess-core", "stroke-width": r2(rem / 5.6) }]);
        }
        if (start) add.push(["circle", { cx: r2(q.scale.px(start[0])), cy: r2(q.scale.py(start[1])), r: r2(0.36 * rem), class: "start" }]);
        if (!pts.length && !revealed) {
          const { left, top, width, height } = q.box;
          add.push(["text", { x: r2(left + width / 2), y: r2(top + height / 2), "font-size": r2(rem), "text-anchor": "middle", "dominant-baseline": "central", class: "invite" }, COPY.drawHere]);
        }
        // A little past the axes, so that a line can start right on them, where the curve starts.
        const more = 0.9 * rem;
        apply(guess.pad, { x: r2(q.box.left - more), y: r2(q.box.top - more), width: r2(q.box.width + 2 * more), height: r2(q.box.height + 2 * more) });
        guess.pad.classList.toggle("off", revealed);
      }
      for (const [layer, list, keep] of [[goalLayer, marks, null], [guessLayer, add, guess.pad ?? null]]) {
        const old = [...layer.children].filter((el) => el !== keep);
        const same = old.length === list.length && old.every((el, i) => el.localName === list[i][0]);
        if (!same) old.forEach((el) => el.remove());
        list.forEach(([tag, attrs, text], i) => {
          const el = same ? old[i] : svgEl(tag);
          apply(el, attrs);
          if (text !== undefined && el.textContent !== text) el.textContent = text;
          if (!same) layer.insertBefore(el, keep);
        });
      }
    }

    /* ---------- the line that reads the curves ---------- */

    /** {pane, x}: where they are reading, or null. */
    let reading = null;
    const readPad = deep ? null : svgEl("rect", { class: "read-pad", tabindex: 0, role: "slider", "aria-label": COPY.read });
    if (readPad) handleLayer.before(readPad);
    const readable = () => (graphPane && curves.some((c) => c.pane === graphPane) ? graphPane : curves.some((c) => c.pane === mainPane) ? mainPane : null);
    function readAt(at) {
      const x = at && P.clamp(at.x, at.pane.view.x[0], at.pane.view.x[1]);
      if (!at && !reading) return;
      reading = at ? { pane: at.pane, x, stay: at.stay } : null;
      drawReading();
    }
    function drawReading() {
      if (!readPad) return;
      const p = reading?.pane;
      const found = !reading ? [] : curves.filter((c) => c.pane === p).map((c) => ({ ...c, y: c.at(reading.x) })).filter((c) => typeof c.y === "number" && Number.isFinite(c.y) && c.y >= p.view.y[0] && c.y <= p.view.y[1]);
      const add = [];
      if (found.length) {
        const x = p.scale.px(reading.x);
        const { top, height, left, width } = p.box;
        const px = 0.84 * rem;
        const h = 1.45 * rem;
        const digits = (range) => Math.max(0, Math.min(6, 2 - Math.floor(Math.log10(range[1] - range[0]))));
        add.push(["path", { d: `M${r2(x)} ${r2(top)}V${r2(top + height)}`, class: "hair", "stroke-width": r2(rem / 12) }]);
        const tag = (text, cx, cy, className, fill) => {
          const w = widthOf(text, px, 600) + 0.8 * rem;
          const l = P.clamp(cx - w / 2, p.sheet.left + 2, p.sheet.left + p.sheet.width - w - 2);
          add.push(["rect", { x: r2(l), y: r2(cy - h / 2), width: r2(w), height: r2(h), rx: r2(0.35 * rem), class: className, fill: fill ?? null }]);
          add.push(["text", { x: r2(l + w / 2), y: r2(cy), "font-size": r2(px), "text-anchor": "middle", "dominant-baseline": "central", class: `${className}-text` }, text]);
        };
        // The value of each curve beside its dot, on the side with more room, one under the other when they are close.
        const right = x < left + width * 0.6;
        const rows = found.map((c) => ({ c, dot: p.scale.py(c.y), at: p.scale.py(c.y) })).sort((a, b) => a.dot - b.dot);
        for (let i = 1; i < rows.length; i++) rows[i].at = Math.max(rows[i].at, rows[i - 1].at + h * 1.05);
        const spill = (rows.at(-1)?.at ?? 0) + h / 2 - (top + height);
        if (spill > 0) for (let i = rows.length - 1, limit = top + height - h / 2; i >= 0; i--, limit -= h * 1.05) rows[i].at = Math.min(rows[i].at, limit);
        for (const { c, dot, at } of rows) {
          add.push(["circle", { cx: r2(x), cy: r2(dot), r: r2(0.3 * rem), class: "dot", fill: c.color, opacity: c.pale ? 0.5 : null }]);
          const text = P.fmt(c.y, digits(p.view.y));
          const w = widthOf(text, px, 600) + 0.8 * rem;
          tag(text, right ? x + 0.7 * rem + w / 2 : x - 0.7 * rem - w / 2, at, c.pale ? "chip pale" : "chip", c.pale ? null : c.color);
        }
        const unit = unitOf(p.axes?.x);
        tag(withUnit(P.fmt(reading.x, digits(p.view.x)), unit && unit !== p.axes?.x ? unit : null), x, top + height + 0.85 * rem, "chip at");
        readPad.setAttribute("aria-valuetext", `${P.fmt(reading.x)}: ${found.map((c) => P.fmt(c.y)).join(", ")}`);
      }
      const old = [...readLayer.children];
      const same = old.length === add.length && old.every((el, i) => el.localName === add[i][0]);
      if (!same) readLayer.replaceChildren();
      add.forEach(([tag, attrs, text], i) => {
        const el = same ? old[i] : svgEl(tag);
        apply(el, attrs);
        if (text !== undefined && el.textContent !== text) el.textContent = text;
        if (!same) readLayer.append(el);
      });
    }
    if (readPad) {
      const tell = () => { if (reading) kitState("reading", Number(reading.x.toPrecision(4))); };
      const at = (e) => {
        if (holding || dead || guess.drawing) return;
        const q = pointAt(e);
        const p = panes.find((pn) => inPane(pn, q));
        if (!p || !curves.some((c) => c.pane === p)) return readAt(null);
        readAt({ pane: p, x: p.scale.wx(q[0]) });
        tell();
      };
      svg.addEventListener("pointermove", (e) => { if (host.interactive && !grabbed) at(e); });
      svg.addEventListener("pointerdown", (e) => { if (host.interactive && !grabbed) at(e); });
      // Under a finger the numbers can't be seen, so they stay when it lifts, until the next touch somewhere else.
      svg.addEventListener("pointerleave", (e) => { if (!reading?.stay && e.pointerType !== "touch") readAt(null); });
      window.addEventListener("pointerdown", (e) => { if (e.pointerType === "touch" && !svg.contains(e.target)) readAt(null); }, true);
      readPad.addEventListener("focus", () => { if (readPad.matches(":focus-visible") && !reading) { const p = readable(); if (p) readAt({ pane: p, x: (p.view.x[0] + p.view.x[1]) / 2, stay: true }); } });
      readPad.addEventListener("blur", () => readAt(null));
      readPad.addEventListener("keydown", (e) => {
        const step = ARROWS[e.key];
        const p = readable();
        if (!step || !p || !host.interactive) return;
        e.preventDefault();
        const span = p.view.x[1] - p.view.x[0];
        readAt({ pane: p, x: (reading?.x ?? p.view.x[0]) + (step[0] || step[1]) * span * (e.shiftKey ? 0.1 : 0.01), stay: true });
        tell();
      });
    }

    /* ---------- bodies they take hold of ---------- */

    let grabbed = null;
    if (!deep) {
      const bodyAt = (q) => {
        if (locked) return null;
        let best = null;
        for (const w of worlds) for (const b of w.bodies) {
          if (!b.grab) continue;
          const d = Math.hypot(mainPane.scale.px(b.x) - q[0], mainPane.scale.py(b.y) - q[1]);
          if (d < Math.max(1.35 * rem, b.r * mainPane.scale.sx) && (!best || d < best.d)) best = { b, d };
        }
        return best?.b ?? null;
      };
      svg.addEventListener("pointerdown", (e) => {
        if (!host.interactive || e.button !== 0 || dead) return;
        const q = pointAt(e);
        const b = bodyAt(q);
        if (!b) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        grabbed = { b, id: e.pointerId, dx: mainPane.scale.px(b.x) - q[0], dy: mainPane.scale.py(b.y) - q[1] };
        b.held = true;
        svg.setPointerCapture(e.pointerId);
        svg.classList.add("grabbing");
        readAt(null);
        acted = true;
      }, true);
      // A finger would scroll the page up and down (touch-action), and take the body out of their hand.
      svg.addEventListener("touchstart", (e) => { if (grabbed) e.preventDefault(); }, { passive: false });
      svg.addEventListener("pointermove", (e) => {
        if (!grabbed) {
          svg.classList.toggle("can-grab", !!bodyAt(pointAt(e)));
          return;
        }
        if (e.pointerId !== grabbed.id) return;
        const [px, py] = pointAt(e);
        grabbed.b.x = P.clamp(mainPane.scale.wx(px + grabbed.dx), mainPane.view.x[0], mainPane.view.x[1]);
        grabbed.b.y = P.clamp(mainPane.scale.wy(py + grabbed.dy), mainPane.view.y[0], mainPane.view.y[1]);
        redraw();
      });
      const drop = (e) => {
        if (!grabbed || e.pointerId !== grabbed.id) return;
        Object.assign(grabbed.b, { held: false, vx: 0, vy: 0 });
        grabbed = null;
        svg.classList.remove("grabbing");
        redraw();
      };
      svg.addEventListener("pointerup", drop);
      svg.addEventListener("pointercancel", drop);
    }
    /** The bodies that can be grabbed, for the keys: a ring around each to go to, arrows to carry it, Enter to let go. */
    const holds = [];
    const MOST_HOLDS = 8;
    function placeHolds() {
      const all = worlds.flatMap((w) => w.bodies).filter((b) => b.grab).slice(0, MOST_HOLDS);
      while (holds.length < all.length) {
        const i = holds.length;
        const el = svgEl("circle", { class: "hold", tabindex: 0, role: "slider" });
        const letGo = () => {
          const { body: b } = holds[i];
          if (!b?.held || grabbed) return;
          Object.assign(b, { held: false, vx: 0, vy: 0 });
          redraw();
        };
        el.addEventListener("keydown", (e) => {
          const { body: b } = holds[i];
          if (!host.interactive || locked || !b) return;
          if (e.key === "Enter" || e.key === " ") return letGo();
          const step = ARROWS[e.key];
          if (!step) return;
          e.preventDefault();
          b.held = true;
          acted = true;
          changedAt = performance.now();
          const by = (e.shiftKey ? 0.1 : 0.025) * (view.y[1] - view.y[0]);
          b.x = P.clamp(b.x + step[0] * by, mainPane.view.x[0], mainPane.view.x[1]);
          b.y = P.clamp(b.y + step[1] * by, mainPane.view.y[0], mainPane.view.y[1]);
          el.setAttribute("aria-valuetext", `${P.fmt(b.x)}, ${P.fmt(b.y)}`);
          redraw();
        });
        el.addEventListener("blur", letGo);
        handleLayer.append(el);
        holds.push({ el, body: null });
      }
      holds.forEach((h, i) => {
        h.body = all[i] ?? null;
        apply(h.el, all[i]
          ? { cx: r2(mainPane.scale.px(all[i].x)), cy: r2(mainPane.scale.py(all[i].y)), r: r2(Math.max(0.34 * rem, all[i].r * mainPane.scale.sx) + 0.35 * rem), "aria-label": named(all[i]) ? String(all[i].label) : COPY.body, display: null }
          : { display: "none" });
      });
    }

    /* ---------- a change, and what was there before it ---------- */

    /** The control they are moving now, and the time of the last change by keys. */
    let gesture = null;
    let changedAt = -Infinity;
    let changedId = null;
    let pendingTrace = null;
    const copyOf = (x) => (x && typeof x === "object" ? { ...x } : x);
    const settings = () => Object.fromEntries(ownControls.map((c) => [c.id, copyOf(values[c.id])]));
    const lastTexts = () => Object.fromEntries([...readouts].map(([id, r]) => [id, r.last]));

    /** Keeps what is there before a control moves: its curves in pale, its numbers as "was". */
    function begin(id, moving2 = false) {
      if (gesture !== id) {
        const now = performance.now();
        const same = moving2 && changedId === id && now - changedAt < SAME_CHANGE_MS;
        if (!same && !clock && !deep) pendingTrace = { settings: settings(), readouts: lastTexts(), curves: ticking ? [] : plotsNow() };
      }
      if (!moving2) gesture = id;
      else if (gesture === null) {
        changedAt = performance.now();
        changedId = id;
      }
      acted = true;
    }
    const plotsNow = () => shapes.filter((s) => s.type === "plot").map((s, i) => ({ s, i })).filter(({ s }) => s.parts && !hiddenNow(s)).map(({ s, i }) => ({ pane: s.pane, plot: i, parts: s.parts, reads: true, o: s.o }));
    function release() {
      gesture = null;
      pendingTrace = null;
      if (!moving()) {
        pass();
        settle();
      }
    }
    /** What they set with the keys counts once they have stopped pressing: ten presses to get somewhere are one try. */
    let soon = false;
    const calm = () => performance.now() - changedAt > CALM_MS;
    function settleSoon() {
      if (soon || dead) return;
      soon = true;
      const look = () => {
        if (!calm()) return host.frame(look);
        soon = false;
        if (dead || moving()) return;
        pass();
        settle();
      };
      host.frame(look);
    }
    /** Every control back where it started, and the clock with it. */
    function putBack() {
      const back = new Map(ownControls.filter((c) => c.type !== "button").map((c) => [c.id, c.type === "handle" ? { x: c.x, y: c.y } : c.value]));
      glideTo(back, () => {
        trace = null;
        lastRun = null;
        acted = false;
        if (clock) setBack();
        // What was said about the setting they left goes with it.
        if (typeof asking === "number" && !goals[asking].done) {
          judged = undefined;
          showAsk();
        }
        redraw();
      });
    }
    const movedFromStart = () => ownControls.some((c) => c.type === "handle" ? values[c.id].x !== c.x || values[c.id].y !== c.y : c.type !== "button" && values[c.id] !== c.value);
    /** The marks beside the sliders, the word under a readout and the way back, as they are after a change. */
    function writeChanges() {
      resetTool?.classList.toggle("off", !movedFromStart());
      for (const [id, { slider }] of controls) {
        const old = trace?.settings[id];
        slider?.was(old !== undefined && old !== values[id] ? old : null);
      }
      writeWas();
    }

    /* ---------- time ---------- */

    const loops = [];
    let ticking = !!clock;
    /** live: it just runs. With a clock: still, running, over. Both can be paused. */
    let status = clock ? "still" : "live";
    let slow = false;
    let ending = false;
    let runCount = 0;
    let runBy = null;
    let lastRun = null;
    let sweep = null;
    let time = 0;
    let dead = false;
    let last = null;
    let asked = 0;
    let pending = false;
    let wanted = false; // whether anything but the loop asked for the next drawing
    const steps = P.stepper(STEP, MOST_STEPS);
    const cost = [];
    let tired = 0;
    const awake = () => !dead && host.interactive && host.visible;
    const moving = () => ticking && (status === "live" || status === "running");

    function die(e) {
      if (dead) return;
      dead = true;
      host.fail(host.describe(e));
    }
    host.onFail(() => (dead = true));

    function guarded(fn, ...args) {
      try {
        fn(...args);
        return true;
      } catch (e) {
        die(e);
        return false;
      }
    }

    /** Whether he hears of the clock (lib/widgets/schemas.ts lists it for him): a lab that only loops keeps it to the student. */
    const told = !!clock || /\bworld\(/.test(data.script);
    const showGo = () => {
      if (!go) return;
      const word = goWords.has(status) ? status : "still";
      for (const [when, el] of goWords) el.classList.toggle("on", when === word);
      go.setAttribute("aria-label", goWords.get(word).textContent);
      const waits = !!predict && !revealed && !guess.ready && status !== "running";
      go.setAttribute("aria-disabled", String(waits));
      go.classList.toggle("on-hold", status === "running");
    };
    function setStatus(next) {
      status = next;
      showGo();
      pauseTool?.setAttribute("aria-pressed", String(status === "paused"));
      if (stepTool) stepTool.classList.toggle("off", status === "over");
      if (told) kitState("paused", status === "paused");
    }
    function setSlow(on) {
      slow = on;
      slowTool?.setAttribute("aria-pressed", String(slow));
      if (told) kitState("slow", slow);
    }
    function pause(on) {
      if (on && moving()) setStatus("paused");
      else if (!on && status === "paused") {
        setStatus(clock ? "running" : "live");
        last = null;
        schedule();
      }
      writeWas();
    }

    /** The run starts, goes on, or starts again. */
    function run(by) {
      if (dead) return;
      landGlide();
      if (predict && !revealed && !guess.ready && by === "student") {
        // It waits for their guess: the line that says so answers the press.
        const line = said.advice.el;
        line.classList.remove("nudge");
        void line.offsetWidth;
        line.classList.add("nudge");
        return;
      }
      if (!clock) {
        runCount++;
        kitState("run", runCount);
        return reveal();
      }
      if (status === "over") setBack();
      if (status === "still") {
        runCount++;
        runBy = by;
        kitState("run", runCount);
        if (predict && !revealed) say("", "hint");
      }
      setStatus("running");
      acted = true;
      last = null;
      schedule();
    }
    function oneStep(by) {
      if (dead || status === "over") return;
      landGlide();
      if (predict && !revealed && !guess.ready) return run(by);
      if (status === "still") {
        runCount++;
        runBy = by;
        kitState("run", runCount);
      }
      setStatus("paused");
      advance(ONE_STEP);
      pass();
      if (ending) finish();
    }

    /** Back to the start of a run, with what the last one left kept in pale. */
    function setBack() {
      if (time > 0 && !dead) {
        lastRun = { settings: runSettings ?? settings(), readouts: lastTexts(), curves: [...tracks.values()].filter((tr) => tr.pts.length > 2).map((tr) => ({ pane: tr.pane, parts: [tr.pts], reads: tr.overTime, o: tr.o })) };
        trace = lastRun;
      }
      time = 0;
      ending = false;
      tracks = new Map();
      for (const r of readouts.values()) {
        r.last = "–";
        r.raw = undefined;
        writeReadout(r);
      }
      setStatus("still");
      begin0();
      runSettings = settings();
    }
    let runSettings = null;
    /** The worlds as the script made them, then what start() says. */
    function begin0() {
      worlds = worlds.filter((w) => w.top);
      for (const w of worlds) w.bodies.forEach((b, i) => Object.assign(b, w.first?.[i]));
      phase = "start";
      inRun = true;
      for (const fn of starts) if (!guarded(fn, v)) break;
      inRun = false;
      phase = "idle";
    }

    function finish() {
      ending = false;
      setStatus("over");
      for (const r of readouts.values()) writeReadout(r);
      if (predict && !revealed) reveal();
      if (runBy === "student") {
        acted = true;
        settle();
      }
      writeChanges();
      tellParts();
    }

    function advance(n) {
      // With a clock or a world the time is that of the state the step ends in, so what is tracked is where it belongs.
      const first = !!clock || worlds.length > 0;
      for (let i = 0; i < n && !ending && !dead; i++) {
        for (const w of worlds) if (!guarded(w.step, STEP)) return false;
        if (first) time += STEP;
        inRun = true;
        for (const fn of loops) if (!guarded(fn, STEP, time)) { inRun = false; return false; }
        inRun = false;
        if (!first) time += STEP;
        if (clock && time >= clock.until - 1e-9) ending = true;
      }
      return !dead;
    }

    /** Not before their guess; and what belongs to a curve that draws itself, not before it is there. */
    const hiddenNow = (s) => (s.o?.answer === true && (!revealed || !!sweep)) || (!revealed && drawn !== null && (s.o?.label === drawn || s.o?.of === drawn));
    function pass(looping = false) {
      if (dead) return;
      shapes = [];
      phase = "pass";
      try {
        if (!three) drawWorlds();
        for (const fn of draws) fn(v, time);
      } catch (e) {
        phase = "idle";
        return die(e);
      }
      phase = "idle";
      try {
        if (three) {
          // The loop alone draws the scene only when it changed something: a lab that stands still costs the computer next to nothing.
          const all = !looping || wanted;
          wanted = false;
          return three.render(time, all);
        }
        if (drawn && !revealed) hiddenCurve = shapes.concat(fixed).find((s) => s.type === "plot" && s.o.label === drawn)?.f ?? null;
        // Axes and what never changes, then the last setting in pale, then what is there now.
        const old = drawTraces();
        const all = fixed.concat(shapes).filter((s) => !hiddenNow(s));
        const at = all.findIndex((s) => s.type === "plot" || s.type === "trace");
        const under = old.filter((s) => s.pale);
        const over = old.filter((s) => !s.pale);
        const list = (at < 0 ? [...all, ...under] : [...all.slice(0, at), ...under, ...all.slice(at)]).concat(over);
        if (graphPane) {
          scroll(graphPane);
          list.unshift({ type: "axes", pane: graphPane, o: graphPane.axes });
        } else if (clock || ticking) scroll(mainPane);
        render(list);
        const axesNow = !!mainPane.axes;
        if (axesNow !== hadAxes) {
          // Only the first drawing says whether there are axes, which need room for their numbers.
          hadAxes = axesNow;
          layout();
          render(list);
        }
        placeHandles();
        drawGuess();
        const p = readable();
        readPad.classList.toggle("off", !p);
        if (p) apply(readPad, { x: r2(p.box.left), y: r2(p.box.top), width: r2(p.box.width), height: r2(p.box.height) });
        if (reading) drawReading();
        if (gesture === null || !ticking) writeChanges();
        if (++passes % 10 === 0) tellParts();
      } catch (e) {
        die(e);
      }
    }
    let hadAxes = false;
    let passes = 0;
    /** A graph against time that runs past its end moves along with it. */
    function scroll(p) {
      if (clock && clock.until <= p.base.x[1]) return;
      const timed = [...tracks.values()].some((tr) => tr.overTime && tr.pane === p);
      if (!timed) return;
      const [lo, hi] = p.base.x;
      const past = Math.max(0, time - hi);
      if (p.view.x[0] === lo + past) return;
      p.view = { x: [lo + past, hi + past], y: p.view.y };
      p.scale = P.makeScale(p.view, p.box);
    }

    function tick(now) {
      asked = 0;
      if (!awake() || !moving()) {
        last = null;
        return;
      }
      const started = performance.now();
      const n = steps((last === null ? 0 : (now - last) / 1000) * (slow ? SLOW : 1));
      last = now;
      if (!advance(n)) return;
      pass(true);
      if (ending) return finish();
      if (!clock) {
        // A goal's number is judged once it has stood still for a moment.
        const x = typeof asking === "number" ? numberOf(goals[asking].of) : undefined;
        steadyFor = x === steadyAt ? steadyFor + 1 : 0;
        steadyAt = x;
        if (steadyFor >= 24 && acted && calm()) settle();
      }
      // The usual frame counts, not the slowest: a computer busy with something else is not the lab's doing.
      cost.push(performance.now() - started);
      if (cost.length >= 60) {
        const each = cost.sort((p, q) => p - q)[30];
        cost.length = 0;
        tired = each > SLOW_MS ? tired + 1 : 0;
        if (tired > 1) return die(new Error(`Each frame took ${Math.round(each)} ms to draw, which makes the page stutter. Draw fewer shapes, or plot fewer points.`));
      }
      schedule();
    }
    let steadyAt;
    function schedule() {
      if (moving() && !asked && phase !== "top" && awake()) asked = host.frame(tick);
    }
    /** After a control moved: the next frame draws it, whether the lab is moving or not. */
    function redraw() {
      if (phase === "top" || dead) return;
      wanted = true;
      if (moving() && awake()) return schedule();
      if (pending) return;
      pending = true;
      host.frame(() => {
        pending = false;
        pass();
      });
    }
    /** A curve that was hidden draws itself, from left to right. */
    function sweepOn() {
      host.frame((now) => {
        if (!sweep || dead) return;
        const k = Math.min(1, (now - sweep.from) / SWEEP_MS);
        sweep.k = k < 1 ? Math.max(0.01, k * k * (3 - 2 * k)) : 1;
        if (k >= 1) sweep = null;
        pass();
        if (sweep) return sweepOn();
        tellGuess();
        pass();
      });
    }
    function changed(id) {
      if (pendingTrace) {
        trace = pendingTrace;
        pendingTrace = null;
      }
      host.state(stateOf(id));
      inRun = false;
      for (const fn of listeners.get(id) ?? []) if (!guarded(fn, values[id])) return;
      const { c } = controls.get(id);
      // A setting belongs to a whole run: moving it puts the clock back to the start. A button never does, and a toggle only
      // when the run reads it.
      if (clock && (c.type === "slider" || c.type === "handle" || (c.type === "toggle" && readByRun.has(id)))) setBack();
      redraw();
      if (knobs.has(id)) tellParts();
    }

    /* ---------- what he does ---------- */

    let glide = null;
    /** Controls go to their new values so they can be followed: `to` is a map of ids and values. */
    function glideTo(to, done) {
      landGlide();
      const from = new Map([...to.keys()].map((id) => [id, copyOf(values[id])]));
      glide = { to, from, done, at: performance.now() };
      if (!awake()) return landGlide();
      const step = (now) => {
        if (!glide || glide.to !== to || dead) return;
        const k = P.clamp((now - glide.at) / GLIDE_MS, 0, 1);
        if (k >= 1) return landGlide();
        const e = k * k * (3 - 2 * k);
        for (const [id, x] of to) {
          const a = from.get(id);
          if (typeof x === "number") controls.get(id).set(a + (x - a) * e);
          else if (typeof x === "object") controls.get(id).set(a.x + (x.x - a.x) * e, a.y + (x.y - a.y) * e);
        }
        if (clock && status !== "still") setBack();
        else if (clock) begin0();
        if (!moving()) pass();
        host.frame(step);
      };
      host.frame(step);
    }
    /** A glide ends at once when something else happens. */
    function landGlide() {
      if (!glide) return;
      const { to, done } = glide;
      glide = null;
      for (const [id, x] of to) {
        if (x && typeof x === "object") controls.get(id).set(x.x, x.y);
        else controls.get(id).set(x);
      }
      for (const id of to.keys()) changed(id);
      done?.();
    }

    /** His `set`: the controls move as if the student had moved them, and the script hears it as it would then. */
    host.onSet((changes) => {
      if (dead) return;
      const to = new Map();
      for (const [name, x] of Object.entries(changes)) {
        const [id, axis] = name.split(".");
        const control = controls.get(id);
        if (!control) {
          if (deep) continue;
          if (id === "paused" && typeof x === "boolean") pause(x);
          else if (id === "slow" && typeof x === "boolean") setSlow(x);
          else if (id === "guess" && typeof x === "number" && predict?.of) setGuess(x);
          else if (id === "reading" && typeof x === "number") {
            const p = readable();
            if (p) readAt({ pane: p, x, stay: true });
          }
          continue;
        }
        const { c } = control;
        if (c.type === "slider" && !axis && typeof x === "number") to.set(id, P.snap(x, c.min, c.max, c.step));
        else if (c.type === "toggle" && !axis && typeof x === "boolean") to.set(id, x);
        else if (c.type === "handle" && (axis === "x" || axis === "y") && typeof x === "number") {
          const at = to.get(id) ?? values[id];
          to.set(id, control.put(axis === "x" ? x : at.x, axis === "y" ? x : at.y));
        }
      }
      if (!to.size) return;
      if (three) {
        for (const [id, x] of to) {
          controls.get(id).set(x);
          changed(id);
        }
        return;
      }
      const by = acted;
      if (!clock) {
        landGlide();
        pendingTrace = null;
        trace = { settings: settings(), readouts: lastTexts(), curves: ticking ? [] : plotsNow() };
      }
      // He hears the new values at once; the drawing takes half a second to get there.
      glideTo(to, () => {
        // What he sets isn't a try of theirs.
        acted = by && !!clock;
        if (typeof asking === "number") host.frame(() => (judged = numberOf(goals[asking]?.of)));
      });
    });
    if (!deep) {
      if (runs) host.action("run", () => { if (status !== "running") run("him"); });
      if (!taken.has("step") && told) host.action("step", () => oneStep("him"));
    }

    /** Where each control is, for him to point at: the panel's, the knobs', the clock's, the drawing itself and named shapes. */
    function tellParts() {
      if (dead) return;
      const out = {};
      const frameBox = (el) => {
        const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      };
      const at = svg.getBoundingClientRect();
      const k = size.width ? at.width / size.width : 1;
      const boxOf = ({ left, top, width, height }) => ({ x: at.left + left * k, y: at.top + top * k, w: width * k, h: height * k });
      out.drawing = deep ? frameBox(svg) : boxOf(mainPane.sheet);
      if (graphPane) out.graph = boxOf(graphPane.sheet);
      for (const [id, { el }] of controls) if (el) out[id] = frameBox(el);
      for (const [id, knob] of knobs) {
        const r = knob.g.querySelector(".ring");
        if (r && !knob.g.classList.contains("off")) out[id] = frameBox(r);
      }
      if (!deep) for (const [id, r] of readouts) if (!(id in out)) out[id] = frameBox(r.el.closest("div"));
      if (go && !go.classList.contains("off")) out.run = frameBox(go);
      if (flag || guessSlider) out.guess = frameBox(flag ? flag.g.querySelector(".ring") : guessSlider.el);
      for (const el of scene.querySelectorAll("[data-part]")) out[el.getAttribute("data-part")] ??= frameBox(el);
      host.parts(out);
    }

    host.onSize(() => {
      if (phase === "top") return;
      widths.clear();
      typeSize = host.rem();
      layout();
      pass();
      tellParts();
    });
    // The panel can take more room after the start (a readout with a longer number wraps to a second row), and then the
    // drawing has less.
    let room = null;
    const roomNow = () => { const r = stage.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}`; };
    new ResizeObserver(() => {
      if (room !== null && roomNow() !== room && phase !== "top" && !dead) {
        layout();
        pass();
        tellParts();
      }
      room = roomNow();
    }).observe(stage);
    host.onVisible((seen) => (seen ? schedule() : (last = null)));
    host.onInteractive((on) => (on ? schedule() : (last = null)));

    /* ---------- the script ---------- */

    // A 3D lab's models and sounds come from the page first (stage3d.js), so its script starts once they are in.
    if (three) three.prepared.then(start, die);
    else start();

    function start() {
      if (dead) return;
      typeSize = host.rem();
      layout();
      for (const id of controls.keys()) host.state(stateOf(id));
      const names = Object.keys(api);
      host.lockTimers();
      let ran = false;
      window.__lab = (run2) => {
        delete window.__lab;
        ran = true;
        // The top of the script is guarded as draw and on are: an error a kit function throws here would otherwise reach the
        // window with its words hidden, since the kit's files are of another origin to this frame ("Script error").
        guarded(run2, ...names.map((n) => api[n]));
      };
      // The script's first line is on the first line here, so the line numbers in its errors are the script's own. The inner
      // block lets it name its own things like the kit's (const v = 3) without an error.
      const script = document.createElement("script");
      script.textContent = `__lab(function (${names.join(", ")}) {{ ${data.script}\n}});\n//# sourceURL=lab.js`;
      phase = "top";
      document.body.append(script);
      phase = "idle";
      script.remove();
      delete window.__lab;
      if (host.failed) return;
      if (!ran) return die(new Error("The script didn't run. It may have a syntax error."));

      if (!three) {
        if (!guarded(makeGrips)) return;
        for (const w of worlds) w.first = w.bodies.map((b) => ({ ...b }));
        begin0();
        if (dead) return;
        runSettings = settings();
        opening = caseOf(runSettings);
        // A lab that stands still has no use for a pause.
        if (!ticking) for (const el of [pauseTool, stepTool, slowTool]) el?.remove();
        if (!tools.childElementCount) tools.remove();
        if (clock || ticking) {
          setStatus(status);
          setSlow(false);
        }
        showGo();
        showAsk();
        tellAsk();
        if (predict) lock(true);
        for (const r of readouts.values()) writeReadout(r);
        guessSlider?.el.classList.add("unset");
        if (guessSlider) {
          guessSlider.show((predict.range[0] + predict.range[1]) / 2);
          guessSlider.out.textContent = "?";
        }
        if (!panel.childElementCount) panel.remove();
        layout();
      }
      pass();
      if (dead) return;
      if (three) {
        const empty = three.empty();
        if (empty) return die(new Error(empty));
      } else {
        judged = typeof asking === "number" ? numberOf(goals[asking].of) : undefined;
        if (!fixed.length && !shapes.length && !handles.length && !tracks.size) return die(new Error("The lab drew nothing. Put its shapes inside draw((v, t) => { … })."));
        // Where its parts are, for him to point at (step 2). A 3D lab's own parts are reported by its stage.
        tellParts();
      }
      host.ready();
      schedule();
    }
  }

  build.pure = pure;
  (window.widgetKinds ??= {}).lab = build;
})();
