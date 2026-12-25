// A 3D lab's frame and data: the policy adds only what three.js needs, the scripts load in order, the schema checks what
// the model writes, the kit's names match the stage's, and the guide's worked example is the fixture that runs.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { runInThisContext } from "node:vm";
import { parse, type DefaultTreeAdapterTypes as T } from "parse5";
import { describe, expect, it } from "vitest";
import type { WidgetSpec } from "../../lib/board/types";
import { checkWidget } from "../../lib/widgets";
import { LAB_3D_MD } from "../../lib/widgets/guide3d";
import { KIT_3D } from "../../lib/widgets/lab3d";
import { buildWidgetDoc, isDeep, widgetPolicy, type WidgetFrameConfig } from "../../lib/widgets/srcdoc";

const ORIGIN = "http://localhost:3000";
const config: WidgetFrameConfig = { token: "t0k3n", origin: ORIGIN, interactive: true };
const FIXTURES = path.join(import.meta.dirname, "fixtures");
const fixture = (name: string) => JSON.parse(readFileSync(path.join(FIXTURES, `${name}.json`), "utf8")) as WidgetSpec;
const lab3d = (data: Record<string, unknown>): WidgetSpec => ({ kind: "lab", title: "A 3D lab", data: { stage: "3d", script: "box(1);", ...data } });
const issues = (spec: WidgetSpec) => {
  const check = checkWidget(spec);
  return check.ok ? [] : check.issues;
};

type El = T.Element;
function elements(node: T.Node, name: string, found: El[] = []): El[] {
  if ("tagName" in node && node.tagName === name) found.push(node);
  if ("childNodes" in node) node.childNodes.forEach((c) => elements(c, name, found));
  return found;
}
const attrs = (el: El) => Object.fromEntries(el.attrs.map((a) => [a.name, a.value]));
const rules = (policy: string) => Object.fromEntries(policy.split("; ").map((r) => [r.split(" ")[0], r.split(" ").slice(1)]));

describe("the policy of a 3D frame", () => {
  const flat = rules(widgetPolicy(ORIGIN));
  const deep = rules(widgetPolicy(ORIGIN, { deep: true }));
  it("adds WebAssembly (the meshopt decoder) and blob: pictures (a model's textures), and nothing else", () => {
    expect(deep["script-src"]).toEqual([...flat["script-src"].slice(0, 1), "'wasm-unsafe-eval'", ...flat["script-src"].slice(1)]);
    expect(deep["img-src"]).toEqual(["data:", "blob:"]);
    expect({ ...deep, "script-src": null, "img-src": null }).toEqual({ ...flat, "script-src": null, "img-src": null });
  });
  it("still has no network, no media, no workers and no eval", () => {
    for (const directive of ["connect-src", "media-src", "worker-src", "child-src", "frame-src"]) expect(deep[directive]).toBeUndefined();
    expect(deep["script-src"]).not.toContain("'unsafe-eval'");
    expect(deep["default-src"]).toEqual(["'none'"]);
  });
});

describe("the document of a 3D lab", () => {
  const scripts = (spec: WidgetSpec) => elements(parse(buildWidgetDoc(spec, config)), "script").map(attrs).map((a) => a.src).filter(Boolean);
  it("loads three.js and the stage after the runtime and before the lab kit, with the deep policy", () => {
    const spec = fixture("lantern");
    expect(isDeep(spec)).toBe(true);
    expect(scripts(spec)).toEqual(["pure.js", "runtime.js", "vendor/three.js", "stage3d.js", "lab.js"].map((f) => `${ORIGIN}/widget-frame/${f}`));
    const doc = parse(buildWidgetDoc(spec, config));
    expect(elements(doc, "meta").map(attrs).find((m) => m["http-equiv"])?.content).toBe(widgetPolicy(ORIGIN, { deep: true }));
    expect(elements(doc, "link").map(attrs).map((l) => l.href)).toContain(`${ORIGIN}/widget-frame/stage3d.css`);
  });
  it("leaves a 2D lab as it was", () => {
    const spec: WidgetSpec = { kind: "lab", title: "2D", data: { view: { x: [0, 1], y: [0, 1] }, script: "draw(() => {});" } };
    expect(isDeep(spec)).toBe(false);
    expect(scripts(spec)).toEqual(["pure.js", "runtime.js", "lab.js"].map((f) => `${ORIGIN}/widget-frame/${f}`));
  });
  it("doesn't load KaTeX for the ${…} of template strings", () => {
    const links = elements(parse(buildWidgetDoc(lab3d({ script: "box(1); const s = `${1 + 1} m`;" }), config)), "link").map(attrs);
    expect(links.some((l) => /katex/.test(l.href ?? ""))).toBe(false);
  });
});

describe("the 3D schema", () => {
  it.each(readdirSync(FIXTURES).filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, "")))("passes the fixture %s", (name) => {
    expect(issues(fixture(name))).toEqual([]);
  });
  it("takes the stage in any case, and fills in a slider's step", () => {
    const check = checkWidget(lab3d({ stage: " 3D ", controls: [{ type: "slider", id: "a", label: "A", min: 0, max: 10 }] }));
    expect(check.ok && check.spec.data).toMatchObject({ stage: "3d", assets: [], controls: [{ step: expect.any(Number), value: expect.any(Number) }] });
  });
  it.each([
    ["a stage that isn't one", { stage: "4d" }, "stage"],
    ["handles", { controls: [{ type: "handle", id: "h", label: "H", x: 0, y: 0 }] }, "no handles"],
    ["an asset the script uses but doesn't name", { script: "model('skull');" }, "skull"],
    ["a sound it doesn't name", { assets: ["skull"], script: "model('skull'); sound('heartbeat').play();" }, "heartbeat"],
    ["an asset name that isn't one", { assets: ["Skull Model"] }, "asset"],
    ["too many assets", { assets: ["a", "b", "c", "d", "e", "f", "g", "h", "i"] }, "at most"],
    ["a script that doesn't parse", { script: "box(1);\nconst = 2;" }, "script"],
    ["show() of a readout it doesn't have", { script: "box(1); draw(() => show('speed', 1));" }, "speed"],
    ["nothing to show", { script: "", explore: { parts: ["pole"] } }, "explore"],
    ["a script too long", { script: `box(1); // ${"x".repeat(20_001)}` }, "characters"],
  ])("refuses %s", (_, data, words) => {
    const found = issues(lab3d(data));
    expect(found.length).toBeGreaterThan(0);
    expect(found.join(" | ")).toContain(words);
  });
});

describe("the kit's names", () => {
  it("are the ones the stage hands the script, and the lab kit's own", () => {
    const stage = readFileSync(path.join(process.cwd(), "public/widget-frame/stage3d.js"), "utf8");
    const api = /api: \{([^}]*)\}/.exec(stage)![1].split(",").map((s) => s.trim()).filter(Boolean);
    const labKit = ["v", "draw", "loop", "on", "show", "set", "deg", "rad", "clamp", "lerp", "report", "mark", "action"];
    expect([...KIT_3D].sort()).toEqual([...labKit, ...api].sort());
  });
});

describe("the guide", () => {
  it("has two worked examples that are fixtures, which run in tests/lab3d/drive.ts", () => {
    const [explore, scripted] = [...LAB_3D_MD.matchAll(/```json\n([\s\S]*?)\n```/g)].map((m) => JSON.parse(m[1]));
    const js = /```js\n([\s\S]*?)\n```/.exec(LAB_3D_MD)![1];
    expect(explore).toEqual(fixture("lantern-walk"));
    expect({ ...scripted, data: { ...scripted.data, script: js } }).toEqual(fixture("lantern"));
  });
  it("names every function of the kit", () => {
    for (const name of KIT_3D) expect(LAB_3D_MD).toMatch(new RegExp(`\\b${name}\\b`));
  });
});

describe("the line of a 3D script's error", () => {
  const P = (() => {
    runInThisContext(readFileSync(path.join(process.cwd(), "public/widget-frame/pure.js"), "utf8"));
    return (globalThis as unknown as { widgetPure: { lineOf(e: unknown): number | null } }).widgetPure;
  })();
  it("is the script's own line, not the kit's lab.js or stage3d.js", () => {
    const stack = [
      "Error: rod(): make objects once",
      "    at making (http://h/widget-frame/stage3d.js:230:13)",
      "    at on (http://h/widget-frame/lab.js:263:9)",
      "    at draw (lab.js:15:3)",
      "    at pass (http://h/widget-frame/lab.js:400:3)",
    ].join("\n");
    expect(P.lineOf({ stack })).toBe(15);
    expect(P.lineOf({ stack: "TypeError: x\n    at draw (lab.js:12:7)" })).toBe(12);
    expect(P.lineOf({ stack: "draw@lab.js:9:4\npass@http://h/widget-frame/lab.js:400:3" })).toBe(9);
    expect(P.lineOf({ stack: "Error\n    at http://h/widget-frame/lab.js:263:9" })).toBeNull();
  });
});
