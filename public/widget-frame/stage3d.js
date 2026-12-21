// The 3D stage of the lab kit (docs/design/widgets.md, "The insides"). A 3D lab is a lab: the same controls, readouts, clock,
// loop guard and failure reporting as a 2D one (lab.js), which hands this stage the room where the drawing would be. Here the
// script gets a three.js scene instead of the 2D shapes: our models and sounds by name, their parts and paths, labels pinned to
// 3D points, the house material, cutting with a plane, picking a part by tap, and three.js itself for anything else.
// lib/widgets/guide3d.ts tells the model how to write one: change the two together, and KIT_3D in lib/widgets/lab3d.ts.
//
// Nothing in the frame reaches the network: the page fetches the lab's assets and hands their bytes in (runtime.js, "assets").
// The scene is drawn only through the kit's clock, so it stands still when nobody can see it. One WebGL context per frame,
// released when the frame goes.
(() => {
  "use strict";
  const T = window.widgetThree;
  delete window.widgetThree;
  if (!T) return;
  const { THREE, GLTFLoader, OrbitControls, CSS2DRenderer, CSS2DObject, RoomEnvironment, RoundedBoxGeometry, meshopt } = T;
  const P = window.widgetPure;

  /** The most objects a lab's script may make: a script that makes them every frame is stopped before the page slows down. */
  const MAX_OBJECTS = 5000;
  /** A tap moves less than this, in CSS pixels, and is over within this many ms; a drag turns the scene instead. */
  const TAP_PX = 7;
  const TAP_MS = 650;
  /** A point part is picked when the tap is this close to it on the screen, in rem. */
  const NEAR_REM = 1.6;
  /** How long a change of view takes, in ms. */
  const VIEW_MS = 650;
  /** The engraving's lines, in CSS pixels apart at the lab's first view. */
  const LINE_PX = 3.6;
  const VIEWS = {
    front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0], top: [0, 1, 0.0001], bottom: [0, -1, 0.0001],
    "three-quarter": [0.72, 0.46, 1],
  };
  const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], "-x": [-1, 0, 0], "-y": [0, -1, 0], "-z": [0, 0, -1] };
  const THEME = { primary: "--primary", accent: "--accent", ink: "--text", text: "--text", muted: "--muted", bg: "--bg" };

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
    canvas.setAttribute("aria-label", `${spec.title}. Drag or use the arrow keys to turn it, + and - to come closer.`);
    const labelLayer = make("div", "labels3d");
    stage.append(canvas, labelLayer);

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    } catch {
      throw new Error("This browser couldn't start 3D here (WebGL is off or not available).");
    }
    renderer.localClippingEnabled = true;
    renderer.toneMapping = THREE.NeutralToneMapping;
    const labelRenderer = new CSS2DRenderer({ element: labelLayer });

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

    const scene = new THREE.Scene();
    scene.background = color("bg");
    const camera = new THREE.PerspectiveCamera(34, 1, 0.01, 2000);
    camera.position.set(2.4, 1.6, 3.4);
    const orbit = new OrbitControls(camera, canvas);
    orbit.enableDamping = true;
    orbit.dampingFactor = 0.14;
    orbit.enablePan = false;
    orbit.enabled = host.interactive;
    orbit.addEventListener("change", () => lab.redraw());
    host.onInteractive((on) => (orbit.enabled = on));

    // The lights follow the camera, so whichever way it's turned the side facing the student is lit and the form reads.
    const lights = new THREE.Group();
    lights.name = "kit lights";
    const hemi = new THREE.HemisphereLight(0xffffff, 0x8c867c, 0.7);
    const key = new THREE.DirectionalLight(0xffffff, 2.6);
    const fill = new THREE.DirectionalLight(0xffffff, 0.35);
    lights.add(hemi, key, key.target, fill, fill.target);
    scene.add(lights);
    const kitThings = new Set([lights]);
    function followLights() {
      const t = orbit.target;
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
      const r = camera.position.distanceTo(t);
      key.position.copy(camera.position).addScaledVector(right, -1.25 * r).addScaledVector(up, 1.05 * r);
      key.target.position.copy(t);
      fill.position.copy(camera.position).addScaledVector(right, 0.8 * r).addScaledVector(up, -0.2 * r);
      fill.target.position.copy(t);
    }

    /* ---------- the house materials ---------- */

    // "plate": the look of an engraved plate in an old atlas. Lines of ink follow the form (slices through the object, so they
    // stay on its surface as it turns), grow thicker where it is in shadow and cross where it is darkest, and the outline is
    // inked. Inside a cut, the section is hatched. Every 3D lab gets this look by name; no script writes a shader.
    const shared = { kitDensity: { value: 40 } };
    const PAPER = new THREE.Color("#f1e9d8");
    const INK = new THREE.Color("#2a2420");
    function plate(o = {}) {
      const tint = o.color === undefined ? null : color(o.color);
      const paper = tint ? PAPER.clone().lerp(tint, 0.62) : PAPER.clone();
      const ink = tint ? INK.clone().lerp(tint.clone().multiplyScalar(0.35), 0.4) : INK.clone();
      // reflectivity 0: the light that models bring (scene.environment) mustn't wash the engraving out.
      const m = new THREE.MeshLambertMaterial({ color: paper, reflectivity: 0, transparent: o.opacity !== undefined && o.opacity < 1, opacity: o.opacity ?? 1 });
      const own = {
        kitInk: { value: ink },
        kitSection: { value: tint ? tint.clone().multiplyScalar(0.55) : new THREE.Color("#8c4a3c") },
        kitAmount: { value: P.clamp(o.ink ?? 0.92, 0, 1) },
        kitA: { value: new THREE.Vector3(0.12, 1, 0.28).normalize() },
        kitB: { value: new THREE.Vector3(1, 0.18, -0.3).normalize() },
      };
      m.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, shared, own);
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
      };
      m.customProgramCacheKey = () => "kit-plate";
      m.userData.kit = "plate";
      return m;
    }
    const MATERIALS = {
      plate,
      /** Light of its own, for markers, targets and paths: it reads on any side. */
      glow: (o = {}) => Object.assign(new THREE.MeshBasicMaterial({ color: color(o.color, "accent"), transparent: o.opacity !== undefined, opacity: o.opacity ?? 1 }), { userData: { kit: "glow" } }),
      /** A clear shell to see into. */
      glass: (o = {}) => Object.assign(new THREE.MeshStandardMaterial({ color: color(o.color, "muted"), roughness: 0.15, metalness: 0, transparent: true, opacity: o.opacity ?? 0.22, depthWrite: false, side: THREE.DoubleSide }), { userData: { kit: "glass" } }),
    };
    const materialCache = new Map();
    function material(name = "plate", o = {}) {
      if (!Object.hasOwn(MATERIALS, name)) throw new Error(`material('${name}'): there is no material "${name}". The kit's are: ${Object.keys(MATERIALS).join(", ")}.`);
      const options = opts(o);
      const key = `${name}|${JSON.stringify(options)}`;
      if (!materialCache.has(key)) materialCache.set(key, MATERIALS[name](options));
      return materialCache.get(key);
    }
    const materialOf = (o, fallback = "plate") => (o.material instanceof THREE.Material ? o.material : material(typeof o.material === "string" ? o.material : fallback, o));

    /** Gives every mesh under `object` the material. A name is one of the kit's: paint(heart, 'plate', {color: '#b33'}). */
    function paint(object, m = "plate", o = {}) {
      const mat = m instanceof THREE.Material ? m : material(m, o);
      need(object, "paint()").traverse((x) => {
        if (x.isMesh) {
          x.material = mat;
          delete x.userData.kitOwn;
        }
      });
      return object;
    }

    /* ---------- numbers and things ---------- */

    const clamp01 = (k) => Math.min(1, Math.max(0, k));
    /**
     * The script changed something of the scene. Inside draw nothing more is needed, since the scene is drawn right after it;
     * asking for another pass from there would draw it again every frame, for ever, as a cut moved in draw did.
     */
    const changed = () => {
      if (lab.phase() !== "pass") lab.redraw();
    };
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

    const prepared = !wanted.length ? Promise.resolve() : new Promise((resolve, reject) => {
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

    /* ---------- models, parts and paths ---------- */

    const models = []; // the models in the scene, in the order the script made them
    let environment = null;
    /**
     * One of the lab's models, in the scene: as big as `o.size` across its longest side (2 if not given), centred on the
     * origin, or standing on y = 0 with `o.floor`. The same name again is another copy of it.
     */
    function model(name, o) {
      making("model()");
      o = opts(o);
      const m = handed.get(name);
      if (m?.kind !== "model") throw noAsset(name, "model", "model");
      if (!environment) {
        const pmrem = new THREE.PMREMGenerator(renderer);
        environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        pmrem.dispose();
      }
      const inner = m.used++ ? m.pristine.clone(true) : m.model;
      // A glTF model's own materials expect light from all around; the house materials have the kit's lights only.
      inner.traverse((x) => {
        if (x.isMesh) for (const mat of [x.material].flat()) if (mat.isMeshStandardMaterial && !mat.envMap) mat.envMap = environment;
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
      const p = {
        kitPart: true,
        name,
        label: fields.label ?? name.replace(/_/g, " "),
        about: fields.about ?? null,
        model: fields.model ?? null,
        object: fields.object,
        anchor: fields.anchor ?? fields.object,
        path: fields.path ?? null,
        at: () => (fields.path ? fields.path.at(0.5) : (fields.anchor ?? fields.object).getWorldPosition(new THREE.Vector3())),
        glow: (on = true, o) => glow(p, on, o),
      };
      parts.set(name, p);
      return p;
    }
    function partFrom(entry, name, call) {
      const point = entry.parts.points[name];
      if (point) {
        const anchor = anchorOf(entry, name, point.at);
        const node = point.node ? entry.inner.getObjectByName(point.node) : null;
        return makePart(name, { label: point.label, about: point.about, model: entry.fit, object: node ?? anchor, anchor });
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
     * part('gripper', object): names an object of the scene as a part. Either way he can point at it and the student tap it.
     */
    function part(name, thing) {
      if (typeof name !== "string" || !/^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(name)) throw new TypeError(`part() needs a name of letters, digits and _, such as 'left_ventricle', and got ${describe(name)}.`);
      if (thing !== undefined) {
        if (isPart(thing)) return makePart(name, { label: thing.label, about: thing.about, model: thing.model, object: thing.object, anchor: thing.anchor, path: thing.path });
        if (thing instanceof THREE.Object3D) return makePart(name, { object: thing, label: opts(thing.userData).label });
        const at = point(thing, `part('${name}', …)`);
        const a = new THREE.Object3D();
        a.userData.kitAnchor = true;
        a.position.copy(at);
        scene.add(a);
        return makePart(name, { object: a });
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
      const path = {
        name: fields.name ?? null,
        label: fields.label ?? fields.name ?? "path",
        about: fields.about ?? null,
        through: fields.through ?? [],
        closed,
        object: holder,
        points: curve.points.map((p) => space.localToWorld(p.clone())),
        /** Where it is at k: 0 the start, 1 the end; a closed path goes round again past 1. */
        at: (k) => space.localToWorld(curve.getPointAt(closed ? ((k % 1) + 1) % 1 : P.clamp(k, 0, 1))),
        /** Which way it goes at k. */
        toward: (k) => curve.getTangentAt(closed ? ((k % 1) + 1) % 1 : P.clamp(k, 0, 1)).transformDirection(space.matrixWorld),
        get length() { return curve.getLength() * scaleOf(); },
        /** Draws it once, as a tube. */
        line: (o) => {
          making("path.line()");
          o = opts(o);
          const width = (typeof o.width === "number" && o.width > 0 ? o.width : 0.012) / Math.max(1e-9, scaleOf());
          const m = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.min(600, curve.points.length * 12), width, 10, closed), materialOf(o, "glow"));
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
      if (!entry.pathCache.has(name)) entry.pathCache.set(name, makePath(def.points, def.closed, entry.inner, { name, label: def.label, about: def.about, through: def.through }));
      return entry.pathCache.get(name);
    }
    /** path('blood_flow'): a path from a model's parts file. path([[x, y, z], …], {closed}): one of the script's own. */
    function path(what, o) {
      o = opts(o);
      if (typeof what === "string") {
        const entry = models.find((m) => Object.hasOwn(m.parts.paths, what));
        if (entry) return pathFrom(entry, what, `path('${what}')`);
        const known = [...new Set(models.flatMap((m) => Object.keys(m.parts.paths)))];
        throw new Error(`path('${what}'): no model made so far has a path "${what}"${known.length ? `. They have: ${known.join(", ")}` : models.length ? ", and their parts files name none" : "; make the model first"}.`);
      }
      if (!Array.isArray(what) || what.length < 2) throw new TypeError(`path() needs a name from a parts file, or a list of at least 2 points, and got ${describe(what)}.`);
      making("path()");
      const pts = what.map((p, i) => point(p, `path(), point ${i + 1},`).toArray());
      return makePath(pts, o.closed === true, scene, { name: typeof o.name === "string" ? o.name : null, label: o.label });
    }

    /* ---------- lighting a part up ---------- */

    const glowing = new Map(); // part name → what to undo
    /** A material of its own for each mesh, so lighting one up or cutting it leaves the others as they are. */
    function copyMaterial(m) {
      const c = m.clone();
      // Material.copy leaves out the shader the house materials add.
      if (m.userData.kit === "plate") Object.assign(c, { onBeforeCompile: m.onBeforeCompile, customProgramCacheKey: m.customProgramCacheKey });
      return c;
    }
    function ownMaterials(object) {
      object.traverse((x) => {
        if (!x.isMesh || x.userData.kitOwn) return;
        x.material = Array.isArray(x.material) ? x.material.map(copyMaterial) : copyMaterial(x.material);
        x.userData.kitOwn = true;
      });
    }
    function glow(p, on, o) {
      const was = glowing.get(p.name);
      if (was) {
        was();
        glowing.delete(p.name);
      }
      if (!on) return changed();
      const c = color(opts(o).color, "accent");
      const target = p.path || p.object.userData.kitAnchor ? null : p.object;
      const meshes = [];
      if (target) {
        ownMaterials(target);
        target.traverse((x) => x.isMesh && meshes.push(x));
      }
      if (meshes.length) {
        const before = meshes.map((m) => [m, [m.material].flat().map((mat) => mat.emissive?.clone() ?? null)]);
        for (const m of meshes) for (const mat of [m.material].flat()) mat.emissive?.copy(c).multiplyScalar(0.55);
        glowing.set(p.name, () => before.forEach(([m, e]) => [m.material].flat().forEach((mat, i) => e[i] && mat.emissive?.copy(e[i]))));
      } else {
        // A point lights up as a small bright ball, a path as its line.
        const s = Math.max(0.01, sceneRadius() * 0.035);
        const dot = p.path ? p.path.line({ color: c, width: s * 0.3 }) : new THREE.Mesh(new THREE.SphereGeometry(s, 24, 12), new THREE.MeshBasicMaterial({ color: c, depthTest: false, transparent: true, opacity: 0.9 }));
        dot.renderOrder = 10;
        dot.userData.kitHelper = true;
        if (!p.path) p.anchor.add(dot);
        if (!p.path) dot.scale.setScalar(1 / Math.max(1e-9, p.anchor.getWorldScale(new THREE.Vector3()).x));
        glowing.set(p.name, () => dot.removeFromParent());
      }
      changed();
    }

    /* ---------- labels ---------- */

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
      const el = make("div", `label3d${o.size === "small" ? " small" : ""}`);
      const words = make("span", "words");
      tex(words, String(text ?? ""));
      el.append(words);
      if (o.color !== undefined) el.style.setProperty("--pin", `#${color(o.color).getHexString()}`);
      const obj = new CSS2DObject(el);
      obj.center.set(0.5, 1);
      if (owner?.path) obj.position.copy(owner.path.object.worldToLocal(owner.path.at(0.5)));
      parent.add(obj);
      const l = { obj, el, wanted: true, owner, size: null };
      labels.push(l);
      return {
        el,
        /** Where it is: for a label put at [x, y, z], its place in the scene; for one on an object or part, how far off it. */
        position: owner || at instanceof THREE.Object3D ? obj.position : parent.position,
        text: (s) => {
          tex(words, String(s ?? ""));
          l.size = null;
          return l;
        },
        show: (on = true) => {
          l.wanted = !!on;
          changed();
        },
        remove: () => {
          obj.removeFromParent();
          labels.splice(labels.indexOf(l), 1);
        },
      };
    }

    /* ---------- cutting ---------- */

    const cuts = [];
    /**
     * Cuts `object` with a plane: what lies past `at` (in the scene's units) in the direction `normal` points is taken away,
     * and the inside shows, hatched. cut.at moves it; cut.depth = k does too, as a share of the object (0 cuts nothing away, 0.5
     * half of it, 1 all of it), so a slider from 0 to 1 needs no sizes; cut.on = false puts it back whole.
     */
    function cut(object, o) {
      making("cut()");
      o = opts(o);
      const target = need(object, "cut()");
      const normal = direction(o.normal ?? o.along ?? "x", "cut()'s normal");
      let at = typeof o.at === "number" ? o.at : 0;
      let on = o.on !== false;
      /** How far the object reaches along the normal, now: [lo, hi]. */
      const span = () => {
        const b = boundsOf([target]);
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
        return hi - clamp01(k) * (hi - lo);
      };
      if (typeof o.depth === "number") at = depthToAt(o.depth);
      const plane = new THREE.Plane(normal.clone().negate(), on ? at : Infinity);
      ownMaterials(target);
      target.traverse((x) => {
        if (!x.isMesh) return;
        for (const m of [x.material].flat()) {
          m.clippingPlanes = [...(m.clippingPlanes ?? []), plane];
          m.side = THREE.DoubleSide;
          m.needsUpdate = true;
        }
      });
      const c = {
        target, plane, normal,
        get at() { return at; },
        set at(x) {
          if (typeof x !== "number" || !Number.isFinite(x)) throw new TypeError(`cut.at is a number, and got ${describe(x)}.`);
          at = x;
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
          on = !!x;
          plane.constant = on ? at : Infinity;
          changed();
        },
      };
      cuts.push(c);
      return c;
    }
    const within = (object, ancestor) => {
      for (let o = object; o; o = o.parent) if (o === ancestor) return true;
      return false;
    };
    const cutAway = (object, p) => cuts.some((c) => c.on && within(object, c.target) && c.plane.distanceToPoint(p) < 0);
    const shown = (object) => {
      for (let o = object; o; o = o.parent) if (!o.visible) return false;
      return true;
    };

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

    const content = () => scene.children.filter((c) => !kitThings.has(c) && !c.isCamera);
    function boundsOf(objects) {
      const box = new THREE.Box3();
      for (const o of objects) {
        o.updateMatrixWorld(true);
        box.expandByObject(o, false);
      }
      return box;
    }
    /**
     * The corners of each mesh's own box: a tighter outline of what there is than the corners of one box round it all (an
     * arm on a table leaves the air above the table's far corners empty). One box's when there are very many meshes.
     */
    function cornersOf(objects, b) {
      const boxes = [];
      for (const o of objects) {
        o.traverseVisible((x) => {
          if (boxes.length > 400 || !(x.isMesh || x.isLine || x.isPoints) || x.userData.kitHelper) return;
          boxes.push(new THREE.Box3().expandByObject(x, false));
        });
      }
      const list = boxes.length && boxes.length <= 400 ? boxes : [b];
      return list.flatMap((k) => Array.from({ length: 8 }, (_, i) => new THREE.Vector3(i & 1 ? k.max.x : k.min.x, i & 2 ? k.max.y : k.min.y, i & 4 ? k.max.z : k.min.z)));
    }
    function sceneRadius() {
      const b = boundsOf(content());
      return b.isEmpty() ? 1 : b.getBoundingSphere(new THREE.Sphere()).radius;
    }
    let tween = null;
    let home = null;
    let firstView = false;
    /**
     * view('front'): looks at everything from the front (back, left, right, top, bottom, three-quarter), from as far as it
     * takes to see it whole. view('left', {fit: heart}) frames one object; view({from: [x, y, z], to: [x, y, z]}) is exact.
     */
    function view(how = "three-quarter", o) {
      o = opts(o);
      let from;
      let to;
      if (typeof how === "string") {
        const dir = VIEWS[how.toLowerCase()];
        if (!dir) throw new Error(`view('${how}'): the views are ${Object.keys(VIEWS).join(", ")}, or {from: [x, y, z], to: [x, y, z]}.`);
        const targets = o.fit === undefined ? content() : [need(o.fit, "view()'s fit")];
        const b = boundsOf(targets);
        if (b.isEmpty()) b.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(2, 2, 2));
        to = b.getCenter(new THREE.Vector3());
        // As close as it can be with every corner of every mesh's box in sight, and a little room around it.
        const back = new THREE.Vector3(...dir).normalize();
        const right = new THREE.Vector3().crossVectors(Math.abs(back.y) > 0.99 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0), back).normalize();
        const up = new THREE.Vector3().crossVectors(back, right);
        const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
        const tanH = tanV * Math.max(0.3, camera.aspect);
        const corners = cornersOf(targets, b);
        // Aimed at the middle of what is seen from there, not of the box, so it sits in the middle of the stage.
        const span = (axis) => corners.reduce(([lo, hi], c) => [Math.min(lo, c.clone().sub(to).dot(axis)), Math.max(hi, c.clone().sub(to).dot(axis))], [Infinity, -Infinity]);
        const [r0, r1] = span(right), [u0, u1] = span(up);
        to.addScaledVector(right, (r0 + r1) / 2).addScaledVector(up, (u0 + u1) / 2);
        let distance = 0;
        for (const corner of corners) {
          const c = corner.sub(to);
          distance = Math.max(distance, c.dot(back) + Math.abs(c.dot(right)) / tanH, c.dot(back) + Math.abs(c.dot(up)) / tanV);
        }
        distance *= typeof o.distance === "number" && o.distance > 0 ? o.distance : 1.12;
        from = to.clone().addScaledVector(back, distance);
      } else {
        const how2 = opts(how);
        from = point(how2.from, "view()'s from");
        to = how2.to === undefined ? new THREE.Vector3() : point(how2.to, "view()'s to");
      }
      const radius = from.distanceTo(to);
      orbit.minDistance = radius * 0.25;
      orbit.maxDistance = radius * 4;
      camera.near = Math.max(0.001, radius / 200);
      camera.far = radius * 50;
      camera.updateProjectionMatrix();
      if (lab.phase() === "top" || !firstView || o.now) {
        camera.position.copy(from);
        orbit.target.copy(to);
        camera.lookAt(to);
        tween = null;
      } else tween = { from: camera.position.clone(), to: from, aimFrom: orbit.target.clone(), aimTo: to, start: performance.now() };
      firstView = true;
      home ??= { from: from.clone(), to: to.clone() };
      changed();
    }
    function stepTween() {
      if (!tween) return;
      const k = P.clamp((performance.now() - tween.start) / VIEW_MS, 0, 1);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      camera.position.lerpVectors(tween.from, tween.to, e);
      orbit.target.lerpVectors(tween.aimFrom, tween.aimTo, e);
      camera.lookAt(orbit.target);
      if (k >= 1) tween = null;
    }

    /** Turns the view by keys while the scene has the focus; every other key goes on to the board. */
    canvas.addEventListener("keydown", (e) => {
      if (!host.interactive || e.altKey || e.ctrlKey || e.metaKey) return;
      const turn = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      const zoom = { "+": 0.85, "=": 0.85, "-": 1.18, _: 1.18 }[e.key];
      if (!turn && !zoom && e.key !== "Home" && e.key !== "0") return;
      e.preventDefault();
      if (e.key === "Home" || e.key === "0") {
        if (home) tween = { from: camera.position.clone(), to: home.from.clone(), aimFrom: orbit.target.clone(), aimTo: home.to.clone(), start: performance.now() };
        return lab.redraw();
      }
      const off = camera.position.clone().sub(orbit.target);
      const s = new THREE.Spherical().setFromVector3(off);
      if (turn) {
        const step = e.shiftKey ? 0.04 : 0.2;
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
      if (!parts.has(name)) part(name);
      if (typeof fn !== "function") throw new TypeError(`tap('${name}', …) needs a function.`);
      taps.set(name, [...(taps.get(name) ?? []), fn]);
    }

    const ray = new THREE.Raycaster();
    const screenOf = (p) => {
      const r = canvas.getBoundingClientRect();
      const q = p.clone().project(camera);
      return { x: r.left + ((q.x + 1) / 2) * r.width, y: r.top + ((1 - q.y) / 2) * r.height, front: q.z > -1 && q.z < 1 };
    };
    function pick(x, y) {
      const r = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera);
      const hits = ray.intersectObjects(content(), true).filter((h) => h.object.isMesh && !h.object.userData.kitHelper && shown(h.object) && !cutAway(h.object, h.point));
      const first = hits[0] ?? null;
      // A point close to the tap on the screen wins, if it isn't hidden behind what the tap hit or cut away.
      const near = NEAR_REM * host.rem();
      const slack = sceneRadius() * 0.12;
      let best = null;
      for (const p of parts.values()) {
        if (p.path || !p.object.userData.kitAnchor) continue;
        if (!shown(p.anchor)) continue;
        const at = p.at();
        if (cuts.some((c) => c.on && p.model && within(p.anchor, c.target) && c.plane.distanceToPoint(at) < 0)) continue;
        const s = screenOf(at);
        const d = Math.hypot(s.x - x, s.y - y);
        if (!s.front || d > near) continue;
        if (first && camera.position.distanceTo(at) > first.distance + slack) continue;
        if (!best || d < best.d) best = { p, d };
      }
      if (best) return { part: best.p, point: best.p.at() };
      if (!first) return null;
      for (let o = first.object; o; o = o.parent) {
        for (const p of parts.values()) if (!p.path && p.object === o) return { part: p, point: first.point };
      }
      return null;
    }
    let tapped = null; // the last part the student tapped, for the state he'll see (lane interface)
    let down = null;
    canvas.addEventListener("pointerdown", (e) => {
      if (e.isPrimary) down = { x: e.clientX, y: e.clientY, t: performance.now() };
    });
    canvas.addEventListener("pointerup", (e) => {
      const d = down;
      down = null;
      if (!d || !e.isPrimary || !e.isTrusted || !host.interactive || host.failed) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_PX || performance.now() - d.t > TAP_MS) return;
      if (!taps.size && !anyTap.length && !parts.size) return;
      const hit = pick(e.clientX, e.clientY);
      if (!hit) return;
      tapped = hit.part.name;
      for (const fn of [...(taps.get(hit.part.name) ?? []), ...anyTap]) if (!lab.guarded(fn, hit.part, hit.point)) return;
      lab.redraw();
    });
    // Over something that can be tapped, the pointer says so. At most a few times a second: a ray through a big model costs.
    let lastHover = 0;
    canvas.addEventListener("pointermove", (e) => {
      if (down || !host.interactive || (!taps.size && !anyTap.length)) return;
      const now = performance.now();
      if (now - lastHover < 90) return;
      lastHover = now;
      canvas.classList.toggle("over-part", !!pick(e.clientX, e.clientY));
    });

    /* ---------- drawing ---------- */

    let size = { w: 0, h: 0 };
    let stale = false;
    let frames = 0;
    let released = false;
    function layout() {
      const r = stage.getBoundingClientRect();
      const w = Math.max(1, Math.floor(r.width));
      const h = Math.max(1, Math.floor(r.height));
      if (w === size.w && h === size.h) return;
      size = { w, h };
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      renderer.setSize(w, h, false);
      labelRenderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      density();
    }
    /** The engraving's lines come out about LINE_PX apart at the lab's first view, whatever the size of the scene. */
    function density() {
      const d = camera.position.distanceTo(orbit.target) || 1;
      const unitPx = size.h / (2 * d * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
      shared.kitDensity.value = P.clamp(unitPx / LINE_PX, 0.5, 4000);
    }
    function placeLabels() {
      const centres = new Map();
      const shownNow = [];
      for (const l of labels) {
        const p = l.obj.getWorldPosition(new THREE.Vector3());
        const away = l.owner?.model ? cutAway(l.owner.anchor, p) : false;
        l.obj.visible = l.wanted && shown(l.obj.parent) && !away;
        if (!l.obj.visible) continue;
        // A label on the far side of its model is faint, so the near side reads first.
        const m = l.owner?.model;
        if (m && !centres.has(m)) centres.set(m, boundsOf([m]).getBoundingSphere(new THREE.Sphere()));
        const c = m ? centres.get(m) : null;
        // Far: well behind the middle of its model, as seen from the camera.
        const far = !!c && p.clone().sub(c.center).dot(camera.position.clone().sub(c.center).normalize()) < -0.2 * c.radius;
        l.el.classList.toggle("far", far);
        shownNow.push({ l, p, far, lit: !!l.owner && glowing.has(l.owner.name), depth: p.distanceTo(camera.position) });
      }
      return uncrowd(shownNow);
    }
    /**
     * Where labels would cover each other, only the first keeps its words and the rest show just their pin, until a turn or
     * a zoom pulls them apart: a lit part's first, then the near side's, then the nearest. A script can label every point
     * of a model and the student still reads each word that shows.
     */
    function uncrowd(list) {
      const { width, height } = renderer.domElement.getBoundingClientRect();
      list.sort((a, b) => b.lit - a.lit || a.far - b.far || a.depth - b.depth);
      const kept = [];
      let unmeasured = false;
      for (const s of list) {
        // Measured once its words are on the page (the label renderer puts them there on its first pass), and again when
        // they change.
        if (!s.l.size) {
          if (!s.l.el.isConnected) {
            unmeasured = true;
            continue;
          }
          s.l.size = { w: s.l.el.firstChild.offsetWidth, h: s.l.el.firstChild.offsetHeight, all: s.l.el.offsetHeight };
        }
        const q = s.p.clone().project(camera);
        const x = (q.x + 1) / 2 * width, y = (1 - q.y) / 2 * height;
        const pad = 3;
        // The words sit above the pin, centred on it (center 0.5, 1 and the pin's room below them).
        const { w, h, all } = s.l.size;
        const box = { l: x - w / 2 - pad, r: x + w / 2 + pad, t: y - all - pad, b: y - (all - h) + pad };
        const crowded = kept.some((k) => box.l < k.r && box.r > k.l && box.t < k.b && box.b > k.t);
        s.l.el.classList.toggle("crowded", crowded);
        if (!crowded) kept.push(box);
      }
      return unmeasured;
    }
    let lastTime = null;
    function render(time) {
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
      stepTween();
      const moved = orbit.update();
      followLights();
      renderer.render(scene, camera);
      const unmeasured = placeLabels();
      labelRenderer.render(scene, camera);
      canvas.dataset.frames = String(++frames);
      if (moved || tween || unmeasured) lab.redraw();
    }
    host.onVisible((seen) => {
      if (seen && stale) lab.redraw();
      if (!audio) return;
      if (seen && playing.size) audio.resume().catch(() => {});
      if (!seen) audio.suspend().catch(() => {});
    });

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

    /* ---------- for the board (lane interface wires these to host.state and host.parts) ---------- */

    /** Where each part is in the frame, in CSS pixels: for him to point at by name. */
    function partRects() {
      const out = {};
      const r = canvas.getBoundingClientRect();
      for (const [name, p] of parts) {
        const target = p.path ? p.path.object : p.object;
        if (!shown(target)) continue;
        let box = null;
        if (p.path) box = p.path.points;
        else if (p.object !== p.anchor) {
          const b = boundsOf([p.object]);
          if (!b.isEmpty()) box = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z));
        }
        const pts = (box ?? [p.at()]).map(screenOf).filter((s) => s.front);
        if (!pts.length) continue;
        const pad = box ? 0 : host.rem() * 0.6;
        const xs = pts.map((s) => s.x - r.left);
        const ys = pts.map((s) => s.y - r.top);
        const x = Math.min(...xs) - pad;
        const y = Math.min(...ys) - pad;
        out[name] = { x: Math.round(x), y: Math.round(y), w: Math.round(Math.max(...xs) + pad - x), h: Math.round(Math.max(...ys) + pad - y) };
      }
      return out;
    }
    /** What the stage itself knows that's worth a word: which way it's seen, and the last part tapped. */
    const state = () => ({ tapped, parts: [...parts.keys()], cuts: cuts.map((c) => (c.on ? c.at : null)) });

    return {
      prepared,
      layout,
      render,
      partRects,
      state,
      /** After the script's top and the first drawing: a view if the script chose none, and whether there is anything to see. */
      empty() {
        if (!firstView) view("three-quarter");
        density();
        lab.redraw();
        return content().some((c) => {
          let any = false;
          c.traverse((x) => (any ||= x.isMesh || x.isPoints || x.isLine || x.isSprite));
          return any;
        }) ? null : "The scene is empty. Make its objects at the top of the script: model('…'), box(…), ball(…), rod(…), or new THREE objects added with scene.add(…).";
      },
      api: { THREE, scene, camera, orbit, view, model, part, path, label, material, paint, cut, sound, texture, tap, box, ball, rod, cone, group, line, arrow, vec, color },
    };
  }

  window.widgetStage3d = stage3d;
})();
