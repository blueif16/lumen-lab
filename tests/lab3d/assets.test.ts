// Lab assets (lib/assets): ours ship with the app and pass their own checks; a person's own go through the real routes, two
// people with their own cookies, with the limits and the owner check; parts files and what the bytes are.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Credits } from "../../components/widget/Credits";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-lab-assets-"));
vi.mock("../../lib/fireworks", () => ({ callModel: () => { throw new Error("tests never call Fireworks"); } }));

const { COOKIE, newToken } = await import("../../lib/account/cookie");
const { personFor } = await import("../../lib/account/people");
const { SHARED_ASSETS, SHARED_FOLDER } = await import("../../lib/assets/shared");
const { ASSET_LIMITS, kindOfType, sniffType } = await import("../../lib/assets/types");
const { PARTS_LIMITS, readPartsFile } = await import("../../lib/assets/parts");
const { labAssetIssues, listAssets } = await import("../../lib/assets/store");
const { assetListMd } = await import("../../lib/widgets/guide3d");
const { creditsOf, licenceUrl, OUR_OWN } = await import("../../lib/assets/credit");
const { fetchLabAssets } = await import("../../lib/assets/client");
const { storage } = await import("../../lib/storage");
const r = {
  list: await import("../../app/api/lab-assets/route"),
  one: await import("../../app/api/lab-assets/[name]/route"),
};

const URL_ = "http://localhost:3129/api/lab-assets";
const params = (name: string) => ({ params: Promise.resolve({ name }) });

/** A .glb that says it is as long as it is: the header, and a JSON chunk of spaces. */
function glb(bytes = 64): Uint8Array {
  const out = new Uint8Array(bytes);
  const view = new DataView(out.buffer);
  out.set(new TextEncoder().encode("glTF"));
  view.setUint32(4, 2, true);
  view.setUint32(8, bytes, true);
  view.setUint32(12, bytes - 20, true);
  out.set(new TextEncoder().encode("JSON"), 16);
  out.fill(0x20, 20);
  return out;
}
const png = () => Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]);
const parts = (o: object = {}) => JSON.stringify({ version: 1, points: { tip: { label: "Tip", at: [0, 1, 0] } }, ...o });

function browser() {
  const token = newToken();
  const headers = { cookie: `${COOKIE}=${token}` };
  const send = (form: Record<string, string | Uint8Array>) => {
    const body = new FormData();
    for (const [k, v] of Object.entries(form)) body.set(k, typeof v === "string" ? v : new Blob([v as Uint8Array<ArrayBuffer>]));
    return r.list.POST(new Request(URL_, { method: "POST", headers, body }));
  };
  return {
    id: async () => (await personFor(token)).id,
    send,
    list: (q = "") => r.list.GET(new Request(`${URL_}${q}`, { headers })),
    get: (name: string, extra: Record<string, string> = {}) => r.one.GET(new Request(`${URL_}/${name}`, { headers: { ...headers, ...extra } }), params(name)),
    remove: (name: string) => r.one.DELETE(new Request(`${URL_}/${name}`, { method: "DELETE", headers }), params(name)),
  };
}
const ann = browser(), bob = browser();

describe("ours", () => {
  it.each(SHARED_ASSETS.map((a) => [a.name, a] as const))("%s is there, is what its kind says, and is credited", (_, a) => {
    const file = path.join(process.cwd(), SHARED_FOLDER, a.file);
    const head = fs.readFileSync(file).subarray(0, 16);
    const type = sniffType(head);
    expect(type).not.toBeNull();
    expect(kindOfType(type!)).toBe(a.kind);
    expect(fs.statSync(file).size).toBeLessThanOrEqual(ASSET_LIMITS.bytes[a.kind]);
    expect(a.credit?.licence).toBeTruthy();
    expect(a.credit?.url).toMatch(/^https:\/\//);
  });

  it.each(SHARED_ASSETS.filter((a) => a.kind === "model").map((a) => [a.name, a] as const))("%s has a parts file that passes", (_, a) => {
    const file = path.join(process.cwd(), SHARED_FOLDER, a.file.replace(/\.glb$/, ".parts.json"));
    const read = readPartsFile(fs.readFileSync(file, "utf8"));
    expect(read.ok ? null : read.issues).toBeNull();
  });

  it("together are small enough for one lab", () => {
    const total = SHARED_ASSETS.reduce((sum, a) => sum + fs.statSync(path.join(process.cwd(), SHARED_FOLDER, a.file)).size, 0);
    expect(total).toBeLessThan(ASSET_LIMITS.bytesPerLab);
  });
});

describe("who made them", () => {
  it.each(SHARED_ASSETS.filter((a) => a.credit?.licence !== OUR_OWN).map((a) => [a.name, a] as const))("%s names its maker, its source and its licence under the lab", (_, a) => {
    const [line] = creditsOf([a]);
    expect(line.text).toContain(a.credit!.author);
    expect(line.url).toMatch(/^https:/);
    // What a licence of Creative Commons asks for: the work, its maker, the licence with its page, and that it was changed.
    if (/^CC/.test(a.credit!.licence)) expect(line.licenceUrl).toMatch(/^https:\/\/creativecommons\.org\/(licenses\/by(-sa)?\/\d\.\d|publicdomain\/zero\/1\.0)\/$/);
    expect(line.licence).toMatch(/CC|public domain/);
    expect(line.changed).toBe(true);
    expect(line.text).not.toMatch(/LearnE|gpt|Hyper3D/i);
  });
  it("needs no line for what we built ourselves, and one for two models of the same work", () => {
    const of = (...names: string[]) => creditsOf(names.map((n) => SHARED_ASSETS.find((a) => a.name === n)!));
    expect(of("eye", "engine")).toEqual([]);
    expect(of("brain", "heart-inside", "heartbeat").map((l) => l.kind)).toEqual(["model", "sound"]);
    expect(creditsOf([{ kind: "model", credit: null }])).toEqual([]);
  });
  it("names a maker with the words they ask for", () => {
    const html = renderToStaticMarkup(createElement(Credits, { lines: creditsOf(SHARED_ASSETS.filter((a) => a.name === "brain")) }));
    expect(html.replace(/<[^>]+>/g, "")).toBe("Model: BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International, changed by us");
    expect(html).toContain('href="https://creativecommons.org/licenses/by/4.0/"');
  });
  it("knows the page of each Creative Commons licence", () => {
    expect(licenceUrl("CC BY-SA 3.0")).toBe("https://creativecommons.org/licenses/by-sa/3.0/");
    expect(licenceUrl("public domain (NASA)")).toBeNull();
  });
  it("reach the page with the assets, and are drawn with links under the lab", async () => {
    vi.stubGlobal("fetch", (url: string) => (url.includes("?") ? ann.list(url.slice(url.indexOf("?"))) : ann.get(url.split("/").at(-1)!)));
    try {
      const { assets, credits } = await fetchLabAssets(["heartbeat", "heart"]);
      expect(assets.map((a) => a.name)).toEqual(["heartbeat", "heart"]);
      expect(credits.map((c) => c.text)).toEqual(["Human heart beating at 61 bpm, Benboncan (Freesound)", "Heart anterior exterior view, Patrick J. Lynch"]);
      const html = renderToStaticMarkup(createElement(Credits, { lines: credits }));
      expect(html).toContain('href="https://creativecommons.org/licenses/by/2.5/"');
      expect(html.replace(/<[^>]+>/g, "")).toContain("Model: Heart anterior exterior view, Patrick J. Lynch, CC BY 2.5, changed by us");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("the list for whoever writes a lab", () => {
  it("has every part and path of every model, and its label or a name that says it", async () => {
    const all = await listAssets(null), lines = assetListMd(all).split("\n");
    for (const a of all) {
      const line = lines.find((l) => l.startsWith(`- \`${a.name}\``))!;
      for (const [name, p] of [...Object.entries(a.parts?.points ?? {}), ...Object.entries(a.parts?.paths ?? {})]) {
        const inWords = `${name[0].toUpperCase()}${name.slice(1).replaceAll("_", " ")}`;
        if (p.label === inWords) expect(line).toMatch(new RegExp(` ${name}(,|\\.| \\(along it)`));
        else expect(line).toContain(` ${name} (${p.label}`);
      }
      for (const p of Object.values(a.parts?.paths ?? {})) if (p.carries) expect(line).toContain(`along it: ${p.carries}`);
    }
    // A label that only says the name again isn't written out: it made the list a quarter longer.
    expect(lines.find((l) => l.startsWith("- `heart`"))).toContain("Parts: aorta, superior_vena_cava, pulmonary_trunk,");
  });
});

describe("what the bytes are", () => {
  const head = (...s: (string | number[])[]) => Uint8Array.from(s.flatMap((x) => (typeof x === "string" ? [...x].map((c) => c.charCodeAt(0)) : x)));
  it.each([
    ["model/gltf-binary", head("glTF", [2, 0, 0, 0])],
    ["image/png", png()],
    ["image/jpeg", head([0xff, 0xd8, 0xff, 0xe0])],
    ["image/webp", head("RIFF", [0, 0, 0, 0], "WEBP")],
    ["audio/wav", head("RIFF", [0, 0, 0, 0], "WAVE")],
    ["audio/mp4", head([0, 0, 0, 0x20], "ftypM4A ")],
    ["audio/ogg", head("OggS")],
    ["audio/mpeg", head("ID3")],
    [null, head("<!doctype html>")],
    [null, head("{\"asset\": {}}")],
  ])("%s", (type, bytes) => expect(sniffType(bytes)).toBe(type));
});

describe("parts files", () => {
  const issues = (text: string) => {
    const read = readPartsFile(text);
    return read.ok ? [] : read.issues;
  };
  it("takes points and paths, a path through named points", () => {
    const read = readPartsFile(parts({ paths: { route: { label: "Route", points: [[0, 0, 0], [0, 1, 0]], through: ["tip"] } } }));
    expect(read.ok && read.parts.paths.route.through).toEqual(["tip"]);
  });
  it("says how a piece comes off, where to see it from and what a path carries, and older files needn't", () => {
    const read = readPartsFile(parts({
      points: { cap: { label: "Cap", at: [0, 1, 0], node: "cap", apart: [0, 2, 0], from: [0, 0, 1] }, tip: { label: "Tip", at: [0, 1, 0] } },
      paths: { route: { label: "Route", points: [[0, 0, 0], [0, 1, 0]], carries: "Light", color: "#ffc400" } },
    }));
    expect(read.ok && read.parts.points.cap).toMatchObject({ apart: [0, 2, 0], from: [0, 0, 1] });
    expect(read.ok && read.parts.points.tip).toMatchObject({ apart: null, from: null });
    expect(read.ok && read.parts.paths.route).toMatchObject({ carries: "Light", color: "#ffc400" });
  });
  it.each([
    ["a piece that comes apart without a node to move", parts({ points: { tip: { label: "Tip", at: [0, 1, 0], apart: [0, 1, 0] } } })],
    ["a side to look from that is no direction", parts({ points: { tip: { label: "Tip", at: [0, 1, 0], from: [0, 0, 0] } } })],
    ["a colour by name", parts({ paths: { p: { label: "P", points: [[0, 0, 0], [1, 0, 0]], color: "red" } } })],
    ["no version", JSON.stringify({ points: {} })],
    ["not JSON", "{points"],
    ["a name that isn't one", parts({ points: { "Big Toe": { label: "x", at: [0, 0, 0] } } })],
    ["a point that isn't three numbers", parts({ points: { tip: { label: "Tip", at: [0, 1] } } })],
    ["a path of one point", parts({ paths: { p: { label: "P", points: [[0, 0, 0]] } } })],
    ["a name that is a point and a path", parts({ paths: { tip: { label: "T", points: [[0, 0, 0], [1, 0, 0]] } } })],
    ["a path through a point that isn't there", parts({ paths: { p: { label: "P", points: [[0, 0, 0], [1, 0, 0]], through: ["nose"] } } })],
    ["too many points", parts({ points: Object.fromEntries(Array.from({ length: PARTS_LIMITS.points + 1 }, (_, i) => [`p${i}`, { label: "x", at: [0, 0, 0] }])) })],
  ])("refuses %s", (_, text) => expect(issues(text).length).toBeGreaterThan(0));
});

describe("a person's own, through the routes", () => {
  it("keeps a model with its parts file, and lists it after ours", async () => {
    const res = await ann.send({ name: "arm", file: glb(), parts: parts(), title: "My arm" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ name: "arm", kind: "model", type: "model/gltf-binary", owner: "own", title: "My arm", parts: { points: { tip: { at: [0, 1, 0] } } } });
    const { assets } = await (await ann.list()).json();
    expect(assets.map((a: { name: string }) => a.name)).toEqual([...SHARED_ASSETS.map((a) => a.name), "arm"]);
  });

  it("serves its bytes to its owner only: anyone else gets a 404, as if it weren't there", async () => {
    const mine = await ann.get("arm");
    expect(mine.status).toBe(200);
    expect(mine.headers.get("content-type")).toBe("model/gltf-binary");
    expect(mine.headers.get("cache-control")).toMatch(/^private/);
    expect(new Uint8Array(await mine.arrayBuffer())).toEqual(glb());
    expect((await bob.get("arm")).status).toBe(404);
    expect((await (await bob.list("?names=arm,skull")).json())).toMatchObject({ missing: ["arm"], assets: [{ name: "skull" }] });
    expect((await bob.remove("arm")).status).toBe(404);
    expect(await labAssetIssues(["arm"], (await bob.id()))).toEqual(['there is no asset "arm"']);
    expect(await labAssetIssues(["arm", "skull"], (await ann.id()))).toEqual([]);
  });

  it("serves ours to anyone, cached, and answers a matching etag with 304", async () => {
    const res = await bob.get("lantern");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toMatch(/^public/);
    expect(res.headers.get("content-security-policy")).toBe("sandbox; default-src 'none'");
    expect((await bob.get("lantern", { "if-none-match": res.headers.get("etag")! })).status).toBe(304);
  });

  it("goes by the bytes, never the name or what the upload says", async () => {
    const res = await ann.send({ name: "page", file: new TextEncoder().encode("<!doctype html><script>alert(1)</script>") });
    expect(res.status).toBe(415);
    expect((await ann.send({ name: "skin", file: png(), parts: parts() })).status).toBe(400); // only a model has parts
  });

  it.each([
    ["no cookie", 401, () => r.list.POST(new Request(URL_, { method: "POST", body: (() => { const f = new FormData(); f.set("name", "x"); f.set("file", new Blob([glb() as Uint8Array<ArrayBuffer>])); return f; })() }))],
    ["one of our names", 409, () => ann.send({ name: "skull", file: glb() })],
    ["a name with capitals", 400, () => ann.send({ name: "My-Arm", file: glb() })],
    ["a model cut short on the way", 400, () => ann.send({ name: "cut", file: glb(64).subarray(0, 40) })],
    ["a parts file that doesn't pass", 400, () => ann.send({ name: "arm2", file: glb(), parts: "{}" })],
  ])("refuses %s (%i)", async (_, status, call) => expect((await call()).status).toBe(status));

  it("refuses a file over its kind's limit", async () => {
    const big = new Uint8Array(ASSET_LIMITS.bytes.texture + 1);
    big.set(png());
    const res = await ann.send({ name: "huge", file: big });
    expect(res.status).toBe(413);
  });

  it("leaves out one with a faulty parts file and says which, keeps the rest, and lets its owner put it right", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await ann.send({ name: "bolt", file: glb(), parts: parts() })).status).toBe(200);
    await storage().put(`lab-assets/${await ann.id()}/bolt.parts.json`, "{\"version\": 1, \"points\": 3}");
    const names = async () => (await (await ann.list()).json()).assets.map((a: { name: string }) => a.name);
    expect(await names()).toEqual([...SHARED_ASSETS.map((a) => a.name), "arm"]);
    expect(said.mock.calls.flat().join(" ")).toMatch(/lab asset left out: .*bolt\.parts\.json doesn't pass: /);
    expect((await (await ann.list("?names=bolt,arm")).json())).toMatchObject({ missing: ["bolt"], assets: [{ name: "arm" }] });
    expect((await ann.send({ name: "bolt", file: glb(80), parts: parts() })).status).toBe(200);
    expect(await names()).toContain("bolt");
    await storage().put(`lab-assets/${await ann.id()}/bolt.parts.json`, "no parts file");
    expect((await ann.remove("bolt")).status).toBe(200);
    said.mockRestore();
  });

  it("does the same with one of ours", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-ours-")), folder = path.join(root, SHARED_FOLDER);
    fs.mkdirSync(folder, { recursive: true });
    for (const name of ["skull", "lantern"]) fs.writeFileSync(path.join(folder, `${name}.glb`), glb());
    fs.writeFileSync(path.join(folder, "skull.parts.json"), "{");
    fs.writeFileSync(path.join(folder, "lantern.parts.json"), parts());
    const cwd = vi.spyOn(process, "cwd").mockReturnValue(root);
    try {
      expect((await listAssets(null)).map((a) => a.name)).toEqual(["lantern"]);
      expect(said.mock.calls.flat().join(" ")).toContain("skull.parts.json");
    } finally {
      cwd.mockRestore();
      said.mockRestore();
      fs.rmSync(root, { recursive: true });
    }
  });

  it("removes its own, and then it is gone", async () => {
    expect((await ann.remove("arm")).status).toBe(200);
    expect((await ann.get("arm")).status).toBe(404);
    expect((await ann.remove("skull")).status).toBe(404); // ours can't be removed
  });
});
