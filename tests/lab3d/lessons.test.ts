// The lessons in fixtures/: each is a lab the app accepts, and every part, path and asset it names is really there. In the frame a
// name that leads nowhere is only a warning in the console, and the student gets a step that points at nothing.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readPartsFile } from "../../lib/assets/parts";
import { SHARED_ASSETS, SHARED_FOLDER } from "../../lib/assets/shared";
import { checkWidget } from "../../lib/widgets";

interface Lab {
  kind: string;
  data: {
    assets?: string[];
    script?: string;
    explore?: {
      model?: string;
      parts?: (string | { name: string })[];
      flows?: (string | { path: string })[];
      tour?: { look?: string; flow?: string }[];
      practice?: (string | { part: string })[];
    };
  };
}
const LESSONS = ["eye-picture", "engine-strokes", "seasons", "heart-twice", "leaf-pore", "dna-copy"];
const partsOf = (name: string) => {
  const asset = SHARED_ASSETS.find((a) => a.name === name);
  if (asset?.kind !== "model") return null;
  const read = readPartsFile(fs.readFileSync(path.join(process.cwd(), SHARED_FOLDER, asset.file.replace(/\.glb$/, ".parts.json")), "utf8"));
  if (!read.ok) throw new Error(`${name}: ${read.issues.join("; ")}`);
  return read.parts;
};

describe.each(LESSONS)("the lesson %s", (name) => {
  const lab = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", `${name}.json`), "utf8")) as Lab;
  const { assets = [], script = "", explore = {} } = lab.data;
  const models = assets.map(partsOf).filter((p) => p !== null);
  const called = (fn: string) => [...script.matchAll(new RegExp(`\\b${fn}\\(\\s*'([^']+)'`, "g"))].map((m) => m[1]);

  it("is a lab the app accepts", () => {
    expect(checkWidget(lab)).toMatchObject({ ok: true });
  });
  it("uses only assets that ship with the app, and names each one it uses", () => {
    for (const a of assets) expect(SHARED_ASSETS.map((s) => s.name)).toContain(a);
    for (const a of [...called("model"), ...called("texture"), ...called("sound"), ...(explore.model ? [explore.model] : [])]) expect(assets).toContain(a);
  });
  it("names only parts and paths that are there", () => {
    // A script can make parts of its own: part('name', object), or a choice of names given to part() a line earlier.
    const points = new Set([...models.flatMap((m) => Object.keys(m.points)), ...[...script.matchAll(/'([a-z_]+)'/g)].map((m) => m[1])]);
    const paths = new Set(models.flatMap((m) => Object.keys(m.paths)));
    const parts = [...(explore.parts ?? []).map((p) => (typeof p === "string" ? p : p.name)), ...(explore.practice ?? []).map((p) => (typeof p === "string" ? p : p.part)), ...(explore.tour ?? []).flatMap((s) => s.look ?? [])];
    for (const p of parts) expect([...points]).toContain(p);
    for (const p of [...(explore.flows ?? []).map((f) => (typeof f === "string" ? f : f.path)), ...(explore.tour ?? []).flatMap((s) => s.flow ?? []), ...called("flow")]) expect([...paths]).toContain(p);
  });
  it("walks to and asks about things there are, not empty places", () => {
    // Without a piece of its own, a part that lies behind others turns the whole model see-through and shows nothing.
    const points = Object.assign({}, ...models.map((m) => m.points)) as Record<string, { node?: string }>;
    const met = [...(explore.tour ?? []).flatMap((s) => s.look ?? []), ...(explore.practice ?? []).map((p) => (typeof p === "string" ? p : p.part))];
    expect(met.filter((p) => points[p] && !points[p].node)).toEqual([]);
  });
});
