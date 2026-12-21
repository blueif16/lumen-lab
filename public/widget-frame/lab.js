// The lab kit. A lab is controls (sliders, toggles, buttons, handles to drag), a drawing and readouts, and a short script
// of the companion's that says what to draw. lib/widgets/guide.ts tells the model how to write one: change the two together.
//
// Step 2: every control's value and every readout is a state of its own (a handle's are "aim.x" and "aim.y", a button's how
// often it was pressed), every button is an action, and the script can add its own with report(name, value) and action(name, fn), and fire a mark with mark(id).
// He moves the controls with `set` and presses with `call`, as if the student did. All of it goes through the host
// (runtime.js), the same for every kind and for a 3D lab.
//
// The drawing is redrawn whole every time: the script's draw() says what is there now, and the kit makes the SVG match it,
// reusing the elements it already has. So the script never keeps track of shapes, only of numbers. Positions are in the
// lab's own units (metres, seconds, euros) with y going up; sizes of marks and text are the kit's, so they read at any size.
(() => {
  "use strict";
  const P = window.widgetPure;
  const SVG = "http://www.w3.org/2000/svg";
  const HTML = "http://www.w3.org/1999/xhtml";
  /** The loop's fixed step, in seconds, and the most steps one frame may take after a slow one. */
  const STEP = 1 / 60;
  const MOST_STEPS = 8;
  const MAX_SHAPES = 3000;
  /** A lab whose frames take longer than this on average, over a second of frames, makes the whole page stutter. */
  const SLOW_MS = 40;
  /** Room around the lab's own area for the numbers and names on the axes, in rem. */
  const MARGIN = { left: 2.9, right: 1.3, top: 1.9, bottom: 3.1 };
  const LINE = { primary: "var(--primary-line)", accent: "var(--accent-line)", ink: "var(--text)", text: "var(--text)", muted: "var(--muted)" };
  const FILL = { primary: "var(--primary)", accent: "var(--accent)", ink: "var(--text)", text: "var(--text)", muted: "var(--muted)" };
  /** Units that go straight after the number: 45°, 30%. Money goes before it: $12. */
  const TIGHT = /^(°|%|′|″|'|")/;
  const MONEY = /^[$€£¥₹₩]$/;
  /** Things a page asks of any object, which aren't a missing control. */
  const ASKED = new Set(["toJSON", "then", "constructor", "valueOf", "toString", "inspect", "nodeType", "$$typeof", "length"]);
  /** The 3D stage (stage3d.js), loaded before this file only into 3D labs, and taken before a lab's script could reach it. */
  const STAGE_3D = window.widgetStage3d ?? null;
  delete window.widgetStage3d;
  /** The 2D kit's shapes, which a 3D lab has its own of. */
  const SHAPES_2D = ["line", "arrow", "circle", "rect", "path", "point", "points", "text", "axes", "plot"];

  function build(host, spec) {
    const { make, tex } = host;
    const data = spec.data;
    const view = data.view ?? { x: [0, 1], y: [0, 1], aspect: 1 }; // a 3D lab has none
    const aspect = view.aspect ?? (view.x[1] - view.x[0]) / (view.y[1] - view.y[0]);

    /* ---------- the page ---------- */

    const svgEl = (tag, attrs) => {
      const el = document.createElementNS(SVG, tag);
      if (attrs) apply(el, attrs);
      return el;
    };
    const svg = svgEl("svg", { class: "drawing", role: "img", "aria-label": spec.title });
    // Two edges for shapes: shapes may stick out a little (a ball resting on the ground), curves stop at the axes.
    const clipRect = svgEl("rect");
    const clip = svgEl("clipPath", { id: "kit-area" });
    clip.append(clipRect);
    const curveRect = svgEl("rect");
    const curveClip = svgEl("clipPath", { id: "kit-curves" });
    curveClip.append(curveRect);
    const defs = svgEl("defs");
    defs.append(clip, curveClip);
    const scene = svgEl("g", { class: "scene" });
    const handleLayer = svgEl("g", { class: "handles" });
    svg.append(defs, scene, handleLayer);
    // A 3D lab draws on the 3D stage (stage3d.js) instead of the SVG; everything else here is the same for both.
    const deep = data.stage === "3d";
    const stage = deep ? make("div", "stage deep") : make("div", "stage", svg);
    const panel = make("aside", "panel");
    const main = make("main", "lab", stage, panel);

    /* ---------- controls ---------- */

    const values = Object.create(null);
    const controls = new Map();
    const listeners = new Map();
    const known = (map, what) => (map.size ? `The ${what} are: ${[...map.keys()].join(", ")}.` : `This lab has no ${what}.`);
    const withUnit = (text, unit) => (!unit ? text : MONEY.test(unit) ? (text.startsWith("-") ? `-${unit}${text.slice(1)}` : unit + text) : TIGHT.test(unit) ? text + unit : `${text} ${unit}`);

    for (const c of data.controls) {
      const name = make("span", "name");
      tex(name, c.label);
      if (c.type === "slider") {
        const input = make("input");
        Object.assign(input, { type: "range", min: c.min, max: c.max, step: c.step, value: c.value });
        const out = make("output");
        const digits = P.decimalsOf(c.step);
        const shown = () => (out.textContent = withUnit(P.fmt(values[c.id], digits), c.unit));
        values[c.id] = c.value;
        input.addEventListener("input", () => {
          values[c.id] = Number(input.value);
          shown();
          changed(c.id);
        });
        shown();
        const el = make("label", "control slider", make("span", "head", name, out), input);
        panel.append(el);
        controls.set(c.id, { c, el, set: (x) => { values[c.id] = P.snap(x, c.min, c.max, c.step); input.value = values[c.id]; shown(); } });
      } else if (c.type === "toggle") {
        const input = make("input");
        Object.assign(input, { type: "checkbox", checked: c.value });
        input.setAttribute("role", "switch");
        values[c.id] = c.value;
        input.addEventListener("change", () => {
          values[c.id] = input.checked;
          changed(c.id);
        });
        const el = make("label", "control toggle", input, make("span", "track"), name);
        panel.append(el);
        controls.set(c.id, { c, el, set: (x) => (values[c.id] = input.checked = !!x) });
      } else if (c.type === "button") {
        const button = make("button", "control button", name);
        button.type = "button";
        values[c.id] = 0;
        button.addEventListener("click", () => {
          values[c.id]++;
          changed(c.id);
        });
        panel.append(button);
        controls.set(c.id, { c, el: button, set: () => { throw new Error(`set("${c.id}"): a button has nothing to set. Keep what it starts in a variable of the script.`); } });
        // Every button is an action: his `call` presses it as the student would.
        host.action(c.id, () => {
          if (dead) return;
          values[c.id]++;
          changed(c.id);
        });
      } else if (c.type === "handle") {
        values[c.id] = { x: c.x, y: c.y };
        controls.set(c.id, { c, set: (x, y) => (values[c.id] = P.inside(c.area, ...take(`set("${c.id}")`, [x, y], 2).nums)) });
      }
    }
    const handles = data.controls.filter((c) => c.type === "handle");

    /** The script reads its controls from here: v.speed. Asking for one that isn't there is an error that says which there are. */
    const v = new Proxy(values, {
      get(target, key) {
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
    if (data.readouts.length) {
      const list = make("dl", "readouts");
      for (const r of data.readouts) {
        const name = make("dt");
        tex(name, r.label);
        const value = make("span", "value", "–");
        const unit = r.unit ? make("span", MONEY.test(r.unit) ? "unit money" : TIGHT.test(r.unit) ? "unit tight" : "unit", r.unit) : null;
        list.append(make("div", null, name, MONEY.test(r.unit ?? "") ? make("dd", null, unit, value) : make("dd", null, value, unit)));
        // A readout may share its control's id (v.speed, show("speed")); as a state it is then "speed_shown".
        const state = data.controls.some((c) => c.id === r.id) ? `${r.id}_shown` : r.id;
        readouts.set(r.id, { r, el: value, last: "–", state });
      }
      panel.append(list);
    }
    const hasPanel = panel.childElementCount > 0;
    if (!hasPanel) panel.remove();
    document.body.append(main);
    if (deep && !STAGE_3D) throw new Error("The 3D kit didn't load.");
    const three = deep ? STAGE_3D(host, spec, { stage, redraw: () => redraw(), loop: () => api.loop(), die: (e) => die(e), guarded: (fn, ...a) => guarded(fn, ...a), phase: () => phase, v }) : null;

    /* ---------- size ---------- */

    let size = { width: 0, height: 0 };
    let box = { left: 0, top: 0, width: 1, height: 1 };
    let rem = 16;
    let scale = P.makeScale(view, box);

    /** The lab's own area at the shape the lab asked for, as big as fits in `room`, and the margins around it. */
    function fitIn(room) {
      const mx = (MARGIN.left + MARGIN.right) * rem;
      const my = (MARGIN.top + MARGIN.bottom) * rem;
      const inner = { width: Math.max(10, room.width - mx), height: 0 };
      inner.height = inner.width / aspect;
      if (inner.height + my > room.height) {
        inner.height = Math.max(10, room.height - my);
        inner.width = inner.height * aspect;
      }
      return inner;
    }

    /**
     * The drawing takes the room it has. The controls go beside it or under it, whichever leaves the drawing bigger: a wide
     * view in a wide frame still draws bigger with them underneath.
     */
    function layout() {
      rem = host.rem();
      if (three) {
        // The scene fills the stage, and the controls go beside it or under it, whichever leaves it bigger.
        const area = (side) => {
          main.classList.toggle("side", side);
          const r = stage.getBoundingClientRect();
          return r.width * r.height;
        };
        main.classList.toggle("side", hasPanel && area(true) > area(false) * 1.04);
        return three.layout();
      }
      apply(svg, { width: 0, height: 0 });
      const tries = (hasPanel ? [false, true] : [false]).map((side) => {
        main.classList.toggle("side", side);
        return { side, inner: fitIn(stage.getBoundingClientRect()) };
      });
      const best = tries.reduce((a, b) => (b.inner.width * b.inner.height > a.inner.width * a.inner.height * 1.04 ? b : a));
      main.classList.toggle("side", best.side);
      const { inner } = best;
      const mx = (MARGIN.left + MARGIN.right) * rem;
      const my = (MARGIN.top + MARGIN.bottom) * rem;
      size = { width: Math.floor(inner.width + mx), height: Math.floor(inner.height + my) };
      box = { left: MARGIN.left * rem, top: MARGIN.top * rem, width: size.width - mx, height: size.height - my };
      apply(svg, { width: size.width, height: size.height, viewBox: `0 0 ${size.width} ${size.height}` });
      // Shapes stay inside the lab's area, with a little room for a ball resting on its edge.
      const pad = 0.8 * rem;
      apply(clipRect, { x: r2(box.left - pad), y: r2(box.top - pad), width: r2(box.width + 2 * pad), height: r2(box.height + 2 * pad) });
      const edge = 0.15 * rem; // half a thick line, so a curve along an edge isn't cut in half
      apply(curveRect, { x: r2(box.left - edge), y: r2(box.top - edge), width: r2(box.width + 2 * edge), height: r2(box.height + 2 * edge) });
      scale = P.makeScale(view, box);
    }

    /* ---------- the drawing ---------- */

    let phase = "top"; // top: the script is running. pass: inside draw(). idle: anywhere else.
    let fixed = []; // drawn once, at the top of the script
    let shapes = [];
    const draws = [];

    function record(type, args) {
      if (phase === "idle") throw new Error(`${type}(): draw shapes inside draw((v, t) => { … }). In loop() and on(), only change numbers.`);
      const list = phase === "top" ? fixed : shapes;
      if (list.length >= MAX_SHAPES) throw new Error(`A drawing can't have more than ${MAX_SHAPES} shapes. Draw fewer, or use points() for many dots.`);
      list.push({ type, ...args });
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

    const api = {
      v,
      draw: (fn) => {
        if (typeof fn !== "function") throw new TypeError("draw() needs a function: draw((v, t) => { … }).");
        draws.push(fn);
      },
      loop: (fn) => {
        if (fn !== undefined && typeof fn !== "function") throw new TypeError("loop() needs a function: loop((dt, t) => { … }), or nothing.");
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
        if (text !== r.last) r.el.textContent = r.last = text;
        // Its state is the value as the student sees it: to its decimals, so 4.999e-15 from cos 90° is the 0.0 on the screen.
        const seen = typeof value === "number" && Number.isInteger(r.r.digits) ? Number(value.toFixed(Math.min(10, r.r.digits))) + 0 : value;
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
        // Its name goes beside it, in a corner no other name has taken.
        if (named(o)) record("text", { at: nums, words: String(o.label), o: { size: 0.85, color: "ink" }, beside: sizeOf(o.size) });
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
        if (typeof f !== "function") throw new TypeError("plot() needs a function of x: plot(x => x * x).");
        const opts = options(o);
        record("plot", { f, o: opts });
        // Its name goes at the last place the curve is still in the drawing, in its colour, so it is named wherever it ends.
        if (named(opts)) record("text", { curve: f, o: { size: 0.85, color: opts.color ?? "primary", from: opts.from, to: opts.to }, words: String(opts.label), beside: 0 });
      },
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
      for (const n of SHAPES_2D) delete api[n];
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

    /* ---------- turning shapes into SVG ---------- */

    const r2 = (n) => Math.round(n * 100) / 100;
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
    const colour = (c, fallback, table = LINE) => {
      if (c === undefined || c === null || c === true) return table[fallback];
      const name = String(c).toLowerCase();
      return Object.hasOwn(table, name) ? table[name] : String(c);
    };
    const sizeOf = (s) => (typeof s === "number" && s > 0 ? Math.min(s, 6) : s === "small" ? 0.82 : s === "big" ? 1.35 : 1);
    const widthOf = (o, fallback) => r2(((typeof o.width === "number" && o.width > 0 ? Math.min(o.width, 30) : fallback) * rem) / 16);
    const dashOf = (o, w) => (o.dash ? `${r2(w * (typeof o.dash === "number" ? o.dash : 2.6))} ${r2(w * 2.2)}` : null);
    const stroke = (o, fallback, width) => {
      const w = widthOf(o, width);
      return { stroke: colour(o.color, fallback), "stroke-width": w, "stroke-dasharray": dashOf(o, w), "stroke-linecap": "round", "stroke-linejoin": "round", opacity: typeof o.opacity === "number" ? P.clamp(o.opacity, 0, 1) : null };
    };
    const ok = (...nums) => nums.every(Number.isFinite);
    const X = (x) => r2(scale.px(x));
    const Y = (y) => r2(scale.py(y));
    const through = (pts) => pts.map(([x, y], i) => `${i ? "L" : "M"}${X(x)} ${Y(y)}`).join("");
    const clipped = { "clip-path": "url(#kit-area)" };

    /** What one shape becomes: the element's tag and attributes, or null when its numbers can't be drawn (1 / 0). */
    function paint(s) {
      const o = s.o;
      switch (s.type) {
        case "line": {
          const [x1, y1, x2, y2] = s.at;
          if (!ok(x1, y1, x2, y2)) return null;
          return { tag: "path", attrs: { d: `M${X(x1)} ${Y(y1)}L${X(x2)} ${Y(y2)}`, fill: "none", ...stroke(o, "ink", 2.5), ...clipped } };
        }
        case "arrow": {
          const [x1, y1, x2, y2] = s.at;
          if (!ok(x1, y1, x2, y2)) return null;
          const w = widthOf(o, 2.5);
          const length = Math.hypot(X(x2) - X(x1), Y(y2) - Y(y1));
          const head = Math.min(Math.max(3.2 * w, 0.55 * rem), length * 0.6);
          const [tip, left, right] = P.arrowHead(X(x1), Y(y1), X(x2), Y(y2), head);
          const back = [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2];
          const d = `M${X(x1)} ${Y(y1)}L${r2(back[0])} ${r2(back[1])}M${r2(tip[0])} ${r2(tip[1])}L${r2(left[0])} ${r2(left[1])}L${r2(right[0])} ${r2(right[1])}Z`;
          const st = stroke(o, "ink", 2.5);
          return { tag: "path", attrs: { d, ...st, fill: st.stroke, ...clipped } };
        }
        case "circle": {
          const [x, y, r] = s.at;
          if (!ok(x, y, r)) return null;
          const fill = o.fill === undefined || o.fill === false ? "none" : colour(o.fill === true ? o.color : o.fill, "ink", FILL);
          const line = o.fill !== undefined && o.fill !== false && o.color === undefined ? { stroke: "none" } : stroke(o, "ink", 2.5);
          return { tag: "ellipse", attrs: { cx: X(x), cy: Y(y), rx: r2(Math.abs(r * scale.sx)), ry: r2(Math.abs(r * scale.sy)), ...stroke(o, "ink", 2.5), ...line, fill, ...clipped } };
        }
        case "rect": {
          const [x, y, w, h] = s.at;
          if (!ok(x, y, w, h)) return null;
          const fill = o.fill === undefined || o.fill === false ? "none" : colour(o.fill === true ? o.color : o.fill, "ink", FILL);
          const line = o.fill !== undefined && o.fill !== false && o.color === undefined ? { stroke: "none" } : stroke(o, "ink", 2.5);
          return { tag: "path", attrs: { d: `${through([[x, y], [x + w, y], [x + w, y + h], [x, y + h]])}Z`, ...stroke(o, "ink", 2.5), ...line, fill, ...clipped } };
        }
        case "path": {
          const pts = s.pts.filter(([x, y]) => ok(x, y));
          if (pts.length < 2) return null;
          const fill = o.fill === undefined || o.fill === false ? "none" : colour(o.fill === true ? o.color : o.fill, "ink", FILL);
          return { tag: "path", attrs: { d: through(pts) + (o.close || fill !== "none" ? "Z" : ""), ...stroke(o, "ink", 2.5), fill, ...clipped } };
        }
        case "point": {
          const [x, y] = s.at;
          if (!ok(x, y)) return null;
          return { tag: "circle", attrs: { cx: X(x), cy: Y(y), r: r2(0.36 * rem * sizeOf(o.size)), fill: colour(o.color, "accent", FILL), stroke: "var(--bg)", "stroke-width": r2(rem / 10), opacity: typeof o.opacity === "number" ? P.clamp(o.opacity, 0, 1) : null, ...clipped } };
        }
        case "points": {
          const r = r2(0.28 * rem * sizeOf(o.size));
          const d = s.pts.filter(([x, y]) => ok(x, y)).map(([x, y]) => `M${r2(X(x) - r)} ${Y(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`).join("");
          return d ? { tag: "path", attrs: { d, fill: colour(o.color, "accent", FILL), opacity: typeof o.opacity === "number" ? P.clamp(o.opacity, 0, 1) : null, ...clipped } } : null;
        }
        case "plot": {
          const from = typeof o.from === "number" ? o.from : view.x[0];
          const to = typeof o.to === "number" ? o.to : view.x[1];
          if (!ok(from, to) || from === to) return null;
          const n = Math.min(1200, Math.max(24, Math.round((Math.abs(scale.px(to) - scale.px(from)) / 2))));
          const parts = P.sample(s.f, from, to, n, view.y[0], view.y[1]);
          if (!parts.length) return null;
          const fill = o.fill === undefined || o.fill === false ? "none" : colour(o.fill === true ? o.color : o.fill, "primary", FILL);
          // Filled: the area between the curve and y = 0, or the bottom edge if 0 isn't in view.
          const base = P.clamp(0, view.y[0], view.y[1]);
          const d = parts.map((p) => (fill === "none" ? through(p) : `${through([[p[0][0], base], ...p, [p.at(-1)[0], base]])}Z`)).join("");
          return { tag: "path", attrs: { d, ...stroke(o, "primary", 3), fill, "fill-opacity": fill === "none" ? null : 0.22, "clip-path": "url(#kit-curves)" } };
        }
        case "text":
          if (s.curve) {
            const end = endOfCurve(s.curve, o.from, o.to);
            return end ? besideDot({ ...s, at: end }) : null;
          }
          return s.beside !== undefined ? besideDot(s) : textOf(s.at, s.words, o);
        case "axes":
          return { tag: "g", axes: o };
        default:
          return null;
      }
    }

    const ANCHOR = { left: "start", start: "start", center: "middle", middle: "middle", mid: "middle", right: "end", end: "end" };
    function textOf([x, y], words, o, at = null) {
      if (!ok(x, y) || !words) return null;
      const px = (at ? at[0] : X(x)) + (typeof o.dx === "number" ? o.dx * rem : 0);
      const py = (at ? at[1] : Y(y)) - (typeof o.dy === "number" ? o.dy * rem : 0);
      const fontSize = r2(rem * sizeOf(o.size));
      const anchor = ANCHOR[String(o.align ?? "left").toLowerCase()] ?? "start";
      const fill = colour(o.color, "ink", FILL);
      if (/\$/.test(words) && P.splitText(words).some((p) => p.kind === "maths")) {
        return { tag: "foreignObject", maths: { words, px, py, fontSize, anchor, fill } };
      }
      return { tag: "text", text: words, attrs: { x: r2(px), y: r2(py), "font-size": fontSize, "text-anchor": anchor, "dominant-baseline": "central", fill, "font-weight": o.bold ? 700 : null } };
    }

    /** KaTeX in the drawing sits in a foreignObject the size of the formula, which is measured once for each text and size. */
    const measured = new Map();
    function placeMaths(el, { words, px, py, fontSize, anchor, fill }) {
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
        if (!measured.has(key)) {
          apply(el, { width: 4000, height: 1000 });
          const r = inner.getBoundingClientRect();
          const k = size.width ? svg.getBoundingClientRect().width / size.width || 1 : 1;
          measured.set(key, { w: Math.ceil(r.width / k) + 2, h: Math.ceil(r.height / k) + 2 });
        }
      }
      const { w, h } = measured.get(key);
      const room = 0.2 * rem;
      const left = P.clamp(anchor === "middle" ? px - w / 2 : anchor === "end" ? px - w : px, room, Math.max(room, size.width - room - w));
      inner.style.color = fill;
      apply(el, { x: r2(left), y: r2(py - h / 2), width: w, height: h });
    }

    /** The last point, going back from the right, where the function has a value inside the view. */
    function endOfCurve(f, from = view.x[0], to = view.x[1]) {
      const [lo, hi] = [typeof from === "number" ? from : view.x[0], typeof to === "number" ? to : view.x[1]];
      const n = Math.max(24, Math.round(Math.abs(scale.px(hi) - scale.px(lo)) / 4));
      for (let i = n; i >= 0; i--) {
        const x = lo + ((hi - lo) * i) / n;
        const y = f(x);
        if (typeof y === "number" && Number.isFinite(y) && y >= view.y[0] && y <= view.y[1]) return [x, y];
      }
      return null;
    }

    /**
     * A point's name goes in the first corner around its dot where it covers no other name and stays in the drawing:
     * above right, below right, above left, below left. Two points close together then don't write over each other.
     */
    let taken = [];
    function besideDot(s) {
      const [x, y] = s.at;
      if (!ok(x, y)) return null;
      const fontSize = rem * sizeOf(s.o.size);
      const w = s.words.length * fontSize * 0.56;
      const h = fontSize * 1.2;
      const off = 0.36 * rem * s.beside + 0.3 * rem;
      const [px, py] = [X(x), Y(y)];
      const spots = [[1, -1], [1, 1], [-1, -1], [-1, 1]].map(([sx, sy]) => {
        const left = sx > 0 ? px + off : px - off - w;
        const top = sy < 0 ? py - off - h : py + off;
        return { sx, at: [sx > 0 ? px + off : px - off, top + h / 2], box: [left, top, left + w, top + h] };
      });
      // The first corner that is in the drawing and covers no other name; failing that, the one in the drawing that
      // covers the least; failing that, the one with most of itself in the drawing.
      const across = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
      const drawing = [0, 0, size.width, size.height];
      const cost = (b) => {
        const outside = w * h - across(b, drawing);
        return (outside > 0.5 ? 1e9 + outside : 0) + taken.reduce((sum, n) => sum + across(b, n), 0);
      };
      const spot = spots.reduce((best, p) => (cost(p.box) < cost(best.box) ? p : best));
      taken.push(spot.box);
      return textOf(s.at, s.words, { ...s.o, align: spot.sx > 0 ? "left" : "right" }, [r2(spot.at[0]), r2(spot.at[1])]);
    }

    /**
     * Words that would run off the side of the drawing move in until they fit, and a line too long for the drawing gets
     * smaller, down to three quarters of its size; past that its start shows. Widths are measured once per text and size.
     */
    const widths = new Map();
    function keepInside(el, attrs) {
      const key = `${attrs["font-size"]}|${attrs["font-weight"] ?? ""}|${el.textContent}`;
      const measured = widths.get(key) ?? el.getComputedTextLength();
      if (!measured) return; // not laid out yet
      widths.set(key, measured);
      const room = 0.2 * rem;
      const width = size.width - 2 * room;
      const k = measured > width ? Math.max(0.75, width / measured) : 1;
      const w = measured * k;
      const left = attrs["text-anchor"] === "middle" ? attrs.x - w / 2 : attrs["text-anchor"] === "end" ? attrs.x - w : attrs.x;
      const fits = P.clamp(left, room, Math.max(room, size.width - room - w));
      if (k < 1) apply(el, { "font-size": r2(attrs["font-size"] * k) });
      if (fits !== left) apply(el, { x: r2(attrs.x + fits - left) });
    }

    function render(list) {
      taken = [];
      let i = 0;
      for (const s of list) {
        const p = paint(s);
        if (!p) continue;
        let el = scene.children[i];
        if (!el || el.localName !== p.tag || (p.axes && !el.__axes) || (!p.axes && el.__axes)) {
          const fresh = svgEl(p.tag);
          if (el) scene.replaceChild(fresh, el);
          else scene.append(fresh);
          el = fresh;
        }
        if (p.axes) drawAxes(el, p.axes);
        else if (p.maths) placeMaths(el, p.maths);
        else {
          apply(el, p.attrs);
          if (p.text !== undefined && el.textContent !== p.text) el.textContent = p.text;
          if (p.tag === "text") keepInside(el, p.attrs);
        }
        i++;
      }
      while (scene.children.length > i) scene.lastChild.remove();
      return i;
    }

    /* ---------- axes ---------- */

    function drawAxes(g, o) {
      const key = JSON.stringify([o, size, rem]);
      if (g.__axes === key) return;
      g.__axes = key;
      g.replaceChildren();
      apply(g, { class: "axes" });
      const [x0, x1] = view.x;
      const [y0, y1] = view.y;
      const ax = y0 <= 0 && y1 >= 0 ? 0 : y0; // where the x axis runs
      const ay = x0 <= 0 && x1 >= 0 ? 0 : x0; // where the y axis runs
      const xs = P.niceTicks(x0, x1, Math.max(2, Math.floor(box.width / (5 * rem))));
      const ys = P.niceTicks(y0, y1, Math.max(2, Math.floor(box.height / (2.6 * rem))));
      const small = r2(rem * 0.8);
      const add = (tag, attrs, text) => {
        const el = svgEl(tag, attrs);
        if (text !== undefined) el.textContent = text;
        g.append(el);
      };
      if (o.grid) {
        const d = [...xs.ticks.map((t) => `M${X(t)} ${Y(y0)}V${Y(y1)}`), ...ys.ticks.map((t) => `M${X(x0)} ${Y(t)}H${X(x1)}`)].join("");
        add("path", { d, stroke: "var(--border)", "stroke-width": r2(rem / 16), fill: "none" });
      }
      const w = r2(rem / 10);
      add("path", { d: `M${X(x0)} ${Y(ax)}H${X(x1)}M${X(ay)} ${Y(y0)}V${Y(y1)}`, stroke: "var(--muted)", "stroke-width": w, fill: "none" });
      if (o.ticks !== false) {
        const tick = 0.3 * rem;
        const marks = [...xs.ticks.map((t) => `M${X(t)} ${Y(ax)}v${r2(tick)}`), ...ys.ticks.map((t) => `M${X(ay)} ${Y(t)}h${r2(-tick)}`)].join("");
        add("path", { d: marks, stroke: "var(--muted)", "stroke-width": w, fill: "none" });
        const xd = P.decimalsOf(xs.step);
        const yd = P.decimalsOf(ys.step);
        const crossing = ax === 0 && ay === 0;
        for (const t of xs.ticks) {
          if (crossing && t === 0 && ys.ticks.includes(0)) continue; // one 0 where both axes meet, from the y axis
          add("text", { x: X(t), y: r2(Y(ax) + tick + 0.75 * rem), "font-size": small, "text-anchor": "middle", "dominant-baseline": "central", fill: "var(--muted)" }, P.fmt(t, xd));
        }
        for (const t of ys.ticks) {
          add("text", { x: r2(X(ay) - tick - 0.3 * rem), y: Y(t), "font-size": small, "text-anchor": "end", "dominant-baseline": "central", fill: "var(--muted)" }, P.fmt(t, yd));
        }
      }
      // The names go outside the lab's area, where nothing is drawn: x's under the right end of the bottom edge, y's over the
      // top of its axis.
      const names = [
        o.x && textOf([x1, y0], String(o.x), { size: 0.88, align: "end", color: "ink" }, [X(x1), r2(box.top + box.height + 2.2 * rem)]),
        o.y && textOf([ay, y1], String(o.y), { size: 0.88, align: "start", color: "ink" }, [r2(X(ay) - 0.6 * rem), r2(box.top - 1.05 * rem)]),
      ];
      for (const p of names.filter(Boolean)) {
        const el = svgEl(p.tag);
        g.append(el);
        if (p.maths) placeMaths(el, p.maths);
        else {
          apply(el, p.attrs);
          el.textContent = p.text;
        }
      }
    }

    /* ---------- handles ---------- */

    const handleEls = handles.map((c) => {
      const g = svgEl("g", { class: "handle", tabindex: 0, role: "slider", "aria-label": c.label });
      const hit = svgEl("circle", { class: "hit" });
      const ring = svgEl("circle", { class: "ring" });
      const dot = svgEl("circle", { class: "dot" });
      const area = svgEl("path", { class: "area" });
      const label = svgEl("text", { class: "handle-label", "dominant-baseline": "central" });
      label.textContent = c.label;
      g.append(area, hit, ring, dot, label);
      handleLayer.append(g);
      let grab = null;
      const to = (e) => {
        const r = svg.getBoundingClientRect();
        const k = size.width / (r.width || 1);
        const px = (e.clientX - r.left) * k + grab.dx;
        const py = (e.clientY - r.top) * k + grab.dy;
        values[c.id] = P.inside(c.area, scale.wx(px), scale.wy(py));
        changed(c.id);
      };
      g.addEventListener("pointerdown", (e) => {
        if (!host.interactive || e.button !== 0 || dead) return;
        e.preventDefault();
        const r = svg.getBoundingClientRect();
        const k = size.width / (r.width || 1);
        const at = values[c.id];
        grab = { id: e.pointerId, dx: scale.px(at.x) - (e.clientX - r.left) * k, dy: scale.py(at.y) - (e.clientY - r.top) * k };
        g.setPointerCapture(e.pointerId);
        g.classList.add("held");
        g.focus({ preventScroll: true });
      });
      g.addEventListener("pointermove", (e) => {
        if (grab && e.pointerId === grab.id) to(e);
      });
      const drop = (e) => {
        if (!grab || e.pointerId !== grab.id) return;
        grab = null;
        g.classList.remove("held");
      };
      g.addEventListener("pointerup", drop);
      g.addEventListener("pointercancel", drop);
      g.addEventListener("keydown", (e) => {
        const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
        if (!step || !host.interactive) return;
        e.preventDefault();
        const k = e.shiftKey ? 0.1 : 0.02;
        const at = values[c.id];
        const span = (r) => (r[1] - r[0] || view.x[1] - view.x[0]);
        values[c.id] = P.inside(c.area, at.x + step[0] * k * span(c.area.x), at.y + step[1] * k * span(c.area.y));
        changed(c.id);
      });
      return { c, g, hit, ring, dot, area, label };
    });

    function placeHandles() {
      for (const h of handleEls) {
        const { x, y } = values[h.c.id];
        const cx = X(x);
        const cy = Y(y);
        apply(h.hit, { cx, cy, r: r2(1.35 * rem) });
        apply(h.ring, { cx, cy, r: r2(0.62 * rem), "stroke-width": r2(rem / 6) });
        apply(h.dot, { cx, cy, r: r2(0.2 * rem) });
        apply(h.label, { x: r2(cx + 0.95 * rem), y: r2(cy - 0.95 * rem), "font-size": r2(rem * 0.82) });
        const [ax0, ax1] = h.c.area.x;
        const [ay0, ay1] = h.c.area.y;
        apply(h.area, { d: `M${X(ax0)} ${Y(ay0)}H${X(ax1)}V${Y(ay1)}H${X(ax0)}Z`, "stroke-width": r2(rem / 12) });
        h.g.setAttribute("aria-valuetext", `${P.fmt(x)}, ${P.fmt(y)}`);
      }
    }

    /* ---------- time ---------- */

    const loops = [];
    let ticking = false;
    let time = 0;
    let dead = false;
    let last = null;
    let asked = 0;
    let pending = false;
    const steps = P.stepper(STEP, MOST_STEPS);
    const cost = { frames: 0, ms: 0 };
    const awake = () => !dead && host.interactive && host.visible;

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

    function pass() {
      if (dead) return;
      shapes = [];
      phase = "pass";
      try {
        for (const fn of draws) fn(v, time);
      } catch (e) {
        phase = "idle";
        return die(e);
      }
      phase = "idle";
      try {
        if (three) three.render(time);
        else {
          render(fixed.concat(shapes));
          placeHandles();
        }
      } catch (e) {
        die(e);
      }
    }

    function tick(now) {
      asked = 0;
      if (!awake()) {
        last = null;
        return;
      }
      const started = performance.now();
      const n = steps(last === null ? 0 : (now - last) / 1000);
      last = now;
      for (let i = 0; i < n; i++) {
        for (const fn of loops) if (!guarded(fn, STEP, time)) return;
        time += STEP;
      }
      pass();
      cost.frames++;
      cost.ms += performance.now() - started;
      if (cost.frames >= 60) {
        const each = cost.ms / cost.frames;
        if (each > SLOW_MS) return die(new Error(`Each frame took ${Math.round(each)} ms to draw, which makes the page stutter. Draw fewer shapes, or plot fewer points.`));
        cost.frames = cost.ms = 0;
      }
      schedule();
    }
    function schedule() {
      if (ticking && !asked && phase !== "top" && awake()) asked = host.frame(tick);
    }
    /** After a control moved: the next frame draws it, whether the lab is moving or not. */
    function redraw() {
      if (phase === "top" || dead) return;
      if (ticking && awake()) return schedule();
      if (pending) return;
      pending = true;
      host.frame(() => {
        pending = false;
        pass();
      });
    }
    function changed(id) {
      host.state(stateOf(id));
      for (const fn of listeners.get(id) ?? []) if (!guarded(fn, values[id])) return;
      redraw();
      if (controls.get(id)?.c.type === "handle") tellParts();
    }

    /** His `set`: the controls move as if the student had moved them, and the script hears it as it would then. */
    host.onSet((changes) => {
      if (dead) return;
      const moved = new Set();
      for (const [name, x] of Object.entries(changes)) {
        const [id, axis] = name.split(".");
        const control = controls.get(id);
        if (!control) continue;
        const { c } = control;
        if (c.type === "slider" && !axis && typeof x === "number") control.set(x);
        else if (c.type === "toggle" && !axis && typeof x === "boolean") control.set(x);
        else if (c.type === "handle" && (axis === "x" || axis === "y") && typeof x === "number") {
          const at = values[id];
          control.set(axis === "x" ? x : at.x, axis === "y" ? x : at.y);
        } else continue;
        moved.add(id);
      }
      for (const id of moved) changed(id);
    });

    /** Where each control is, for him to point at: the panel's, the handles' and the drawing itself. */
    function tellParts() {
      if (dead) return;
      const out = {};
      const frameBox = (el) => {
        const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      };
      out.drawing = frameBox(svg);
      const k = size.width ? svg.getBoundingClientRect().width / size.width : 1;
      const at = svg.getBoundingClientRect();
      for (const [id, { c, el }] of controls) {
        if (c.type !== "handle") out[id] = frameBox(el);
        else {
          const r = 0.62 * rem * k;
          out[id] = { x: at.left + X(values[id].x) * k - r, y: at.top + Y(values[id].y) * k - r, w: 2 * r, h: 2 * r };
        }
      }
      host.parts(out);
    }

    host.onSize(() => {
      if (phase === "top") return;
      layout();
      pass();
      tellParts();
    });
    // The panel can take more room after the start (a readout with a longer number wraps to a second row), and then the
    // drawing has less.
    let room = null;
    new ResizeObserver(() => {
      const r = stage.getBoundingClientRect();
      const now = `${Math.round(r.width)}x${Math.round(r.height)}`;
      if (room !== null && now !== room && phase !== "top" && !dead) {
        layout();
        pass();
        tellParts();
      }
      room = `${Math.round(stage.getBoundingClientRect().width)}x${Math.round(stage.getBoundingClientRect().height)}`;
    }).observe(stage);
    host.onVisible((seen) => (seen ? schedule() : (last = null)));
    host.onInteractive((on) => (on ? schedule() : (last = null)));

    /* ---------- the script ---------- */

    // A 3D lab's models and sounds come from the page first (stage3d.js), so its script starts once they are in.
    if (three) three.prepared.then(start, die);
    else start();

    function start() {
    if (dead) return;
    layout();
    for (const id of controls.keys()) host.state(stateOf(id));
    const names = Object.keys(api);
    host.lockTimers();
    let ran = false;
    window.__lab = (run) => {
      delete window.__lab;
      ran = true;
      // The top of the script is guarded as draw and on are: an error a kit function throws here would otherwise reach the
      // window with its words hidden, since the kit's files are of another origin to this frame ("Script error").
      guarded(run, ...names.map((n) => api[n]));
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

    pass();
    if (dead) return;
    if (three) {
      const empty = three.empty();
      if (empty) return die(new Error(empty));
    } else {
      if (!fixed.length && !shapes.length && !handles.length) return die(new Error("The lab drew nothing. Put its shapes inside draw((v, t) => { … })."));
      // Where its parts are, for him to point at (step 2). A 3D lab's own parts aren't reported yet.
      tellParts();
    }
    host.ready();
    schedule();
    }
  }

  (window.widgetKinds ??= {}).lab = build;
})();
