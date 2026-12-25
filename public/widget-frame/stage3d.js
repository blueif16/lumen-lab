// The 3D stage of the lab kit (docs/design/lab3d.md). A 3D lab is a lab: the same controls, readouts, clock, loop guard and
// failure reporting as a 2D one (lab.js), which hands this stage the room where the drawing would be. Here the script gets a
// three.js scene instead of the 2D shapes: our models and sounds by name, their parts and paths, labels, cutting, things that
// flow, picking a part by tap, and three.js itself for anything else. A lab may also have no script: `explore` in its data
// names a model, a walk, flows and a practice, and the stage makes them. lib/widgets/guide3d.ts tells the model how to write
// one: change the two together, and KIT_3D and the schema in lib/widgets/lab3d.ts.
//
// Every lab gets the same stage: light that stays with the viewer, a stand with a soft shadow, a camera that eases and keeps
// the object in the room the words leave it, names at the sides, and (with a model or `explore`) a bar of ways to look.
//
// Nothing in the frame reaches the network: the page fetches the lab's assets and hands their bytes in (runtime.js, "assets").
// The scene is drawn only when something changed, through the kit's clock, so it stands still when nothing moves or nobody can
// see it. One WebGL context per frame, released when the frame goes.
(() => {
  "use strict";

  /* ---------- sums, without a scene (tests/lab3d/explore.test.ts) ---------- */

  const clampTo = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

  /**
   * Where the names of one side go, from top to bottom. Each wants its middle at `want` and is `h` tall; none may overlap,
   * all stay between lo and hi, and together they are as near to what they want as that lets them. In: sorted by `want`.
   * Out: the top of each.
   */
  function spread(items, lo, hi, gap) {
    const blocks = [];
    const settle = (b) => (b.top = clampTo(b.sum / b.n, lo, Math.max(lo, hi - b.h)));
    for (const [i, it] of items.entries()) {
      blocks.push({ from: i, n: 1, h: it.h, sum: it.want - it.h / 2 });
      settle(blocks.at(-1));
      while (blocks.length > 1 && blocks.at(-2).top + blocks.at(-2).h + gap > blocks.at(-1).top) {
        const b = blocks.pop();
        const a = blocks.at(-1);
        // b's names want their tops, seen from the top of the joined block, that much higher.
        a.sum += b.sum - b.n * (a.h + gap);
        a.n += b.n;
        a.h += gap + b.h;
        settle(a);
      }
    }
    const tops = [];
    for (const b of blocks) {
      let y = b.top;
      for (let i = b.from; i < b.from + b.n; i++) {
        tops.push(y);
        y += items[i].h + gap;
      }
    }
    return tops;
  }

  /**
   * Which names show, and on which side. `items`: {x, y (its point), h, rank (lower goes first), was (its side until now)}.
   * A name goes to the side its point is on, keeps its side while the point is near the middle, and goes over when its side is
   * full. When both are full, the last ranks are left out. `only` keeps them all to one side.
   */
  function sides(items, { left, right, lo, hi, gap, only = null }) {
    const mid = (left + right) / 2;
    const lazy = Math.max(1, right - left) * 0.08;
    const room = { left: only === "right" ? 0 : hi - lo + gap, right: only === "left" ? 0 : hi - lo + gap };
    const out = { left: [], right: [] };
    for (const it of [...items].sort((a, b) => a.rank - b.rank)) {
      const near = Math.abs(it.x - mid) < lazy;
      const own = near && it.was ? it.was : it.x < mid ? "left" : "right";
      const side = room[own] >= it.h + gap ? own : room[own === "left" ? "right" : "left"] >= it.h + gap ? (own === "left" ? "right" : "left") : null;
      if (!side) continue;
      room[side] -= it.h + gap;
      out[side].push(it);
    }
    for (const side of ["left", "right"]) out[side].sort((a, b) => a.y - b.y);
    return out;
  }

  /**
   * The same for names in rows above and below a wide object: which show, in which row, and how far from the left. `items`:
   * {x, y, w, rank}. A name goes above when its point is in the upper half, and to the other side when there is no room.
   * Row 0 is the one next to the object. Out: {top, bottom}, each a list of {it, row, left}.
   */
  function inRows(items, { mid, lo, hi, gap, lines }) {
    const area = () => Array.from({ length: lines }, () => ({ used: -gap, list: [] }));
    const areas = { top: area(), bottom: area() };
    for (const it of [...items].sort((a, b) => a.rank - b.rank)) {
      const own = it.y < mid ? "top" : "bottom";
      for (const name of [own, own === "top" ? "bottom" : "top"]) {
        const row = [...areas[name]].sort((a, b) => a.used - b.used).find((r) => r.used + gap + it.w <= hi - lo);
        if (!row) continue;
        row.used += gap + it.w;
        row.list.push(it);
        break;
      }
    }
    const out = { top: [], bottom: [] };
    for (const name of ["top", "bottom"]) {
      for (const [row, { list }] of areas[name].entries()) {
        list.sort((a, b) => a.x - b.x);
        spread(list.map((it) => ({ want: it.x, h: it.w })), lo, hi, gap).forEach((left, i) => out[name].push({ it: list[i], row, left }));
      }
    }
    return out;
  }

  /**
   * How far each piece goes when a thing is taken apart. `boxes`: {min: [x,y,z], max: [x,y,z]} of each piece in place.
   * Pieces that sit in one another along a line (a pen, a lamp on a chain) are drawn out along that line, in order. Others go
   * straight away from the middle, and a little further until none covers another. Out: [x, y, z] for each.
   */
  function takeApart(boxes) {
    if (boxes.length < 2) return boxes.map(() => [0, 0, 0]);
    const lo = [0, 1, 2].map((a) => Math.min(...boxes.map((b) => b.min[a])));
    const hi = [0, 1, 2].map((a) => Math.max(...boxes.map((b) => b.max[a])));
    const size = [0, 1, 2].map((a) => hi[a] - lo[a]);
    const mid = [0, 1, 2].map((a) => (lo[a] + hi[a]) / 2);
    const centre = boxes.map((b) => [0, 1, 2].map((a) => (b.min[a] + b.max[a]) / 2));
    const longest = Math.max(...size);
    const gap = longest * 0.07;
    // A line: seen along it, every piece has its middle in the same place.
    const along = [0, 1, 2].filter((a) => [0, 1, 2].every((o) => o === a || centre.every((c) => Math.abs(c[o] - centre[0][o]) <= 0.12 * Math.max(size[o], longest * 0.25))))
      .sort((a, b) => size[b] - size[a])[0];
    if (along !== undefined) {
      const order = boxes.map((_, i) => i).sort((i, j) => centre[i][along] - centre[j][along] || (boxes[j].max[along] - boxes[j].min[along]) - (boxes[i].max[along] - boxes[i].min[along]));
      const total = order.reduce((s, i) => s + boxes[i].max[along] - boxes[i].min[along], 0) + gap * (order.length - 1);
      const out = boxes.map(() => [0, 0, 0]);
      let at = mid[along] - total / 2;
      for (const i of order) {
        out[i][along] = at - boxes[i].min[along];
        at += boxes[i].max[along] - boxes[i].min[along] + gap;
      }
      return out;
    }
    const off = centre.map((c) => [0, 1, 2].map((a) => (c[a] - mid[a]) * 0.7));
    const wide = (i, a) => (boxes[i].max[a] - boxes[i].min[a]) / 2;
    for (let round = 0; round < 80; round++) {
      let moved = false;
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const apart = [0, 1, 2].map((a) => centre[j][a] + off[j][a] - centre[i][a] - off[i][a]);
          const over = [0, 1, 2].map((a) => wide(i, a) + wide(j, a) + gap - Math.abs(apart[a]));
          if (over.some((o) => o <= 0)) continue;
          // The way out that is shortest for how the two already lie.
          const a = [0, 1, 2].sort((p, q) => over[p] - over[q])[0];
          const sign = Math.abs(apart[a]) > longest * 1e-3 ? Math.sign(apart[a]) : 1;
          off[i][a] -= (sign * over[a]) / 2;
          off[j][a] += (sign * over[a]) / 2;
          moved = true;
        }
      }
      if (!moved) break;
    }
    return off;
  }

  /** The share of a path's length (0 to 1) at which it passes nearest to each point, in order: the stops of a flow. */
  function stopsOf(samples, points) {
    let from = 0;
    return points.map((p) => {
      let best = from;
      let bestD = Infinity;
      for (let i = from; i < samples.length; i++) {
        const d = (samples[i][0] - p[0]) ** 2 + (samples[i][1] - p[1]) ** 2 + (samples[i][2] - p[2]) ** 2;
        if (d < bestD - 1e-12) [best, bestD] = [i, d];
      }
      from = best;
      return best / Math.max(1, samples.length - 1);
    });
  }

  /** How much of a mesh's rim is open: edges that only one triangle has, as a share of all. 0 is closed, so a cut can be filled. */
  function openShare(position, index) {
    const same = new Map();
    const id = (i) => {
      const key = `${position[i * 3]},${position[i * 3 + 1]},${position[i * 3 + 2]}`;
      const known = same.get(key);
      if (known !== undefined) return known;
      same.set(key, same.size);
      return same.size - 1;
    };
    const ids = Array.from({ length: position.length / 3 }, (_, i) => id(i));
    const edges = new Map();
    const n = index ? index.length : ids.length;
    const at = (k) => ids[index ? index[k] : k];
    for (let t = 0; t + 2 < n; t += 3) {
      const v = [at(t), at(t + 1), at(t + 2)];
      for (let e = 0; e < 3; e++) {
        const a = v[e], b = v[(e + 1) % 3];
        if (a === b) continue;
        const key = a < b ? a * 4194304 + b : b * 4194304 + a;
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    let open = 0;
    for (const count of edges.values()) if (count % 2) open++;
    return edges.size ? open / edges.size : 1;
  }

  /** Words as a name: "Left ventricle" → left_ventricle. The same as in lib/widgets/lab3d.ts, so `explore` and a script mean one part. */
  const plain = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "");
  /** A name as the kit knows it, from one written loosely, by its label too. null when there is none. */
  function nameLike(wanted, names, labelOf) {
    if (typeof wanted !== "string") return null;
    if (names.includes(wanted)) return wanted;
    return names.find((n) => plain(n) === plain(wanted) || plain(labelOf(n)) === plain(wanted)) ?? null;
  }

  /** The parts a practice can ask for: those that are there to be tapped. `n` stays its number in the lab, by which a try at it is told. */
  const practiceOf = (list, find) => (list ?? []).map((q, i) => ({ ...q, n: i + 1, part: find(q.part) })).filter((q) => q.part && !q.part.path);

  globalThis.widgetStage3dSums = { spread, sides, inRows, takeApart, stopsOf, openShare, nameLike, practiceOf };

  const T = globalThis.widgetThree;
  delete globalThis.widgetThree;
  if (!T) return;
  delete globalThis.widgetStage3dSums;
  const { THREE, GLTFLoader, OrbitControls, RoomEnvironment, RoundedBoxGeometry, meshopt } = T;
  const P = window.widgetPure;

  /** The most objects a lab's script may make: a script that makes them every frame is stopped before the page slows down. */
  const MAX_OBJECTS = 5000;
  /** A tap moves less than this, in CSS pixels, and is over within this many ms; a drag turns the scene instead. */
  const TAP_PX = 7;
  const FINGER = 14; // px: how near a tap has to come to a thing thinner than a finger
  const TAP_MS = 650;
  /** A point part is picked when the tap is this close to it on the screen, in rem. */
  const NEAR_REM = 1.6;
  /** How long the camera flies, in ms, for a small and a large change of view. */
  const FLY_MS = [420, 900];
  /** The most pixels one lab draws: sharp on a dense screen, without filling a big one four times over. */
  const MOST_PIXELS = 5_000_000;
  /** The engraving's lines, in CSS pixels apart at the lab's first view. */
  const LINE_PX = 3.6;
  // Seen from a little above, so the stand shows and the object stands on it.
  const VIEWS = {
    front: [0, 0.13, 1], back: [0, 0.13, -1], left: [-1, 0.13, 0], right: [1, 0.13, 0], top: [0, 1, 0.0001], bottom: [0, -1, 0.0001],
    "three-quarter": [0.72, 0.46, 1],
  };
  const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], "-x": [-1, 0, 0], "-y": [0, -1, 0], "-z": [0, 0, -1] };
  const THEME = { primary: "--primary", accent: "--accent", ink: "--text", text: "--text", muted: "--muted", bg: "--bg" };
  /** The ways a student can cut a thing open with the tool, by the side that comes off. */
  const CUT_SIDES = { front: "z", side: "x", top: "y" };
  /** Where each is looked at from: a little round the corner, so the cut face shows and what lies behind it too. */
  const CUT_FROM = { front: [0.62, 0.34, 1], side: [1, 0.34, 0.62], top: [0.45, 0.95, 0.9] };
  const SPEEDS = [1, 0.5, 0.25];

  // COPY: the stage's own words. Short, because they share a small frame with the object.
  const WORDS = {
    turn: (title) => `${title}. Drag or use the arrow keys to turn it, + and - to come closer, 0 for the whole.`,
    parts: "Parts",
    xray: "X-ray",
    apart: "Take apart",
    cut: "Cut open",
    side: { front: "Front", side: "Side", top: "Top" },
    cutHandle: "Move the cut",
    whole: "See it whole",
    close: "Close",
    back: "Back",
    next: "Next",
    count: (n, of) => `${n} of ${of}`,
    walk: "Walk me through it",
    find: "Find the parts",
    findNow: "Now find them",
    done: "Done",
    play: "Play",
    pause: "Pause",
    stop: "To the next stop",
    speed: (x) => `Speed ${x}`,
    time: "Where it is on its way",
    tap: "Tap this part",
    tapIt: "Tap the part.",
    miss: "You tapped",
    byKeys: "The arrow keys go from part to part, Enter chooses one, and with Shift the arrows turn it.",
    nothing: "There's nothing with a name just there. Try again.",
    show: "Show me",
    score: (n, of) => (n < of ? `You found ${n || "none"} of ${of} at the first try.` : of > 2 ? `You found all ${of} at the first try.` : `You found ${of === 2 ? "both" : "it"} at the first try.`),
    look: "Look at these once more",
    again: "Start again",
  };
  /** The moments of a practice worth a word to him. The notes are his, never the student's. */
  const MARKS = [
    { id: "practice_done", when: null, note: "They went through all {of} parts of the practice and found {first_try} at the first try. Missed at first: {missed}." },
    { id: "practice_stuck", when: null, note: "They have tapped wrong {tries} times while looking for {asked}, last on {tapped}." },
  ];
  const ICONS = {
    parts: "M7.5 5h9M7.5 10h9M7.5 15h9M3.6 5h.01M3.6 10h.01M3.6 15h.01",
    xray: "M10 3.2a6.8 6.8 0 1 0 0 13.6 6.8 6.8 0 0 0 0-13.6M10 7.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2",
    apart: "M7.5 7.5h5v5h-5zM3 6.2V3h3.2M17 6.2V3h-3.2M3 13.8V17h3.2M17 13.8V17h-3.2",
    cut: "M10 2.8 16.4 6v8L10 17.2 3.6 14V6zM3.6 14 16.4 6",
    whole: "M3.5 7V3.5H7M16.5 7V3.5H13M3.5 13v3.5H7M16.5 13v3.5H13",
    back: "M12 4.5 6.5 10l5.5 5.5",
    next: "M8 4.5 13.5 10 8 15.5",
    close: "M5 5l10 10M15 5 5 15",
    play: "M6.5 4.2v11.6L15.8 10z",
    pause: "M5.8 4.6h2.8v10.8H5.8zM11.4 4.6h2.8v10.8h-2.8z",
    stop: "M5 4.8v10.4L12.6 10zM15 4.8v10.4",
    grip: "M6.5 6 2.8 10l3.7 4M13.5 6l3.7 4-3.7 4M3 10h14",
  };

  function stage3d(host, spec, lab) {
    const { make, tex } = host;
    const data = spec.data;
    const stage = lab.stage;
    const root = document.documentElement;

    /* ---------- the page ---------- */

    const canvas = document.createElement("canvas");
    canvas.className = "scene3d";
    canvas.tabIndex = 0;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", WORDS.turn(spec.title));
    const SVG = "http://www.w3.org/2000/svg";
    const svgEl = (tag, attrs) => {
      const el = document.createElementNS(SVG, tag);
      for (const k in attrs) el.setAttribute(k, attrs[k]);
      return el;
    };
    /** The lines from a name to its point. */
    const leads = svgEl("svg", { class: "leads3d", "aria-hidden": "true" });
    const labelLayer = make("div", "labels3d");
    /** What lies on the scene: the bar, the list, the card, the question. */
    const hud = make("div", "hud3d");
    stage.append(canvas, leads, labelLayer, hud);

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, stencil: true, powerPreference: "high-performance" });
    } catch {
      throw new Error("This browser couldn't start 3D here (WebGL is off or not available).");
    }
    renderer.localClippingEnabled = true;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;

    const css = (name, fallback) => getComputedStyle(root).getPropertyValue(name).trim() || fallback;
    /** A colour by our names (primary, accent, ink, muted, bg) or any CSS colour. */
    function color(c, fallback = "ink") {
      if (c instanceof THREE.Color) return c.clone();
      const name = c === undefined || c === null || c === true ? fallback : String(c);
      const value = Object.hasOwn(THEME, name.toLowerCase()) ? css(THEME[name.toLowerCase()], "#333") : name;
      const out = new THREE.Color();
      try {
        out.setStyle(value);
      } catch {
        out.set("#333333");
      }
      return out;
    }
    /** The same colour as the page shows it, for a shader that writes after the kit's tone and colour are done. */
    const pageColor = (c, fallback) => {
      const k = color(c, fallback);
      const rgb = k.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
      return new THREE.Vector3(rgb.r, rgb.g, rgb.b);
    };

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.01, 2000);
    camera.position.set(2.4, 1.6, 3.4);
    const orbit = new OrbitControls(camera, canvas);
    orbit.enableDamping = true;
    orbit.dampingFactor = 0.14;
    orbit.enablePan = false;
    orbit.enabled = host.interactive;
    orbit.addEventListener("change", () => lab.redraw());
    host.onInteractive((on) => (orbit.enabled = on));

    /* ---------- light ---------- */

    // The light stays with the viewer, up and to the left, as over a thing on a turntable: whichever way it is turned, the side
    // facing the student is lit, its form reads, and its shadows move over it.
    const lights = new THREE.Group();
    lights.name = "kit lights";
    const hemi = new THREE.HemisphereLight(0xffffff, 0xa9b4c9, 0.95);
    const key = new THREE.DirectionalLight(0xfffaf2, 2.5);
    const fill = new THREE.DirectionalLight(0xe6eeff, 0.45);
    key.castShadow = true;
    key.shadow.mapSize.set(1536, 1536);
    key.shadow.radius = 3.5;
    key.shadow.intensity = 0.72;
    lights.add(hemi, key, key.target, fill, fill.target);
    scene.add(lights);
    const kitThings = new Set([lights]);
    function placeLights() {
      const { centre, radius } = census.whole;
      const az = Math.atan2(camera.position.x - orbit.target.x, camera.position.z - orbit.target.z);
      const from = (turn, up, k) => new THREE.Vector3(Math.sin(az + turn) * Math.cos(up), Math.sin(up), Math.cos(az + turn) * Math.cos(up)).multiplyScalar(radius * k).add(centre);
      key.position.copy(from(-0.72, 0.85, 4));
      key.target.position.copy(centre);
      fill.position.copy(from(0.9, 0.1, 4));
      fill.target.position.copy(centre);
      const s = key.shadow;
      if (Math.abs(s.camera.right - radius * 1.08) > radius * 0.01) {
        Object.assign(s.camera, { left: -radius * 1.08, right: radius * 1.08, top: radius * 1.08, bottom: -radius * 1.08, near: radius * 0.5, far: radius * 7 });
        s.camera.updateProjectionMatrix();
        s.normalBias = radius * 0.012;
        s.bias = -0.0006;
      }
    }

    /* ---------- the stand ---------- */

    // Everything stands on something: a pale disc with a thin rim, and on it the soft shadow of what is near it, looked up at from
    // below and blurred. The shadow is made again only when something in the scene moved, not when the camera did.
    const stand = (() => {
      const SIZE = 384;
      const target = () => new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: true, stencilBuffer: false });
      const a = target();
      const b = target();
      const eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      eye.rotation.x = Math.PI / 2;
      const near = new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        vertexShader: "#include <common>\n#include <skinning_pars_vertex>\nvoid main() {\n#include <begin_vertex>\n#include <skinbase_vertex>\n#include <skinning_vertex>\n#include <project_vertex>\n}",
        fragmentShader: "void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, pow(1.0 - gl_FragCoord.z, 1.6)); }",
        blending: THREE.NoBlending,
      });
      const flat = new THREE.PlaneGeometry(2, 2);
      const blur = new THREE.ShaderMaterial({
        uniforms: { t: { value: null }, way: { value: new THREE.Vector2() } },
        vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
        fragmentShader: `uniform sampler2D t; uniform vec2 way; varying vec2 vUv;
          void main() {
            float s = 0.0, w = 0.0;
            for (float i = -7.0; i <= 7.0; i += 1.0) { float k = exp(-i * i / 24.0); s += texture2D(t, vUv + way * i).a * k; w += k; }
            gl_FragColor = vec4(0.0, 0.0, 0.0, s / w);
          }`,
        blending: THREE.NoBlending, depthTest: false, depthWrite: false,
      });
      const quad = new THREE.Mesh(flat, blur);
      const lens = new THREE.Camera();
      const top = new THREE.ShaderMaterial({
        uniforms: {
          t: { value: a.texture }, ink: { value: pageColor("#1d2350") }, rim: { value: pageColor("#c3d0e2") }, disc: { value: 1 }, reach: { value: 1 }, show: { value: 1 }, deep: { value: 1 },
        },
        vertexShader: "varying vec2 vAt; uniform float reach; void main() { vAt = position.xz * 2.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: `uniform sampler2D t; uniform vec3 ink; uniform vec3 rim; uniform float disc; uniform float show; uniform float deep; varying vec2 vAt;
          void main() {
            float d = length(vAt) / disc;
            float w = max(fwidth(d), 1e-5);
            float inside = 1.0 - smoothstep(1.0 - w, 1.0 + w, d);
            float edge = 1.0 - smoothstep(w * 0.6, w * 1.6, abs(d - 1.0 + w));
            float s = texture2D(t, vec2(vAt.x, vAt.y) * 0.5 + 0.5).a * (1.0 - smoothstep(0.86, 1.0, max(abs(vAt.x), abs(vAt.y))));
            vec4 plate = vec4(mix(vec3(1.0), rim, edge), max(inside * 0.82, edge * 0.95));
            float dark = clamp(s * 0.5, 0.0, 0.5) * deep;
            float a = plate.a + dark * (1.0 - plate.a);
            vec3 c = mix(plate.rgb * plate.a, ink, dark) / max(a, 1e-4);
            gl_FragColor = vec4(mix(plate.rgb, ink, dark / max(a, 1e-4)), a * show);
            if (gl_FragColor.a < 0.004) discard;
          }`,
        transparent: true, depthWrite: false,
      });
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), top);
      plate.name = "kit stand";
      plate.renderOrder = -20;
      plate.frustumCulled = false;
      plate.userData.kitHelper = true;
      scene.add(plate);
      kitThings.add(plate);
      let y = null;
      let wanted = true;
      /** A lab that made its own floor or table needs no stand under it: a wide flat thing at the bottom, under nearly all the rest. */
      let has = null;
      const ownFloor = (box) => {
        const all = box.getSize(new THREE.Vector3());
        return census.meshes.some((x) => {
          if (!x.isMesh) return false;
          const b = boxOf(x);
          const s = b.getSize(new THREE.Vector3());
          return s.y < 0.08 * Math.max(s.x, s.z) && s.x > 0.85 * all.x && s.z > 0.85 * all.z && b.min.y < box.min.y + all.y * 0.25;
        });
      };
      return {
        plate,
        /** ground(false): no stand, for things that hang in space. */
        set on(x) { wanted = !!x; },
        get on() { return wanted; },
        update(box, moved) {
          // Settled at the first look: an arm that dips below its table doesn't take the table's place.
          if (!box.isEmpty()) has ??= ownFloor(box);
          plate.visible = wanted && !box.isEmpty() && !has;
          if (!plate.visible) return;
          const size = box.getSize(new THREE.Vector3());
          const mid = box.getCenter(new THREE.Vector3());
          const foot = Math.max(size.x, size.z, size.y * 0.35, 1e-6);
          // It goes down with a thing that reaches lower, and comes back up only when the thing is much higher.
          if (y === null || box.min.y < y || box.min.y > y + size.y * 0.02) y = box.min.y;
          const reach = foot * 2.1;
          plate.position.set(mid.x, y - size.y * 0.004, mid.z);
          plate.scale.set(reach, 1, reach);
          top.uniforms.disc.value = Math.min(0.92, Math.max((Math.hypot(size.x, size.z) * 0.5 + foot * 0.12) / (reach / 2), 0.58));
          if (!moved) return;
          Object.assign(eye, { left: -reach / 2, right: reach / 2, top: reach / 2, bottom: -reach / 2, near: 0, far: Math.max(foot * 0.55, 1e-6) });
          eye.position.set(mid.x, y - size.y * 0.004, mid.z);
          eye.updateProjectionMatrix();
          eye.updateMatrixWorld();
          const hidden = [];
          // What has stepped back throws none, so a part they look at isn't lost in the shadow of what isn't there. Seen through
          // (x-ray), the whole thing keeps a faint one, or it would float.
          const some = census.meshes.some((x) => x.isMesh && !x.userData.kitSeeThrough && !x.userData.kitGhosted);
          top.uniforms.deep.value = some ? 1 : 0.35;
          scene.traverse((o) => {
            if (o.visible && (o.userData.kitHelper || o.userData.kitSeeThrough || o.isLight || o.isSprite || (some && o.userData.kitGhosted && !o.children.some((c) => c.isMesh && !c.userData.kitGhosted)))) hidden.push(o);
          });
          for (const o of hidden) o.visible = false;
          const tone = renderer.toneMapping;
          const back = scene.background;
          renderer.toneMapping = THREE.NoToneMapping;
          scene.background = null;
          scene.overrideMaterial = near;
          renderer.setRenderTarget(a);
          renderer.clear();
          renderer.render(scene, eye);
          scene.overrideMaterial = null;
          for (const [spreadBy, from, to] of [[2.4, a, b], [2.4, b, a], [1.1, a, b], [1.1, b, a]]) {
            blur.uniforms.t.value = from.texture;
            blur.uniforms.way.value.set(from === a ? spreadBy / SIZE : 0, from === a ? 0 : spreadBy / SIZE);
            renderer.setRenderTarget(to);
            renderer.render(quad, lens);
          }
          renderer.setRenderTarget(null);
          renderer.toneMapping = tone;
          scene.background = back;
          for (const o of hidden) o.visible = true;
        },
      };
    })();

    /* ---------- how a surface looks ---------- */

    // Every surface the kit knows also carries a few numbers of its own, so a part can light up, and the rest step back, without
    // another material or another shader: ghost (0 as it is, 1 a clear outline of itself), tint (a wash of a colour) and spot
    // (a round place on it, for a part that is a place on a model and not a piece of it).
    const shared = {
      kitDensity: { value: 40 },
      /** From how far the whole thing is seen: nearer than that, what flows gets thinner. */
      kitFar: { value: 1 },
      kitGhostInk: { value: pageColor("#3d4f86") },
      kitPale: { value: pageColor("#eef3f9") },
      /** Where on the models the part they look at is, and how far that reaches; w of 0 is nowhere. */
      kitFocus: { value: new THREE.Vector4(0, 0, 0, 0) },
      kitFocusOn: { value: 0 },
      kitSpot: { value: new THREE.Vector4(0, 0, 0, 1) },
      kitSpotTint: { value: new THREE.Vector4(1, 0.8, 0.24, 0) },
    };
    const fxOf = new WeakMap(); // material → its own numbers
    const FX_VERTEX = "varying vec3 vFxWorld;\nvarying vec3 vFxView;";
    const FX_FRAGMENT = `varying vec3 vFxWorld;
varying vec3 vFxView;
uniform float kitGhost;
uniform float kitGhostBy;
uniform vec4 kitTint;
uniform vec3 kitGhostInk;
uniform vec3 kitPale;
uniform vec4 kitFocus;
uniform float kitFocusOn;
uniform vec4 kitSpot;
uniform vec4 kitSpotTint;`;
    // A wash of a colour is laid on as that colour, with the form taken from how the surface faces the viewer. Mixed with the
    // surface's own colour, green on a red muscle and yellow on brown wood both came out as the same mud, and green means right.
    // Weak (under the pointer) it is only a rim on a thing a little lighter, which still looks like itself; strong (an answer) it covers.
    const fxCode = (lit) => `{
      vec3 fxN = ${lit ? "normalize(normal)" : "normalize(cross(dFdx(vFxView), dFdy(vFxView)))"};
      float fxRim = 1.0 - abs(dot(fxN, normalize(-vFxView)));
      float fxLight = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
      float fxForm = 0.56 + 0.3 * (1.0 - fxRim) + 0.26 * fxLight;
      if (kitFocusOn > 0.001) {
        float out_ = smoothstep(kitFocus.w * 0.8, kitFocus.w * 1.3, distance(vFxWorld, kitFocus.xyz)) * kitFocusOn;
        gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(kitPale, vec3(fxLight), 0.3), out_ * 0.82);
      }
      if (kitSpotTint.w > 0.001) {
        float in_ = (1.0 - smoothstep(kitSpot.w * 0.55, kitSpot.w, distance(vFxWorld, kitSpot.xyz))) * kitSpotTint.w;
        // In the light and dark of the place itself, so what is there still shows: the rings of a crater, a seam in the bone.
        float own_ = dot(gl_FragColor.rgb, vec3(0.3, 0.6, 0.1));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, kitSpotTint.rgb * (0.4 + 1.3 * own_), 0.78 * in_);
        // Its rim, so it shows on a surface of nearly the same colour too.
        float d_ = distance(vFxWorld, kitSpot.xyz);
        float rim_ = 1.0 - smoothstep(0.0, 1.8 * fwidth(d_) + 1e-6, abs(d_ - kitSpot.w * 0.82));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, kitSpotTint.rgb * 0.42, rim_ * min(1.0, kitSpotTint.w * 1.5));
      }
      if (kitTint.w > 0.001) {
        float cover_ = smoothstep(0.5, 1.0, kitTint.w) * 0.9;
        float edge_ = smoothstep(0.35, 0.8, fxRim) * min(1.0, kitTint.w * 1.8) * (1.0 - cover_);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0), 0.3 * kitTint.w * (1.0 - cover_));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, kitTint.rgb, edge_);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, kitTint.rgb * fxForm, cover_);
      }
      if (kitGhost > 0.001) gl_FragColor = mix(gl_FragColor, vec4(kitGhostInk, (0.035 + 0.44 * fxRim * fxRim * fxRim) * kitGhostBy), kitGhost);
    }`;
    const canDress = (m) => m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshBasicMaterial;
    /** Gives a material those numbers. `plate` is the engraving's own (see below). */
    function dress(m, plate = null) {
      if (!canDress(m) || fxOf.has(m)) return m;
      const own = { kitGhost: { value: 0 }, kitGhostBy: { value: 1 }, kitTint: { value: new THREE.Vector4(1, 0.8, 0.24, 0) } };
      const before = Object.hasOwn(m, "onBeforeCompile") ? m.onBeforeCompile : null;
      const lit = !m.isMeshBasicMaterial;
      fxOf.set(m, { own, plate, before });
      m.onBeforeCompile = (shader, r) => {
        before?.call(m, shader, r);
        Object.assign(shader.uniforms, shared, own, plate ?? {});
        if (plate) engrave(shader);
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", `#include <common>\n${FX_VERTEX}`)
          .replace("#include <project_vertex>", "#include <project_vertex>\nvFxWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvFxView = mvPosition.xyz;");
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", `#include <common>\n${FX_FRAGMENT}`)
          .replace("#include <dithering_fragment>", `#include <dithering_fragment>\n${fxCode(lit)}`);
      };
      const rest = before ? before.toString() : "";
      m.customProgramCacheKey = () => `kit-${plate ? "plate" : "fx"}-${rest}`;
      return m;
    }

    // "plate": the look of an engraved plate in an old atlas. Lines of ink follow the form (slices through the object, so they
    // stay on its surface as it turns), grow thicker where it is in shadow and cross where it is darkest, and the outline is
    // inked. No script writes a shader.
    const PAPER = new THREE.Color("#f1e9d8");
    const INK = new THREE.Color("#2a2420");
    function engrave(shader) {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vKitPos;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvKitPos = transformed * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vKitPos;\nuniform float kitDensity;\nuniform vec3 kitInk;\nuniform vec3 kitSection;\nuniform float kitAmount;\nuniform vec3 kitA;\nuniform vec3 kitB;")
        .replace("#include <opaque_fragment>", `{
          float albedo = max(0.05, dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)));
          float lit = clamp(dot(outgoingLight, vec3(0.299, 0.587, 0.114)) / albedo, 0.0, 1.6);
          float dark = clamp(1.0 - lit * 0.95, 0.0, 1.0);
          float t1 = dot(vKitPos, kitA) * kitDensity;
          float a1 = fwidth(t1) * 1.5;
          float w1 = clamp(dark * 1.05, 0.0, 0.92);
          float ink = (1.0 - smoothstep(w1 - a1, w1 + a1, abs(fract(t1) - 0.5) * 2.0)) * smoothstep(0.03, 0.12, w1);
          float t2 = dot(vKitPos, kitB) * kitDensity;
          float a2 = fwidth(t2) * 1.5;
          float w2 = clamp((dark - 0.45) * 1.5, 0.0, 0.8);
          ink = max(ink, (1.0 - smoothstep(w2 - a2, w2 + a2, abs(fract(t2) - 0.5) * 2.0)) * smoothstep(0.02, 0.12, w2));
          float facing = abs(dot(normal, normalize(vViewPosition)));
          ink = max(ink, smoothstep(0.32, 0.12, facing) * 0.95);
          vec3 paper = diffuseColor.rgb * (0.8 + 0.2 * clamp(lit, 0.0, 1.0)) + totalEmissiveRadiance;
          if (!gl_FrontFacing) {
            float s = (gl_FragCoord.x - gl_FragCoord.y) / 5.0;
            float hatch = 1.0 - smoothstep(0.28, 0.5, abs(fract(s) - 0.5) * 2.0);
            paper = kitSection * (0.75 + 0.25 * clamp(lit, 0.0, 1.0)) + totalEmissiveRadiance;
            ink = max(ink * 0.4, hatch * 0.75);
          }
          outgoingLight = mix(paper, kitInk, ink * kitAmount);
        }
        #include <opaque_fragment>`);
    }
    function plate(o = {}) {
      const tint = o.color === undefined ? null : color(o.color);
      const paper = tint ? PAPER.clone().lerp(tint, 0.62) : PAPER.clone();
      const ink = tint ? INK.clone().lerp(tint.clone().multiplyScalar(0.35), 0.4) : INK.clone();
      // reflectivity 0: the light that models bring mustn't wash the engraving out.
      const m = new THREE.MeshLambertMaterial({ color: paper, reflectivity: 0, transparent: o.opacity !== undefined && o.opacity < 1, opacity: o.opacity ?? 1 });
      return dress(m, {
        kitInk: { value: ink },
        kitSection: { value: tint ? tint.clone().multiplyScalar(0.55) : new THREE.Color("#8c4a3c") },
        kitAmount: { value: P.clamp(o.ink ?? 0.92, 0, 1) },
        kitA: { value: new THREE.Vector3(0.12, 1, 0.28).normalize() },
        kitB: { value: new THREE.Vector3(1, 0.18, -0.3).normalize() },
      });
    }
    let environment = null;
    /** The light a real surface mirrors: a bright room, made once and only when something needs it. */
    function room() {
      if (!environment) {
        const pmrem = new THREE.PMREMGenerator(renderer);
        environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        pmrem.dispose();
      }
      return environment;
    }
    const real = (o, own) => new THREE.MeshStandardMaterial({ color: color(o.color, own.color ?? "#c6d0e0"), envMap: room(), envMapIntensity: 0.55, transparent: o.opacity !== undefined && o.opacity < 1, opacity: o.opacity ?? 1, ...own.more });
    const MATERIALS = {
      /** A matt, solid thing: what a shape is made of if nothing else is said. */
      solid: (o = {}) => dress(real(o, { more: { roughness: 0.58, metalness: 0 } })),
      metal: (o = {}) => dress(real(o, { color: "#aab4c4", more: { roughness: 0.3, metalness: 0.92, envMapIntensity: 1 } })),
      plate,
      /** Light of its own, for markers, targets and paths: it reads on any side. */
      glow: (o = {}) => dress(new THREE.MeshBasicMaterial({ color: color(o.color, "accent"), toneMapped: false, transparent: o.opacity !== undefined, opacity: o.opacity ?? 1 })),
      /** A clear shell to see into. */
      glass: (o = {}) => dress(new THREE.MeshStandardMaterial({ color: color(o.color, "#9fc3e6"), envMap: room(), roughness: 0.08, metalness: 0, transparent: true, opacity: o.opacity ?? 0.22, depthWrite: false, side: THREE.DoubleSide })),
    };
    const materialCache = new Map();
    function material(name = "solid", o = {}) {
      if (!Object.hasOwn(MATERIALS, name)) throw new Error(`material('${name}'): there is no material "${name}". The kit's are: ${Object.keys(MATERIALS).join(", ")}.`);
      // Of what a shape is given (its size, its place), only these say how it looks.
      const options = Object.fromEntries(["color", "opacity", "ink"].filter((k) => opts(o)[k] !== undefined).map((k) => [k, o[k]]));
      const key = `${name}|${Object.values(options).map((x) => x?.getHexString?.() ?? x)}|${Object.keys(options)}`;
      if (!materialCache.has(key)) materialCache.set(key, MATERIALS[name](options));
      return materialCache.get(key);
    }
    const materialOf = (o, fallback = "solid") => (o.material instanceof THREE.Material ? o.material : material(typeof o.material === "string" ? o.material : fallback, o));

    /** Gives every mesh under `object` the material. A name is one of the kit's: paint(heart, 'plate', {color: '#b33'}). */
    function paint(object, m = "plate", o = {}) {
      const mat = m instanceof THREE.Material ? m : material(m, o);
      eachMesh(need(object, "paint()"), (x) => {
        x.material = mat;
        ownOf.delete(x);
      });
      return object;
    }

    /** The meshes of an object that are the lab's own, not the kit's helpers on them. */
    function eachMesh(object, fn) {
      if (object.userData.kitHelper) return;
      if (object.isMesh) fn(object);
      for (const c of [...object.children]) eachMesh(c, fn);
    }

    // A material of its own for each mesh, made when one is first lit up, cut or stepped back, so the others stay as they are. The
    // one the script holds goes on working: when it changes, so does this copy.
    const ownOf = new WeakMap(); // mesh → { source, own, seen }
    const list = (m) => (Array.isArray(m) ? m : [m]);
    const looksOf = (m) => `${m.color?.getHex() ?? ""}|${m.emissive?.getHex() ?? ""}|${m.opacity}|${m.map?.uuid ?? ""}|${m.visible}`;
    function ownMaterials(object) {
      eachMesh(object, (x) => {
        const had = ownOf.get(x);
        if (had && had.own === x.material) return;
        const source = x.material;
        const own = list(source).map((m) => {
          const c = m.clone();
          const fx = fxOf.get(m);
          delete c.onBeforeCompile;
          delete c.customProgramCacheKey;
          if (fx?.before) c.onBeforeCompile = fx.before;
          c.clippingPlanes = m.clippingPlanes ? [...m.clippingPlanes] : null;
          c.userData.kitWas = { transparent: m.transparent, depthWrite: m.depthWrite, side: m.side };
          return dress(c, fx?.plate ? Object.fromEntries(Object.entries(fx.plate).map(([k, u]) => [k, { value: u.value?.clone?.() ?? u.value }])) : null);
        });
        x.material = Array.isArray(source) ? own : own[0];
        ownOf.set(x, { source, own: x.material, seen: list(source).map(looksOf) });
      });
    }
    function followSource(x) {
      const o = ownOf.get(x);
      if (!o || o.own !== x.material) return;
      list(o.source).forEach((m, i) => {
        const now = looksOf(m);
        if (now === o.seen[i]) return;
        o.seen[i] = now;
        const c = list(o.own)[i];
        if (m.color) c.color?.copy(m.color);
        if (m.emissive) c.emissive?.copy(m.emissive);
        Object.assign(c, { opacity: m.opacity, map: m.map, visible: m.visible });
      });
    }

    /* ---------- numbers and things ---------- */

    const clamp01 = (k) => Math.min(1, Math.max(0, k));
    /**
     * The script changed something of the scene. Inside draw nothing more is needed, since the scene is drawn right after it;
     * asking for another pass from there would draw it again every frame, for ever, as a cut moved in draw did.
     */
    const changed = () => {
      touched = true;
      if (lab.phase() !== "pass") lab.redraw();
    };
    let touched = false;
    const opts = (o) => (o && typeof o === "object" && !Array.isArray(o) && !(o instanceof THREE.Object3D) ? o : {});
    const isPart = (x) => x && typeof x === "object" && x.kitPart === true;
    function need(object, what) {
      if (isPart(object)) return object.object;
      if (!(object instanceof THREE.Object3D)) throw new TypeError(`${what} needs an object of the scene (a model, a box, a group, a part), and got ${describe(object)}.`);
      return object;
    }
    const describe = (x) => (x === undefined ? "undefined" : x === null ? "null" : typeof x === "string" ? `'${x}'` : Array.isArray(x) ? JSON.stringify(x).slice(0, 60) : x?.isVector3 ? "a Vector3" : typeof x);
    /** A point in the scene, from [x, y, z], {x, y, z}, a Vector3, an object (where it is) or a part. */
    function point(a, what = "a point") {
      if (a?.isVector3) return a.clone();
      if (Array.isArray(a) && a.length >= 3 && a.slice(0, 3).every((n) => typeof n === "number" && Number.isFinite(n))) return new THREE.Vector3(a[0], a[1], a[2]);
      if (isPart(a)) return a.at();
      if (a instanceof THREE.Object3D) return a.getWorldPosition(new THREE.Vector3());
      if (a && typeof a === "object" && ["x", "y", "z"].every((k) => typeof a[k] === "number")) return new THREE.Vector3(a.x, a.y, a.z);
      throw new TypeError(`${what} is [x, y, z], a Vector3, an object or a part, and got ${describe(a)}.`);
    }
    function vec(x, y, z) {
      if (typeof x === "number") return new THREE.Vector3(x, y ?? 0, z ?? 0);
      return x === undefined ? new THREE.Vector3() : point(x, "vec()");
    }
    function direction(a, what) {
      if (typeof a === "string" && Object.hasOwn(AXES, a.toLowerCase())) return new THREE.Vector3(...AXES[a.toLowerCase()]);
      const d = point(a, what);
      if (d.lengthSq() === 0) throw new TypeError(`${what} can't be [0, 0, 0].`);
      return d.normalize();
    }

    let made = 0;
    /** Objects are made once: at the top of the script, or when something happens (on, tap, loop). draw() only changes them. */
    function making(what) {
      if (lab.phase() === "pass") throw new Error(`${what}: make objects once, at the top of the script, and in draw((v, t) => { … }) only change them (position, rotation, visible, a cut's at, a label's text).`);
      if (++made > MAX_OBJECTS) throw new Error(`The lab made more than ${MAX_OBJECTS} objects. Make them once at the top and change them, instead of making new ones.`);
    }
    /** Puts a new object where `o` says: in o.parent (the scene if not), at o.at, turned by o.turn (degrees about x, y, z). */
    function place(object, o) {
      if (o.at !== undefined) object.position.copy(point(o.at, "at"));
      if (o.turn !== undefined) {
        const [x, y, z] = Array.isArray(o.turn) ? o.turn : [0, Number(o.turn) || 0, 0];
        object.rotation.set(THREE.MathUtils.degToRad(x || 0), THREE.MathUtils.degToRad(y || 0), THREE.MathUtils.degToRad(z || 0));
      }
      if (typeof o.name === "string") object.name = o.name;
      (o.parent === undefined || o.parent === null ? scene : need(o.parent, "parent")).add(object);
      return object;
    }
    const mesh = (geometry, o) => place(new THREE.Mesh(geometry, materialOf(o)), o);

    /* ---------- shapes ---------- */

    function box(size, o) {
      making("box()");
      o = opts(o);
      const [w, h, d] = typeof size === "number" ? [size, size, size] : Array.isArray(size) && size.length === 3 ? size : [NaN];
      if (![w, h, d].every((n) => Number.isFinite(n) && n > 0)) throw new TypeError(`box() needs a size: one number, or [width, height, depth], and got ${describe(size)}.`);
      const geometry = o.round ? new RoundedBoxGeometry(w, h, d, 3, Math.min(Number(o.round) || 0.1 * Math.min(w, h, d), Math.min(w, h, d) / 2)) : new THREE.BoxGeometry(w, h, d);
      return mesh(geometry, o);
    }
    function ball(r, o) {
      making("ball()");
      if (!(r > 0)) throw new TypeError(`ball() needs its radius, a number above 0, and got ${describe(r)}.`);
      return mesh(new THREE.SphereGeometry(r, 48, 24), opts(o));
    }
    /** A cylinder that starts where it is placed and goes up its own y by `length`: a link between two joints. */
    function rod(r, length, o) {
      making("rod()");
      if (!(r > 0) || !(length > 0)) throw new TypeError(`rod() needs a radius and a length, two numbers above 0, and got ${describe(r)}, ${describe(length)}.`);
      o = opts(o);
      const top = typeof o.top === "number" ? o.top : r;
      return mesh(new THREE.CylinderGeometry(top, r, length, 40).translate(0, length / 2, 0), o);
    }
    function cone(r, height, o) {
      making("cone()");
      if (!(r > 0) || !(height > 0)) throw new TypeError(`cone() needs a radius and a height, two numbers above 0.`);
      return mesh(new THREE.ConeGeometry(r, height, 40).translate(0, height / 2, 0), opts(o));
    }
    /**
     * A toothed wheel facing the front. Two with the same `tooth` fit each other when their middles are a.radius + b.radius
     * apart, and b.follow(a) in draw turns b as a turns it, tooth into gap. `.teeth` can change at any time.
     */
    function gear(teeth, o) {
      making("gear()");
      o = opts(o);
      if (!(teeth >= 3)) throw new TypeError(`gear() needs how many teeth it has, 3 or more, and got ${describe(teeth)}.`);
      const tooth = o.tooth > 0 ? Number(o.tooth) : 0.1;
      const g = mesh(new THREE.BufferGeometry(), o);
      let n = 0;
      const build = (count) => {
        count = Math.min(400, Math.max(3, Math.round(count)));
        if (!Number.isFinite(count) || count === n) return;
        n = count;
        const r = (n * tooth) / Math.PI / 2; // `tooth` is one tooth and one gap along the circle where two gears meet
        const tall = tooth / Math.PI;
        const thick = o.thick > 0 ? Number(o.thick) : tooth * 1.6;
        const outline = [];
        const root = Math.max(r * 0.3, r - 1.2 * tall);
        for (let i = 0; i < n; i++) {
          for (const [turn, far] of [[-0.33, root], [-0.235, r], [-0.12, r + tall], [0.12, r + tall], [0.235, r], [0.33, root]]) {
            const a = ((i + turn) / n) * 2 * Math.PI;
            outline.push(new THREE.Vector2(Math.cos(a) * far, Math.sin(a) * far));
          }
        }
        const shape = new THREE.Shape(outline);
        const hole = o.hole === false ? 0 : Math.min(root * 0.6, o.hole > 0 ? Number(o.hole) : r * 0.18);
        if (hole > 0) shape.holes.push(new THREE.Path().absarc(0, 0, hole, 0, 2 * Math.PI, true));
        const edge = Math.min(tall, thick) * 0.12;
        g.geometry.dispose();
        g.geometry = new THREE.ExtrudeGeometry(shape, { depth: thick - 2 * edge, bevelEnabled: true, bevelSize: edge, bevelThickness: edge, bevelOffset: -edge, bevelSegments: 2, curveSegments: 40 }).translate(0, 0, edge - thick / 2);
        changed();
      };
      build(teeth);
      Object.defineProperties(g, {
        teeth: { get: () => n, set: build },
        radius: { get: () => (n * tooth) / Math.PI / 2 },
        follow: {
          value: (by) => {
            if (!by?.follow) throw new TypeError("gear.follow() needs the gear that turns it.");
            const way = Math.atan2(g.position.y - by.position.y, g.position.x - by.position.x);
            // Where `by` has a tooth towards this one, this one has a gap.
            const at = ((way - by.rotation.z) * by.teeth) / (2 * Math.PI);
            g.rotation.z = way + Math.PI + ((at + 0.5) * 2 * Math.PI) / n;
            return g;
          },
        },
      });
      return g;
    }
    function group(o) {
      making("group()");
      return place(new THREE.Group(), opts(o));
    }

    /** A tube through points, made once; line.set(points) moves it. Its width is in the scene's units. */
    function line(points, o) {
      making("line()");
      o = opts(o);
      const width = typeof o.width === "number" && o.width > 0 ? o.width : 0.012;
      const m = place(new THREE.Mesh(new THREE.BufferGeometry(), materialOf(o, "glow")), o);
      m.set = (pts, ...more) => {
        if (more.length) pts = [pts, ...more]; // line.set(from, to), as an arrow's
        if (!Array.isArray(pts) || pts.length < 2) throw new TypeError("line() needs a list of at least 2 points, such as [[0, 0, 0], [1, 0, 0]].");
        const vs = pts.map((p, i) => point(p, `line(), point ${i + 1},`));
        const curve = new THREE.CurvePath();
        for (let i = 1; i < vs.length; i++) curve.add(new THREE.LineCurve3(vs[i - 1], vs[i]));
        m.geometry.dispose();
        m.geometry = new THREE.TubeGeometry(curve, Math.max(1, (vs.length - 1) * 2), width, 10, false);
        return m;
      };
      return m.set(points);
    }
    /** An arrow from one point to another, made once; arrow.set(from, to) moves it. */
    function arrow(from, to, o) {
      making("arrow()");
      o = opts(o);
      const width = typeof o.width === "number" && o.width > 0 ? o.width : 0.014;
      const mat = materialOf(o, "glow");
      const g = place(new THREE.Group(), o);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(width, width, 1, 16).translate(0, 0.5, 0), mat);
      const head = new THREE.Mesh(new THREE.ConeGeometry(width * 3, 1, 24).translate(0, 0.5, 0), mat);
      g.add(shaft, head);
      const up = new THREE.Vector3(0, 1, 0);
      g.set = (a, b) => {
        const p = point(a, "arrow()'s start");
        const q = point(b, "arrow()'s end");
        const along = q.clone().sub(p);
        const length = along.length();
        g.visible = length > 1e-6;
        if (!g.visible) return g;
        const headLength = Math.min(width * 7, length * 0.45);
        g.position.copy(g.parent ? g.parent.worldToLocal(p.clone()) : p);
        g.quaternion.setFromUnitVectors(up, along.normalize());
        shaft.scale.set(1, length - headLength, 1);
        head.position.y = length - headLength;
        head.scale.set(1, headLength, 1);
        return g;
      };
      return g.set(from, to);
    }

    /* ---------- assets ---------- */

    const wanted = Array.isArray(data.assets) ? data.assets : [];
    const handed = new Map(); // name → { kind, gltf | texture | buffer, parts }
    const kindOf = (name) => handed.get(name)?.kind ?? null;
    function noAsset(name, kind, call) {
      if (!wanted.includes(name)) return new Error(`${call}('${name}'): the lab doesn't name "${name}" in its assets. ${wanted.length ? `It names: ${wanted.join(", ")}.` : "It names none."}`);
      return new Error(`${call}('${name}'): "${name}" is a ${kindOf(name) ?? "missing asset"}, not a ${kind}.`);
    }

    // GLTFLoader decodes a model's pictures through a URL of their own, and would fetch it: the frame fetches nothing, so it
    // decodes them as pictures (img-src blob:) instead.
    function imagesWithoutFetch(parser) {
      parser.textureLoader = new THREE.TextureLoader(parser.options.manager);
      parser.textureLoader.setCrossOrigin("anonymous");
      return { name: "kit_images_without_fetch" };
    }
    const glbJson = (bytes) => {
      try {
        const view = new DataView(bytes);
        const length = view.getUint32(12, true);
        return new TextDecoder().decode(new Uint8Array(bytes, 20, length));
      } catch {
        return "";
      }
    };
    async function readModel(name, bytes, parts) {
      const loader = new GLTFLoader();
      loader.register(imagesWithoutFetch);
      if (glbJson(bytes).includes("EXT_meshopt_compression")) loader.setMeshoptDecoder(await meshopt());
      const gltf = await new Promise((resolve, reject) => loader.parse(bytes, "", resolve, (e) => reject(e)))
        .catch((e) => { throw new Error(`The model "${name}" couldn't be read: ${e?.message ?? e}`); });
      const model = gltf.scene;
      model.updateMatrixWorld(true);
      for (const [p, def] of Object.entries(parts?.points ?? {})) {
        if (def.node && !model.getObjectByName(def.node)) throw new Error(`The parts file of "${name}" says ${p} is the node "${def.node}", and the model has no node by that name.`);
      }
      // The first use takes the model itself (a skinned model can't be copied); later ones copy this, which has no labels.
      return { kind: "model", model, pristine: model.clone(true), animations: gltf.animations ?? [], parts: parts ?? { points: {}, paths: {} }, used: 0 };
    }
    async function readTexture(name, bytes, type) {
      const picture = await createImageBitmap(new Blob([bytes], { type }), { imageOrientation: "flipY" })
        .catch(() => { throw new Error(`The texture "${name}" couldn't be read as a picture.`); });
      const texture = new THREE.Texture(picture);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.flipY = false;
      texture.needsUpdate = true;
      return { kind: "texture", texture };
    }
    async function readSound(name, bytes) {
      // Decoded without starting any sound: the sound itself waits for the student's tap.
      const buffer = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(bytes)
        .catch(() => { throw new Error(`The sound "${name}" couldn't be read as sound.`); });
      return { kind: "sound", buffer };
    }

    const assetsIn = !wanted.length ? Promise.resolve() : new Promise((resolve, reject) => {
      host.onAssets((list) => {
        if (handed.size) return;
        const byName = new Map(list.filter((a) => a && typeof a.name === "string").map((a) => [a.name, a]));
        const missing = wanted.filter((n) => !byName.has(n));
        if (missing.length) return reject(new Error(`The page didn't hand over ${missing.join(", ")}.`));
        Promise.all(wanted.map(async (name) => {
          const a = byName.get(name);
          if (!(a.bytes instanceof ArrayBuffer)) throw new Error(`The asset "${name}" came without its bytes.`);
          const read = a.kind === "model" ? readModel(name, a.bytes, a.parts) : a.kind === "texture" ? readTexture(name, a.bytes, a.type) : a.kind === "sound" ? readSound(name, a.bytes) : null;
          if (!read) throw new Error(`The asset "${name}" is of a kind the kit doesn't know (${a.kind}).`);
          handed.set(name, await read);
        })).then(() => resolve(), reject);
      });
    });


    /* ---------- what there is ---------- */

    const content = () => scene.children.filter((c) => !kitThings.has(c) && !c.isCamera && !c.userData.kitHelper);
    const inside = (object, ancestor) => {
      for (let o = object; o; o = o.parent) if (o === ancestor) return true;
      return false;
    };
    const shown = (object) => {
      for (let o = object; o; o = o.parent) if (!o.visible) return false;
      return true;
    };
    /** The box of one mesh, line or cloud of points, in the scene. */
    function boxOf(x, out = new THREE.Box3()) {
      if (x.isSkinnedMesh || x.isInstancedMesh) return out.setFromObject(x);
      if (!x.geometry.boundingBox) x.geometry.computeBoundingBox();
      return out.copy(x.geometry.boundingBox).applyMatrix4(x.matrixWorld);
    }
    const eightCorners = (b) => Array.from({ length: 8 }, (_, i) => new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z));
    const drawn = (x) => (x.isMesh || x.isLine || x.isPoints) && !x.userData.kitHelper;
    function boundsOf(objects) {
      const box = new THREE.Box3();
      const one = new THREE.Box3();
      const walk = (o) => {
        if (!o.visible || o.userData.kitHelper) return;
        if (drawn(o)) box.union(boxOf(o, one));
        for (const c of o.children) walk(c);
      };
      for (const o of objects) {
        o.updateWorldMatrix(true, true);
        walk(o);
      }
      return box;
    }
    // The points of a mesh that stick out furthest in many directions, in its own numbers: from any side they give nearly its
    // outline, where the corners of its box leave a lot of air round a heart or a skull. Worked out once for each geometry.
    const WAYS = Array.from({ length: 64 }, (_, i) => {
      const y = 1 - ((i + 0.5) * 2) / 64, r = Math.sqrt(1 - y * y), a = i * 2.399963;
      return [Math.cos(a) * r, y, Math.sin(a) * r];
    });
    const outers = new WeakMap();
    function outerOf(g) {
      if (outers.has(g)) return outers.get(g);
      const p = g.attributes.position;
      const n = p?.count ?? 0;
      const step = Math.max(1, Math.floor(n / 30_000));
      const best = WAYS.map(() => -Infinity), at = WAYS.map(() => 0);
      for (let i = 0; i < n; i += step) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        for (let k = 0; k < WAYS.length; k++) {
          const d = x * WAYS[k][0] + y * WAYS[k][1] + z * WAYS[k][2];
          if (d > best[k]) [best[k], at[k]] = [d, i];
        }
      }
      const out = [...new Set(at)].filter(() => n).map((i) => new THREE.Vector3().fromBufferAttribute(p, i));
      outers.set(g, out);
      return out;
    }
    /** The outermost points of everything drawn in `objects`. The corners of one box when there are very many meshes. */
    function cornersOf(objects) {
      const found = [];
      const walk = (o) => {
        if (!o.visible || o.userData.kitHelper) return;
        if (drawn(o)) found.push(o);
        for (const c of o.children) walk(c);
      };
      for (const o of objects) {
        o.updateWorldMatrix(true, true);
        walk(o);
      }
      if (found.length > 200) {
        const all = new THREE.Box3();
        const one = new THREE.Box3();
        for (const o of found) all.union(boxOf(o, one));
        return all.isEmpty() ? [] : eightCorners(all);
      }
      return found.flatMap((o) => {
        if (o.isSkinnedMesh || o.isInstancedMesh || o.geometry.morphAttributes?.position) {
          const b = boxOf(o);
          return b.isEmpty() ? [] : eightCorners(b);
        }
        return outerOf(o.geometry).map((p) => p.clone().applyMatrix4(o.matrixWorld));
      });
    }
    /** The box of what is solid in these: without what flows through them, which reaches out of a thing and comes and goes. */
    function solidOf(objects) {
      const box = new THREE.Box3(), one = new THREE.Box3();
      for (const o of objects) {
        o.updateWorldMatrix(true, true);
        o.traverseVisible((x) => { if (drawn(x) && !x.userData.kitSeeThrough) box.union(boxOf(x, one)); });
      }
      return box.isEmpty() ? boundsOf(objects) : box;
    }
    /** What is in the scene now: its meshes, how big it all is, and whether any of it moved since the last drawing. */
    const census = { meshes: [], box: new THREE.Box3(), corners: [], whole: { centre: new THREE.Vector3(), radius: 1 }, sign: null, moved: true };
    function takeCensus() {
      scene.updateMatrixWorld();
      const meshes = [];
      let sign = 0;
      const mix = (n) => { sign = (Math.imul(sign ^ (Math.round(n * 65536) | 0), 16777619) + 1) | 0; };
      const walk = (o) => {
        if (!o.visible || o.userData.kitHelper) return;
        if (drawn(o)) {
          meshes.push(o);
          mix(o.id);
          mix(o.geometry.id);
          for (const n of o.matrixWorld.elements) mix(n);
        }
        for (const c of o.children) walk(c);
      };
      const all = content();
      all.forEach(walk);
      census.moved = sign !== census.sign;
      if (!census.moved) return;
      census.sign = sign;
      census.meshes = meshes;
      census.corners = cornersOf(all);
      census.box = new THREE.Box3().setFromPoints(census.corners);
      if (census.box.isEmpty()) census.box.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(2, 2, 2));
      const ball = census.box.getBoundingSphere(new THREE.Sphere());
      census.whole = { centre: ball.center, radius: Math.max(ball.radius, 1e-6) };
      for (const x of meshes) {
        if (!x.isMesh) continue;
        const m = list(x.material)[0];
        x.receiveShadow = !m?.isMeshBasicMaterial;
        x.castShadow = casts(x);
      }
    }
    function casts(x) {
      const m = list(x.material)[0];
      return !m?.isMeshBasicMaterial && !x.userData.kitSeeThrough && !((m?.userData.kitWas?.transparent ?? m?.transparent) && m.opacity < 0.9);
    }

    /* ---------- models, parts and paths ---------- */

    const models = []; // the models in the scene, in the order the script made them
    /** What the lab's data says of a part, over what the parts file does: its name and what it does. */
    const told = new Map();
    /** A model `explore` made, which the script gets when it asks for it by name. */
    const waiting = new Map();
    /**
     * One of the lab's models, in the scene: as big as `o.size` across its longest side (2 if not given), centred on the
     * origin, or standing on y = 0 with `o.floor`. The same name again is another copy of it.
     */
    function model(name, o) {
      if (waiting.has(name)) {
        const made = waiting.get(name);
        waiting.delete(name);
        return made;
      }
      making("model()");
      o = opts(o);
      const m = handed.get(name);
      if (m?.kind !== "model") throw noAsset(name, "model", "model");
      const inner = m.used++ ? m.pristine.clone(true) : m.model;
      // A glTF model's own materials expect light from all around; the house materials have the kit's lights only.
      inner.traverse((x) => {
        if (!x.isMesh) return;
        for (const mat of list(x.material)) {
          if (mat.isMeshStandardMaterial && !mat.envMap) Object.assign(mat, { envMap: room(), envMapIntensity: 0.6 });
          dress(mat);
        }
      });
      const fit = new THREE.Group();
      fit.name = name;
      const holder = new THREE.Group();
      holder.add(inner);
      fit.add(holder);
      inner.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(inner);
      const size = bounds.getSize(new THREE.Vector3());
      const centre = bounds.getCenter(new THREE.Vector3());
      const across = typeof o.size === "number" && o.size > 0 ? o.size : 2;
      const k = across / Math.max(size.x, size.y, size.z, 1e-9);
      holder.scale.setScalar(k);
      holder.position.copy(centre).multiplyScalar(-k);
      if (o.floor) holder.position.y = -bounds.min.y * k;
      if (o.material !== undefined || o.color !== undefined) paint(fit, typeof o.material === "string" || o.material instanceof THREE.Material ? o.material : "plate", o);
      place(fit, o);
      const entry = { name, fit, inner, parts: m.parts, anchors: new Map() };
      models.push(entry);
      fit.part = (p) => partFrom(entry, p, `${name}.part('${p}')`);
      fit.path = (p) => pathFrom(entry, p, `${name}.path('${p}')`);
      fit.node = (n) => {
        const found = inner.getObjectByName(n);
        if (!found) throw new Error(`${name}.node('${n}'): the model has no node "${n}".`);
        return found;
      };
      fit.points = Object.keys(m.parts.points);
      fit.paths = Object.keys(m.parts.paths);
      fit.animations = m.animations.map((a) => a.name);
      /** Plays one of the model's own animations (the first if no name), on the lab's clock: it moves while loop() runs. */
      fit.play = (clip, o2) => {
        o2 = opts(clip && typeof clip === "object" ? clip : o2);
        const a = typeof clip === "string" ? m.animations.find((x) => x.name === clip) : m.animations[0];
        if (!a) throw new Error(`${name}.play(${typeof clip === "string" ? `'${clip}'` : ""}): ${m.animations.length ? `its animations are: ${m.animations.map((x) => x.name).join(", ")}` : "the model has no animations"}.`);
        entry.mixer ??= new THREE.AnimationMixer(inner);
        const action = entry.mixer.clipAction(a);
        action.setLoop(o2.loop === false ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
        action.clampWhenFinished = true;
        action.timeScale = typeof o2.speed === "number" ? o2.speed : 1;
        action.reset().play();
        lab.loop();
        return action;
      };
      fit.stop = () => entry.mixer?.stopAllAction();
      return fit;
    }

    const parts = new Map(); // the parts he can point at and the student can tap, by name
    function anchorOf(entry, name, at) {
      if (!entry.anchors.has(name)) {
        const a = new THREE.Object3D();
        a.name = `point ${name}`;
        a.userData.kitAnchor = true;
        a.position.set(at[0], at[1], at[2]);
        entry.inner.add(a);
        entry.anchors.set(name, a);
      }
      return entry.anchors.get(name);
    }
    function makePart(name, fields) {
      const own = told.get(name);
      const p = {
        kitPart: true,
        name,
        label: own?.label ?? fields.label ?? name.replace(/_/g, " "),
        about: own?.about ?? fields.about ?? null,
        model: fields.model ?? null,
        object: fields.object,
        anchor: fields.anchor ?? fields.object,
        path: fields.path ?? null,
        /** From the parts file: the side to see it from, and the way it comes off, both in the model's own directions. */
        from: fields.from ?? null,
        off: fields.off ?? null,
        inner: fields.inner ?? null,
        at: () => middleOf(p),
        glow: (on = true, o) => glow(p, on, o),
      };
      parts.set(name, p);
      return p;
    }
    /** A part that is a piece of its own, not a place on a model or a path. */
    const isPiece = (p) => !p.path && !p.object.userData.kitAnchor;
    function middleOf(p) {
      if (p.path) return p.path.at(0.5);
      if (p.anchor !== p.object || !isPiece(p)) return p.anchor.getWorldPosition(new THREE.Vector3());
      const b = boundsOf([p.object]);
      return b.isEmpty() ? p.object.getWorldPosition(new THREE.Vector3()) : b.getCenter(new THREE.Vector3());
    }
    /**
     * Where a part's name points. A piece half hidden in another (a button in its barrel) is pointed at where it comes out, not
     * at its middle, which is behind the other's surface.
     */
    const pins = new Map(); // part → { sign, at }
    function pinOf(p) {
      if (!isPiece(p) || p.anchor !== p.object) return p.anchor.getWorldPosition(new THREE.Vector3());
      const had = pins.get(p);
      if (had?.sign === census.sign) return had.at.clone();
      const free = clearOf(p);
      let at = middleOf(p);
      if (!free(at)) {
        const out = cornersOf([p.object]).filter(free);
        if (out.length) at = out.reduce((sum, v) => sum.add(v), new THREE.Vector3()).divideScalar(out.length);
      }
      pins.set(p, { sign: census.sign, at });
      return at.clone();
    }
    /** Whether a point lies outside every other piece. */
    function clearOf(p) {
      const others = [...parts.values()].filter((q) => q !== p && isPiece(q) && q.object !== p.object && !inside(q.object, p.object) && !inside(p.object, q.object)).map((q) => boundsOf([q.object]));
      return (v) => others.every((b) => b.isEmpty() || !b.containsPoint(v));
    }
    function partFrom(entry, name, call) {
      const point = entry.parts.points[name];
      if (point) {
        const anchor = anchorOf(entry, name, point.at);
        const node = point.node ? entry.inner.getObjectByName(point.node) : null;
        return makePart(name, { label: point.label, about: point.about, model: entry.fit, object: node ?? anchor, anchor, from: point.from, off: point.apart, inner: entry.inner });
      }
      if (entry.parts.paths[name]) {
        const path = pathFrom(entry, name, call);
        return makePart(name, { label: path.label, about: path.about, model: entry.fit, object: path.object, anchor: path.object, path });
      }
      const all = [...Object.keys(entry.parts.points), ...Object.keys(entry.parts.paths)];
      throw new Error(`${call}: "${entry.name}" has no point or path "${name}". ${all.length ? `It has: ${all.join(", ")}.` : "Its parts file names none."}`);
    }
    /**
     * part('left_ventricle'): a point or a path from the parts file of a model the script made, the first that has it.
     * part('gripper', object, {label, about}): names an object of the scene as a part. Either way he can point at it and the
     * student can tap it.
     */
    function part(name, thing, o) {
      const said = name;
      if (typeof name !== "string" || !plain(name) || name.length > 60) throw new TypeError(`part() needs a short name, such as 'left_ventricle', and got ${describe(name)}.`);
      if (thing === undefined) name = nameLike(name, [...parts.keys(), ...models.flatMap((m) => [...Object.keys(m.parts.points), ...Object.keys(m.parts.paths)])], (n) => parts.get(n)?.label ?? n) ?? name;
      else if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) name = plain(name);
      if (thing !== undefined) {
        o = opts(o);
        const words = { label: typeof o.label === "string" ? o.label : said === name ? undefined : said, about: typeof o.about === "string" ? o.about : undefined };
        if (isPart(thing)) return makePart(name, { ...thing, label: words.label ?? thing.label, about: words.about ?? thing.about });
        if (thing instanceof THREE.Object3D) return makePart(name, { object: thing, label: words.label ?? opts(thing.userData).label, about: words.about });
        const at = point(thing, `part('${name}', …)`);
        const a = new THREE.Object3D();
        a.userData.kitAnchor = true;
        a.position.copy(at);
        scene.add(a);
        return makePart(name, { object: a, ...words });
      }
      if (parts.has(name)) return parts.get(name);
      const entry = models.find((m) => Object.hasOwn(m.parts.points, name) || Object.hasOwn(m.parts.paths, name));
      if (entry) return partFrom(entry, name, `part('${name}')`);
      const known = models.flatMap((m) => [...Object.keys(m.parts.points), ...Object.keys(m.parts.paths)]);
      throw new Error(`part('${name}'): no model made so far has a point or path "${name}"${known.length ? `. They have: ${[...new Set(known)].join(", ")}` : models.length ? ", and their parts files name none" : "; make the model first, with model('…')"}. To name an object of your own: part('${name}', object).`);
    }

    function makePath(points, closed, space, fields = {}) {
      const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])), closed, "centripetal");
      const holder = new THREE.Object3D();
      holder.name = `path ${fields.name ?? ""}`;
      space.add(holder);
      const scaleOf = () => space.getWorldScale(new THREE.Vector3()).x;
      const share = (k) => (closed ? ((k % 1) + 1) % 1 : P.clamp(k, 0, 1));
      const path = {
        kitPath: true,
        name: fields.name ?? null,
        label: fields.label ?? fields.name ?? "path",
        about: fields.about ?? null,
        carries: fields.carries ?? null,
        color: fields.color ?? null,
        through: fields.through ?? [],
        closed,
        space,
        curve,
        object: holder,
        points: curve.points.map((p) => space.localToWorld(p.clone())),
        /** Where it is at k: 0 the start, 1 the end; a closed path goes round again past 1. */
        at: (k) => space.localToWorld(curve.getPointAt(share(k))),
        /** Which way it goes at k. */
        toward: (k) => curve.getTangentAt(share(k)).transformDirection(space.matrixWorld),
        get length() { return curve.getLength() * scaleOf(); },
        /** Draws it once, as a tube. */
        line: (o) => {
          making("path.line()");
          o = opts(o);
          const width = (typeof o.width === "number" && o.width > 0 ? o.width : 0.012) / Math.max(1e-9, scaleOf());
          const m = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.min(600, Math.max(48, curve.points.length * 12)), width, 10, closed), materialOf(o, "glow"));
          m.userData.kitSeeThrough = true;
          holder.add(m);
          return m;
        },
      };
      return path;
    }
    function pathFrom(entry, name, call) {
      const def = entry.parts.paths[name];
      if (!def) {
        const all = Object.keys(entry.parts.paths);
        throw new Error(`${call}: "${entry.name}" has no path "${name}". ${all.length ? `Its paths are: ${all.join(", ")}.` : "Its parts file names none."}`);
      }
      entry.pathCache ??= new Map();
      if (!entry.pathCache.has(name)) entry.pathCache.set(name, makePath(def.points, def.closed, entry.inner, { name, ...def }));
      return entry.pathCache.get(name);
    }
    /**
     * path('blood_flow'): a path from a model's parts file. path([[x, y, z], …], {closed}): one of the script's own.
     * path({r, at, turn}): a circle, lying flat unless it is turned: an orbit, the rim of a wheel.
     */
    function path(what, o) {
      o = opts(o);
      if (what?.kitPath) return what;
      if (typeof what === "string") {
        const entry = models.find((m) => Object.hasOwn(m.parts.paths, what));
        if (entry) return pathFrom(entry, what, `path('${what}')`);
        const known = [...new Set(models.flatMap((m) => Object.keys(m.parts.paths)))];
        throw new Error(`path('${what}'): no model made so far has a path "${what}"${known.length ? `. They have: ${known.join(", ")}` : models.length ? ", and their parts files name none" : "; make the model first"}.`);
      }
      if (what && typeof what === "object" && !Array.isArray(what) && what.r > 0) {
        making("path()");
        const turned = place(new THREE.Object3D(), { at: what.at, turn: what.turn });
        turned.updateMatrix();
        turned.removeFromParent();
        // Round the way the planets go, seen from above.
        const ring = Array.from({ length: 72 }, (_, i) => new THREE.Vector3(Math.cos((i / 36) * Math.PI) * what.r, 0, -Math.sin((i / 36) * Math.PI) * what.r).applyMatrix4(turned.matrix).toArray());
        return makePath(ring, true, scene, { name: typeof o.name === "string" ? o.name : null, label: o.label });
      }
      if (!Array.isArray(what) || what.length < 2) throw new TypeError(`path() needs a name from a parts file, a list of at least 2 points, or {r} for a circle, and got ${describe(what)}.`);
      making("path()");
      const pts = what.map((p, i) => point(p, `path(), point ${i + 1},`).toArray());
      return makePath(pts, o.closed === true, scene, { name: typeof o.name === "string" ? o.name : null, label: o.label });
    }

    /* ---------- lighting a part up, and the rest stepping back ---------- */

    const YOU = pageColor("#ffcc3e");
    const GOOD = pageColor("#5fce73");
    const MISS = pageColor("#ff8270");
    const looks = {
      /** The part they look at: the others step back. `through`: it lies inside, so everything is seen through. */
      focus: null, through: false,
      xray: false,
      hover: null,
      /** How a try in the practice went: {part, colour}. */
      verdict: null,
    };
    const glowing = new Map(); // part name → its colour, lit by the script
    function glow(p, on, o) {
      const c = on ? pageColor(opts(o).color, "accent") : null;
      if (c?.toArray().join() === glowing.get(p.name)?.toArray().join()) return;
      if (on) glowing.set(p.name, c);
      else glowing.delete(p.name);
      // A path lights up as its line.
      if (p.path) {
        p.lit?.removeFromParent();
        p.lit = null;
        if (on) {
          p.lit = p.path.line({ color: opts(o).color, width: Math.max(0.004, census.whole.radius * 0.012) });
          p.lit.userData.kitHelper = true;
        }
      }
      changed();
    }
    /** How far a part that is only a place on a model reaches: half way to its nearest neighbour, and never very small or large. */
    function reachOf(p) {
      const at = middleOf(p);
      const whole = p.model ? boundsOf([p.model]).getBoundingSphere(new THREE.Sphere()).radius : census.whole.radius;
      let near = Infinity;
      for (const q of parts.values()) if (q !== p && !q.path && q.model === p.model && !isPiece(q)) near = Math.min(near, middleOf(q).distanceTo(at));
      return P.clamp(near * 0.62, whole * 0.13, whole * 0.32);
    }
    const lean = (u, target, dt, speed = 11) => {
      const d = target - u.value;
      if (Math.abs(d) < 0.004) {
        const still = u.value === target;
        u.value = target;
        return !still;
      }
      u.value += d * (1 - Math.exp(-dt * speed));
      return true;
    };
    /** Moves every surface toward how it should look now. true: not there yet. */
    function stepLooks(dt) {
      let moving = false;
      const { focus, through, xray, hover, verdict } = looks;
      const place = focus && !isPiece(focus) && !focus.path ? focus : null;
      const lit = [];
      for (const [name, c] of glowing) if (parts.has(name)) lit.push([parts.get(name), c, 0.8]);
      if (hover && hover !== focus) lit.push([hover, YOU, looks.byKeys ? 0.9 : 0.5]);
      if (verdict) lit.push([verdict.part, verdict.colour, 1]);
      // Places on a model: the part looked at keeps its colours in a round of its own, and the rest goes pale.
      if (place && !through) shared.kitFocus.value.set(...middleOf(place).toArray(), reachOf(place) * 1.15);
      moving = lean(shared.kitFocusOn, place && !through ? 1 : 0, dt) || moving;
      const spot = lit.filter(([p]) => !isPiece(p) && !p.path).at(-1);
      const w = { value: shared.kitSpotTint.value.w };
      if (spot) {
        shared.kitSpot.value.set(...middleOf(spot[0]).toArray(), reachOf(spot[0]));
        shared.kitSpotTint.value.set(spot[1].x, spot[1].y, spot[1].z, w.value);
      }
      moving = lean(w, spot ? spot[2] : 0, dt, 16) || moving;
      shared.kitSpotTint.value.w = w.value;

      for (const x of census.meshes) {
        if (!x.isMesh || x.userData.kitSeeThrough) continue;
        followSource(x);
        let ghost = xray ? 1 : 0;
        let by = 1.5;
        if (focus && !focus.path) {
          if (isPiece(focus)) [ghost, by] = inside(x, focus.object) ? [0, 1] : [1, xray ? 1.3 : 0.85];
          else if (through) [ghost, by] = [1, 1.3];
        }
        const on = lit.filter(([p]) => isPiece(p) && inside(x, p.object)).at(-1);
        if (!ownOf.has(x)) {
          if (!ghost && !on) continue;
          ownMaterials(x);
        }
        for (const m of list(x.material)) {
          const fx = fxOf.get(m)?.own;
          const was = m.userData.kitWas;
          if (!fx || !was) continue;
          moving = lean(fx.kitGhost, ghost, dt) || moving;
          if (ghost) moving = lean(fx.kitGhostBy, by, dt) || moving;
          const t = fx.kitTint.value;
          const k = { value: t.w };
          if (on) t.set(on[1].x, on[1].y, on[1].z, t.w);
          moving = lean(k, on ? on[2] : 0, dt, 16) || moving;
          t.w = k.value;
          m.transparent = was.transparent || fx.kitGhost.value > 0.002;
          m.depthWrite = fx.kitGhost.value > 0.4 ? false : was.depthWrite;
          x.userData.kitGhosted = fx.kitGhost.value > 0.4;
        }
      }
      return moving;
    }

    /* ---------- names ---------- */

    // A name of a part of a model stands at the side of the object, level with its point and joined to it by a thin line, as in an
    // atlas. A name of something the script made stands next to it. Names never cover each other or the object: when there is no
    // room for all, the ones behind and further off are left out, and come back as the student turns it or comes closer.
    const labels = [];
    /** Words pinned to a point of the scene: a part, an object, or [x, y, z]. They follow it as it turns. */
    function label(at, text, o) {
      making("label()");
      o = opts(o);
      let parent;
      let owner = null;
      if (typeof at === "string") at = part(at);
      if (isPart(at)) {
        parent = at.path ? at.path.object : at.anchor;
        owner = at;
      } else if (at instanceof THREE.Object3D) parent = at;
      else {
        parent = new THREE.Object3D();
        parent.position.copy(point(at, "label()'s place"));
        scene.add(parent);
      }
      const l = addLabel({ parent, owner, text: String(text ?? ""), small: o.size === "small", color: o.color, side: o.place === "side" || (o.place !== "near" && !!owner?.model) });
      if (owner?.path) l.obj.position.copy(owner.path.object.worldToLocal(owner.path.at(0.5)));
      return {
        el: l.el,
        /** Where it is: for a label put at [x, y, z], its place in the scene; for one on an object or part, how far off it. */
        position: owner || at instanceof THREE.Object3D ? l.obj.position : parent.position,
        text: (s) => {
          if (l.say(String(s ?? ""))) changed();
          return l;
        },
        show: (on = true) => {
          if (l.wanted === !!on) return;
          l.wanted = !!on;
          changed();
        },
        remove: () => {
          l.remove();
          changed();
        },
      };
    }
    function addLabel({ parent, owner = null, text = "", small = false, color: c, side = false, kit = false }) {
      // A part's name is also a way to it: pressing it flies there. It begins unseen, and shows once it has its place: until the model has
      // come, all names would lie on one heap in the corner.
      const el = make("button", `label3d gone${small ? " small" : ""}${side ? " side" : ""}`);
      el.type = "button";
      el.tabIndex = -1;
      const words = make("span", "words");
      el.append(words);
      if (c !== undefined) el.style.setProperty("--pin", `#${color(c).getHexString()}`);
      const halo = svgEl("path", { class: "halo gone" });
      const lead = svgEl("path", { class: "lead gone" });
      const pin = svgEl("circle", { class: "pin gone", r: 3 });
      if (c !== undefined) pin.style.setProperty("--pin", `#${color(c).getHexString()}`);
      leads.append(halo, lead, pin);
      labelLayer.append(el);
      const obj = new THREE.Object3D();
      parent.add(obj);
      const l = {
        obj, el, halo, lead, pin, owner, side, kit, wanted: true, size: null, text: null, on: false, x: 0, y: 0, was: null,
        say(s) {
          if (s === l.text) return false;
          l.text = s;
          tex(words, s);
          l.size = null;
          return true;
        },
        remove() {
          obj.removeFromParent();
          for (const x of [el, halo, lead, pin]) x.remove();
          const i = labels.indexOf(l);
          if (i >= 0) labels.splice(i, 1);
        },
      };
      l.say(text);
      el.addEventListener("click", (e) => {
        if (e.isTrusted && host.interactive && !host.failed && owner && !practice.on) tapPart(owner, middleOf(owner));
      });
      el.addEventListener("pointerenter", () => owner && exploring && setHover(owner));
      el.addEventListener("pointerleave", () => owner && setHover(null));
      labels.push(l);
      return l;
    }
    const screenAt = (p) => {
      const q = p.clone().project(camera);
      return { x: ((q.x + 1) / 2) * size.w, y: ((1 - q.y) / 2) * size.h, front: q.z > -1 && q.z < 1 };
    };
    /** What the object covers of the stage now, in CSS pixels. */
    function outline(corners = census.corners) {
      const o = { l: Infinity, r: -Infinity, t: Infinity, b: -Infinity };
      for (const c of corners) {
        const s = screenAt(c);
        o.l = Math.min(o.l, s.x);
        o.r = Math.max(o.r, s.x);
        o.t = Math.min(o.t, s.y);
        o.b = Math.max(o.b, s.y);
      }
      return o;
    }
    function measure(l) {
      const rem = host.rem();
      const inRow = l.side && namesAt === "rows";
      const key = `${rem}|${size.w}|${inRow}`;
      if (l.size?.key === key) return l.size;
      // As narrow as the stage asks for, but a long word stays whole while there is any room for it.
      Object.assign(l.el.style, { maxWidth: "", width: "min-content", whiteSpace: "", overflowWrap: "normal" });
      const word = Math.min(l.el.offsetWidth + 1, size.w * 0.42);
      l.el.style.overflowWrap = "";
      l.el.style.maxWidth = inRow ? `${Math.round(Math.max(word, Math.min(10 * rem, size.w * 0.45)))}px` : l.side ? `${Math.round(Math.max(word, Math.min(11 * rem, size.w * 0.27)))}px` : `${Math.round(Math.min(13 * rem, size.w * 0.5))}px`;
      // A name on two lines is as wide as its longer line, not as the room it had to break in.
      l.el.style.width = l.el.style.whiteSpace = "";
      const line = l.el.firstChild.getBoundingClientRect().width;
      const own = getComputedStyle(l.el);
      l.el.style.width = `${Math.ceil(line + parseFloat(own.paddingLeft) + parseFloat(own.paddingRight) + 1)}px`;
      l.el.style.whiteSpace = l.el.firstChild.getClientRects().length > 1 ? "" : "nowrap";
      l.size = { key, w: l.el.offsetWidth, h: l.el.offsetHeight };
      return l.size;
    }
    // The words are measured again once the house typeface is in.
    const measureAgain = () => {
      for (const l of labels) l.size = null;
      if (lab.phase() === "idle") reframe();
    };
    document.fonts?.ready.then(measureAgain, () => {});
    document.fonts?.addEventListener?.("loadingdone", measureAgain);
    const GONE = "gone";
    function hide(l) {
      l.on = false;
      l.el.tabIndex = -1;
      l.el.classList.add(GONE);
      for (const e of [l.halo, l.lead, l.pin]) e.classList.add(GONE);
      l.box = null;
    }
    // A piece that lies behind or inside others gets no name while nobody can see it, and one that peeps out is pointed at where
    // it does. To know, the scene is drawn once more, small, each piece in a colour of its own, and read back: when a movement
    // ends, and a few times a second during one. It goes for all pieces at once, where a ray for each would cost ten times that.
    const LOOK_PX = 320;
    const LOOK_MS = 300;
    const sightOf = new Map(); // part → where it shows, in its own numbers; null when none of it does
    const seer = { target: null, view: null, asked: null, at: -Infinity, paints: [], clears: [] };
    const samples = new WeakMap(); // geometry → some of its points, spread over it
    const pointsOf = (g, most) => {
      const p = g.attributes.position, n = Math.min(most, p?.count ?? 0);
      return Array.from({ length: n }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, Math.floor(((i + 0.5) * p.count) / n)));
    };
    function samplesOf(g) {
      if (!samples.has(g)) samples.set(g, pointsOf(g, 60));
      return samples.get(g);
    }
    const viewNow = () => `${census.sign}|${camera.position.toArray().map((n) => n.toFixed(3))}|${size.w}x${size.h}|${cuts.map((c) => (c.on ? `${c.at.toFixed(3)}${c.faces ? "" : "?"}` : "-"))}`;
    /** The small picture's pixels, once the graphics card is done with it: asked for now, taken in a later frame, so nothing waits. */
    function askPixels(w, h, then) {
      const gl = renderer.getContext();
      const buffer = gl.createBuffer();
      renderer.setRenderTarget(seer.target);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, w * h * 4, gl.STREAM_READ);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      renderer.setRenderTarget(null);
      const done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      seer.asked = () => {
        if (gl.clientWaitSync(done, 0, 0) === gl.TIMEOUT_EXPIRED) return;
        seer.asked = null;
        const px = new Uint8Array(w * h * 4);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, px);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        gl.deleteBuffer(buffer);
        gl.deleteSync(done);
        then(px);
      };
    }
    /** Its green says whether it is the inside of a wall that shows: where something solid is cut open, there lies its cut face. */
    function pieceInk(id) {
      const m = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(id / 255, 0, 0), toneMapped: false, side: THREE.DoubleSide });
      m.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace("#include <dithering_fragment>", "#include <dithering_fragment>\ngl_FragColor.g = gl_FrontFacing ? 0.0 : 1.0;");
      };
      m.customProgramCacheKey = () => "kit-piece";
      return m;
    }
    /** The same for a clear one, over what shows through it: its blue is one bit, and each counts once wherever it shows. */
    function clearInk(k) {
      const bit = 1 << k;
      return new THREE.MeshBasicMaterial({
        color: new THREE.Color().setRGB(0, 0, bit / 255), toneMapped: false, side: THREE.DoubleSide, transparent: true, depthWrite: false,
        blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
        stencilWrite: true, stencilRef: bit, stencilFunc: THREE.NotEqualStencilFunc, stencilFuncMask: bit, stencilWriteMask: bit, stencilZPass: THREE.ReplaceStencilOp,
      });
    }
    const lookTarget = (w, h) => new THREE.WebGLRenderTarget(w, h, { stencilBuffer: true });
    /** Whether one sees through it to what is behind. It can be seen and tapped itself all the same. */
    function isClear(x) {
      const m = list(x.material)[0];
      return (m.userData.kitWas ?? m).transparent && m.opacity < 0.6;
    }
    /**
     * Draws the scene with each of these pieces in a red of its own, its number from 1, and the clear ones among them over it.
     * Gives the meshes in it, and who(px, at): the pieces that show at a place of the picture, by their index.
     */
    function drawPieces(all, cam, target) {
      const of = new Map(all.map((p, i) => [p.object, i]));
      const innermost = (x) => {
        for (let o = x; o; o = o.parent) if (of.has(o)) return of.get(o);
        return -1;
      };
      const painted = [], ours = [], helpers = [], clears = [];
      for (const x of census.meshes) {
        if (!x.isMesh) continue;
        const m = list(x.material)[0];
        painted.push([x, x.material, x.visible]);
        const id = innermost(x) + 1 || 255;
        const clear_ = isClear(x);
        if (x.userData.kitSeeThrough || (clear_ && (id === 255 || !m.opacity))) {
          x.visible = false;
          continue;
        }
        if (clear_ && !clears.includes(id - 1)) clears.push(id - 1);
        // Eight clear ones have a bit each; more than that share them.
        const k = clears.indexOf(id - 1) % 8;
        const own = clear_ ? (seer.clears[k] ??= clearInk(k)) : (seer.paints[id] ??= pieceInk(id));
        const planes = m.clippingPlanes ?? null;
        if ((own.clippingPlanes?.length ?? 0) !== (planes?.length ?? 0)) own.needsUpdate = true;
        own.clippingPlanes = planes;
        x.material = own;
        ours.push(x);
      }
      scene.traverse((o) => { if (o.visible && (o.userData.kitHelper || o.isLine || o.isPoints)) helpers.push(o); });
      for (const o of helpers) o.visible = false;
      const shadows = renderer.shadowMap.needsUpdate;
      renderer.shadowMap.needsUpdate = false;
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, cam);
      renderer.setRenderTarget(null);
      renderer.shadowMap.needsUpdate = shadows;
      for (const o of helpers) o.visible = true;
      for (const [x, m, on] of painted) Object.assign(x, { material: m, visible: on });
      const who = (px, at) => {
        const out = px[at] && px[at] <= all.length ? [px[at] - 1] : [];
        if (px[at + 2]) clears.forEach((i, k) => { if (px[at + 2] & (1 << k % 8) && !out.includes(i)) out.push(i); });
        return out;
      };
      return { drawn: ours, who };
    }
    /** Those of these pieces nobody can see from any corner while the thing is as it is now, so nobody can tap them either. */
    function hiddenOf(pieces) {
      const all = pieces.filter(isPiece);
      if (!all.length) return new Set();
      scene.updateMatrixWorld(true);
      takeCensus();
      const { centre, radius: r } = census.whole;
      const w = 160, px = new Uint8Array(w * w * 4), most = all.map(() => 0);
      const target = lookTarget(w, w);
      const cam = new THREE.OrthographicCamera(-r, r, r, -r, 0, r * 4);
      for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
        cam.position.set(x, y * 0.7, z).setLength(r * 2).add(centre);
        cam.lookAt(centre);
        cam.updateMatrixWorld();
        const { who } = drawPieces(all, cam, target);
        renderer.readRenderTargetPixels(target, 0, 0, w, w, px);
        const seen = all.map(() => 0);
        for (let i = 0; i < px.length; i += 4) for (const p of who(px, i)) seen[p]++;
        // A piece made of others shows where any of them does.
        all.forEach((p, i) => (most[i] = Math.max(most[i], all.reduce((sum, q, k) => sum + (inside(q.object, p.object) ? seen[k] : 0), 0))));
      }
      target.dispose();
      return new Set(all.filter((_, i) => most[i] < 4));
    }
    /** Looks which of these pieces show, if the view changed since. true: it has yet to see how things are now. */
    function lookForPieces(all) {
      seer.asked?.();
      if (seer.asked) return true;
      const view_ = viewNow();
      if (seer.view === view_) return false;
      if (performance.now() - seer.at < LOOK_MS) return true;
      const w = LOOK_PX, h = Math.max(20, Math.round((LOOK_PX * size.h) / Math.max(1, size.w)));
      seer.target ??= lookTarget(w, h);
      seer.target.setSize(w, h);
      const { drawn: there, who } = drawPieces(all, camera, seer.target);
      const lens = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      // The cut as it is in this picture, which is read a few frames later.
      const cut = cuts.find((c) => c.on && c.depth > 0.0015);
      const plane = cut?.plane.clone(), eye = camera.position.clone();
      const filled = new Set((cut?.faces ?? []).filter((f) => f.face).map((f) => f.x));
      // A lobe shows where any of its folds does.
      const placed = all.map((p) => ({ p, open: !!cut?.targets.some((t) => inside(p.object, t)), full: [...filled].some((x) => inside(x, p.object)), ids: new Set(all.flatMap((o, i) => (inside(o.object, p.object) ? [i + 1] : []))), world: p.object.matrixWorld.clone(), pin: pinOf(p), drawn: there.some((x) => inside(x, p.object)) }));
      const read = (px) => {
        const v = new THREE.Vector3();
        /**
         * Where a place of a piece shows and how much of the piece does round it, of the 9 by 9 pixels there: n is 0 when the
         * piece doesn't show at the place itself. Where it is its cut face that shows, that is where the place is.
         */
        const seen = (at, { ids, open, full }) => {
          v.copy(at).applyMatrix4(lens);
          const x = Math.round(((v.x + 1) / 2) * w - 0.5), y = Math.round(((v.y + 1) / 2) * h - 0.5);
          const is = (i, j) => i >= 0 && j >= 0 && i < w && j < h && who(px, (j * w + i) * 4).some((p) => ids.has(p + 1));
          // One pixel around it counts too: a chain is thinner than this picture is fine.
          if (!is(x, y) && !is(x + 1, y) && !is(x - 1, y) && !is(x, y + 1) && !is(x, y - 1)) return { at, n: 0 };
          let n = 0, within = 0;
          for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) if (is(x + i, y + j)) {
            n++;
            const p = ((y + j) * w + x + i) * 4;
            if (ids.has(px[p]) && px[p + 1] > 127) within++;
          }
          if (!open) return { at, n };
          if (full && within * 2 > n) {
            const way = at.clone().sub(eye), slope = plane.normal.dot(way);
            if (Math.abs(slope) > 1e-9) return { at: way.multiplyScalar(-plane.distanceToPoint(eye) / slope).add(eye).addScaledVector(plane.normal, census.whole.radius * 1e-3), n };
          }
          return { at, n: plane.distanceToPoint(at) < 0 ? 0 : n };
        };
        for (const one of placed) {
          const { p, world, pin } = one;
          const back = world.clone().invert();
          let at = null;
          if (!one.drawn) at = pin;
          else {
            const points = [];
            eachMesh(p.object, (x) => points.push(...samplesOf(x.geometry).map((s) => s.clone().applyMatrix4(x.matrixWorld))));
            // Where most of it shows, so a corner seen through a gap doesn't get the name. The place it had stays while it is nearly
            // as good, and so does its own.
            let best = 0;
            const good = points.map((c) => seen(c, one)).filter((g) => g.n);
            for (const g of good) best = Math.max(best, g.n);
            const had = sightOf.get(p)?.clone().applyMatrix4(world);
            at = [had, pin].map((c) => c && seen(c, one)).find((g) => g && g.n > best * 0.6)?.at
              ?? good.filter((g) => g.n >= best * 0.8).sort((g, k) => g.at.distanceToSquared(pin) - k.at.distanceToSquared(pin))[0]?.at ?? null;
          }
          sightOf.set(p, at ? at.clone().applyMatrix4(back) : null);
        }
      };
      Object.assign(seer, { view: view_, at: performance.now() });
      askPixels(w, h, read);
      return true;
    }

    /** Puts every name where it belongs this frame. true: they are still on their way there. */
    function placeLabels(dt) {
      const rem = host.rem();
      const g = grip.hidden ? null : { l: sheet.at.x - 1.5 * rem, r: sheet.at.x + 1.5 * rem, t: sheet.at.y - 1.4 * rem, b: sheet.at.y + 1.4 * rem };
      const room = roomLeft(false);
      // The list says the names while it is open, and the card the one they look at.
      const quiet = !namesFit();
      const lo = room.t, hi = size.h - room.b;
      const cam = camera.position;
      const spheres = new Map();
      const said = new Set();
      const side = [], near = [];
      const pieces_ = quiet || looks.xray ? [] : [...new Set(labels.filter((l) => l.side && l.wanted && l.owner && isPiece(l.owner)).map((l) => l.owner))];
      const unseen = pieces_.length > 0 && lookForPieces(pieces_);
      for (const l of labels) {
        // A name can be moved off its thing by the script (label().position); on its own it points at the part.
        const own_ = l.owner && !l.owner.path && l.obj.position.lengthSq() === 0;
        const sight_ = own_ && pieces_.includes(l.owner) ? sightOf.get(l.owner) ?? null : undefined;
        const p = sight_ ? sight_.clone().applyMatrix4(l.owner.object.matrixWorld) : own_ ? pinOf(l.owner) : l.obj.getWorldPosition(new THREE.Vector3());
        const away = l.owner?.model ? cutAway(l.owner.anchor, p) : false;
        const ownName = l.owner && !l.kit ? l.owner.name : null;
        const lit = !!l.owner && (l.owner === looks.hover || glowing.has(l.owner.name));
        const ok = l.wanted && l.text && !(l.owner && isGone(l.owner)) && shown(l.obj.parent) && !away && !(sight_ === null && !lit) && !(ownName && said.has(ownName)) && !(quiet && (l.owner?.model || l.owner && explorer)) && !(l.owner && l.owner === looks.focus);
        if (!ok) {
          hide(l);
          continue;
        }
        if (ownName) said.add(ownName);
        const at = screenAt(p);
        const m = l.owner?.model;
        // Behind the middle of what is there: with half of it cut away, that is the middle of the other half.
        if (m && !spheres.has(m)) spheres.set(m, (saw.on && saw.c ? leftBy(saw.c, saw.c.depth) : boundsOf([m])).getBoundingSphere(new THREE.Sphere()));
        const s = m ? spheres.get(m) : null;
        // Far: well behind the middle of its model, as seen from the camera.
        const far = !!s && p.clone().sub(s.center).dot(cam.clone().sub(s.center).normalize()) < -0.22 * s.radius;
        const offStage = !at.front || at.x < 0 || at.x > size.w || at.y < lo * 0.4 || at.y > size.h - room.b * 0.6;
        if (offStage) {
          hide(l);
          continue;
        }
        const { w, h } = measure(l);
        (l.side ? side : near).push({ l, at, far, lit, w, h, x: at.x, y: at.y, was: l.was, rank: (lit ? -1000 : 0) + (far ? 500 : 0) + p.distanceTo(cam) / Math.max(1e-6, census.whole.radius) - (l.on ? 0.25 : 0) });
      }
      let moving = unseen;
      const boxes = g ? [g] : [];
      const put = (s, x, y, from, elbow) => {
        const { l } = s;
        const k = l.on ? 1 - Math.exp(-dt * 16) : 1;
        l.x += (x - l.x) * k;
        l.y += (y - l.y) * k;
        if (Math.abs(x - l.x) + Math.abs(y - l.y) > 0.4) moving = true;
        else [l.x, l.y] = [x, y];
        l.on = true;
        // With no list to go through, the names themselves are the way to a part by keys.
        l.el.tabIndex = l.owner && exploring && !tool.parts ? 0 : -1;
        l.el.classList.remove(GONE);
        l.el.classList.toggle("behind", s.far);
        l.el.classList.toggle("lit", s.lit);
        l.el.style.transform = `translate(${l.x.toFixed(1)}px, ${l.y.toFixed(1)}px)`;
        l.box = { l: l.x, t: l.y, r: l.x + s.w, b: l.y + s.h };
        const show = !!from;
        for (const e of [l.halo, l.lead, l.pin]) {
          e.classList.toggle(GONE, !show);
          e.classList.toggle("behind", s.far);
          e.classList.toggle("lit", s.lit);
        }
        if (show) {
          const [fx, fy] = from(l.x, l.y);
          for (const e of [l.halo, l.lead]) e.setAttribute("d", `M${fx.toFixed(1)} ${fy.toFixed(1)}h${elbow}L${s.at.x.toFixed(1)} ${s.at.y.toFixed(1)}`);
          l.pin.setAttribute("cx", s.at.x.toFixed(1));
          l.pin.setAttribute("cy", s.at.y.toFixed(1));
          l.pin.setAttribute("r", (rem * 0.19).toFixed(1));
        }
      };

      // Above and below.
      if (side.length && namesAt === "rows" && card.hidden) {
        const o = outline();
        const gap = 0.9 * rem, line = Math.max(...side.map((s) => s.h)) + 0.35 * rem, off = 1.1 * rem;
        // In two rows the lines to what lies on the far side would cross those of what they can see: those names wait until it is turned.
        const placed = inRows(nameRows > 1 ? side.filter((s) => !s.far || s.lit) : side, { mid: (o.t + o.b) / 2, lo: 0.8 * rem, hi: size.w - 0.8 * rem, gap, lines: nameRows });
        const shownNow = new Set([...placed.top, ...placed.bottom].map((p) => p.it));
        for (const s of side) if (!shownNow.has(s)) hide(s.l);
        for (const [name, list_] of Object.entries(placed)) {
          const up = name === "top";
          // Next to the object, but on the stage when it reaches past the edge.
          const edge = up ? Math.max(lo + nameRows * line, o.t - off) : Math.min(hi - nameRows * line, o.b + off);
          for (const { it: s, row, left } of list_) {
            s.l.el.classList.remove("left");
            s.l.el.classList.add("row");
            const y = up ? edge - (row + 1) * line + 0.35 * rem : edge + row * line;
            put(s, left, y, (x, yy) => [P.clamp(s.at.x, x + 0.5 * rem, x + s.w - 0.5 * rem), up ? yy + s.h : yy], 0);
            boxes.push({ l: left, r: left + s.w, t: y, b: y + s.h });
          }
        }
      }

      // At the sides.
      if (side.length && !(namesAt === "rows" && card.hidden)) {
        const o = outline();
        const gap = 0.3 * rem;
        const cols = sides(side, { left: o.l, right: o.r, lo, hi, gap, only: !card.hidden && wide() ? "left" : null });
        for (const s of side) if (!cols.left.includes(s) && !cols.right.includes(s)) hide(s.l);
        const off = 1.5 * rem;
        for (const [name, col] of Object.entries(cols)) {
          if (!col.length) continue;
          const w = Math.max(...col.map((s) => s.w));
          const left = name === "left";
          // The edge the names of this side share, next to the object.
          let edge = left ? Math.max(room.l + w, Math.min(o.l - off, size.w - w)) : Math.min(size.w - room.r - w, Math.max(o.r + off, w));
          // The cut's handle stands on this side: the names go outside it, and where there is no room for that, those behind it wait.
          if (g && (left ? g.l < edge && g.r > edge - w : g.r > edge && g.l < edge + w)) edge = left ? Math.max(room.l + w, g.l) : Math.min(size.w - room.r - w, g.r);
          const tops = spread(col.map((s) => ({ want: s.at.y, h: s.h })), lo, hi, gap);
          col.forEach((s, i) => {
            const x0 = left ? edge - s.w : edge;
            if (g && x0 < g.r && x0 + s.w > g.l && tops[i] < g.b && tops[i] + s.h > g.t) return hide(s.l);
            s.l.was = name;
            s.l.el.classList.toggle("left", left);
            s.l.el.classList.remove("row");
            put(s, left ? edge - s.w : edge, tops[i], (x, y) => (left ? [x + s.w + 0.35 * rem, y + s.h / 2] : [x - 0.35 * rem, y + s.h / 2]), (left ? 0.45 : -0.45) * rem);
            boxes.push({ l: left ? edge - s.w : edge, r: left ? edge : edge + s.w, t: tops[i], b: tops[i] + s.h });
          });
        }
      }

      // Next to their things: above, or beside or below where another name is in the way.
      near.sort((a, b) => a.rank - b.rank);
      const top = ask.hidden ? 0.3 * rem : room.t - 0.4 * rem;
      for (const s of near) {
        const target = s.l.owner && isPiece(s.l.owner) ? s.l.owner.object : s.l.obj.parent;
        const o = s.l.obj.position.lengthSq() === 0 && target?.isMesh ? outline(eightCorners(boxOf(target))) : { l: s.at.x, r: s.at.x, t: s.at.y, b: s.at.y };
        const g = 0.45 * rem;
        const mid = P.clamp(s.at.x, o.l, o.r), level = P.clamp(s.at.y, o.t, o.b);
        const spots = [
          [mid - s.w / 2, o.t - g - s.h], [o.r + g, level - s.h / 2], [o.l - g - s.w, level - s.h / 2], [mid - s.w / 2, o.b + g],
        ].map(([x, y]) => {
          const at = [P.clamp(x, 0.3 * rem, Math.max(0.3 * rem, size.w - s.w - 0.3 * rem)), P.clamp(y, top, Math.max(top, size.h - room.b - s.h))];
          return { at, off: Math.hypot(at[0] - x, at[1] - y) };
        });
        const isFree = ({ at: [x, y] }) => boxes.every((b) => x > b.r + 2 || x + s.w < b.l - 2 || y > b.b + 2 || y + s.h < b.t - 2);
        const free = spots.find((p) => p.off < 2 && isFree(p)) ?? spots.find(isFree);
        if (!free) {
          hide(s.l);
          continue;
        }
        const [x, y] = free.at;
        s.l.el.classList.remove("left");
        put(s, x, y, null);
        boxes.push({ l: x, r: x + s.w, t: y, b: y + s.h });
      }
      return moving;
    }

    /* ---------- cutting ---------- */

    const cuts = [];
    const activeCuts = () => cuts.filter((c) => c.on);
    /**
     * Cuts `object` with a plane: what lies past `at` (in the scene's units) in the direction `normal` points is taken away,
     * and the inside shows, its cut face closed. cut.at moves it; cut.depth = k does too, as a share of the object (0 cuts
     * nothing away, 0.5 half of it, 1 all of it), so a slider from 0 to 1 needs no sizes; cut.on = false puts it back whole.
     */
    function cut(object, o) {
      making("cut()");
      return makeCut([need(object, "cut()")], opts(o));
    }
    function makeCut(targets, o) {
      const normal = direction(o.normal ?? o.along ?? "x", "cut()'s normal");
      let at = typeof o.at === "number" ? o.at : 0;
      let on = o.on !== false;
      /** How far the object reaches along the normal, now: [lo, hi]. */
      const span = () => {
        const b = solidOf(targets);
        let lo = 0, hi = 0;
        for (const k of ["x", "y", "z"]) {
          const a = normal[k] * b.min[k], z = normal[k] * b.max[k];
          lo += Math.min(a, z);
          hi += Math.max(a, z);
        }
        return [lo, hi];
      };
      const depthToAt = (k) => {
        if (typeof k !== "number" || !Number.isFinite(k)) throw new TypeError(`cut.depth is a number from 0 to 1, and got ${describe(k)}.`);
        const [lo, hi] = span();
        // Nothing cut away is nothing touched: a hair outside, so no face lies on the plane.
        return k <= 0 ? hi + (hi - lo) * 0.001 : hi - clamp01(k) * (hi - lo);
      };
      if (typeof o.depth === "number") at = depthToAt(o.depth);
      const plane = new THREE.Plane(normal.clone().negate(), on ? at : Infinity);
      for (const target of targets) {
        ownMaterials(target);
        eachMesh(target, (x) => {
          if (x.userData.kitSeeThrough) return; // what flows through it goes on
          for (const m of list(x.material)) {
            m.clippingPlanes = [...(m.clippingPlanes ?? []), plane];
            m.clipShadows = true;
            m.side = THREE.DoubleSide;
            m.needsUpdate = true;
          }
        });
      }
      const c = {
        target: targets[0], targets, plane, normal, span, faces: null, dirty: true,
        get at() { return at; },
        set at(x) {
          if (typeof x !== "number" || !Number.isFinite(x)) throw new TypeError(`cut.at is a number, and got ${describe(x)}.`);
          if (x === at) return;
          at = x;
          c.dirty = true;
          if (on) plane.constant = at;
          changed();
        },
        get depth() {
          const [lo, hi] = span();
          return hi > lo ? (hi - at) / (hi - lo) : 0;
        },
        set depth(k) {
          this.at = depthToAt(k);
        },
        get on() { return on; },
        set on(x) {
          if (on === !!x) return;
          on = !!x;
          c.dirty = true;
          plane.constant = on ? at : Infinity;
          changed();
        },
        /** The tool turns its cut to another side. */
        turn(axis) {
          normal.copy(direction(axis, "the cut's side"));
          plane.normal.copy(normal).negate();
          c.dirty = true;
        },
      };
      cuts.push(c);
      return c;
    }
    const cutAway = (object, p) => cuts.some((c) => c.on && c.targets.some((t) => inside(object, t)) && c.plane.distanceToPoint(p) < 0);

    // The cut face. Where the plane passes through something solid, the graphics card is asked, for each pixel of the plane, how
    // many of the solid's walls lie behind it: an odd one out means inside, and there the face is filled in the solid's own
    // colour. It needs closed meshes; a mesh with an open rim keeps the old look, the inside of its far wall in a flat colour.
    const averages = new WeakMap();
    /** The colour a surface has on the whole: its own, times the middle of its picture and of the colours at its corners. */
    function surfaceColor(m, geometry) {
      if (fxOf.get(m)?.plate) return fxOf.get(m).plate.kitSection.value.clone();
      const c = m.color?.clone() ?? new THREE.Color("#c8ccd6");
      const picture = m.map?.image;
      if (picture) {
        if (!averages.has(m.map)) {
          const avg = new THREE.Color(1, 1, 1);
          try {
            const pad = document.createElement("canvas");
            pad.width = pad.height = 16;
            const g = pad.getContext("2d", { willReadFrequently: true });
            g.drawImage(picture, 0, 0, 16, 16);
            const px = g.getImageData(0, 0, 16, 16).data;
            const sum = [0, 0, 0, 0];
            for (let i = 0; i < px.length; i += 4) {
              if (px[i] + px[i + 1] + px[i + 2] <= 24) continue;
              for (let k = 0; k < 3; k++) sum[k] += px[i + k];
              sum[3]++;
            }
            if (sum[3]) avg.setRGB(sum[0] / sum[3] / 255, sum[1] / sum[3] / 255, sum[2] / sum[3] / 255, THREE.SRGBColorSpace);
          } catch {
            // a picture that can't be read back: the surface's own colour will do
          }
          averages.set(m.map, avg);
        }
        c.multiply(averages.get(m.map));
      }
      const corners = m.vertexColors && geometry?.attributes.color;
      if (corners) {
        if (!averages.has(corners)) {
          const sum = [0, 0, 0], one = new THREE.Vector3(), step = Math.max(1, Math.floor(corners.count / 2000));
          let n = 0;
          for (let i = 0; i < corners.count; i += step, n++) one.fromBufferAttribute(corners, i).toArray().forEach((v, k) => (sum[k] += v));
          averages.set(corners, new THREE.Color(...sum.map((v) => v / Math.max(1, n))));
        }
        c.multiply(averages.get(corners));
      }
      return c;
    }
    const closedness = new WeakMap();
    function isClosed(g) {
      if (!closedness.has(g)) closedness.set(g, !!g.attributes.position && openShare(rawPositions(g), g.index?.array ?? null) < 0.01);
      return closedness.get(g);
    }
    function rawPositions(g) {
      const a = g.attributes.position;
      if (!a.isInterleavedBufferAttribute && a.itemSize === 3) return a.array;
      const out = new Float32Array(a.count * 3);
      for (let i = 0; i < a.count; i++) [out[i * 3], out[i * 3 + 1], out[i * 3 + 2]] = [a.getX(i), a.getY(i), a.getZ(i)];
      return out;
    }
    /**
     * Of these closed solids, the ones that are only an outside: the model names a place deep inside and has nothing there (the
     * cranial cavity of a scanned skull). Filled, its cut would say the skull is bone right through; so it stays open, a shell.
     */
    function shellsOf(solids) {
      const shells = new Set();
      const ways = [[0.31, 0.9, 0.29], [-0.83, 0.21, 0.51], [0.42, -0.35, -0.84]].map((w) => new THREE.Vector3(...w).normalize());
      const hole = new THREE.Raycaster();
      for (const m of models) {
        const own = solids.filter((x) => inside(x, m.fit) && isClosed(x.geometry));
        // Straight from the parts file: asking for a part would make it one of this lab's, with a name and all.
        for (const place of own.length ? Object.values(m.parts.points) : []) {
          if (place.node) continue;
          const at = m.inner.localToWorld(new THREE.Vector3(...place.at));
          const round = own.filter((x) => {
            const size_ = boxOf(x).getSize(new THREE.Vector3()).length();
            const near = pointsOf(x.geometry, 2000).reduce((d, v) => Math.min(d, v.clone().applyMatrix4(x.matrixWorld).distanceToSquared(at)), Infinity);
            if (Math.sqrt(near) < size_ * 0.1 || !boxOf(x).containsPoint(at)) return false;
            const side = x.material;
            x.material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
            const odd = ways.filter((w) => {
              hole.set(at, w);
              return hole.intersectObject(x, false).length % 2 === 1;
            }).length;
            x.material = side;
            return odd >= 2;
          });
          if (round.length === 1) shells.add(round[0]);
        }
      }
      return shells;
    }
    const SHEET = new THREE.PlaneGeometry(1, 1);
    let order = 10;
    function facesOf(c) {
      const faces = [];
      const solids = [];
      for (const t of c.targets) eachMesh(t, (x) => { if (!x.isSkinnedMesh && !x.isInstancedMesh && !x.userData.kitSeeThrough && x.geometry.attributes.position?.count > 3) solids.push(x); });
      // Bigger first, so a thing inside another shows on top of it. A cut through hundreds of pieces is left unfilled.
      const by = new Map(solids.map((x) => [x, boxOf(x).getSize(new THREE.Vector3()).length()]));
      solids.sort((a, b) => by.get(b) - by.get(a));
      const shells = shellsOf(solids);
      for (const x of solids.slice(0, 60)) {
        if (!isClosed(x.geometry)) continue;
        if (shells.has(x)) {
          faces.push({ x, walls: [], face: null, paint: null });
          continue;
        }
        const m = list(x.material)[0];
        const count = (side, op) => {
          const w = new THREE.Mesh(x.geometry, new THREE.MeshBasicMaterial({
            side, clippingPlanes: [c.plane], colorWrite: false, depthWrite: false, depthTest: false, transparent: true,
            stencilWrite: true, stencilFunc: THREE.AlwaysStencilFunc, stencilFail: op, stencilZFail: op, stencilZPass: op,
          }));
          w.userData.kitHelper = true;
          w.renderOrder = order;
          w.raycast = () => {};
          x.add(w);
          return w;
        };
        const walls = [count(THREE.BackSide, THREE.IncrementWrapStencilOp), count(THREE.FrontSide, THREE.DecrementWrapStencilOp)];
        const engraved = !!fxOf.get(m)?.plate;
        const see = m.transparent && m.opacity < 0.9;
        const paint = new THREE.MeshBasicMaterial({
          color: engraved ? surfaceColor(m) : surfaceColor(m, x.geometry).lerp(new THREE.Color("#ffffff"), 0.16), side: THREE.DoubleSide, toneMapped: false, transparent: true, opacity: see ? Math.max(0.35, m.opacity) : 1,
          stencilWrite: true, stencilRef: 0, stencilFunc: THREE.NotEqualStencilFunc, stencilFail: THREE.ReplaceStencilOp, stencilZFail: THREE.ReplaceStencilOp, stencilZPass: THREE.ReplaceStencilOp,
        });
        // The engraver's sign for a cut face: slanting lines that stay on the face.
        paint.onBeforeCompile = (s) => {
          s.uniforms.kitDensity = shared.kitDensity;
          s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vCut;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvCut = position.xy * length(modelMatrix[0].xyz);");
          s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 vCut;\nuniform float kitDensity;")
            .replace("#include <opaque_fragment>", `{ float t = (vCut.x + vCut.y) * kitDensity * ${engraved ? "0.55" : "0.36"}; float a = fwidth(t) * 1.2; float line = 1.0 - smoothstep(${engraved ? "0.3" : "0.1"} - a, ${engraved ? "0.3" : "0.1"} + a, abs(fract(t) - 0.5) * 2.0); outgoingLight *= 1.0 - line * ${engraved ? "0.6" : "0.13"}; }\n#include <opaque_fragment>`);
        };
        paint.customProgramCacheKey = () => `kit-face-${engraved}`;
        const face = new THREE.Mesh(SHEET, paint);
        face.userData.kitHelper = true;
        face.raycast = () => {};
        face.frustumCulled = false;
        face.renderOrder = order + 1;
        face.onAfterRender = (r) => r.clearStencil();
        scene.add(face);
        kitThings.add(face);
        order += 2;
        faces.push({ x, walls, face, paint });
      }
      return faces;
    }
    /** The rim of the cut: where the plane goes through each surface, as a thin line of ink lying on the face. */
    function rimOf() {
      const rim = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: color("#1d2350"), toneMapped: false, side: THREE.DoubleSide, transparent: true, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      rim.userData.kitHelper = true;
      rim.raycast = () => {};
      rim.frustumCulled = false;
      rim.renderOrder = 9000;
      scene.add(rim);
      kitThings.add(rim);
      return rim;
    }
    let beyond = new Float32Array(4096); // how far each point lies past the plane, for one mesh at a time
    function drawRim(c) {
      const out = [];
      const n = c.normal;
      const u = new THREE.Vector3(), w = new THREE.Vector3();
      const half = (0.75 * camera.position.distanceTo(orbit.target) * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / Math.max(1, size.h);
      const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
      const local = new THREE.Plane();
      const inverse = new THREE.Matrix4();
      for (const { x } of c.faces) {
        if (x.userData.kitGhosted || !shown(x)) continue;
        // The plane in the mesh's own numbers, so its thousands of points needn't be moved.
        local.copy(c.plane).applyMatrix4(inverse.copy(x.matrixWorld).invert());
        const pos = x.geometry.attributes.position;
        const index = x.geometry.index;
        const far = pos.count <= beyond.length ? beyond : (beyond = new Float32Array(pos.count));
        const { x: nx, y: ny, z: nz } = local.normal;
        for (let i = 0; i < pos.count; i++) far[i] = nx * pos.getX(i) + ny * pos.getY(i) + nz * pos.getZ(i) + local.constant;
        const total = index ? index.count : pos.count;
        const cross = (i, j, into) => {
          const k = far[i] / (far[i] - far[j]);
          return into.set(pos.getX(i) + (pos.getX(j) - pos.getX(i)) * k, pos.getY(i) + (pos.getY(j) - pos.getY(i)) * k, pos.getZ(i) + (pos.getZ(j) - pos.getZ(i)) * k).applyMatrix4(x.matrixWorld);
        };
        for (let t = 0; t + 2 < total; t += 3) {
          const i = index ? index.getX(t) : t, j = index ? index.getX(t + 1) : t + 1, k = index ? index.getX(t + 2) : t + 2;
          const si = far[i] > 0, sj = far[j] > 0, sk = far[k] > 0;
          if (si === sj && sj === sk) continue;
          const [p, q, r] = si === sj ? [k, i, j] : si === sk ? [j, i, k] : [i, j, k];
          cross(p, q, a);
          cross(p, r, b);
          u.subVectors(b, a);
          const length = u.length();
          if (length < 1e-9) continue;
          w.crossVectors(u, n).setLength(half);
          u.multiplyScalar(half / length);
          a.sub(u);
          b.add(u);
          d.copy(n).multiplyScalar(half * 0.4);
          for (const [v, s] of [[a, 1], [a, -1], [b, 1], [b, 1], [a, -1], [b, -1]]) out.push(v.x + w.x * s + d.x, v.y + w.y * s + d.y, v.z + w.z * s + d.z);
          if (out.length > 1_200_000) break;
        }
      }
      c.rim.geometry.dispose();
      c.rim.geometry = new THREE.BufferGeometry();
      c.rim.geometry.setAttribute("position", new THREE.Float32BufferAttribute(out, 3));
      c.rim.visible = out.length > 0;
    }
    /** Before a drawing: each cut's faces lie on its plane, and its rim is where the plane passes now. */
    function layFaces() {
      for (const c of cuts) {
        const open = c.on && c.depth > 0.0015;
        if (!c.faces) {
          if (!open) continue;
          c.faces = facesOf(c);
          c.rim = rimOf();
          c.dirty = true;
        }
        if (open && (c.dirty || census.moved)) {
          const across = census.whole.radius * 3;
          const on = c.normal.clone().multiplyScalar(c.at - c.normal.dot(census.whole.centre)).add(census.whole.centre);
          for (const { face, paint } of c.faces) {
            if (!face) continue;
            face.position.copy(on);
            face.scale.setScalar(across);
            face.lookAt(on.clone().add(c.normal));
            paint.clippingPlanes = activeCuts().filter((o) => o !== c).map((o) => o.plane);
          }
          drawRim(c);
          c.dirty = false;
        }
        c.rim.visible = open && c.rim.geometry.attributes.position?.count > 0;
        for (const { x, walls, face } of c.faces) {
          const on = open && !x.userData.kitGhosted && shown(x);
          if (face) face.visible = on;
          for (const w of walls) w.visible = on;
        }
      }
    }
    /* ---------- sound ---------- */

    let audio = null;
    const playing = new Set();
    const voices = new Map();
    // A tap inside the frame is the student's gesture, which is what lets a page start sound.
    const unlock = (e) => {
      if (!e.isTrusted || !host.interactive) return;
      if (!audio && [...handed.values()].some((a) => a.kind === "sound")) audio = new AudioContext();
      if (audio?.state === "suspended" && host.visible) audio.resume().catch(() => {});
    };
    window.addEventListener("pointerdown", unlock, true);
    window.addEventListener("keydown", unlock, true);
    /**
     * One of the lab's sounds: sound('heartbeat').play(), or .play({from: 2, length: 1.2}) for a part of it; .stop(). Sound is
     * just another asset: a page may only start it after the student's own tap or key, so call it from tap() or on().
     */
    function sound(name) {
      const s = handed.get(name);
      if (s?.kind !== "sound") throw noAsset(name, "sound", "sound");
      if (voices.has(name)) return voices.get(name);
      let node = null;
      const voice = {
        duration: s.buffer.duration,
        get playing() { return node !== null; },
        play(o) {
          o = opts(o);
          if (!audio) audio = new AudioContext();
          if (audio.state === "suspended" && host.visible) audio.resume().catch(() => {});
          voice.stop();
          const src = audio.createBufferSource();
          src.buffer = s.buffer;
          src.connect(audio.destination);
          const from = P.clamp(typeof o.from === "number" ? o.from : 0, 0, s.buffer.duration);
          src.start(0, from, typeof o.length === "number" && o.length > 0 ? o.length : undefined);
          src.onended = () => {
            if (node === src) node = null;
            playing.delete(src);
          };
          node = src;
          playing.add(src);
          return voice;
        },
        stop() {
          if (node) {
            try {
              node.stop();
            } catch {
              // already over
            }
            playing.delete(node);
            node = null;
          }
          return voice;
        },
      };
      voices.set(name, voice);
      return voice;
    }
    function texture(name) {
      const t = handed.get(name);
      if (t?.kind !== "texture") throw noAsset(name, "texture", "texture");
      return t.texture;
    }

    /* ---------- the view ---------- */

    let size = { w: 0, h: 0 };
    /** What the camera is after: a direction and what must be in sight from there, or an exact place. Kept, so a change of size or a card that opens can put it right again. */
    let goal = null;
    let tween = null;
    let home = null;
    let firstView = false;
    /** The student turned or zoomed since the camera last went somewhere: it isn't taken away from them then. */
    let theirs = false;
    /** How far the middle of the view is moved over, in CSS pixels, so the object sits in the middle of the room the words leave. */
    const shift = { x: 0, y: 0 };
    function applyShift() {
      if (Math.abs(shift.x) + Math.abs(shift.y) < 0.2) camera.clearViewOffset();
      else camera.setViewOffset(size.w, size.h, -shift.x, -shift.y, size.w, size.h);
    }
    const shiftNow = () => {
      const r = roomLeft(true);
      return { x: (r.l - r.r) / 2, y: (r.t - r.b) / 2 };
    };
    /** Where the camera must be to see `corners` whole from `dir`, as close as that allows, in the room there is. */
    function fitted(how) {
      if (!namesFit() || !labels.some((l) => l.side && l.wanted) || !card.hidden) return fittedIn(how);
      const [sides_, rows_] = ["sides", "rows"].map((at) => {
        namesAt = at;
        return { at, fit: fittedIn(how) };
      });
      const far = ({ fit }) => fit.from.distanceTo(fit.to);
      const best = far(rows_) < far(sides_) * 0.9 ? rows_ : sides_;
      namesAt = best.at;
      return best.fit;
    }
    function fittedIn({ dir, corners, distance = 1.06 }) {
      const r = roomLeft(true);
      const w = Math.max(40, size.w - r.l - r.r), h = Math.max(40, size.h - r.t - r.b);
      const back = dir.clone().normalize();
      const right = new THREE.Vector3().crossVectors(Math.abs(back.y) > 0.99 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0), back).normalize();
      const up = new THREE.Vector3().crossVectors(back, right);
      const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      const tanV = tan * (h / Math.max(1, size.h));
      const tanH = tan * (w / Math.max(1, size.h));
      const to = new THREE.Box3().setFromPoints(corners).getCenter(new THREE.Vector3());
      let far = 0;
      // Aimed at the middle of what is seen from there, not of the box, so it sits in the middle of the room.
      for (let round = 0; round < 3; round++) {
        const at = corners.map((c) => {
          const d = c.clone().sub(to);
          return [d.dot(back), d.dot(right), d.dot(up)];
        });
        far = Math.max(...at.map(([b, x, y]) => Math.max(b + Math.abs(x) / tanH, b + Math.abs(y) / tanV)), 1e-6);
        const seen = at.map(([b, x, y]) => [x / Math.max(1e-6, far - b), y / Math.max(1e-6, far - b)]);
        const mid = (i) => (Math.min(...seen.map((s) => s[i])) + Math.max(...seen.map((s) => s[i]))) / 2;
        to.addScaledVector(right, mid(0) * far).addScaledVector(up, mid(1) * far);
      }
      return { from: to.clone().addScaledVector(back, far * distance), to, shift: { x: (r.l - r.r) / 2, y: (r.t - r.b) / 2 } };
    }
    const wayNow = () => camera.position.clone().sub(orbit.target).normalize();
    function aimAt(g, { now = false } = {}) {
      goal = g;
      theirs = false;
      const to = g.exact ? { ...g.exact, shift: shiftNow() } : whenThere(() => fitted({ dir: g.dir, corners: g.what(), distance: g.distance }));
      const radius = to.from.distanceTo(to.to);
      const whole = census.whole.radius;
      orbit.minDistance = Math.min(radius * 0.35, whole * 0.5);
      orbit.maxDistance = Math.max(radius * 3, whole * 8);
      camera.near = Math.max(1e-4, Math.min(radius, whole) * 0.01);
      camera.far = (orbit.maxDistance + whole) * 3;
      camera.updateProjectionMatrix();
      if (now || lab.phase() === "top" || !firstView) {
        camera.position.copy(to.from);
        orbit.target.copy(to.to);
        Object.assign(shift, to.shift);
        applyShift();
        camera.lookAt(orbit.target);
        tween = null;
      } else {
        // Round the object, not through it: the direction, the distance and the aim each ease to where they go.
        const a = new THREE.Spherical().setFromVector3(camera.position.clone().sub(orbit.target));
        const b = new THREE.Spherical().setFromVector3(to.from.clone().sub(to.to));
        let turn = b.theta - a.theta;
        turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
        const angle = Math.hypot(turn, b.phi - a.phi);
        const travel = clamp01(angle / 1.6 + orbit.target.distanceTo(to.to) / (whole * 2) + Math.abs(Math.log(b.radius / a.radius)) / 2);
        tween = { a, b, turn, angle, aimFrom: orbit.target.clone(), aimTo: to.to, shiftFrom: { ...shift }, shiftTo: to.shift, start: performance.now(), ms: P.clamp(FLY_MS[0] + travel * (FLY_MS[1] - FLY_MS[0]), ...FLY_MS) };
      }
      firstView = true;
      changed();
    }
    /**
     * view('front'): looks at everything from the front (back, left, right, top, bottom, three-quarter), from as far as it
     * takes to see it whole. view('left', {fit: heart}) frames one object; view({from: [x, y, z], to: [x, y, z]}) is exact.
     */
    function view(how = "three-quarter", o) {
      o = opts(o);
      let g;
      if (typeof how === "string") {
        const dir = VIEWS[how.toLowerCase()];
        if (!dir) throw new Error(`view('${how}'): the views are ${Object.keys(VIEWS).join(", ")}, or {from: [x, y, z], to: [x, y, z]}.`);
        const only = o.fit === undefined ? null : need(o.fit, "view()'s fit");
        g = { dir: new THREE.Vector3(...dir), what: () => sight(only ? [only] : content()), distance: typeof o.distance === "number" && o.distance > 0 ? o.distance : undefined };
      } else {
        const how2 = opts(how);
        g = { exact: { from: point(how2.from, "view()'s from"), to: how2.to === undefined ? new THREE.Vector3() : point(how2.to, "view()'s to") } };
      }
      takeCensus();
      home ??= g;
      if (looks.focus) closeCard();
      aimAt(g, { now: !!o.now });
    }
    const sight = (objects) => {
      const c = cornersOf(objects);
      return c.length ? c : eightCorners(new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1)));
    };
    /** The lab is about the far side only: it opens from there, not on a side it says nothing about. */
    function faceParts() {
      if (!asked?.parts.length || asked.view || !home?.dir || theirs) return;
      const { centre, radius: r } = census.whole, from = home.dir.clone().normalize();
      const named = explorer.parts.filter((p) => p.model);
      if (!named.length || !named.every((p) => middleOf(p).sub(centre).dot(from) < -0.25 * r)) return;
      home = { ...home, dir: wayTo(named[0]) };
      wholeView({ now: true });
    }
    /** Back to where the lab began, with all of it in sight. */
    function wholeView(o) {
      aimAt(home?.exact ? home : { dir: home?.dir ?? new THREE.Vector3(...VIEWS["three-quarter"]), what: () => sight(content()), distance: home?.distance }, o);
    }
    function stepTween() {
      if (!tween) return false;
      const k = P.clamp((performance.now() - tween.start) / tween.ms, 0, 1);
      const e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
      const { a, b } = tween;
      // On a long way round it steps back a little, so the object stays in sight.
      const radius = a.radius ** (1 - e) * b.radius ** e * (1 + 0.16 * Math.sin(Math.PI * e) * Math.min(1, tween.angle));
      orbit.target.lerpVectors(tween.aimFrom, tween.aimTo, e);
      camera.position.setFromSpherical(new THREE.Spherical(radius, P.clamp(a.phi + (b.phi - a.phi) * e, 0.0001, Math.PI - 0.0001), a.theta + tween.turn * e)).add(orbit.target);
      shift.x = tween.shiftFrom.x + (tween.shiftTo.x - tween.shiftFrom.x) * e;
      shift.y = tween.shiftFrom.y + (tween.shiftTo.y - tween.shiftFrom.y) * e;
      applyShift();
      camera.lookAt(orbit.target);
      if (k >= 1) tween = null;
      return true;
    }
    /** The room changed (a card opened, the frame got another size): the object goes to the middle of what is left. */
    function reframe(now = false) {
      if (!goal || !firstView) return;
      if (!theirs) return aimAt(goal, { now });
      Object.assign(shift, shiftNow());
      applyShift();
      changed();
    }
    // Their hand on it always wins over a flight that is under way.
    orbit.addEventListener("start", () => {
      tween = null;
      theirs = true;
    });
    canvas.addEventListener("wheel", () => {
      if (!host.interactive) return;
      tween = null;
      theirs = true;
    }, { passive: true });

    /** The keys go on working on the object after a button they pressed is gone. Never when he did it: they may be typing to him. */
    const toScene = () => document.hasFocus() && canvas.focus({ preventScroll: true });
    /** Turns the view by keys while the scene has the focus; every other key goes on to the board. */
    canvas.addEventListener("keydown", (e) => {
      if (!host.interactive || e.altKey || e.ctrlKey || e.metaKey) return;
      const turn = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (practice.state === "asking" && ((turn && !e.shiftKey) || e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        if (turn) stepPart(turn);
        else if (looks.hover) tryThis({ part: looks.hover });
        return;
      }
      const zoom = { "+": 0.85, "=": 0.85, "-": 1.18, _: 1.18 }[e.key];
      if (!turn && !zoom && e.key !== "Home" && e.key !== "0") return;
      e.preventDefault();
      if (e.key === "Home" || e.key === "0") return lookAt(null);
      tween = null;
      theirs = true;
      const off = camera.position.clone().sub(orbit.target);
      const s = new THREE.Spherical().setFromVector3(off);
      if (turn) {
        const step = e.shiftKey && !practice.on ? 0.04 : 0.2;
        s.theta -= turn[0] * step;
        s.phi = P.clamp(s.phi + turn[1] * step, 0.05, Math.PI - 0.05);
      }
      if (zoom) s.radius = P.clamp(s.radius * zoom, orbit.minDistance || 0, orbit.maxDistance || Infinity);
      camera.position.copy(orbit.target).add(off.setFromSpherical(s));
      camera.lookAt(orbit.target);
      lab.redraw();
    });

    /* ---------- picking a part by tap ---------- */

    const taps = new Map(); // part name → [fn]
    const anyTap = [];
    /** tap('left_ventricle', (part) => { … }) when the student taps that part; tap((part) => { … }) for any part. */
    function tap(which, fn) {
      if (typeof which === "function") {
        anyTap.push(which);
        return;
      }
      const name = isPart(which) ? which.name : which;
      if (typeof name !== "string") throw new TypeError("tap() needs a part or its name, and a function: tap('aorta', (part) => { … }).");
      if (typeof fn !== "function") throw new TypeError(`tap('${name}', …) needs a function.`);
      const known = part(name).name;
      taps.set(known, [...(taps.get(known) ?? []), fn]);
    }

    const ray = new THREE.Raycaster();
    /** Everything under a place on the stage, from the front: {object, point, distance}. */
    function under(x, y) {
      const r = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera);
      return ray.intersectObjects(content(), true).filter((h) => h.object.isMesh && !h.object.userData.kitHelper && !h.object.userData.kitSeeThrough && shown(h.object) && !cutAway(h.object, h.point));
    }
    // A tap on a model whose parts are places on it means the nearest one, if it isn't far.
    const bigness = (p) => (p.model ? boundsOf([p.model]).getBoundingSphere(new THREE.Sphere()).radius : census.whole.radius);
    const pieceOf = (object) => {
      for (let o = object; o; o = o.parent) for (const p of parts.values()) if (isPiece(p) && p.object === o) return p;
      return null;
    };
    const clear = (h) => isClear(h.object);
    /** How wide a piece is on the stage at its thinner, in pixels: a chain, a nerve, a wire. */
    function widthOf(p) {
      const px = size.h / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * Math.max(1e-6, camera.position.distanceTo(middleOf(p))));
      let wide = 0;
      const scale = new THREE.Vector3(), box = new THREE.Vector3();
      eachMesh(p.object, (x) => {
        if (!x.geometry.boundingBox) x.geometry.computeBoundingBox();
        x.geometry.boundingBox.getSize(box).multiply(x.getWorldScale(scale));
        wide = Math.max(wide, box.toArray().map(Math.abs).sort((a, b) => a - b)[1] * px);
      });
      return wide;
    }
    /** Of these pieces, the thin one a tap just missed: a finger can't hit a chain two pixels wide, so near it counts. */
    function justMissed(x, y, some) {
      const thin = some.filter((p) => isPiece(p) && shown(p.object) && widthOf(p) < FINGER * 2);
      if (!thin.length) return null;
      const r = canvas.getBoundingClientRect();
      const objects = thin.map((p) => p.object);
      for (const far of [0.35, 0.7, 1]) {
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * 2 * Math.PI;
          ray.setFromCamera(new THREE.Vector2(((x + Math.cos(a) * far * FINGER - r.left) / r.width) * 2 - 1, -((y + Math.sin(a) * far * FINGER - r.top) / r.height) * 2 + 1), camera);
          const h = ray.intersectObjects(objects, true).find((q) => q.object.isMesh && !q.object.userData.kitHelper && shown(q.object) && !cutAway(q.object, q.point));
          if (h) return { part: thin.find((p) => inside(h.object, p.object)), point: h.point };
        }
      }
      return null;
    }
    /**
     * The part at a place on the stage. A piece of the model wins where the tap hits it, a named place where the tap is near it;
     * a clear thing in front (the window of an eye) counts only when nothing solid behind it has a name. `asked`: the part a
     * practice asks for, which counts as hit wherever the tap goes through it; `through`: behind solid things too.
     */
    function pick(x, y, asked = null, through = false) {
      let hits = under(x, y);
      // Looking for a place on a model: a finger that lands just beside the model means its edge.
      if (!hits.length && asked && !isPiece(asked)) for (let i = 0; i < 8 && !hits.length; i++) hits = under(x + Math.cos((i / 4) * Math.PI) * FINGER * 0.8, y + Math.sin((i / 4) * Math.PI) * FINGER * 0.8);
      const first = hits[0] ?? null;
      const solid = hits.find((h) => !clear(h)) ?? null;
      if (asked && isPiece(asked) && hits.some((h) => (through || !solid || h.distance <= solid.distance) && inside(h.object, asked.object))) return { part: asked, point: first.point };
      const almost = asked && isPiece(asked) ? justMissed(x, y, [asked]) : null;
      if (almost) return almost;
      const r = canvas.getBoundingClientRect();
      const near = NEAR_REM * host.rem();
      const slack = census.whole.radius * 0.12;
      let best = null;
      for (const p of parts.values()) {
        if (p.path || isPiece(p) || !shown(p.anchor) || isGone(p)) continue;
        // A place deep inside is asked for by where it is: near it on the stage is right.
        const at = middleOf(p);
        if (p.model && cutAway(p.anchor, at)) continue;
        const s = screenAt(at);
        const d = Math.hypot(s.x + r.left - x, s.y + r.top - y);
        if (!s.front) continue;
        // Near its pin on the stage, unless it lies behind what the tap hit; or on the surface round it.
        const seen = p === asked || !first || camera.position.distanceTo(at) <= first.distance + slack;
        const onIt = !!solid && inside(solid.object, p.model ?? p.object.parent) && !pieceOf(solid.object);
        const right = onIt && p === asked && closestTo(solid.point, p);
        const touched = right || (onIt && solid.point.distanceTo(at) < Math.max(reachOf(p), 0.4 * bigness(p)));
        if (!(d <= near && seen) && !touched) continue;
        const score = d <= near && seen ? d : right ? near : near + solid.point.distanceTo(at);
        if (!best || score < best.score) best = { p, score };
      }
      if (best) return { part: best.p, point: best.p.at() };
      const named = (solid && pieceOf(solid.object) && solid) || hits.find((h) => pieceOf(h.object)) || null;
      return named ? { part: pieceOf(named.object), point: named.point } : justMissed(x, y, [...parts.values()].filter((p) => p !== asked));
    }
    /**
     * Whether none of the model's other named places is clearly closer to here than this one. A place in the parts file is one
     * point, and what it names goes on round it: the lower jaw is more than the chin. So what was asked for counts as far as to
     * the next name, and a close call between the two goes to whoever is looking for it.
     */
    function closestTo(point, p) {
      const m = models.find((e) => e.fit === p.model);
      if (!m) return false;
      const d = point.distanceTo(middleOf(p));
      return Object.entries(m.parts.points).every(([name, q]) => name === p.name || q.node || m.inner.localToWorld(new THREE.Vector3(...q.at)).distanceTo(point) * 1.3 >= d);
    }
    let tapped = null; // the last part the student tapped
    let down = null;
    // Seen before the camera's own controls take it for a turn: a tap that means nothing leaves the view, and a flight, as they were.
    stage.addEventListener("pointerdown", (e) => {
      if (e.isPrimary && e.target === canvas) down = { x: e.clientX, y: e.clientY, t: performance.now(), theirs, flying: !!tween };
    }, true);
    canvas.addEventListener("pointerup", (e) => {
      const d = down;
      down = null;
      if (!d || !e.isPrimary || !e.isTrusted || !host.interactive || host.failed) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_PX || performance.now() - d.t > TAP_MS) return;
      theirs = d.theirs;
      if (d.flying && !theirs) reframe();
      if (practice.on) return tryPart(e.clientX, e.clientY);
      const hit = parts.size ? pick(e.clientX, e.clientY) : null;
      if (!hit) {
        if (looks.focus && !under(e.clientX, e.clientY).length) lookAt(null);
        return;
      }
      tapPart(hit.part, hit.point);
    });
    /** A part is chosen, on the object or by its name beside it: what the script does with it, and the kit's own card. */
    function tapPart(p, point) {
      tapped = p.name;
      for (const fn of [...(taps.get(p.name) ?? []), ...anyTap]) if (!lab.guarded(fn, p, point)) return;
      if (exploring) lookAt(p);
      lab.redraw();
    }
    canvas.addEventListener("pointercancel", () => (down = null));
    /** byKeys: there is no pointer on it to say which one it is, so it is lit as clearly as an answer. */
    function setHover(p, byKeys = false) {
      if (looks.hover === p && looks.byKeys === byKeys) return;
      looks.hover = p;
      looks.byKeys = byKeys;
      canvas.classList.toggle("over-part", !!p);
      for (const [name, row] of rows) row.classList.toggle("over", p?.name === name);
      changed();
    }
    // Over something that can be tapped, it lights up and the pointer says so. At most a few times a second: a ray through a
    // big model costs.
    let lastHover = 0;
    let hoverEach = 70;
    let hoverAt = null;
    const lookUnder = () => {
      const now = performance.now();
      if (!hoverAt || down || now - lastHover < hoverEach) return;
      lastHover = now;
      const hit = pick(hoverAt.x, hoverAt.y, practice.on ? practice.asked : null);
      hoverEach = Math.max(70, (performance.now() - now) * 10);
      hoverAt = null;
      setHover(hit?.part ?? null);
    };
    canvas.addEventListener("pointermove", (e) => {
      if (down || !host.interactive || e.pointerType === "touch" || (!taps.size && !anyTap.length && !exploring)) return;
      hoverAt = { x: e.clientX, y: e.clientY };
      lookUnder();
      if (hoverAt) lab.redraw(); // the last move of a sweep is looked at too
    });
    canvas.addEventListener("pointerleave", () => {
      hoverAt = null;
      setHover(null);
    });

    /* ---------- taking it apart ---------- */

    const pieces = { list: null, k: 0, to: 0, spaces: new Set() };
    /** A space between the pieces, while they are apart: there is nothing to see, name or tap. */
    const isGone = (p) => pieces.to > 0.03 && pieces.spaces.has(p);
    /** The parts that are pieces of their own and lie in no other piece: what comes apart. */
    const loose = () => {
      const all = [...parts.values()].filter((p) => isPiece(p) && !(p.object.isGroup && models.some((m) => m.fit === p.object)));
      return all.filter((p) => !all.some((q) => q !== p && q.object !== p.object && inside(p.object, q.object)));
    };
    /** Works out where each piece goes, once, from how the thing stands whole, and gives each a holder to move it by. */
    function readyPieces() {
      if (pieces.list) return pieces.list;
      const all = loose();
      const said = all.some((p) => p.off);
      // The parts file knows how a model comes apart, and leaves in place what it says nothing of. Otherwise the kit works it out.
      const auto = said ? null : takeApart(all.map((p) => {
        const b = boundsOf([p.object]);
        return { min: b.min.toArray(), max: b.max.toArray() };
      }));
      const strays = [...parts.values()].filter((p) => !isPiece(p) && !p.path && p.model);
      pieces.list = all.map((p, i) => {
        const way = said ? (p.off ? new THREE.Vector3(...p.off) : null) : new THREE.Vector3(...auto[i]);
        if (way && said) way.transformDirection(p.inner.matrixWorld).multiplyScalar(new THREE.Vector3(...p.off).length() * p.inner.getWorldScale(new THREE.Vector3()).x);
        const parent = p.object.parent;
        const holder = new THREE.Group();
        holder.name = `kit piece ${p.name}`;
        parent.add(holder);
        const vertices = [];
        eachMesh(p.object, (x) => {
          const pos = x.geometry.attributes.position;
          for (let k = 0; k < pos.count; k += Math.max(1, Math.floor(pos.count / 6000))) vertices.push(new THREE.Vector3().fromBufferAttribute(pos, k).applyMatrix4(x.matrixWorld));
        });
        return { p, way, holder, parent, vertices };
      });
      // A place on a piece goes with it, as the equator does with the Earth's crust. A place that is a space between pieces (a
      // chamber of the heart, the pupil) is on none of them, and is gone while they are apart: its name must not end up on one.
      const r = census.whole.radius || 1;
      for (const s of strays) {
        const at = middleOf(s);
        const near = pieces.list.map((q) => {
          const ways = new Set();
          let d2 = Infinity;
          for (const v of q.vertices) {
            const x = v.x - at.x, y = v.y - at.y, z = v.z - at.z;
            d2 = Math.min(d2, x * x + y * y + z * z);
            const m = Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) || 1;
            ways.add(Math.round(x / m) * 9 + Math.round(y / m) * 3 + Math.round(z / m));
          }
          return { q, d: Math.sqrt(d2) / r, round: ways.size }; // how near it comes, and from how many sides it lies round the place
        }).sort((x, y) => x.d - y.d);
        const [first, second] = near;
        // Right on a piece, or just off it with the piece on at least half of the 26 sides, as it is for anything on a surface.
        if (first && (first.d < 0.003 || (first.d < 0.015 && first.round >= 13 && !(second?.d < first.d * 1.5)))) first.q.holder.attach(s.anchor);
        else pieces.spaces.add(s);
      }
      for (const q of pieces.list) {
        q.holder.attach(q.p.object);
        if (q.p.anchor !== q.p.object) q.holder.attach(q.p.anchor);
        delete q.vertices;
      }
      return pieces.list;
    }
    function stepPieces(dt) {
      if (pieces.k === pieces.to) return false;
      const d = pieces.to - pieces.k;
      pieces.k = Math.abs(d) < 0.002 ? pieces.to : pieces.k + d * (1 - Math.exp(-dt * 9));
      readyPieces();
      putPieces(pieces.k);
      return true;
    }
    /** Puts every piece at k of its way: 0 in its place, 1 all the way out. */
    function putPieces(k) {
      for (const q of pieces.list) {
        if (!q.way) continue;
        // Its holder's own numbers are the parent's, which may be turned and scaled.
        const inverse = new THREE.Matrix4().copy(q.parent.matrixWorld).invert();
        const o = new THREE.Vector3().applyMatrix4(inverse);
        q.holder.position.copy(q.way.clone().multiplyScalar(k).applyMatrix4(inverse).sub(o));
        q.holder.updateWorldMatrix(false, true);
      }
    }
    /** What fn works out with the pieces where they are going, so the camera can set off at once for where they will be. */
    function whenThere(fn) {
      if (!pieces.list || pieces.k === pieces.to) return fn();
      const were = flows.map((f) => f.things.map((t) => t.visible));
      putPieces(pieces.to);
      for (const f of flows) for (const t of f.things) t.visible = f.on && pieces.to < 0.03;
      try {
        return fn();
      } finally {
        putPieces(pieces.k);
        flows.forEach((f, i) => f.things.forEach((t, j) => (t.visible = were[i][j])));
      }
    }

    /* ---------- things that flow, and time ---------- */

    // One clock for whatever happens in the lab over time: k from 0 to 1, once through in `seconds`, then again. It can be played,
    // stopped, dragged, slowed down, and taken to its next stop. What flows along a path is a stream with one drop to follow:
    // the drop is where k says, so the stops are the places it passes.
    const clock = { on: false, rounds: 2, k: 0, seconds: 6, playing: false, speed: 1, stops: [], fns: [], to: null, last: null };
    const flows = [];
    const DROP = new THREE.ConeGeometry(0.5, 1.5, 14).translate(0, 0.1, 0);
    function flow(what, o) {
      making("flow()");
      o = opts(o);
      const p = path(what);
      const c = o.color ?? p.color ?? "accent";
      const seconds = typeof o.seconds === "number" && o.seconds > 0 ? o.seconds : 6;
      const r = typeof o.width === "number" && o.width > 0 ? o.width : (p.space === scene ? census.whole.radius || 1 : boundsOf([p.space]).getBoundingSphere(new THREE.Sphere()).radius) * 0.032;
      const n = P.clamp(Math.round(p.length / (r * 8)), 5, 60);
      const line = (opacity, test) => {
        const material = new THREE.MeshBasicMaterial({ color: color(c), toneMapped: false, transparent: true, opacity, depthTest: test, depthWrite: false });
        // Close to a part it gets thinner with the drops (thinner(), below), or it would cover what is looked at.
        const wide_ = { value: 0 };
        material.onBeforeCompile = (sh) => {
          Object.assign(sh.uniforms, { kitFar: shared.kitFar, kitWide: wide_ });
          sh.vertexShader = `uniform float kitFar;\nuniform float kitWide;\n${sh.vertexShader}`.replace("#include <begin_vertex>", `#include <begin_vertex>
            transformed -= normal * kitWide * (1.0 - clamp(length((modelViewMatrix * vec4(position, 1.0)).xyz) / kitFar, 0.25, 1.0));`);
        };
        material.customProgramCacheKey = () => "flow";
        const m = p.line({ width: r * 0.22, material });
        wide_.value = m.geometry.parameters.radius; // in the path's own units
        m.renderOrder = test ? 40 : 38;
        return m;
      };
      // Drawn twice: as it is, and faintly through whatever hides it, so a way inside a thing can be followed.
      const stream = (opacity, test) => {
        const m = new THREE.InstancedMesh(DROP, new THREE.MeshBasicMaterial({ color: color(c), toneMapped: false, transparent: true, opacity, depthTest: test, depthWrite: test }), n);
        m.frustumCulled = false;
        m.userData.kitHelper = true;
        m.raycast = () => {};
        m.renderOrder = test ? 41 : 39;
        scene.add(m);
        kitThings.add(m);
        return m;
      };
      const f = {
        path: p, name: p.name, label: typeof o.label === "string" ? o.label : p.carries ?? p.label, color: c, r, n, on: true, wanted: true, always: true,
        things: [line(0.55, true), line(0.3, false), stream(1, true), stream(0.5, false)],
      };
      flows.push(f);
      startClock({ seconds, stops: clock.stops.length ? clock.stops : stopsAlong(p, o.stops) });
      return {
        path: p,
        show: (on = true) => {
          if (f.wanted === !!on) return;
          f.on = f.wanted = !!on;
          changed();
        },
      };
    }
    /** The named places a path passes, with where on the way they come. */
    function stopsAlong(p, own) {
      const own_ = Array.isArray(own), names = own_ ? own : p.through;
      const known = names.map((n) => (typeof n === "string" ? parts.get(n) ?? (own_ || !inOwnWords() ? safePart(n) : null) : null)).filter((x) => x && !x.path);
      const samples = Array.from({ length: 241 }, (_, i) => p.at(p.closed ? Math.min(i / 240, 0.9999) : i / 240).toArray());
      const at = stopsOf(samples, known.map((x) => middleOf(x).toArray()));
      return known.map((x, i) => ({ at: at[i], label: x.label, part: x })).filter((s, i, all) => i === 0 || s.at > all[i - 1].at + 0.004);
    }
    /**
     * Whether the lab calls the parts by words of its own, such as another language's. Our models name theirs in English, so a part
     * the lab left out has no name to show there.
     */
    function inOwnWords() {
      const both_ = [...told.values()].map((p) => [p.label, models.map((m) => m.parts.points[p.name]?.label).find(Boolean)]).filter(([, ours]) => ours);
      return both_.filter(([theirs, ours]) => theirs && plain(theirs) !== plain(ours)).length * 2 > both_.length;
    }
    const safePart = (n) => {
      try {
        return part(n);
      } catch {
        return null;
      }
    };
    /**
     * process({seconds: 8, stops: [{at: 0.3, label: 'The valve opens'}]}, (k) => { … }): something of the script's own that
     * happens over time. k goes from 0 to 1 and round again; the student plays, stops, drags and slows it.
     */
    function process(o, fn) {
      if (typeof o === "function") [o, fn] = [{}, o];
      o = opts(o);
      if (typeof fn !== "function") throw new TypeError("process() needs a function: process({ seconds: 8 }, (k) => { … }), with k from 0 to 1.");
      clock.fns.push(fn);
      startClock({
        seconds: typeof o.seconds === "number" && o.seconds > 0 ? o.seconds : 6,
        stops: (Array.isArray(o.stops) ? o.stops : []).filter((s) => s && typeof s.at === "number" && typeof s.label === "string").map((s) => ({ at: clamp01(s.at), label: s.label, part: typeof s.part === "string" ? safePart(s.part) : null })).sort((a, b) => a.at - b.at),
      });
      if (o.play !== false) clock.playing = true;
    }
    function startClock({ seconds, stops }) {
      clock.on = true;
      clock.seconds = Math.max(clock.seconds && flows.length + clock.fns.length > 1 ? clock.seconds : 0, seconds);
      if (stops.length) clock.stops = stops;
      if (lab.phase() !== "top") transport?.();
      changed();
    }
    /** How much smaller what flows is here, so on the stage it stays about as large as with the whole thing in sight. */
    const thinner = (at) => P.clamp(at.distanceTo(camera.position) / shared.kitFar.value, 0.25, 1);
    /** Whether there is anything to see over time now: nothing flows through a thing that is in pieces. */
    const alive = () => clock.fns.length > 0 || (pieces.to < 0.03 && flows.some((f) => f.on));
    const stopNow = () => clock.stops.filter((s) => s.at <= clock.k + 0.012).at(-1) ?? null;
    /** Moves time on, and what depends on it. true: it is running. */
    function stepClock(dt) {
      if (!clock.on) return false;
      let moving = false;
      if (clock.to !== null) {
        const d = clock.to - clock.k;
        const step = Math.max(0.35, Math.abs(d) * 1.4) * dt * clock.speed * (clock.seconds > 3 ? 1 : 0.6);
        clock.k = Math.abs(d) <= step ? clock.to : clock.k + Math.sign(d) * step;
        if (clock.k === clock.to) clock.to = null;
        moving = true;
      } else if (clock.playing && alive() && host.interactive) {
        clock.k += (dt * clock.speed) / clock.seconds;
        moving = true;
        if (clock.k >= 1) {
          clock.k %= 1;
          // By itself it shows its way twice and then rests, so nothing goes on for ever next to what they read.
          if (--clock.rounds <= 0) {
            Object.assign(clock, { k: 0, playing: false, rounds: Infinity });
            transport?.();
          }
        }
      }
      if (clock.last !== clock.k) {
        clock.last = clock.k;
        for (const fn of clock.fns) if (!lab.guarded(fn, clock.k)) return false;
      }
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), s = new THREE.Vector3();
      shared.kitFar.value = Math.max(1e-6, (census.whole.radius || 1) * 3.2);
      for (const f of flows) {
        const on = f.on && pieces.k < 0.03;
        for (const t of f.things) t.visible = on;
        if (!on) continue;
        f.path.space.updateWorldMatrix(true, false);
        for (let i = 0; i < f.n; i++) {
          // The first is the one to follow, larger; the rest keep their distance to it, so all of it moves as one stream.
          const k = f.path.closed ? (clock.k + i / f.n) % 1 : (clock.k + i / f.n) % 1;
          const near = f.path.closed ? 1 : clamp01(Math.min(k, 1 - k) * 14);
          const big = i === 0 ? 1.9 : 1;
          q.setFromUnitVectors(up, f.path.toward(Math.min(k, 0.9999)));
          const at = f.path.at(k);
          m.compose(at, q, s.setScalar(Math.max(1e-6, f.r * thinner(at) * big * (i === 0 ? Math.max(0.35, near) : near))));
          for (const t of f.things.slice(2)) t.setMatrixAt(i, m);
        }
        for (const t of f.things.slice(2)) t.instanceMatrix.needsUpdate = true;
      }
      return moving;
    }
    /** Shows only this flow of several (a tour's step, or the student's choice); null: all of them. */
    function showFlow(name) {
      const one = name && flows.find((f) => f.name === name);
      for (const f of flows) f.on = !one || f === one;
      if (one) clock.stops = stopsAlong(one.path);
      clock.last = null;
    }
    /** After a walk or a practice: what flows in this lab flows again, with its own stops, and what only a step showed is gone. */
    function restFlows() {
      if (!flows.length) return;
      for (const f of flows) f.on = f.always && f.wanted;
      Object.assign(clock, { stops: explorer.stops, last: null, rounds: 2, playing: clock.fns.length > 0 || flows.some((f) => f.on) });
      transport?.();
    }

    /* ---------- the kit's own controls ---------- */

    // The walk's step, how far apart or open it is, x-ray and time are controls like the lab's own to him: lib/widgets/lab3d.ts
    // lists them among them, marked `kit`, so he can set, read and press them. The lab leaves those out (lab.js), and the stage
    // draws them itself, on the scene. A name the lab uses for a control or readout of its own stays the lab's.
    const taken = new Set([...data.controls, ...(data.readouts ?? [])].filter((c) => !c.kit).map((c) => c.id));
    const kitState = (values) => {
      const own = Object.fromEntries(Object.entries(values).filter(([name]) => !taken.has(name)));
      if (Object.keys(own).length) host.state(own);
    };
    const kitButtons = data.controls.filter((c) => c.kit && c.type === "button").map((c) => c.id);
    const dials = new Map();
    /** One of them: put(value) moves it, and `moved` is called when he moved it. */
    function dial(id, start, moved) {
      const d = {
        value: start,
        put(value) {
          if (d.value === value) return;
          d.value = value;
          kitState({ [id]: value });
        },
      };
      kitState({ [id]: start });
      dials.set(id, d);
      if (!taken.has(id)) d.moved = moved;
      return d;
    }
    host.onSet((values) => {
      for (const [id, value] of Object.entries(values)) {
        const d = dials.get(id);
        if (!d?.moved || typeof value !== typeof d.value || d.value === value) continue;
        d.moved(value);
        changed();
      }
    });

    /* ---------- exploring: the bar, the list, the card ---------- */

    const asked = data.explore ?? null;
    /** Whether tapping a part flies to it: in every lab with a model, and wherever `explore` is. */
    let exploring = false;
    /** The parts one can go through, in order, and what the stage offers for them. */
    let explorer = null;
    const rows = new Map(); // part name → its row in the list
    let transport = null;
    for (const p of asked?.parts ?? []) told.set(p.name, p);

    const foot = make("div", "foot3d");
    const playRow = make("div", "play3d");
    const optionRow = make("div", "more3d");
    const tray = make("div", "tray3d");
    /** The tools, and above them in the same box what the one in use can be set to. */
    const bar = make("div", "bar3d");
    const tools = make("div", "tools3d");
    const ways = make("div", "ways3d");
    const card = make("section", "card3d");
    const index = make("div", "list3d");
    const ask = make("div", "ask3d");
    const answer = make("div", "answer3d");
    const grip = make("button", "grip3d");
    const frameOfCut = svgEl("path", { class: "sheet3d gone" });
    // Round the part the keys are on: a thin or small one lit up can be too little to see.
    const ring = svgEl("rect", { class: "ring3d gone", rx: 8 }), ringUnder = svgEl("rect", { class: "ring3d under gone", rx: 8 });
    leads.append(frameOfCut, ringUnder, ring);
    function placeRing() {
      const on = looks.byKeys && looks.hover && practice.state === "asking" && canvas.matches(":focus-visible");
      const p = looks.hover, edge = 5;
      const o = on ? outline(eightCorners(isPiece(p) ? boundsOf([p.object]) : new THREE.Box3().setFromCenterAndSize(middleOf(p), new THREE.Vector3().setScalar(reachOf(p) * 1.6)))) : null;
      for (const el of [ringUnder, ring]) {
        el.classList.toggle("gone", !on);
        if (!on) continue;
        const l = Math.max(3, o.l - edge), t = Math.max(3, o.t - edge);
        for (const [k, v] of Object.entries({ x: l, y: t, width: Math.max(10, Math.min(size.w - 3, o.r + edge) - l), height: Math.max(10, Math.min(size.h - 3, o.b + edge) - t) })) el.setAttribute(k, v.toFixed(1));
      }
    }
    canvas.addEventListener("focus", () => changed());
    canvas.addEventListener("blur", () => changed());
    for (const el of [card, index, ask, answer, grip, playRow, optionRow]) el.hidden = true;
    card.setAttribute("aria-live", "polite");
    ask.setAttribute("aria-live", "polite");
    answer.setAttribute("aria-live", "polite");
    index.setAttribute("role", "list");
    bar.append(optionRow, tools);
    tray.append(bar, playRow, ways);
    foot.append(answer, tray);
    hud.append(ask, index, card, foot, grip);

    const icon = (name) => {
      const s = svgEl("svg", { viewBox: "0 0 20 20", class: `icon i-${name}`, "aria-hidden": "true" });
      s.append(svgEl("path", { d: ICONS[name] }));
      return s;
    };
    function press(className, words, fn, { sign = null, after = false, quietly = false } = {}) {
      const b = make("button", className);
      b.type = "button";
      const w = make("span", "words", words);
      if (sign) b.append(...(after ? [w, icon(sign)] : [icon(sign), w]));
      else b.append(w);
      b.setAttribute("aria-label", words);
      if (quietly) b.title = words;
      b.addEventListener("click", () => {
        if (!host.interactive) return;
        fn(b);
        lab.redraw();
      });
      return b;
    }
    const wide = () => size.w >= 36 * host.rem();
    /** Whether the list and a card can stand on either side of the object and leave it most of the stage. If not, one takes the other's place. */
    const both = () => size.w >= 56 * host.rem();
    /** Where the names of a model's parts stand: at its sides, or in rows above and below it. Whichever leaves it bigger. */
    let namesAt = "sides";
    let nameRows = 1;
    const namesWide = () => Math.max(0, ...labels.filter((l) => l.side && l.wanted && l.text).map((l) => measure(l).w));
    /**
     * Whether the names show at all: not next to the list or the card of a part, which say them, and not in a practice, which
     * asks for them. Next to a card about the whole they stand on the other side of it, if the object keeps room enough.
     */
    const namesFit = () => !practice.on && !looks.focus && index.hidden && (card.hidden || (wide() && size.w - card.offsetWidth - namesWide() - 4.6 * host.rem() > size.w * 0.3));
    /** What the words leave of the stage, from each edge, in CSS pixels. `names`: with room at the sides for the names too. */
    function roomLeft(names) {
      const rem = host.rem();
      const pad = 0.8 * rem;
      const r = { l: pad, r: pad, t: pad, b: pad };
      if (!foot.hidden && foot.offsetHeight) r.b = foot.offsetHeight + 1.1 * rem;
      // The answers of a practice come below the object: their room is kept from the start, so it doesn't jump at each.
      if (practice.on) r.b = Math.max(r.b, (wide() ? 5.6 : 8.2) * rem);
      if (!ask.hidden) r.t = ask.offsetHeight + 1.5 * rem;
      for (const [el, side] of [[card, "r"], [index, "l"]]) {
        if (el.hidden) continue;
        if (wide()) r[side] = el.offsetWidth + 2 * rem;
        else r.b += el.offsetHeight + 0.4 * rem;
      }
      if (names && namesFit()) {
        const stay = (l) => !(saw.on && saw.c && l.owner?.model && saw.c.normal.dot(middleOf(l.owner)) > saw.c.span()[1] - saw.to * (saw.c.span()[1] - saw.c.span()[0]));
        const shown_ = labels.filter((l) => l.side && l.wanted && l.text && stay(l)).map(measure);
        const w = Math.max(0, ...shown_.map((m) => m.w));
        const hand = saw.on && wide() ? 2 * rem : 0; // the cut's handle stands between the thing and the names
        if (w && namesAt === "rows") {
          // As many rows above and below as the names need, up to two each.
          const all = shown_.reduce((sum, m) => sum + m.w + 0.9 * rem, 0);
          nameRows = P.clamp(Math.ceil(all / 2 / (size.w - 1.6 * rem)), 1, 2);
          const h = nameRows * (Math.max(...shown_.map((m) => m.h)) + 0.35 * rem) + 1.1 * rem;
          r.t += h;
          r.b += h;
        } else if (w && !card.hidden) r.l = Math.max(r.l, w + 2.6 * rem + hand);
        else if (w) for (const s of ["l", "r"]) r[s] = Math.max(r[s], Math.min(w + 2.6 * rem, Math.max(size.w * 0.31, w + 1.6 * rem)) + hand);
      }
      return r;
    }

    /** The tools keep their words beside their pictures while everything on the bar shares one line; if not, they go under them. */
    function fitTools() {
      stage.classList.remove("tight");
      if (!bar.isConnected || bar.hidden) return;
      const rem = host.rem();
      // Measured with all of it there, so the tools don't change their shape when a card puts the walk's button away for a while.
      const quiet = foot.classList.contains("quiet");
      foot.classList.remove("quiet");
      const need = [[bar, 0], [playRow, 17 * rem], [ways, 0]].filter(([el]) => !el.hidden && el.isConnected).reduce((sum, [el, w]) => sum + (w || el.scrollWidth) + 0.6 * rem, -0.6 * rem);
      stage.classList.toggle("tight", need > tray.clientWidth);
      foot.classList.toggle("quiet", quiet);
    }

    const partState = (p) => {
      if (asked || models.length) kitState({ part: p ? p.name : "none" });
    };
    /** Which way to look at a part from. */
    function wayTo(p) {
      if (p.from && p.inner) return new THREE.Vector3(...p.from).transformDirection(p.inner.matrixWorld);
      const base = (home?.dir ?? wayNow()).clone().normalize();
      const out = middleOf(p).sub(census.whole.centre).divideScalar(census.whole.radius);
      const flat = new THREE.Vector3(out.x, 0, out.z);
      const level = new THREE.Vector3(base.x, 0, base.z).normalize();
      // In sight from the first view: a little round toward it. On the far side: all the way round. In the middle: as it was.
      if (flat.length() > 0.12) {
        const toward = flat.clone().normalize();
        if (toward.dot(level) > -0.15) level.addScaledVector(toward, 0.62 * Math.min(1, flat.length() * 2)).normalize();
        else level.copy(toward);
      }
      return level.setY(P.clamp(base.y / Math.max(0.2, Math.hypot(base.x, base.z)) + out.y * 0.4, -0.35, 0.8)).normalize();
    }
    function cornersFor(p) {
      let b;
      if (p.path) b = new THREE.Box3().setFromPoints(p.path.points.map((_, i, all) => p.path.at(i / Math.max(1, all.length - 1))));
      else if (isPiece(p)) b = boundsOf([p.object]);
      else b = new THREE.Box3().setFromCenterAndSize(middleOf(p), new THREE.Vector3().setScalar(reachOf(p) * 2.6));
      if (b.isEmpty()) b.setFromCenterAndSize(middleOf(p), new THREE.Vector3());
      // A very small piece still keeps some of what is round it in sight.
      const least = census.whole.radius * 0.42;
      const s = b.getSize(new THREE.Vector3());
      b.expandByVector(new THREE.Vector3(...["x", "y", "z"].map((k) => Math.max(0, (least - s[k]) / 2))));
      return eightCorners(b);
    }
    /** Flies to a part, or (null) back to the whole. look('aorta') from a script, a tap, the list, his call. */
    function lookAt(p, { say = true } = {}) {
      if (!p) {
        if (step.n) { // what a step of the walk did to the thing goes with the walk
          resetTools();
          restFlows();
        }
        const was = looks.focus;
        Object.assign(looks, { focus: null, through: false });
        closeCard();
        partState(null);
        wholeView();
        return was;
      }
      if (practice.on) endPractice();
      if (isGone(p)) setApart(0);
      takeCensus();
      Object.assign(looks, { focus: p, through: false });
      setHover(null);
      if (say) partCard(p);
      partState(p);
      aimAt({ dir: whenThere(() => wayTo(p)), what: () => cornersFor(p), distance: isPiece(p) ? 1.22 : 1.12 });
      if (!isPiece(p) && !p.path) {
        // A place inside the model, or behind something: the model turns clear, so it shows.
        whenThere(() => {
          const from = tween ? new THREE.Vector3().setFromSpherical(tween.b).add(tween.aimTo) : camera.position.clone();
          const at = middleOf(p);
          const way = at.clone().sub(from);
          ray.set(from, way.clone().normalize());
          const hit = ray.intersectObjects(content(), true).find((h) => h.object.isMesh && !h.object.userData.kitHelper && !cutAway(h.object, h.point) && !clear(h));
          looks.through = !!hit && hit.distance < way.length() - reachOf(p) * 0.55;
        });
      }
      changed();
    }
    const look = (what) => {
      if (what === null || what === undefined) return void lookAt(null);
      lookAt(isPart(what) ? what : part(what));
    };

    function closeCard() {
      if (step.dial && step.n) step.dial.put(0);
      step.n = 0;
      if (card.hidden) return;
      if (card.contains(document.activeElement)) toScene();
      card.hidden = true;
      foot.classList.remove("quiet");
      for (const row of rows.values()) row.classList.remove("on");
    }
    function openCard(...inside_) {
      const at = document.activeElement;
      const held = card.contains(at) || ways.contains(at) || index.contains(at) ? at.getAttribute("aria-label") : null;
      card.replaceChildren(...inside_.filter(Boolean));
      card.hidden = false;
      card.classList.remove("come");
      void card.offsetWidth;
      card.classList.add("come");
      if (!both()) showList(false);
      foot.classList.add("quiet");
      fitWord(card.querySelector("h2"));
      seatCard();
      // Whoever goes through it by keys stays on the button they pressed, or on the way on where that one is gone.
      if (held && !at.checkVisibility()) ([...card.querySelectorAll("nav button")].find((b) => b.getAttribute("aria-label") === held) ?? card.querySelector("nav .btn:not(.quiet)") ?? card.querySelector("nav .step3d:nth-of-type(2), nav .btn"))?.focus({ preventScroll: true });
    }
    /** A long word gets smaller type before it breaks. */
    function fitWord(h) {
      if (!h) return;
      Object.assign(h.style, { fontSize: "", overflowWrap: "normal" });
      const k = h.clientWidth / Math.max(1, h.scrollWidth);
      if (k < 1) h.style.fontSize = `${Math.max(0.74, Math.floor(k * 100) / 100 - 0.01)}em`;
      h.style.overflowWrap = "";
    }
    /**
     * Beside the object the card stands on one level, whatever it says and whatever is open on the bar, so the way on stays under
     * the pointer from one step to the next.
     */
    function seatCard() {
      if (card.hidden) return;
      const rem = host.rem();
      card.style.marginBottom = "";
      // What flows has two lines of names in one step and one in the next: the bar keeps the height it had.
      if (clock.on) {
        if (seat.w !== size.w) Object.assign(seat, { play: 0, w: size.w });
        playRow.style.minHeight = "";
        seat.play = Math.max(seat.play, playRow.offsetHeight);
        playRow.style.minHeight = `${seat.play}px`;
      }
      if (!wide() || foot.hidden || !foot.offsetHeight) return;
      const pad = 0.75 * rem;
      const beside = bar.hidden || size.w - card.offsetWidth - bar.offsetWidth > 3 * pad;
      const under = Math.max(seat.play, beside ? 0 : bar.offsetHeight);
      card.style.marginBottom = `${Math.round((under ? under + 2 * pad : pad) - foot.offsetHeight)}px`;
    }
    const seat = { play: 0, w: 0 };
    const heading = (text) => {
      const h = make("h2");
      tex(h, text);
      const close = press("close3d", WORDS.close, () => lookAt(null), { sign: "close", quietly: true });
      return make("header", null, h, close);
    };
    const said = (text) => {
      if (!text) return null;
      const p = make("p");
      tex(p, text);
      return p;
    };
    function partCard(p) {
      if (step.n) {
        step.dial?.put(0);
        step.n = 0;
        restFlows();
      }
      const all = explorer?.parts ?? [];
      const at = all.indexOf(p);
      const go = (by) => () => lookAt(all[(at + by + all.length) % all.length]);
      const nav = at >= 0 && all.length > 1
        ? make("nav", null,
          press("step3d", WORDS.back, go(-1), { sign: "back", quietly: true }), make("span", "count", WORDS.count(at + 1, all.length)), press("step3d", WORDS.next, go(1), { sign: "next", quietly: true }),
          press("btn quiet whole", WORDS.whole, () => lookAt(null)))
        : make("nav", null, press("btn quiet whole", WORDS.whole, () => lookAt(null)));
      openCard(heading(p.label), said(p.about), nav);
      for (const [name, row] of rows) row.classList.toggle("on", name === p.name);
    }

    /* the tools */

    const tool = { xray: null, apart: null, cut: null, parts: null };
    function toolButton(name, words, fn) {
      const b = press(`tool3d ${name}`, words, () => fn(b.getAttribute("aria-pressed") !== "true"), { sign: name, quietly: true });
      b.setAttribute("aria-pressed", "false");
      tools.append(b);
      return b;
    }
    const pressed = (b, on) => b?.setAttribute("aria-pressed", String(!!on));
    function setXray(on) {
      looks.xray = on;
      pressed(tool.xray, on);
      dials.get("xray")?.put(on);
      changed();
    }
    const apartRange = make("input", "range3d");
    Object.assign(apartRange, { type: "range", min: 0, max: 100, step: 1, value: 0 });
    apartRange.setAttribute("aria-label", WORDS.apart);
    apartRange.addEventListener("input", () => setApart(Number(apartRange.value), { keep: true }));
    function setApart(percent, { keep = false } = {}) {
      percent = P.clamp(Math.round(percent), 0, 100);
      if (percent) readyPieces();
      pieces.to = percent / 100;
      apartRange.value = percent;
      apartRange.style.setProperty("--k", `${percent}%`);
      pressed(tool.apart, percent > 0 || keep);
      apartRange.hidden = !(percent > 0 || keep);
      options();
      transport?.();
      dials.get("apart")?.put(percent);
      if (looks.focus) aimAt({ ...goal });
      else aimAt({ dir: firstView ? wayNow() : home.dir, what: () => sight(content()) });
    }
    /** The tool's own cut: where it is going, which side, and how far. */
    const saw = { c: null, side: null, k: 0, to: 0, on: false };
    const cutSides = make("div", "sides3d");
    function sideButtons() {
      cutSides.replaceChildren(...Object.keys(CUT_SIDES).map((s) => {
        const b = press("side3d", WORDS.side[s], () => setCut(Math.max(saw.to * 100, 50), s));
        b.setAttribute("aria-pressed", String(s === saw.side));
        return b;
      }));
    }
    /**
     * The side to open it from when nobody has said one: the front, unless clearly more parts show from another. A volcano that is
     * cut in half already has nothing left in front.
     */
    function openSide() {
      const all = [...parts.values()].filter((p) => isPiece(p) && shown(p.object));
      if (all.length < 4) return "front";
      const { centre, radius: r } = census.whole;
      const w = 160, px = new Uint8Array(w * w * 4), target = lookTarget(w, w);
      const cam = new THREE.OrthographicCamera(-r, r, r, -r, 0, r * 4);
      const count = {};
      saw.c.on = true;
      for (const [side, way] of Object.entries(CUT_FROM)) {
        saw.c.turn(CUT_SIDES[side]);
        saw.c.depth = 0.5;
        cam.position.set(...way).setLength(r * 2).add(centre);
        cam.lookAt(centre);
        cam.updateMatrixWorld();
        const { who } = drawPieces(all, cam, target);
        renderer.readRenderTargetPixels(target, 0, 0, w, w, px);
        const seen = all.map(() => 0);
        for (let i = 0; i < px.length; i += 4) for (const p of who(px, i)) seen[p]++;
        count[side] = seen.filter((n) => n > 12).length;
      }
      target.dispose();
      saw.c.on = false;
      const best = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
      const side = count[best] > count.front * 1.5 ? best : "front";
      saw.c.turn(CUT_SIDES[side]);
      return side;
    }
    function setCut(percent, side) {
      percent = P.clamp(Math.round(percent), 0, 100);
      if (percent && !saw.c) {
        const targets = models.length === 1 && explorer?.model ? [models[0].fit] : content();
        saw.c = makeCut(targets, { normal: CUT_SIDES[side ?? "front"], on: false });
        saw.side = side ?? openSide();
      }
      side ??= saw.side;
      const turned = side !== saw.side;
      if (turned) {
        saw.side = side;
        saw.c?.turn(CUT_SIDES[side]);
        saw.k = 0;
      }
      const opens = percent > 0 && !saw.on;
      saw.on = percent > 0;
      saw.to = percent / 100;
      pressed(tool.cut, saw.on);
      cutSides.hidden = !saw.on;
      sideButtons();
      options();
      dials.get("cut")?.put(percent);
      if (looks.focus) return changed();
      if (opens || turned) {
        aimAt({ dir: new THREE.Vector3(...CUT_FROM[side]), what: () => eightCorners(leftBy(saw.c, percent / 100)) });
      } else if (!saw.on) wholeView();
      changed();
    }
    /** The box of what a cut this deep leaves of the thing: what the camera has to keep in sight. */
    function leftBy(c, k) {
      const b = solidOf(c.targets);
      const axis = ["x", "y", "z"].find((a) => c.normal[a] > 0.9);
      if (axis) b.max[axis] -= k * (b.max[axis] - b.min[axis]);
      return b;
    }
    function stepSaw(dt) {
      if (!saw.c) return false;
      const d = saw.to - saw.k;
      const moving = Math.abs(d) > 0.0005;
      saw.k = moving ? saw.k + d * (1 - Math.exp(-dt * (saw.held ? 40 : 8))) : saw.to;
      saw.c.on = saw.k > 0.0005 || saw.on;
      if (saw.c.on) saw.c.depth = saw.k;
      return moving;
    }
    const options = () => {
      const was = optionRow.hidden;
      optionRow.replaceChildren(...[apartRange, cutSides].filter((el) => !el.hidden && el.childElementCount + (el === apartRange ? 1 : 0)));
      optionRow.hidden = !optionRow.childElementCount;
      fitTools();
      seatCard();
      if (was !== optionRow.hidden) reframe();
    };
    apartRange.hidden = true;
    cutSides.hidden = true;

    // The handle on the cut itself: it sits on the edge of the plane and is pulled the way the plane goes.
    grip.type = "button";
    grip.append(icon("grip"));
    grip.setAttribute("role", "slider");
    grip.setAttribute("aria-label", WORDS.cutHandle);
    grip.setAttribute("aria-valuemin", "0");
    grip.setAttribute("aria-valuemax", "100");
    let pull = null;
    grip.addEventListener("pointerdown", (e) => {
      if (!host.interactive || e.button !== 0) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      grip.focus({ preventScroll: true });
      pull = { id: e.pointerId, x: e.clientX, y: e.clientY, k: saw.to, way: { ...sheet.way } };
      saw.held = true;
      grip.classList.add("held");
    });
    grip.addEventListener("pointermove", (e) => {
      if (!pull || e.pointerId !== pull.id) return;
      const { way } = pull;
      const by = ((e.clientX - pull.x) * way.x + (e.clientY - pull.y) * way.y) / Math.max(1, way.x ** 2 + way.y ** 2);
      setCutTo(pull.k - by);
    });
    const letGo = (e) => {
      if (!pull || e.pointerId !== pull.id) return;
      pull = null;
      saw.held = false;
      grip.classList.remove("held");
    };
    grip.addEventListener("pointerup", letGo);
    grip.addEventListener("pointercancel", letGo);
    grip.addEventListener("keydown", (e) => {
      const by = { ArrowLeft: 2, ArrowDown: 2, ArrowRight: -2, ArrowUp: -2, PageDown: 10, PageUp: -10 }[e.key];
      if (!by || !host.interactive) return;
      e.preventDefault();
      setCutTo(saw.to + by / 100);
    });
    function setCutTo(k) {
      saw.to = P.clamp(k, 0.02, 0.98);
      dials.get("cut")?.put(Math.round(saw.to * 100));
      grip.setAttribute("aria-valuenow", String(Math.round(saw.to * 100)));
      changed();
    }
    /** Which way the handle is pulled, in pixels for the whole of the thing, and where it stands. */
    const sheet = { way: { x: 0, y: -100 }, at: { x: 0, y: 0 } };
    /** Draws the plane's edge and puts the handle on it. */
    function placeGrip() {
      const on = !!saw.c && saw.on && !practice.on;
      grip.hidden = !on;
      frameOfCut.classList.toggle("gone", !on);
      if (!on) return;
      const c = saw.c;
      const b = solidOf(c.targets);
      const [lo, hi] = c.span();
      const n = c.normal;
      const up = Math.abs(n.y) > 0.9 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0);
      const right = new THREE.Vector3().crossVectors(up, n).normalize();
      const mid = b.getCenter(new THREE.Vector3());
      const half = b.getSize(new THREE.Vector3()).multiplyScalar(0.5);
      const reach = (v) => (Math.abs(v.x) * half.x + Math.abs(v.y) * half.y + Math.abs(v.z) * half.z) * 1.08;
      const on_ = mid.clone().addScaledVector(n, c.at - n.dot(mid));
      const at = (x, y) => on_.clone().addScaledVector(right, x * reach(right)).addScaledVector(up, y * reach(up));
      const edge = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => screenAt(at(x, y)));
      frameOfCut.setAttribute("d", `M${edge.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("L")}Z`);
      // On the side of the plane nearest the viewer, half way up it.
      const sides_ = [at(1, 0), at(-1, 0)];
      const h = sides_.sort((p, q) => p.distanceToSquared(camera.position) - q.distanceToSquared(camera.position))[0];
      const s = screenAt(h), c0 = screenAt(on_), t = screenAt(h.clone().addScaledVector(n, (hi - lo) * 0.25));
      let way = { x: (t.x - s.x) * 4, y: (t.y - s.y) * 4 };
      // Seen head-on the plane comes straight at the viewer, so the way it goes is short for how long it is: then down is into the thing.
      const across = screenAt(h.clone().addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), (hi - lo) * 0.25));
      if (Math.hypot(way.x, way.y) < 0.3 * 4 * Math.hypot(across.x - s.x, across.y - s.y)) way = { x: 0, y: size.h * 0.6 * -1 };
      sheet.way = way;
      const rem = host.rem();
      const room = roomLeft(false);
      // Just outside the edge, so it doesn't lie on what the cut shows.
      const far = Math.hypot(s.x - c0.x, s.y - c0.y) || 1;
      const x = s.x + ((s.x - c0.x) / far) * 1.25 * rem, y = s.y + ((s.y - c0.y) / far) * 1.25 * rem;
      sheet.at = { x: P.clamp(x, room.l + 0.6 * rem, size.w - room.r - 0.6 * rem), y: P.clamp(y, room.t + 0.6 * rem, size.h - room.b - rem) };
      grip.style.transform = `translate(${sheet.at.x.toFixed(1)}px, ${sheet.at.y.toFixed(1)}px) translate(-50%, -50%) rotate(${((Math.atan2(way.y, way.x) * 180) / Math.PI).toFixed(1)}deg)`;
    }

    /* the list */

    function showList(on) {
      index.hidden = !on;
      pressed(tool.parts, on);
    }
    function toggleList(on = index.hidden) {
      if (on && !both() && !card.hidden) lookAt(null);
      showList(on);
      changed();
      reframe();
    }
    function buildList() {
      rows.clear();
      index.replaceChildren(...explorer.parts.map((p) => {
        const b = press("row3d", p.label, () => {
          lookAt(looks.focus === p ? null : p);
        });
        tex(b.firstChild, p.label);
        b.setAttribute("role", "listitem");
        b.addEventListener("pointerenter", () => setHover(p));
        b.addEventListener("pointerleave", () => setHover(null));
        b.addEventListener("focus", () => setHover(p));
        b.addEventListener("blur", () => setHover(null));
        rows.set(p.name, b);
        return b;
      }));
    }

    /* the walk */

    const step = { n: 0, dial: null };
    /** One step of the walk: what it says, and the whole stage as it wants it, whatever it was before. 0 is the whole, before the walk. */
    function goTo(n) {
      const all = explorer?.tour ?? [];
      n = P.clamp(Math.round(n), 0, all.length);
      if (practice.on) endPractice();
      if (n === 0) return lookAt(null);
      const s = all[n - 1];
      step.n = n;
      step.dial?.put(n);
      takeCensus();
      Object.assign(looks, { focus: null, through: false });
      const last = n === all.length;
      openCard(
        heading(s.title),
        said(s.text ?? s.part?.about),
        make("div", "far", ...all.map((_, i) => make("i", i + 1 < n ? "done" : i + 1 === n ? "now" : null))),
        make("nav", null,
          n > 1 && press("btn quiet", WORDS.back, () => goTo(n - 1)),
          press("btn", !last ? WORDS.next : explorer.practice.length ? WORDS.findNow : WORDS.done, () => (!last ? goTo(n + 1) : explorer.practice.length ? startPractice() : goTo(0)))),
      );
      for (const [name, row] of rows) row.classList.toggle("on", name === s.part?.name);
      setTools({ xray: s.xray === true, apart: s.apart ?? 0, cut: s.cut ?? 0, side: s.side });
      if (flows.length) {
        showFlow(s.flow?.name ?? null);
        if (!s.flow) for (const f of flows) f.on = f.always && f.wanted;
        clock.playing = !!s.flow;
        if (s.flow) clock.k = 0;
        transport?.();
      }
      if (s.part) {
        lookAt(s.part, { say: false });
        step.n = n;
      } else {
        partState(null);
        aimAt({ dir: s.view ? new THREE.Vector3(...VIEWS[s.view]) : s.cut ? new THREE.Vector3(...CUT_FROM[saw.side]) : (home?.dir ?? wayNow()).clone(), what: () => (s.cut && saw.c ? eightCorners(leftBy(saw.c, s.cut / 100)) : sight(content())) });
      }
      if (s.part && s.view) aimAt({ ...goal, dir: new THREE.Vector3(...VIEWS[s.view]) });
    }
    function setTools({ xray = false, apart = 0, cut: open = 0, side }) {
      if (looks.xray !== xray) setXray(xray);
      if (Math.round(pieces.to * 100) !== apart && explorer?.loose) setApart(apart);
      if (Math.round((saw.on ? saw.to : 0) * 100) !== open || (open && side && side !== saw.side)) setCut(open, side);
    }
    const resetTools = () => setTools({});

    /* the transport: whatever happens over time */

    function buildTransport() {
      const time = make("input", "range3d time3d");
      Object.assign(time, { type: "range", min: 0, max: 1000, step: 1, value: 0 });
      time.setAttribute("aria-label", WORDS.time);
      const where = make("span", "where3d");
      const play = press("step3d play", WORDS.play, () => {
        clock.to = null;
        clock.rounds = Infinity; // theirs: it goes on until they stop it
        clock.playing = !clock.playing;
        refresh();
      }, { sign: "play", quietly: true });
      const next = press("step3d", WORDS.stop, () => nextStop(), { sign: "stop", quietly: true });
      let fast = 0;
      const speed = press("speed3d", "1×", () => {
        fast = (fast + 1) % SPEEDS.length;
        clock.speed = SPEEDS[fast];
        refresh();
      });
      const ticks = make("span", "ticks3d");
      const track = make("span", "track3d", ticks, time);
      const keys = make("span", "keys3d");
      time.addEventListener("input", () => {
        clock.to = null;
        clock.playing = false;
        clock.k = Math.min(0.9999, Number(time.value) / 1000);
        refresh();
        changed();
      });
      function nextStop() {
        clock.playing = false;
        const s = clock.stops.find((x) => x.at > clock.k + 0.012) ?? null;
        if (clock.stops.length && !s) clock.k = 0;
        clock.to = s?.at ?? (clock.stops.length ? clock.stops[0].at : Math.min(0.9999, Math.floor(clock.k * 10 + 1.001) / 10));
        refresh();
      }
      let drawn = "";
      function refresh() {
        const hide_ = !clock.on || !alive() || practice.on;
        if (playRow.hidden !== hide_) {
          playRow.hidden = hide_;
          fitTools();
          seatCard();
          reframe();
        }
        play.replaceChild(icon(clock.playing ? "pause" : "play"), play.firstChild);
        play.setAttribute("aria-label", clock.playing ? WORDS.pause : WORDS.play);
        play.title = play.getAttribute("aria-label");
        speed.firstChild.textContent = { 1: "1×", 0.5: "½×", 0.25: "¼×" }[clock.speed];
        speed.setAttribute("aria-label", WORDS.speed(speed.textContent));
        const stops = JSON.stringify(clock.stops.map((s) => s.at));
        if (stops !== drawn) {
          drawn = stops;
          ticks.replaceChildren(...clock.stops.map((s) => {
            const i = make("i");
            i.style.left = `${s.at * 100}%`;
            return i;
          }));
        }
        const several = flows.length > 1 && flows.filter((f) => f.on).length > 1;
        const legend = flows.filter((f) => f.on || !several);
        // Things of the same name share it: three rays of light are three colours and one word.
        const named = new Map();
        for (const f of flows.length ? (several ? flows : legend.filter((x) => x.on)) : []) named.set(f.label, [...(named.get(f.label) ?? []), f]);
        keys.classList.toggle("many", named.size > 2);
        keys.replaceChildren(...[...named].map(([text, of]) => {
          const w = make("span");
          tex(w, text);
          return make("span", "key3d", ...of.map((f) => {
            const i = make("i");
            i.style.background = `#${color(f.color).getHexString()}`;
            return i;
          }), w);
        }));
        dials.get("playing")?.put(clock.playing);
        tick();
      }
      function tick() {
        time.value = Math.round(clock.k * 1000);
        time.style.setProperty("--k", `${clock.k * 100}%`);
        const s = stopNow();
        if (where.textContent !== (s?.label ?? "")) {
          tex(where, s?.label ?? "");
          if (clock.stops.length) kitState({ stop: s?.label ?? "" });
        }
        dials.get("time")?.put(clock.playing ? Math.round(clock.k * 20) * 5 : Math.round(clock.k * 100));
      }
      // What he can do with it: play, stop, and take it to a point on its way.
      dial("time", 0, (x) => {
        clock.playing = false;
        clock.to = P.clamp(x / 100, 0, 0.9999);
        refresh();
      });
      dial("playing", clock.playing, (on) => {
        clock.to = null;
        clock.rounds = Infinity;
        clock.playing = on;
        refresh();
      });
      transport = refresh;
      transport.tick = tick;
      transport.next = nextStop;
      playRow.replaceChildren(play, next, make("span", "way3d", make("span", "says3d", keys, where), track), speed);
      refresh();
    }

    /* ---------- the practice: find the part ---------- */

    const practice = { on: false, i: 0, asked: null, tries: 0, first: 0, missed: [], state: "off" };
    function tellPractice(more = {}) {
      const { on, asked: p, tries, first, missed, i, state } = practice;
      kitState({ asked: on && p ? p.label : "nothing", tries, found: Math.min(explorer.practice.length, i + (state === "right" ? 1 : 0)), first_try: first, missed: missed.length ? missed.map((m) => m.label).join(", ") : "none", ...more });
    }
    function startPractice() {
      const all = explorer?.practice ?? [];
      if (!all.length) return;
      resetTools();
      closeCard();
      showList(false);
      Object.assign(looks, { focus: null, through: false, hover: null });
      partState(null);
      if (flows.length) {
        clock.playing = false;
        for (const f of flows) f.on = false;
      }
      Object.assign(practice, { on: true, i: 0, first: 0, missed: [], state: "asking" });
      hud.classList.add("practising");
      // What lies inside can only be tapped once it is out, or seen through what is round it.
      practice.through = false;
      if (explorer.hidden.size) {
        if (explorer.loose) readyPieces();
        if (explorer.loose && !all.some((q) => pieces.spaces.has(q.part))) setApart(100);
        else practice.through = true;
      }
      if (practice.through) setXray(true);
      toScene();
      askNow();
      transport?.();
      wholeView();
    }
    function askNow() {
      const it = explorer.practice[practice.i];
      Object.assign(practice, { asked: it.part, tries: 0, state: "asking", wrong: false });
      looks.verdict = null;
      looks.focus = null;
      looks.through = false;
      tellPractice();
      drawAsk();
    }
    const bars = () => make("div", "far", ...explorer.practice.map((x, i) => make("i", i < practice.i || (i === practice.i && practice.state === "right") ? (practice.missed.includes(x.part) ? "missed" : "done") : i === practice.i ? "now" : null)));
    /** What the try hit, by name and what it does; `miss` says that it was their tap that hit it. */
    function reply(kind, name, text, ...buttons) {
      const p = make("p", `said ${kind}`);
      if (name) {
        const b = make("b");
        tex(b, name);
        p.append(...(kind === "miss" ? [`${WORDS.miss} `] : []), b, /[\u3000-\u9fff]$/.test(name) ? "。" : /[.!?…]$/.test(name) ? " " : ". ");
      }
      const t = make("span");
      tex(t, text ?? "");
      p.append(t);
      return make("div", "reply3d come", p, ...buttons.filter(Boolean));
    }
    function drawAsk(reply_ = null) {
      const it = explorer.practice[practice.i];
      const q = make("h2"), words = make("span");
      tex(words, it.ask ?? it.part.label);
      // A question runs on into what to do; a name alone needs that said first.
      if (it.ask) q.append(words, " ", make("span", "quiet3d", WORDS.tapIt));
      else q.append(words);
      ask.replaceChildren(make("div", "q3d", make("div", "words3d", !it.ask && make("span", "quiet3d", WORDS.tap), q, make("span", "quiet3d keys3dhint", WORDS.byKeys)), bars(), press("close3d", WORDS.close, () => { endPractice(); lookAt(null); }, { sign: "close", quietly: true })));
      ask.hidden = false;
      answer.replaceChildren(...(reply_ ? [reply_] : []));
      answer.hidden = !reply_;
      fitWord(q);
      placeVerdict();
      reframe();
    }
    /** The name of what they tapped, beside it like any other, in the colour of how it went. */
    let tag = null;
    function placeVerdict() {
      const v = looks.verdict;
      if (!v) return void (tag && (tag.wanted = false));
      tag ??= addLabel({ parent: scene, side: true, kit: true });
      const p = v.part;
      tag.obj.position.copy(p.path ? p.path.at(0.5) : pinOf(p));
      tag.say(p.label);
      tag.wanted = true;
      tag.el.classList.toggle("good", v.kind === "good");
      tag.el.classList.toggle("miss", v.kind === "miss");
      tag.el.classList.toggle("shown", v.kind === "shown");
      changed();
    }
    /**
     * Going through the parts by keys: the ones that show now, with where each does. A piece counts where most of it can be seen,
     * a place where its pin would stand.
     */
    function inReach() {
      const some = [...parts.values()].filter((p) => !p.path && shown(p.object) && !isGone(p));
      const solid = some.filter(isPiece);
      const out = [];
      if (solid.length) {
        const w = LOOK_PX, h = Math.max(20, Math.round((LOOK_PX * size.h) / Math.max(1, size.w)));
        const target = lookTarget(w, h), px = new Uint8Array(w * h * 4);
        const { who } = drawPieces(solid, camera, target);
        renderer.readRenderTargetPixels(target, 0, 0, w, h, px);
        target.dispose();
        const sum = solid.map(() => [0, 0, 0]);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          for (const p of who(px, (y * w + x) * 4)) for (const [i, n] of [x + 0.5, h - y - 0.5, 1].entries()) sum[p][i] += n;
        }
        solid.forEach((p, i) => { if (sum[i][2]) out.push({ p, x: (sum[i][0] / sum[i][2] / w) * size.w, y: (sum[i][1] / sum[i][2] / h) * size.h }); });
        // Too thin for this small picture, but asked for: it stands where its middle is.
        if (practice.asked && isPiece(practice.asked) && !out.some((o) => o.p === practice.asked)) out.push({ p: practice.asked, ...screenAt(middleOf(practice.asked)) });
      }
      const slack = census.whole.radius * 0.12;
      for (const p of some) {
        if (isPiece(p)) continue;
        const at = middleOf(p), s = screenAt(at);
        if (!s.front || (p.model && cutAway(p.anchor, at))) continue;
        const r = canvas.getBoundingClientRect();
        const first = under(s.x + r.left, s.y + r.top)[0];
        if (p === practice.asked || practice.through || !first || camera.position.distanceTo(at) <= first.distance + slack) out.push({ p, x: s.x, y: s.y });
      }
      return out;
    }
    /** To the nearest part that way on the stage: straight ahead counts more than off to the side. */
    function stepPart([dx, dy]) {
      const all = inReach();
      const now = looks.hover ?? looks.verdict?.part; // after a miss it goes on from there
      const from = all.find((s) => s.p === now) ?? { x: size.w / 2, y: size.h / 2 };
      const there = all.filter((s) => s.p !== now)
        .map((s) => ({ s, on: (s.x - from.x) * dx + (s.y - from.y) * dy, off: Math.abs((s.x - from.x) * dy) + Math.abs((s.y - from.y) * dx) }))
        .filter((c) => c.on > 1 || !from.p).sort((a, b) => (from.p ? a.on + 2 * a.off - b.on - 2 * b.off : Math.hypot(a.on, a.off) - Math.hypot(b.on, b.off)))[0];
      if (there) setHover(there.s.p, true);
    }
    const tryPart = (x, y) => practice.state === "asking" && tryThis(pick(x, y, practice.asked, practice.through));
    function tryThis(hit) {
      const it = explorer.practice[practice.i];
      if (!hit) {
        looks.verdict = null;
        return drawAsk(reply("", null, WORDS.nothing));
      }
      tapped = hit.part.name;
      // This try, for what they know. Asked for by its name alone, a part can only be found on the model, so that isn't kept.
      if (it.ask) host.tried(`find${it.n}`, { picked: hit.part.label, right: hit.part === it.part });
      if (hit.part === it.part) return foundIt(true);
      practice.tries++;
      practice.wrong = true;
      if (!practice.missed.includes(it.part)) practice.missed.push(it.part);
      looks.verdict = { part: hit.part, colour: MISS, kind: "miss" };
      looks.hover = null;
      tellPractice({ tapped: hit.part.label });
      // What they did tap, and what it is: a miss teaches a part too.
      drawAsk(reply("miss", hit.part.label, hit.part.about ?? "", practice.tries >= 2 && press("btn quiet", WORDS.show, () => foundIt(false))));
      if (practice.tries === 2) host.mark("practice_stuck");
    }
    function foundIt(byThem) {
      const it = explorer.practice[practice.i];
      if (byThem && !practice.tries) practice.first++;
      if (!byThem && !practice.missed.includes(it.part)) practice.missed.push(it.part);
      practice.state = "right";
      looks.verdict = { part: it.part, colour: byThem ? GOOD : YOU, kind: byThem ? "good" : "shown" };
      looks.hover = null;
      tellPractice({ tapped: it.part.label });
      const last = practice.i === explorer.practice.length - 1;
      const on = press("btn", WORDS.next, () => {
        if (last) return overview();
        toScene(); // on to the next one by keys, as by hand
        practice.i++;
        const near = goal?.near;
        askNow();
        if (near) wholeView();
      });
      // Its question named what it does, so the answer gives its name; and the other way round.
      drawAsk(reply(byThem ? "good" : "him", it.part.label, it.why ?? it.part.about ?? "", on));
      if (!byThem) aimAt({ near: true, dir: wayTo(it.part), what: () => cornersFor(it.part).concat(census.corners), distance: 1 });
      if (document.hasFocus()) on.focus({ preventScroll: true });
    }
    function overview() {
      const of = explorer.practice.length;
      Object.assign(practice, { state: "over", asked: null, i: of });
      looks.verdict = null;
      tellPractice({ asked: "nothing" });
      const h = make("h2", null, WORDS.score(practice.first, of));
      const missed = practice.missed.map((p) => press("btn quiet", p.label, () => { endPractice(); lookAt(p); }));
      ask.replaceChildren(
        make("div", "q3d", make("div", "words3d", h), bars(), press("close3d", WORDS.close, () => { endPractice(); lookAt(null); }, { sign: "close", quietly: true })),
      );
      answer.hidden = false;
      answer.replaceChildren(
        make("div", "after3d come",
          missed.length > 0 && make("span", "quiet3d", WORDS.look), ...missed,
          make("span", "gap3d"), press("btn quiet", WORDS.again, () => startPractice()), press("btn", WORDS.done, () => { endPractice(); lookAt(null); })),
      );
      placeVerdict();
      host.mark("practice_done");
      wholeView();
    }
    function endPractice() {
      if (!practice.on) return;
      Object.assign(practice, { on: false, state: "off", asked: null });
      if (ask.contains(document.activeElement) || answer.contains(document.activeElement)) toScene();
      looks.verdict = null;
      placeVerdict();
      ask.hidden = answer.hidden = true;
      hud.classList.remove("practising");
      resetTools();
      restFlows();
      transport?.();
      tellPractice();
    }

    /* ---------- putting it together, once the scene is there ---------- */

    /** The model `explore` names, before the script runs. */
    function makeAsked() {
      if (!asked?.model) return;
      const fit = model(asked.model, { size: 2, ...(asked.material && { material: asked.material }), ...(asked.color && { color: asked.color, material: asked.material ?? "plate" }) });
      waiting.set(asked.model, fit);
      view(asked.view ?? "three-quarter");
    }
    const prepared = assetsIn.then(makeAsked);
    /** The part a loosely written name means: of the parts there are, then of the models'. */
    function findPart(name) {
      const own = nameLike(name, [...parts.keys()], (n) => parts.get(n).label);
      if (own) return parts.get(own);
      for (const m of models) {
        const all = { ...m.parts.points, ...m.parts.paths };
        const n = nameLike(name, Object.keys(all), (x) => all[x].label);
        if (n) return part(n);
      }
      console.warn(`explore: there is no part "${name}"${parts.size || models.length ? `; there are ${[...new Set([...parts.keys(), ...models.flatMap((m) => Object.keys(m.parts.points))])].join(", ")}` : ""}.`);
      return null;
    }
    const findPath = (name) => {
      for (const m of models) {
        const n = nameLike(name, Object.keys(m.parts.paths), (x) => m.parts.paths[x].label);
        if (n) return m.fit.path(n);
      }
      console.warn(`explore: there is no path "${name}"; there are ${models.flatMap((m) => Object.keys(m.parts.paths)).join(", ") || "none"}.`);
      return null;
    };
    function setUp() {
      exploring = !!asked || models.length > 0;
      if (!exploring) return foot.remove();
      kitState({ part: "none" });
      const listOf = (names) => names.map(findPart).filter((p, i, all) => p && !p.path && all.indexOf(p) === i);
      // The parts in the order the lab names them; otherwise all there are.
      for (const p of asked?.parts ?? []) {
        const found = findPart(p.name);
        if (found) Object.assign(found, { ...(p.label && { label: p.label }), ...(p.about && { about: p.about }) });
      }
      const all = asked?.parts?.length ? listOf(asked.parts.map((p) => p.name)) : [...new Set([...models.flatMap((m) => m.fit.points.map((n) => m.fit.part(n))), ...[...parts.values()].filter((p) => !p.path)])];
      explorer = {
        model: asked?.model ?? null,
        parts: all,
        tour: (asked?.tour ?? []).map((s) => ({ ...s, part: s.look ? findPart(s.look) : null, flow: s.flow ? findPath(s.flow) : null })),
        practice: practiceOf(asked?.practice, findPart),
        loose: false,
      };
      explorer.loose = loose().length > 1;
      explorer.hidden = hiddenOf(explorer.practice.map((q) => q.part));
      for (const f of asked?.flows ?? []) {
        const p = findPath(f.path);
        if (p) flow(p, { label: f.label ?? undefined, color: f.color ?? undefined, seconds: f.seconds ?? undefined });
      }
      explorer.stops = clock.stops;
      if (flows.some((f) => f.on)) clock.playing = true;
      // What only a step of the walk shows waits for it.
      for (const s of explorer.tour) {
        if (!s.flow || flows.some((f) => f.path === s.flow)) continue;
        flow(s.flow);
        Object.assign(flows.at(-1), { on: false, always: false });
      }
      if (asked) for (const p of explorer.parts) if (!labels.some((l) => l.owner?.name === p.name)) addLabel({ parent: p.anchor, owner: p, text: p.label, side: true });

      const use = asked?.tools ?? ["parts", "xray", "apart", "cut"];
      const solid = census.meshes.some((x) => x.isMesh && !x.userData.kitSeeThrough);
      if (use.includes("parts") && explorer.parts.length > 2) {
        tool.parts = toolButton("parts", WORDS.parts, (on) => toggleList(on));
        buildList();
      }
      if (use.includes("xray") && solid) tool.xray = toolButton("xray", WORDS.xray, setXray);
      if (use.includes("apart") && explorer.loose) tool.apart = toolButton("apart", WORDS.apart, (on) => setApart(on ? 100 : 0));
      if (use.includes("cut") && solid && !cuts.length) tool.cut = toolButton("cut", WORDS.cut, (on) => setCut(on ? 50 : 0));
      bar.hidden = !tools.childElementCount;
      if (explorer.tour.length) ways.append(press("btn", WORDS.walk, () => goTo(1)));
      if (explorer.practice.length) ways.append(press(`btn ${explorer.tour.length ? "quiet" : ""}`, WORDS.find, () => startPractice()));
      ways.hidden = !ways.childElementCount;
      tray.hidden = bar.hidden && ways.hidden && !clock.on;

      if (solid) dial("xray", false, setXray);
      if (explorer.loose) dial("apart", 0, (x) => setApart(x));
      if (solid && !cuts.length) dial("cut", 0, (x) => setCut(x));
      if (explorer.tour.length) step.dial = dial("step", 0, goTo);
      if (explorer.practice.length) {
        host.marks(MARKS);
        kitState({ of: explorer.practice.length, tapped: "nothing" });
        tellPractice();
      }
      // What he can do with `call`: a look at a part, back to the whole, the practice.
      for (const id of kitButtons) {
        if (taken.has(id)) continue;
        const p = id.startsWith("look_") ? findPart(id.slice(5)) : null;
        const fn = id === "whole" ? () => lookAt(null) : id === "find" ? (explorer.practice.length ? startPractice : null) : p && (() => lookAt(p));
        if (fn) host.action(id, () => { fn(); lab.redraw(); });
      }
    }

    // Esc goes one step back: out of the practice, or from a part to the whole. Then it is the board's again.
    window.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !host.interactive || !(practice.on || looks.focus || !card.hidden || !index.hidden)) return;
      e.preventDefault();
      if (!index.hidden && !looks.focus && !practice.on && card.hidden) return toggleList(false);
      endPractice();
      lookAt(null);
    }, true);

    /* ---------- drawing ---------- */

    let stale = false;
    let frames = 0;
    let released = false;
    function layout() {
      const r = stage.getBoundingClientRect();
      const w = Math.max(1, Math.floor(r.width));
      const h = Math.max(1, Math.floor(r.height));
      if (w === size.w && h === size.h) return;
      size = { w, h };
      stage.classList.toggle("narrow", !wide());
      if (!index.hidden && !card.hidden && !both()) showList(false);
      fitTools();
      seatCard();
      renderer.setPixelRatio(Math.min(3, window.devicePixelRatio || 1, Math.max(1, Math.sqrt(MOST_PIXELS / (w * h)))));
      renderer.setSize(w, h, false);
      leads.setAttribute("viewBox", `0 0 ${w} ${h}`);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if (firstView) reframe(true);
      density();
    }
    /** The engraving's lines come out about LINE_PX apart at the lab's first view, whatever the size of the scene. */
    function density() {
      const d = camera.position.distanceTo(orbit.target) || 1;
      const unitPx = size.h / (2 * d * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
      shared.kitDensity.value = P.clamp(unitPx / LINE_PX, 0.5, 4000);
    }
    let lastTime = null;
    let lastDrawn = null;
    let underWay = false; // whether something was still moving when the last frame was drawn
    let castWas = "";
    let standsWas = "";
    /**
     * A control can make the thing bigger than the stage, or much smaller: then the camera makes room for it, unless the student
     * chose where to look from. Only when a control changed, so a planet on its way round doesn't pull the camera along.
     */
    let valuesWere = null;
    function keepInSight() {
      const now_ = JSON.stringify(lab.v);
      if (now_ === valuesWere) return;
      const first = valuesWere === null;
      valuesWere = now_;
      if (first || theirs || !goal || goal.exact || looks.focus || !census.corners.length) return;
      const o = whenThere(() => outline(sight(content())));
      const out = o.l < 0 || o.t < 0 || o.r > size.w || o.b > size.h - (foot.hidden ? 0 : foot.offsetHeight * 0.5);
      const small = Math.max((o.r - o.l) / size.w, (o.b - o.t) / size.h) < 0.4;
      if ((out || small) && !tween) aimAt(goal);
      else if (out || small) valuesWere = ""; // on its way already: looked at again once it is there
    }
    /**
     * What the picture depends on, as one number: where everything is, what it is made of, the light, the camera. A script's loop
     * goes on for as long as the lab is seen, and most of the time it changes nothing. null: a shader or a callback of the script's
     * own is in it, and what those do can't be known from here.
     */
    function pictureNow() {
      scene.updateMatrixWorld();
      camera.updateMatrixWorld();
      let sign = 0, known = true;
      const seen = new Set();
      const mix = (n) => { sign = (Math.imul(sign ^ (Math.round(n * 65536) | 0), 16777619) + 1) | 0; };
      const add = (v) => {
        if (typeof v === "number") mix(v);
        else if (typeof v === "boolean") mix(v ? 1 : 2);
        else if (!v || typeof v !== "object") return;
        else if (v.isTexture) for (const n of [v.id, v.version, v.offset.x, v.offset.y, v.repeat.x, v.repeat.y, v.rotation]) mix(n);
        else if (v.isPlane) [...v.normal.toArray(), v.constant].forEach(mix);
        else if (Array.isArray(v) || ArrayBuffer.isView(v)) for (const x of v) add(x);
        else if (typeof v.toArray === "function") v.toArray().forEach(mix);
      };
      const material = (m) => {
        if (seen.has(m)) return;
        seen.add(m);
        if (fxOf.has(m) ? fxOf.get(m).before : Object.hasOwn(m, "onBeforeCompile")) known = false;
        for (const k of Object.keys(m)) add(m[k]);
        for (const u of Object.values(m.uniforms ?? {})) add(u?.value);
      };
      const walk = (o) => {
        // What the kit put there itself changes only in a drawing, with the rest.
        if (!o.visible || o.userData.kitHelper || o.userData.kitSeeThrough) return;
        for (const n of [o.id, o.renderOrder, o.layers.mask]) mix(n);
        add(o.matrixWorld);
        if (Object.hasOwn(o, "onBeforeRender") || Object.hasOwn(o, "onAfterRender")) known = false;
        if (o.isLight) for (const k of ["color", "groundColor", "intensity", "distance", "angle", "penumbra", "decay"]) add(o[k]);
        if (o.geometry) {
          const g = o.geometry;
          for (const n of [g.id, g.drawRange.start, Math.min(g.drawRange.count, 1e9), g.index?.version ?? 0]) mix(n);
          for (const a of Object.values(g.attributes)) mix(a.version ?? a.data?.version ?? 0);
          for (const n of [o.count ?? 0, o.instanceMatrix?.version ?? 0, o.instanceColor?.version ?? 0]) mix(n);
          add(o.morphTargetInfluences);
        }
        if (o.material) list(o.material).forEach(material);
        for (const c of o.children) walk(c);
      };
      walk(scene);
      for (const v of [scene.background, scene.environment, scene.fog?.color, scene.fog?.near, scene.fog?.far, scene.fog?.density, camera.matrixWorld, camera.projectionMatrix]) add(v);
      return known ? sign : null;
    }
    let looping = false; // whether the lab has a loop that comes round by itself
    let pictured = null;
    // Frames the graphics haven't finished yet. A computer without a graphics card falls behind: the frames wait in a queue, the
    // model follows the hand seconds late, and the look at what shows (lookForPieces) stands at the end of that queue, so names
    // only came once everything had stood still for a while. The next frame waits until there is room.
    const inWork = [];
    const MOST_IN_WORK = 3; // with a graphics card no slower than without a limit: 60 frames a second
    function behind() {
      const gl = renderer.getContext();
      while (inWork.length && gl.clientWaitSync(inWork[0], 0, 0) !== gl.TIMEOUT_EXPIRED) gl.deleteSync(inWork.shift());
      return inWork.length >= MOST_IN_WORK;
    }
    function handedIn() {
      const gl = renderer.getContext();
      const done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (done) inWork.push(done); // none on a context that is lost
      gl.flush();
    }
    /** all: something asked for this drawing. Without it the lab's loop came round, and the scene is drawn only if it changed. */
    function render(time, all = true) {
      if (released) return;
      if (typeof time === "number") {
        const dt = lastTime === null ? 0 : Math.max(0, time - lastTime);
        lastTime = time;
        for (const m of models) m.mixer?.update(dt);
      }
      if (!host.visible) {
        stale = true;
        return;
      }
      stale = false;
      if (!all) {
        looping = true;
        if (!underWay && !touched && pictured !== null && pictureNow() === pictured) return;
      }
      if (behind()) return lab.redraw();
      touched = false;
      // The kit's own movements go by the clock on the wall; after a rest they start from one frame's worth, not from the rest. A
      // slow frame is no rest: a computer that draws two a second gets there in two steps, not in slow motion.
      const now = performance.now();
      const dt = !underWay ? 1 / 60 : Math.min(0.5, (now - lastDrawn) / 1000);
      lastDrawn = now;
      lookUnder();
      let moving = stepPieces(dt);
      moving = stepSaw(dt) || moving;
      takeCensus();
      if (firstView) keepInSight();
      moving = stepClock(dt) || moving;
      moving = stepLooks(dt) || moving;
      if (tween) {
        stepTween();
        moving = true;
      } else moving = orbit.update() || moving;
      placeLights();
      // What has stepped back throws no shadow on what they look at.
      let cast = "";
      for (const x of census.meshes) {
        if (!x.isMesh) continue;
        if (x.userData.kitGhosted !== undefined) x.castShadow = !x.userData.kitGhosted && casts(x);
        cast += x.castShadow ? "1" : "0";
      }
      const cutNow = activeCuts().map((c) => c.at.toFixed(5)).join();
      const light = `${cast}|${cutNow}|${key.position.toArray().map((n) => n.toFixed(4))}`;
      if (census.moved || light !== castWas) renderer.shadowMap.needsUpdate = true;
      castWas = light;
      stand.update(census.box, census.moved || !frames || cast !== standsWas);
      standsWas = cast;
      layFaces();
      renderer.render(scene, camera);
      placeGrip();
      placeRing();
      moving = placeLabels(dt) || moving;
      transport?.tick?.();
      canvas.dataset.frames = String(++frames);
      handedIn();
      if (looping) pictured = pictureNow();
      tellParts(moving);
      underWay = moving;
      if (moving) lab.redraw();
    }
    host.onVisible((seen) => {
      if (seen && stale) lab.redraw();
      if (!audio) return;
      if (seen && playing.size) audio.resume().catch(() => {});
      if (!seen) audio.suspend().catch(() => {});
    });
    host.onInteractive(() => changed());

    function release() {
      if (released) return;
      released = true;
      for (const s of playing) {
        try {
          s.stop();
        } catch {
          // over
        }
      }
      audio?.close().catch(() => {});
      renderer.dispose();
      renderer.forceContextLoss();
    }
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      if (!released) lab.die(new Error("The 3D view lost its graphics (WebGL) context. Too many 3D views may be open at once."));
    });
    window.addEventListener("pagehide", release);
    host.onFail(release);

    /* ---------- for the board ---------- */

    /** Where each part is in the frame, in CSS pixels: for him to point at by name. */
    function partRects() {
      const out = {};
      const r = canvas.getBoundingClientRect();
      for (const [name, p] of parts) {
        if (!shown(p.path ? p.path.object : p.object) || isGone(p)) continue;
        let box = null;
        if (p.path) box = p.path.points;
        else if (isPiece(p)) box = cornersOf([p.object]);
        const pts = (box?.length ? box : [middleOf(p)]).map(screenAt).filter((s) => s.front);
        if (!pts.length) continue;
        const pad = box?.length ? 0 : host.rem() * 0.6;
        const l = Math.min(...pts.map((s) => s.x)) - pad, t = Math.min(...pts.map((s) => s.y)) - pad;
        out[name] = { x: r.left + l, y: r.top + t, w: Math.max(...pts.map((s) => s.x)) + pad - l, h: Math.max(...pts.map((s) => s.y)) + pad - t };
      }
      return out;
    }
    /** The kit's own controls, by the names he sets them with. */
    const dialPlaces = () => ({ step: ways.firstElementChild, xray: tool.xray, apart: apartRange.isConnected ? apartRange : tool.apart, cut: grip.hidden ? tool.cut : grip, time: playRow.hidden ? null : playRow.querySelector(".track3d"), playing: playRow.hidden ? null : playRow.querySelector(".play") });
    // The lab tells the page where its own controls are, and the stage adds the parts of the scene and the kit's controls.
    const sendParts = host.parts;
    let ofPanel = {};
    let toldAt = -Infinity;
    host.parts = (rects) => {
      ofPanel = Object.fromEntries(Object.entries(rects ?? {}).filter(([name]) => name !== "drawing"));
      tellParts(false);
    };
    function tellParts(moving) {
      const now = performance.now();
      if (moving && now - toldAt < 600) return;
      toldAt = now;
      const own = {};
      for (const [name, el] of Object.entries(dialPlaces())) {
        const r = el?.isConnected && !el.hidden ? el.getBoundingClientRect() : null;
        if (r?.width) own[name] = { x: r.left, y: r.top, w: r.width, h: r.height };
      }
      sendParts({ ...ofPanel, ...own, ...partRects() });
    }
    /** What the stage itself knows: the last part tapped, the part looked at, and where the cuts are. */
    const state = () => ({ tapped, looking: looks.focus?.name ?? null, parts: [...parts.keys()], cuts: cuts.map((c) => (c.on ? c.at : null)) });

    /** ground(false): no stand under it. */
    const ground = (on = true) => {
      if (stand.on === on) return;
      stand.on = on;
      changed();
    };

    return {
      prepared,
      layout,
      render,
      partRects,
      state,
      /** After the script's top and the first drawing: a view if the script chose none, the kit's own bar, and whether there is anything to see. */
      empty() {
        const any = content().some((c) => {
          let found = false;
          c.traverse((x) => (found ||= x.isMesh || x.isPoints || x.isLine || x.isSprite));
          return found;
        });
        if (!any) return "The scene is empty. Make its objects at the top of the script: model('…'), box(…), ball(…), rod(…), or new THREE objects added with scene.add(…).";
        if (!firstView) view("three-quarter");
        // An error in here is the lab's, as one in its script is.
        lab.guarded(() => {
          takeCensus();
          setUp();
          faceParts();
          fitTools();
          if (clock.on) buildTransport();
          reframe(true);
        });
        density();
        lab.redraw();
        return null;
      },
      api: { THREE, scene, camera, orbit, view, look, ground, model, part, path, label, flow, process, material, paint, cut, sound, texture, tap, box, ball, rod, cone, gear, group, line, arrow, vec, color },
    };
  }

  window.widgetStage3d = stage3d;
})();
