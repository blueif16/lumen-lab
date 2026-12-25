// What every built model is made with: exact solids (Manifold), normals that stay sharp at an edge, shading baked into the
// corners so depth reads in any light, named nodes with their pivot where the thing turns, and the .glb and .parts.json files.
//
// A model here is y up, its front towards +z, as the 3D kit looks at it. Every part is a node of its own by name, with its mesh
// on a child: compressing a mesh moves the node it sits on, and a script has to be able to turn the part itself about its pivot.
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { dep } from "./deps.mjs";

const wasm = await (await dep("manifold-3d")).default();
wasm.setup?.();
export const { Manifold, CrossSection, Mesh } = wasm;
export const THREE = await dep("three");
const { MeshBVH } = await dep("three-mesh-bvh");
const { Document, Logger, NodeIO } = await dep("@gltf-transform/core");
const { ALL_EXTENSIONS } = await dep("@gltf-transform/extensions");
const { meshopt } = await dep("@gltf-transform/functions");
const { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } = await dep("meshoptimizer");
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);

export const OUT = path.resolve(import.meta.dirname, "../../../public/lab-assets");
export const DEG = Math.PI / 180;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, k) => a + (b - a) * k;
export const smoothstep = (a, b, x) => {
  const k = clamp((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};
/** The same numbers every time, so a model built twice is the same file. */
export function random(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- noise ---------- */

const hash = (x, y, z) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 - 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
/** Smooth noise from -1 to 1. */
export function noise(x, y, z = 0) {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const f = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const [u, v, w] = [f(x - i), f(y - j), f(z - k)];
  const at = (a, b, c) => hash(i + a, j + b, k + c);
  const row = (b, c) => lerp(at(0, b, c), at(1, b, c), u);
  return lerp(lerp(row(0, 0), row(1, 0), v), lerp(row(0, 1), row(1, 1), v), w) * 2 - 1;
}
export const fbm = (x, y, z = 0, octaves = 4) => {
  let sum = 0, size = 0.5, f = 1;
  for (let i = 0; i < octaves; i++, f *= 2.03, size *= 0.5) sum += size * noise(x * f, y * f, z * f);
  return sum;
};

/* ---------- distances: how far inside a shape a point is, negative inside ---------- */

export const sd = {
  ball: (p, c, r) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) - r,
  /** Near enough to the true distance for a mesh. */
  ellipsoid: (p, c, r) => {
    const q = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
    const a = Math.hypot(q[0] / r[0], q[1] / r[1], q[2] / r[2]);
    const b = Math.hypot(q[0] / (r[0] * r[0]), q[1] / (r[1] * r[1]), q[2] / (r[2] * r[2]));
    return b < 1e-9 ? -Math.min(...r) : (a * (a - 1)) / b;
  },
  /** A rod with round ends from a to b, r thick at a and r2 at b. */
  capsule: (p, a, b, r, r2 = r) => {
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
    const k = clamp((ab[0] * ap[0] + ab[1] * ap[1] + ab[2] * ap[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 || 1));
    return Math.hypot(ap[0] - ab[0] * k, ap[1] - ab[1] * k, ap[2] - ab[2] * k) - lerp(r, r2, k);
  },
  box: (p, c, h, r = 0) => {
    const q = [Math.abs(p[0] - c[0]) - h[0] + r, Math.abs(p[1] - c[1]) - h[1] + r, Math.abs(p[2] - c[2]) - h[2] + r];
    return Math.hypot(Math.max(q[0], 0), Math.max(q[1], 0), Math.max(q[2], 0)) + Math.min(Math.max(...q), 0) - r;
  },
  /** One shape flowing into the other over about k. */
  melt: (a, b, k) => {
    const h = Math.max(k - Math.abs(a - b), 0) / k;
    return Math.min(a, b) - h * h * k * 0.25;
  },
};
/** The solid of a distance function: its inside is where f is negative. */
export function solid(f, box, edge, { tidy = edge * 0.03 } = {}) {
  const m = Manifold.levelSet((p) => -f(p), { min: box[0], max: box[1] }, edge, 0, edge * 0.02);
  return tidy ? m.simplify(tidy) : m;
}

/* ---------- solids ---------- */

export const ball = (r, n = 64) => Manifold.sphere(r, n);
/** A solid turned about y: `profile` is [radius, height] all the way round its outline. */
export const turned = (profile, n = 96, degrees = 360) => Manifold.revolve(CrossSection.evenOdd([profile]), n, degrees).rotate([-90, 0, 0]);
/** The same turned about x: `profile` is [radius, x]. */
export const turnedX = (profile, n = 96, degrees = 360) => turned(profile, n, degrees).rotate([0, 0, -90]);
/** A flat outline in x and y (counterclockwise), `depth` thick, its middle on z = 0. */
export const plate = (outline, depth, n = 0) => Manifold.extrude(outline instanceof CrossSection ? outline : CrossSection.evenOdd(Array.isArray(outline[0][0]) ? outline : [outline]), depth, n, 0, 1, true);
/** A rod between two points. */
export function rod(a, b, r, r2 = r, n = 24) {
  const [u, v] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
  const d = v.clone().sub(u);
  const m = new THREE.Matrix4().compose(u, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.clone().normalize()), new THREE.Vector3(1, 1, 1));
  return Manifold.cylinder(d.length(), r, r2, n).transform(m.elements);
}
/** A tube with round ends along points: a curve through them, r thick (a number, or a function of 0 to 1). */
export function tube(points, r, { n = 12, steps = points.length * 8, closed = false, straight = false } = {}) {
  const v = points.map((p) => new THREE.Vector3(...p));
  let curve;
  if (straight) {
    curve = new THREE.CurvePath();
    for (let i = 1; i < v.length; i++) curve.add(new THREE.LineCurve3(v[i - 1], v[i]));
  } else curve = new THREE.CatmullRomCurve3(v, closed, "centripetal");
  const at = Array.from({ length: closed ? steps : steps + 1 }, (_, i) => curve.getPointAt(i / steps));
  const way = at.map((_, i) => curve.getTangentAt(i / steps).normalize());
  const verts = [], tris = [];
  let side = Math.abs(way[0].y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const rings = at.map((c, i) => {
    side = side.clone().addScaledVector(way[i], -side.dot(way[i])).normalize();
    const up = new THREE.Vector3().crossVectors(way[i], side);
    const radius = typeof r === "function" ? r(i / steps) : r;
    return Array.from({ length: n }, (_, k) => {
      const a = (k / n) * 2 * Math.PI;
      const q = c.clone().addScaledVector(side, Math.cos(a) * radius).addScaledVector(up, Math.sin(a) * radius);
      return verts.push(q.x, q.y, q.z) / 3 - 1;
    });
  });
  const join = (A, B, turn = 0) => {
    for (let k = 0; k < n; k++) {
      const [a, b, c, d] = [A[k], A[(k + 1) % n], B[(k + 1 + turn) % n], B[(k + turn) % n]];
      tris.push(a, b, c, a, c, d);
    }
  };
  for (let i = 1; i < rings.length; i++) join(rings[i - 1], rings[i]);
  if (closed) {
    // The frame may have turned on the way round: join each corner to the nearest.
    const P = (i) => new THREE.Vector3(verts[i * 3], verts[i * 3 + 1], verts[i * 3 + 2]);
    let best = 0, near = Infinity;
    for (let t = 0; t < n; t++) {
      const d = P(rings.at(-1)[0]).distanceTo(P(rings[0][t]));
      if (d < near) [near, best] = [d, t];
    }
    join(rings.at(-1), rings[0], best);
    return new Manifold(new Mesh({ numProp: 3, vertProperties: new Float32Array(verts), triVerts: new Uint32Array(tris) }));
  }
  const cap = (ring, flip) => {
    for (let k = 1; k < n - 1; k++) tris.push(ring[0], ring[flip ? k + 1 : k], ring[flip ? k : k + 1]);
  };
  cap(rings[0], true);
  cap(rings.at(-1), false);
  const body = new Manifold(new Mesh({ numProp: 3, vertProperties: new Float32Array(verts), triVerts: new Uint32Array(tris) }));
  const ends = [0, 1].map((k) => {
    const radius = (typeof r === "function" ? r(k) : r) * 0.999;
    const c = k ? at.at(-1) : at[0];
    return radius > 1e-6 ? ball(radius, n).translate([c.x, c.y, c.z]) : null;
  }).filter(Boolean);
  return Manifold.union([body, ...ends]);
}
export const all = (list) => Manifold.union(list.filter(Boolean));
/** Only the largest piece of a solid: what a cut leaves lying about goes. */
export const largest = (m) => m.decompose().sort((a, b) => b.volume() - a.volume())[0];
/** What is behind the plane z = at: the half that shows its section to the front. */
export const behind = (m, at = 0) => m.trimByPlane([0, 0, -1], -at);
/** A triangle mesh of our own (positions, triangles) as a solid. */
export const fromMesh = (positions, triangles) => {
  const mesh = new Mesh({ numProp: 3, vertProperties: new Float32Array(positions), triVerts: new Uint32Array(triangles) });
  mesh.merge();
  return new Manifold(mesh);
};

/* ---------- meshes with normals and shading ---------- */

/** {positions, normals, index} of a solid: edges sharper than `sharp` degrees stay edges. */
export function meshOf(m, sharp = 40) {
  const g = m.calculateNormals(sharp).getMesh();
  const n = g.vertProperties.length / g.numProp;
  const positions = new Float32Array(n * 3), normals = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      positions[i * 3 + k] = g.vertProperties[i * g.numProp + k];
      normals[i * 3 + k] = g.vertProperties[i * g.numProp + 3 + k];
    }
  }
  return { positions, normals, index: new Uint32Array(g.triVerts) };
}
/** Fewer triangles for a mesh from a scan, keeping its outline: `ratio` of what it has, off by at most `error` of its size. */
export function fewer({ positions, normals, index }, ratio, error = 0.01) {
  const [out] = MeshoptSimplifier.simplifyWithAttributes(index, positions, 3, normals, 3, [0.4, 0.4, 0.4], null, Math.floor((index.length * ratio) / 3) * 3, error, []);
  const [remap, count] = MeshoptSimplifier.compactMesh(out);
  const p = new Float32Array(count * 3), n = new Float32Array(count * 3);
  remap.forEach((to, from) => {
    if (to === 0xffffffff) return;
    for (let k = 0; k < 3; k++) [p[to * 3 + k], n[to * 3 + k]] = [positions[from * 3 + k], normals[from * 3 + k]];
  });
  return { positions: p, normals: n, index: new Uint32Array(out) };
}
const RAYS = Array.from({ length: 72 }, (_, i) => {
  const u = (i + 0.5) / 72, a = i * Math.PI * (3 - Math.sqrt(5));
  return [Math.sqrt(u) * Math.cos(a), Math.sqrt(u) * Math.sin(a), Math.sqrt(1 - u)];
});
/**
 * How open each corner is to the light, 0 to 1, by casting rays against `around` (its own mesh if not given). What a part casts
 * on itself only: a part that is taken out must not carry its neighbours' shade with it.
 */
function openness(mesh, reach, around = [mesh]) {
  const pos = [], idx = [];
  for (const g of around) {
    const base = pos.length / 3;
    for (const x of g.positions) pos.push(x);
    for (const i of g.index) idx.push(i + base);
  }
  const geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3)).setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
  const bvh = new MeshBVH(geometry);
  const ray = new THREE.Ray();
  const [n, t, b] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const out = new Float32Array(mesh.positions.length / 3);
  for (let i = 0; i < out.length; i++) {
    n.fromArray(mesh.normals, i * 3).normalize();
    t.set(Math.abs(n.x) > 0.9 ? 0 : 1, Math.abs(n.x) > 0.9 ? 1 : 0, 0).cross(n).normalize();
    b.crossVectors(n, t);
    let open = 0;
    for (const [x, y, z] of RAYS) {
      ray.origin.fromArray(mesh.positions, i * 3).addScaledVector(n, reach * 0.004);
      ray.direction.set(0, 0, 0).addScaledVector(t, x).addScaledVector(b, y).addScaledVector(n, z);
      const hit = bvh.raycastFirst(ray, THREE.DoubleSide, 0, reach);
      open += hit ? clamp(hit.distance / reach) ** 1.5 : 1;
    }
    out[i] = open / RAYS.length;
  }
  return out;
}

/* ---------- the model ---------- */

const linear = (hex) => new THREE.Color(hex).toArray(); // three keeps its colours linear, as glTF does
/** The kit lights a model from all around and from the camera, and a colour comes out lighter than it is: a look is darker by this. */
const LIGHT = 0.66;

export class Model {
  constructor(name, { unit = null } = {}) {
    this.name = name;
    this.doc = new Document().setLogger(new Logger(Logger.Verbosity.WARN));
    this.buffer = this.doc.createBuffer();
    this.scene = this.doc.createScene(name);
    this.doc.getRoot().setDefaultScene(this.scene);
    this.nodes = new Map();
    this.places = new Map();
    this.materials = new Map();
    this.file = { version: 1, ...(unit ? { unit } : {}), points: {}, paths: {} };
    this.triangles = 0;
  }
  /** A colour and how it takes the light. Two parts of the same look share it. */
  look(color, { rough = 0.62, metal = 0, opacity = 1, both = false, map = null, glow = null, name = null } = {}) {
    const key = JSON.stringify([color, rough, metal, opacity, both, glow, map?.getName?.() ?? null]);
    if (!this.materials.has(key)) {
      const m = this.doc.createMaterial(name ?? `look_${this.materials.size + 1}`).setBaseColorFactor([...linear(color).map((x) => x * (map ? 1 : LIGHT)), opacity]).setRoughnessFactor(rough).setMetallicFactor(metal).setDoubleSided(both);
      if (opacity < 1) m.setAlphaMode("BLEND");
      if (map) m.setBaseColorTexture(map);
      if (glow) m.setEmissiveFactor(linear(glow));
      this.materials.set(key, m);
    }
    return this.materials.get(key);
  }
  texture(name, bytes, type = "image/webp") {
    return this.doc.createTexture(name).setImage(new Uint8Array(bytes)).setMimeType(type);
  }
  /**
   * An empty node to hang others on. `at` is its pivot, in the model's coordinates, and `turn` (degrees about x, y, z) the
   * way its own axes lie, for a thing that slides or shortens along a slant.
   */
  node(name, { parent = null, at = [0, 0, 0], turn = null } = {}) {
    if (this.nodes.has(name)) throw new Error(`${this.name}: two nodes are called ${name}`);
    const place = new THREE.Matrix4().makeTranslation(...at);
    if (turn) place.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn.map((x) => x * DEG))));
    const [t, r, s] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
    (parent ? this.places.get(parent).clone().invert().multiply(place) : place).decompose(t, r, s);
    const n = this.doc.createNode(name).setTranslation(t.toArray()).setRotation(r.toArray());
    if (parent) this.nodes.get(parent).addChild(n);
    else this.scene.addChild(n);
    this.nodes.set(name, n);
    this.places.set(name, place);
    return n;
  }
  /**
   * A part: a node by name with a solid (in the model's coordinates) on it. `look` from look(); `at` is the pivot it turns about.
   * `tint(p, n)` gives each corner a colour that multiplies the look's. `shade` is how dark its hollows get, `reach` how far they see.
   */
  part(name, shape, look, { parent = null, at = undefined, turn = null, sharp = 40, shade = 0.55, reach = null, tint = null, uv = null, around = null } = {}) {
    if (!this.nodes.has(name)) this.node(name, { parent, at: at ?? (parent ? new THREE.Vector3().setFromMatrixPosition(this.places.get(parent)).toArray() : [0, 0, 0]), turn });
    const mesh = shape instanceof Manifold ? meshOf(shape, sharp) : shape;
    if (!mesh.index.length) throw new Error(`${this.name}: ${name} is empty`);
    const back = this.places.get(name).clone().invert();
    const count = mesh.positions.length / 3;
    const box = new THREE.Box3().setFromArray(mesh.positions);
    const size = box.getSize(new THREE.Vector3()).length();
    const open = shade > 0 ? openness(mesh, reach ?? size * 0.35, around ? [mesh, ...around.map((m) => (m instanceof Manifold ? meshOf(m) : m))] : [mesh]) : null;
    const colors = open || tint ? new Uint8Array(count * 4) : null;
    if (colors) {
      for (let i = 0; i < count; i++) {
        const p = [...mesh.positions.subarray(i * 3, i * 3 + 3)], n = [...mesh.normals.subarray(i * 3, i * 3 + 3)];
        const c = tint ? linear(tint(p, n)) : [1, 1, 1];
        const o = open ? 1 - shade * (1 - open[i]) : 1;
        // The dark of a hollow is a little warmer than grey: red falls off last.
        colors.set([c[0] * o ** 0.92, c[1] * o ** 1.05, c[2] * o ** 1.05, 1].map((x) => Math.round(clamp(x) * 255)), i * 4);
      }
    }
    const local = new THREE.BufferAttribute(new Float32Array(mesh.positions), 3).applyMatrix4(back).array;
    const normals = new THREE.BufferAttribute(new Float32Array(mesh.normals), 3).applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(back)).array;
    const attribute = (array, type) => this.doc.createAccessor().setArray(array).setType(type).setBuffer(this.buffer);
    const prim = this.doc.createPrimitive().setMaterial(look).setIndices(attribute(mesh.index, "SCALAR")).setAttribute("POSITION", attribute(local, "VEC3")).setAttribute("NORMAL", attribute(normals, "VEC3"));
    if (colors) prim.setAttribute("COLOR_0", attribute(colors, "VEC4").setNormalized(true));
    if (uv ?? mesh.uv) prim.setAttribute("TEXCOORD_0", attribute(uv ?? mesh.uv, "VEC2"));
    const child = this.doc.createNode(`${name}_mesh${this.nodes.get(name).listChildren().length || ""}`).setMesh(this.doc.createMesh(name).addPrimitive(prim));
    this.nodes.get(name).addChild(child);
    this.triangles += mesh.index.length / 3;
    return box;
  }
  /** One more of a mesh made once: `make()` gives its solid, centred on the origin. A model of many like things stays small. */
  again(name, key, make, look, { parent = null, at = [0, 0, 0], turn = null, sharp = 40 } = {}) {
    this.shared ??= new Map();
    const node = this.node(name, { parent, at, turn });
    const id = `${key} ${look.getName()}`;
    if (!this.shared.has(id)) {
      const mesh = meshOf(make(), sharp);
      const attribute = (array, type) => this.doc.createAccessor().setArray(array).setType(type).setBuffer(this.buffer);
      const prim = this.doc.createPrimitive().setMaterial(look).setIndices(attribute(mesh.index, "SCALAR")).setAttribute("POSITION", attribute(mesh.positions, "VEC3")).setAttribute("NORMAL", attribute(mesh.normals, "VEC3"));
      this.shared.set(id, { mesh: this.doc.createMesh(id).addPrimitive(prim), triangles: mesh.index.length / 3 });
    }
    const { mesh, triangles } = this.shared.get(id);
    node.addChild(this.doc.createNode(`${name}_mesh`).setMesh(mesh));
    this.triangles += triangles;
  }
  /** Movement that ships with the model: `tracks` is {node: {rotation|translation|scale: (k 0..1) => value}}, over `seconds`. */
  animation(name, seconds, frames, tracks) {
    const a = this.doc.createAnimation(name);
    const times = Float32Array.from({ length: frames + 1 }, (_, i) => (i / frames) * seconds);
    const input = this.doc.createAccessor().setArray(times).setType("SCALAR").setBuffer(this.buffer);
    for (const [node, channels] of Object.entries(tracks)) {
      for (const [target, at] of Object.entries(channels)) {
        const values = Float32Array.from(Array.from({ length: frames + 1 }, (_, i) => at(i / frames)).flat());
        const output = this.doc.createAccessor().setArray(values).setType(target === "rotation" ? "VEC4" : "VEC3").setBuffer(this.buffer);
        const sampler = this.doc.createAnimationSampler().setInput(input).setOutput(output).setInterpolation("LINEAR");
        a.addSampler(sampler).addChannel(this.doc.createAnimationChannel().setTargetNode(this.nodes.get(node)).setTargetPath(target).setSampler(sampler));
      }
    }
  }
  /** A named point of the parts file (docs/design/lab3d.md). A node's name is checked. */
  point(name, label, at, about, { node = null, apart = null, from = null } = {}) {
    if (node && !this.nodes.has(node)) throw new Error(`${this.name}: the point ${name} names the node ${node}, which isn't there`);
    const r = (v) => v.map((x) => Number(x.toFixed(4)));
    this.file.points[name] = { label, at: r(at), ...(node ? { node } : {}), about, ...(apart ? { apart: r(apart) } : {}), ...(from ? { from } : {}) };
  }
  path(name, label, points, about, { carries = null, color = null, through = [], closed = false } = {}) {
    this.file.paths[name] = { label, points: points.map((p) => p.map((x) => Number(x.toFixed(4)))), ...(through.length ? { through } : {}), ...(closed ? { closed } : {}), about, ...(carries ? { carries } : {}), ...(color ? { color } : {}) };
  }
  async save({ level = "medium", position = 14, folder = OUT } = {}) {
    mkdirSync(folder, { recursive: true });
    const glb = path.join(folder, `${this.name}.glb`);
    await this.doc.transform(meshopt({ encoder: MeshoptEncoder, level, quantizePosition: position, quantizeNormal: 10 }));
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
    this.doc.getRoot().getAsset().generator = "LearnEase tools/models/build";
    await io.write(glb, this.doc);
    if (!Object.keys(this.file.paths).length) delete this.file.paths;
    writeFileSync(path.join(folder, `${this.name}.parts.json`), `${JSON.stringify(this.file, null, 2).replace(/\[\s+(-?[\d.e-]+),\s+(-?[\d.e-]+),\s+(-?[\d.e-]+)\s+\]/g, "[$1, $2, $3]")}\n`);
    console.log(`${this.name}: ${this.nodes.size} nodes, ${Math.round(this.triangles).toLocaleString("en")} triangles, ${Math.round(statSync(glb).size / 1024)} KB, ${Object.keys(this.file.points).length} points, ${Object.keys(this.file.paths ?? {}).length} paths`);
  }
}
