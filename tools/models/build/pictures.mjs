// Pictures for the builders, as WebP: the size a lab can show, from NASA's large maps. LAB_NASA is the folder they're in.
import path from "node:path";
import { dep } from "./deps.mjs";

export const sharp = (await dep("sharp")).default;
const folder = process.env.LAB_NASA;
export const source = (file) => {
  if (!folder) throw new Error("Set LAB_NASA to the folder with NASA's maps: tools/models/build/README.md");
  return path.join(folder, file);
};
export const webp = (file, width, quality = 78) => sharp(source(file), { limitInputPixels: false }).resize(width, width / 2, { kernel: "lanczos3" }).webp({ quality, effort: 6 }).toBuffer();

/** A ball's surface with its map on it: longitude and latitude in degrees, `front` the longitude that faces the student. */
export function globe(radius, { from = -180, to = 180, front = 0, across = 192, up = 96, height = () => 0 } = {}) {
  const positions = [], normals = [], uv = [], index = [];
  const n = Math.max(2, Math.round((across * (to - from)) / 360));
  const place = (lon, lat, r) => {
    const [a, b] = [((lon - front) * Math.PI) / 180, (lat * Math.PI) / 180];
    return [r * Math.cos(b) * Math.sin(a), r * Math.sin(b), r * Math.cos(b) * Math.cos(a)];
  };
  for (let j = 0; j <= up; j++) {
    for (let i = 0; i <= n; i++) {
      const lon = from + ((to - from) * i) / n, lat = 90 - (180 * j) / up;
      const r = radius + height(lon, lat);
      positions.push(...place(lon, lat, r));
      normals.push(...place(lon, lat, 1));
      uv.push((lon + 180) / 360, (90 - lat) / 180);
      if (i < n && j < up) {
        const a = j * (n + 1) + i;
        if (j > 0) index.push(a, a + n + 1, a + 1);
        if (j < up - 1) index.push(a + 1, a + n + 1, a + n + 2);
      }
    }
  }
  return { mesh: { positions: new Float32Array(positions), normals: new Float32Array(normals), index: new Uint32Array(index), uv: new Float32Array(uv) }, place };
}
