// Reads the anatomy meshes of BodyParts3D (© The Database Center for Life Science, CC BY 4.0), one .obj file for each part of
// one man's body from MRI scans. LAB_BP3D is one folder with the .obj files of both sets, isa_ and partof_BP3D_4.0_obj_99.zip (README.md says where from).
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fewer, THREE } from "./kit.mjs";

const folder = process.env.LAB_BP3D;
if (!folder || !existsSync(folder)) throw new Error("Set LAB_BP3D to the folder with the .obj files of BodyParts3D: tools/models/build/README.md");

/**
 * One part as a mesh in our axes, in millimetres from `middle` (in the scan's own): x towards the person's left, y up, z to
 * the front. `keep` thins it to that share of its triangles.
 */
export function anatomy(id, middle, { keep = 1, error = 0.004 } = {}) {
  const places = new Map(), positions = [], index = [], at = [];
  for (const line of readFileSync(path.join(folder, `${id}.obj`), "utf8").split("\n")) {
    const [kind, ...v] = line.trim().split(/\s+/);
    if (kind === "v") {
      const [x, y, z] = v.map(Number);
      const key = `${x},${y},${z}`;
      if (!places.has(key)) places.set(key, positions.push(x - middle[0], z - middle[2], -(y - middle[1])) / 3 - 1);
      at.push(places.get(key));
    } else if (kind === "f") {
      const corners = v.map((c) => at[Number(c.split("/")[0]) - 1]);
      for (let i = 2; i < corners.length; i++) if (new Set([corners[0], corners[i - 1], corners[i]]).size === 3) index.push(corners[0], corners[i - 1], corners[i]);
    }
  }
  const g = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(positions), 3)).setIndex(index);
  g.computeVertexNormals();
  const mesh = { positions: g.attributes.position.array, normals: g.attributes.normal.array, index: new Uint32Array(index) };
  return keep < 1 ? fewer(mesh, keep, error) : mesh;
}
/** Several meshes as one. */
export function together(meshes) {
  const positions = [], normals = [], index = [];
  for (const m of meshes) {
    const base = positions.length / 3;
    for (const x of m.positions) positions.push(x);
    for (const x of m.normals) normals.push(x);
    for (const i of m.index) index.push(i + base);
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), index: new Uint32Array(index) };
}
/** The middle of a mesh, and the place on its surface that somebody looking from `dir` sees nearest to `to` (or to its middle). */
export function facing({ positions }, dir, to = null) {
  const d = new THREE.Vector3(...dir).normalize(), p = new THREE.Vector3();
  const box = new THREE.Box3().setFromArray(positions);
  const middle = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).length();
  const aim = to ? new THREE.Vector3(...to) : middle;
  let best = -Infinity, point = middle.clone();
  for (let i = 0; i < positions.length; i += 3) {
    p.fromArray(positions, i).sub(aim);
    const depth = p.dot(d), aside = p.addScaledVector(d, -depth).length();
    const score = depth - (aside * aside * 12) / size;
    if (score > best) [best, point] = [score, new THREE.Vector3().fromArray(positions, i)];
  }
  return { middle: middle.toArray(), point: point.toArray() };
}
