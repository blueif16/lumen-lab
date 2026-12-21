// Drives /dev/lab3d in a real browser and checks that 3D labs work: each fixture says ready (the broken one says failed, with
// its line), dragging turns the scene, a slider changes it, tapping a part picks it and plays its sound, a lab off the screen
// stands still, each frame has one WebGL context; and measures time to ready, frame rate and memory with two 3D labs on one
// page. Then the labs the model wrote last (tests/lab3d/try-model.ts): ready or failed, and why.
//
//   pnpm tsx tests/lab3d/drive.ts [http://localhost:3129] [screenshot folder] [runs]
//
// A dev server has to be running. Nothing here calls a model. Headless Chromium draws WebGL on the CPU (SwiftShader), so
// frame rates here are a floor, not what a laptop's GPU gives.
import { execSync } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import { chromium, type Frame, type Page } from "playwright";
import { letIn } from "../remote";

const base = process.argv[2] ?? "http://localhost:3129";
const shots = process.argv[3] ?? "/tmp/claude-1000/s/701177536258/scratchpad/lab3d";
const RUNS = Number(process.argv[4] ?? 1);
mkdirSync(shots, { recursive: true });
const FIXTURES = readdirSync(path.join(import.meta.dirname, "fixtures")).filter((f) => f.endsWith(".json") && !f.startsWith("probe-")).map((f) => f.replace(/\.json$/, ""));
// Headless Chromium gives sandboxed frames their own process only with --site-per-process, and draws WebGL only with these.
const ARGS = ["--site-per-process", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"];

// In every frame before its scripts: count WebGL contexts and sound sources started.
const INIT = `(() => {
  window.__gl = 0; window.__starts = 0;
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...a) {
    const c = getContext.call(this, type, ...a);
    if (c && /webgl/.test(type) && !this.__counted) { this.__counted = true; window.__gl++; }
    return c;
  };
  if (window.AudioBufferSourceNode) {
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) { window.__starts++; window.__audio = this.context; return start.apply(this, a); };
  }
})()`;

type Result = { what: string; ok: boolean; note?: string };
const all: Result[][] = [];
const measures: Record<string, number[]> = {};
const measure = (what: string, n: number) => (measures[what] ??= []).push(n);

async function frameOf(page: Page, name: string): Promise<Frame> {
  const frame = await (await page.locator(`[data-fixture="${name}"] iframe`).first().elementHandle())?.contentFrame();
  if (!frame) throw new Error(`No frame for ${name}`);
  return frame;
}
const statusOf = (page: Page, name: string) => page.locator(`[data-fixture="${name}"] [data-widget-status]`).first().getAttribute("data-widget-status");
const saidOf = async (page: Page, name: string) => (await page.locator(`[data-fixture="${name}"] [data-said]`).first().textContent()) ?? "";
const frames = (f: Frame) => f.evaluate(`Number(document.querySelector("canvas.scene3d")?.dataset.frames ?? 0)`) as Promise<number>;
const readout = (f: Frame, label: string) => f.evaluate(`(() => { for (const d of document.querySelectorAll(".readouts div")) if (d.querySelector("dt")?.textContent?.trim() === ${JSON.stringify(label)}) return d.querySelector("dd")?.textContent?.trim() ?? null; return null; })()`) as Promise<string | null>;
const picture = async (page: Page, name: string) => (await page.locator(`[data-fixture="${name}"] iframe`).first().screenshot()).toString("base64");
/** Whether the lab's picture changes from `before` within a few seconds: on a CPU renderer shared by several labs, a frame can wait. */
async function changes(page: Page, name: string, before: string, within = 4000) {
  for (const end = Date.now() + within; Date.now() < end; await page.waitForTimeout(250)) if ((await picture(page, name)) !== before) return true;
  return false;
}
async function settle(page: Page, names: string[], timeout = 20_000) {
  for (const n of names) {
    await page.waitForFunction((x) => {
      const s = document.querySelector(`[data-fixture="${x}"] [data-widget-status]`)?.getAttribute("data-widget-status");
      return s && s !== "building";
    }, n, { timeout }).catch(() => {});
  }
}
/** Resident memory of the browser and every process under it, in MB. */
function memoryOf(pid: number): number {
  const tree = execSync(`ps -e -o pid=,ppid=,rss=`).toString().trim().split("\n").map((l) => l.trim().split(/\s+/).map(Number));
  const within = new Set([pid]);
  for (let grew = true; grew;) {
    grew = false;
    for (const [p, pp] of tree) {
      if (within.has(pp) && !within.has(p)) {
        within.add(p);
        grew = true;
      }
    }
  }
  return Math.round(tree.filter(([p]) => within.has(p)).reduce((s, [, , rss]) => s + rss, 0) / 1024);
}

async function run(n: number) {
  const results: Result[] = [];
  const check = (what: string, ok: boolean, note?: string) => {
    results.push({ what, ok, note });
    console.log(`${ok ? "ok  " : "FAIL"} ${what}${note ? `: ${note}` : ""}`);
  };
  const server = await chromium.launchServer({ args: ARGS });
  const browser = await chromium.connect(server.wsEndpoint());
  const context = await browser.newContext({ viewport: { width: 1500, height: 1100 } });
  await letIn(context, base);
  await context.addInitScript(INIT);
  const page = await context.newPage();

  // Every fixture says what it is; the broken one names its line.
  await page.goto(`${base}/dev/lab3d?only=${FIXTURES.join(",")}`, { waitUntil: "load" });
  await settle(page, FIXTURES);
  for (const name of FIXTURES) {
    const status = await statusOf(page, name);
    const said = await saidOf(page, name);
    const expected = name === "broken-3d" ? "failed" : "ready";
    check(`${name} is ${expected}`, status === expected, said);
    const ms = /ready (\d+) ms/.exec(said);
    if (ms) measure(`time to ready, ${name} (ms)`, Number(ms[1]));
  }
  const broken = await saidOf(page, "broken-3d");
  check("the broken lab names the error and its line", /TypeError/.test(broken) && /line 3 of the script/.test(broken), broken);
  await page.screenshot({ path: `${shots}/drive-${n}-gallery.png`, fullPage: true });

  // One WebGL context in each 3D frame.
  for (const name of FIXTURES.filter((x) => x !== "broken-3d")) {
    const f = await frameOf(page, name);
    const gl = await f.evaluate("window.__gl");
    if (gl !== 1) check(`${name} has one WebGL context`, false, String(gl));
  }
  check("each working 3D frame made exactly one WebGL context", !results.some((r) => /WebGL context$/.test(r.what) && !r.ok));

  // Dragging turns the scene.
  await page.locator('[data-fixture="lantern"]').scrollIntoViewIfNeeded();
  const lantern = await frameOf(page, "lantern");
  const before = await picture(page, "lantern");
  const box = (await page.locator('[data-fixture="lantern"] iframe').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.35);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + box.width * (0.5 + i * 0.02), box.y + box.height * 0.35);
  await page.mouse.up();
  check("dragging turns the scene", await changes(page, "lantern", before));
  // The keys turn it too, and Home goes back.
  await page.locator('[data-fixture="lantern"] iframe').first().focus().catch(() => {});
  await lantern.locator("canvas.scene3d").focus();
  const k0 = await picture(page, "lantern");
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowLeft");
  check("the arrow keys turn it", await changes(page, "lantern", k0));

  // A slider changes the scene and its readout.
  await page.locator('[data-fixture="desk-lamp"]').scrollIntoViewIfNeeded();
  const lamp = await frameOf(page, "desk-lamp");
  const h0 = await readout(lamp, "Shade height");
  const p0 = await picture(page, "desk-lamp");
  await lamp.locator("input[type=range]").first().focus();
  for (let i = 0; i < 15; i++) await page.keyboard.press("ArrowRight");
  const moved = await changes(page, "desk-lamp", p0);
  const h1 = await readout(lamp, "Shade height");
  check("a slider moves the joint and its readout", h0 !== h1 && moved, `${h0} → ${h1}`);

  // Tapping a part picks it, and plays the lab's sound.
  await page.locator('[data-fixture="lantern-sound"]').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const tapLab = await frameOf(page, "lantern-sound");
  const pin = await tapLab.evaluate(`(() => { for (const l of document.querySelectorAll(".label3d")) if (l.textContent.trim() === "Pole") { const r = l.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.bottom - 3 }; } return null; })()`) as { x: number; y: number } | null;
  if (!pin) check("the pole's label is there to tap", false);
  else {
    const at = (await page.locator('[data-fixture="lantern-sound"] iframe').boundingBox())!;
    await page.mouse.click(at.x + pin.x, at.y + pin.y);
    await page.waitForTimeout(600);
    const picked = await readout(tapLab, "Tapped");
    check("tapping a part picks it", picked === "Pole", String(picked));
    const sound = await tapLab.evaluate(`({ starts: window.__starts, state: window.__audio?.state ?? null })`) as { starts: number; state: string | null };
    check("the tap plays the lab's sound", sound.starts >= 1 && sound.state === "running", JSON.stringify(sound));
  }

  // The two demo labs, as the model wrote them (tests/lab3d/model-runs/r3.json, 1 and 10): the arm's joints move its gripper,
  // and the skull opens, picks a bone and beats.
  await page.locator('[data-fixture="robot-arm"]').scrollIntoViewIfNeeded();
  const arm = await frameOf(page, "robot-arm");
  const d0 = await readout(arm, "Gripper to cube");
  await arm.locator("input[type=range]").nth(1).focus();
  for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(300);
  check("the arm's shoulder moves its gripper", d0 !== (await readout(arm, "Gripper to cube")), `${d0} → ${await readout(arm, "Gripper to cube")}`);
  await page.locator('[data-fixture="skull"]').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const skull = await frameOf(page, "skull");
  const bone = await skull.evaluate(`(() => { for (const l of document.querySelectorAll(".label3d:not(.crowded)")) if (l.textContent.trim() === "Frontal bone") { const r = l.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.bottom - 3 }; } return null; })()`) as { x: number; y: number } | null;
  if (!bone) check("the frontal bone's label is there to tap", false);
  else {
    const at = (await page.locator('[data-fixture="skull"] iframe').boundingBox())!;
    await page.mouse.click(at.x + bone.x, at.y + bone.y);
    await page.waitForTimeout(600);
    const heard = await skull.evaluate(`({ starts: window.__starts, state: window.__audio?.state ?? null })`) as { starts: number; state: string | null };
    check("tapping a bone of the skull names it and plays the heartbeat", (await readout(skull, "Tapped")) === "Frontal bone" && heard.starts >= 1 && heard.state === "running", `${await readout(skull, "Tapped")}, ${JSON.stringify(heard)}`);
  }

  const whole = await picture(page, "skull");
  await skull.locator("input[type=range]").first().focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("PageUp");
  check("the skull's cut opens it", await changes(page, "skull", whole));
  await page.locator('[data-fixture="skull"]').screenshot({ path: `${shots}/drive-${n}-skull-open.png` });

  // A lab that is looping draws while it is seen, and stands still off the screen.
  await page.locator('[data-fixture="turntable"]').scrollIntoViewIfNeeded();
  const spin = await frameOf(page, "turntable");
  const s0 = await frames(spin);
  await page.waitForTimeout(1000);
  const s1 = await frames(spin);
  check("a looping lab draws while seen", s1 > s0 + 5, `${s1 - s0} frames in 1 s`);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.locator('[data-fixture="turntable"]').evaluate((el) => el.closest("main")?.append(Object.assign(document.createElement("div"), { style: "height: 3000px" })));
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(400);
  const o0 = await frames(spin);
  await page.waitForTimeout(1000);
  const o1 = await frames(spin);
  check("off the screen it stands still", o1 === o0, `${o1 - o0} frames in 1 s`);
  await page.locator('[data-fixture="turntable"]').scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  const b0 = await frames(spin);
  await page.waitForTimeout(500);
  check("and draws again when it comes back", (await frames(spin)) > b0);
  await page.close();

  // Two 3D labs on one page: time to ready, frame rate while both are seen and one turns, memory over an empty page.
  const pid = server.process().pid!;
  const empty = await context.newPage();
  await empty.goto(`${base}/dev/lab3d?only=none`, { waitUntil: "load" });
  await empty.waitForTimeout(1500);
  const idle = memoryOf(pid);
  await empty.close();
  const two = await context.newPage();
  const t0 = performance.now(); // monotonic: WSL's wall clock can step
  await two.goto(`${base}/dev/lab3d?only=turntable,lantern-sound`, { waitUntil: "load" });
  await settle(two, ["turntable", "lantern-sound"]);
  const settled = Math.round(performance.now() - t0);
  for (const name of ["turntable", "lantern-sound"]) {
    const ms = /ready (\d+) ms/.exec(await saidOf(two, name));
    if (ms) measure(`two on a page: time to ready, ${name} (ms)`, Number(ms[1]));
  }
  measure("two on a page: from opening the page to both ready (ms)", settled);
  const spin2 = await frameOf(two, "turntable");
  await two.waitForTimeout(2000); // past the first frames, which compile the shaders
  const still = await frameOf(two, "lantern-sound");
  const f0 = await frames(spin2), ft0 = Date.now(), q0 = await frames(still);
  await two.waitForTimeout(3000);
  const fps = ((await frames(spin2)) - f0) / ((Date.now() - ft0) / 1000);
  measure("two on a page: frame rate of the turning one (fps)", Math.round(fps));
  // A lab with no loop draws once and then only when something changes (its cut moves in draw, which must not ask again).
  check("the lab beside it, with nothing moving, draws nothing", (await frames(still)) === q0, `${(await frames(still)) - q0} frames in 3 s`);
  const heap = await Promise.all(["turntable", "lantern-sound"].map(async (x) => (await frameOf(two, x)).evaluate("performance.memory?.usedJSHeapSize ?? 0") as Promise<number>));
  heap.forEach((h, i) => measure(`two on a page: JS heap of ${["turntable", "lantern-sound"][i]} (MB)`, Math.round(h / 1024 / 1024)));
  measure("two on a page: memory of the whole browser over an empty page (MB)", memoryOf(pid) - idle);
  await two.screenshot({ path: `${shots}/drive-${n}-two.png` });
  check("two 3D labs on one page are both ready", (await statusOf(two, "turntable")) === "ready" && (await statusOf(two, "lantern-sound")) === "ready");
  await two.close();

  // What the model wrote last.
  const written = await context.newPage();
  await written.goto(`${base}/dev/lab3d?only=${Array.from({ length: 12 }, (_, i) => `model-${i + 1}`).join(",")}`, { waitUntil: "load" });
  const models = await written.locator("[data-fixture]").evaluateAll((els) => els.map((e) => e.getAttribute("data-fixture")!));
  await settle(written, models);
  for (const name of models) {
    const status = await statusOf(written, name);
    check(`${name} (written by the model) is ready`, status === "ready", status === "ready" ? undefined : (await saidOf(written, name)).slice(0, 300));
  }
  await written.screenshot({ path: `${shots}/drive-${n}-model.png`, fullPage: true });
  await browser.close();
  await server.close();
  all.push(results);
}

for (let n = 1; n <= RUNS; n++) {
  console.log(`\n# run ${n}`);
  await run(n);
}
console.log("\n# measured");
for (const [what, list] of Object.entries(measures)) {
  const avg = Math.round(list.reduce((a, b) => a + b, 0) / list.length);
  console.log(`${what}: ${avg} on average (${list.join(", ")})`);
}
const failed = all.flat().filter((r) => !r.ok);
console.log(`\n${all.flat().length - failed.length} of ${all.flat().length} checks passed over ${RUNS} run(s).`);
process.exitCode = failed.some((r) => !/written by the model/.test(r.what)) ? 1 : 0;
