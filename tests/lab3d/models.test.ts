// What our own models promise in their parts files, held against the models themselves: a name that leads nowhere would light up
// nothing, and a point outside its model would label empty air. The format of the parts files is tested in ./assets.test.ts.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readPartsFile } from "../../lib/assets/parts";
import { SHARED_ASSETS, SHARED_FOLDER } from "../../lib/assets/shared";

type Vec = [number, number, number];
interface Gltf {
  scene?: number;
  scenes: { nodes: number[] }[];
  nodes: { name?: string; mesh?: number; children?: number[]; translation?: Vec; rotation?: [number, number, number, number]; scale?: Vec }[];
  meshes: { primitives: { attributes: { POSITION: number } }[] }[];
  accessors: { min?: Vec; max?: Vec; componentType: number; normalized?: boolean }[];
  animations?: { name?: string; channels: { target: { node: number } }[] }[];
}
const file = (name: string) => path.join(process.cwd(), SHARED_FOLDER, name);
const models = SHARED_ASSETS.filter((a) => a.kind === "model").map((a) => {
  const bytes = fs.readFileSync(file(a.file));
  const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString("utf8")) as Gltf;
  const read = readPartsFile(fs.readFileSync(file(a.file.replace(/\.glb$/, ".parts.json")), "utf8"));
  if (!read.ok) throw new Error(`${a.name}: ${read.issues.join("; ")}`);
  return { ...a, bytes: bytes.length, gltf, parts: read.parts };
});

/** The box round the whole model, from the corners of its meshes. */
function boundsOf({ nodes, meshes, accessors, scenes, scene }: Gltf) {
  const min: Vec = [Infinity, Infinity, Infinity], max: Vec = [-Infinity, -Infinity, -Infinity];
  const ONE: Record<number, number> = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
  const walk = (i: number, up: (p: Vec) => Vec) => {
    const { mesh, children = [], translation: t = [0, 0, 0], rotation: [x, y, z, w] = [0, 0, 0, 1], scale: s = [1, 1, 1] } = nodes[i];
    const here = (p: Vec): Vec => {
      const [a, b, c] = [p[0] * s[0], p[1] * s[1], p[2] * s[2]];
      const [u, v, q] = [2 * (y * c - z * b), 2 * (z * a - x * c), 2 * (x * b - y * a)];
      return up([a + w * u + y * q - z * v + t[0], b + w * v + z * u - x * q + t[1], c + w * q + x * v - y * u + t[2]]);
    };
    for (const { attributes } of mesh === undefined ? [] : meshes[mesh].primitives) {
      const a = accessors[attributes.POSITION], one = a.normalized ? ONE[a.componentType] : 1;
      for (let k = 0; k < 8; k++) {
        const p = here([0, 1, 2].map((d) => ((k >> d) & 1 ? a.max![d] : a.min![d]) / one) as Vec);
        p.forEach((x, d) => ((min[d] = Math.min(min[d], x)), (max[d] = Math.max(max[d], x))));
      }
    }
    for (const c of children) walk(c, here);
  };
  for (const n of scenes[scene ?? 0].nodes) walk(n, (p) => p);
  return { min, max };
}

describe.each(models.map((m) => [m.name, m] as const))("%s", (_, { gltf, parts, bytes, credit }) => {
  const names = gltf.nodes.map((n) => n.name);
  it("has every piece its points name, once", () => {
    const wanted = Object.values(parts.points).flatMap((p) => (p.node ? [p.node] : []));
    expect(wanted.filter((n) => names.filter((x) => x === n).length !== 1)).toEqual([]);
  });
  it("has its points on it, not in the air beside it", () => {
    const { min, max } = boundsOf(gltf);
    const slack = 0.02 * Math.hypot(...max.map((x, d) => x - min[d]));
    const outside = Object.entries(parts.points).filter(([, p]) => p.at.some((x, d) => x < min[d] - slack || x > max[d] + slack));
    expect(outside.map(([name]) => name)).toEqual([]);
  });
  it("takes one piece off once", () => {
    const apart = Object.values(parts.points).filter((p) => p.apart).map((p) => p.node);
    expect(new Set(apart).size).toBe(apart.length);
  });
  it("moves pieces it has", () => {
    for (const a of gltf.animations ?? []) expect(a.channels.filter((c) => !names[c.target.node])).toEqual([]);
  });
  it("loads fast and says where it's from", () => {
    expect(bytes).toBeLessThan(1.5 * 1024 * 1024);
    expect(credit?.licence).toBeTruthy();
  });
});
