// Drives /dev/lab3d in a real browser and checks that 3D labs work, one lab at a time: each says ready (the broken one says
// failed, with its line), its names don't lie on each other, and it stands still when nothing moves. Then what a student does
// (drag, keys, sliders, tapping a part or its name, pulling the cut, the practice) and what he does (set, call, the values he
// reads); and measures time to ready, frame rate and memory with two labs on one page. Then the labs the model wrote last
// (tests/lab3d/try-model.ts): ready or failed, and why.
//
//   pnpm tsx tests/lab3d/drive.ts [http://localhost:3111] [screenshot folder] [ready,hands,his,two,written]
//
// A dev server has to be running. Nothing here calls a model. Headless Chromium draws WebGL on the CPU (SwiftShader), so
// frame rates here are a floor, not what a laptop's GPU gives.
import { execSync } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import { chromium, type BrowserContext, type Frame, type Page } from "playwright";
import { letIn } from "../remote";

const base = process.argv[2] ?? "http://localhost:3111";
const shots = process.argv[3] ?? "/tmp/lab3d-drive";
const which = (process.argv[4] ?? "ready,hands,his,two,written").split(",");
mkdirSync(shots, { recursive: true });
const FIXTURES = readdirSync(path.join(import.meta.dirname, "fixtures")).filter((f) => f.endsWith(".json") && !f.startsWith("probe-")).map((f) => f.replace(/\.json$/, ""));
// Headless Chromium gives sandboxed frames their own process only with --site-per-process, and draws WebGL only with these.
const ARGS = ["--site-per-process", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"];

// In every frame before its scripts: count WebGL contexts and sound sources started, and how many frames the look at what shows
// (askPixels in stage3d.js) had to wait for.
const INIT = `(() => {
  const gl2 = WebGL2RenderingContext.prototype, ask = gl2.readPixels, read = gl2.getBufferSubData;
  const drawn = () => Number(document.querySelector("canvas.scene3d")?.dataset.frames ?? 0);
  window.__waits = [];
  gl2.readPixels = function (...a) { if (typeof a[6] === "number") window.__askedAt = drawn(); return ask.apply(this, a); };
  gl2.getBufferSubData = function (...a) { window.__waits.push(drawn() - window.__askedAt); return read.apply(this, a); };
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

const results: { what: string; ok: boolean }[] = [];
const measures: string[] = [];
function check(what: string, ok: boolean, note?: string) {
  results.push({ what, ok });
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${note ? `: ${note}` : ""}`);
}

type Rect = { x: number; y: number; w: number; h: number };
type State = Record<string, string | number | boolean>;
/** What the frames said to the page, kept by the page: the values he reads, the notes he gets, where the parts are. */
const KEEP = `if (window === top) {
  window.__said = { state: {}, parts: {}, marks: [], tries: [] };
  window.addEventListener("message", (e) => {
    const m = e.data;
    if (!m?.token) return;
    window.__token = m.token;
    if (m.type === "state") window.__said.state = m.values;
    if (m.type === "parts") window.__said.parts = m.parts;
    if (m.type === "mark") window.__said.marks.push(m.note);
    if (m.type === "answer") window.__said.tries.push(m.answer);
  });
}`;

/** One lab, open on a page of its own, and what can be done with it: a fixture, or model:engine for a model of ours as it comes. */
async function open(context: BrowserContext, asked: string, size = "w=700&h=476") {
  const page = await context.newPage();
  const name = asked.replace(/^model:/, "");
  await page.goto(`${base}/dev/lab3d?${asked === name ? "only" : "model"}=${name}&${size}`, { waitUntil: "load", timeout: 90_000 });
  await settle(page, [name]);
  const frame = await frameOf(page, name);
  const iframe = page.locator(`[data-fixture="${name}"] iframe`).first();
  const box = async () => (await iframe.boundingBox())!;
  const lab = {
    page, frame, name,
    said: () => page.evaluate("window.__said") as Promise<{ state: State; parts: Record<string, Rect>; marks: string[]; tries: Record<string, unknown>[] }>,
    tell: (m: object) => page.evaluate(([n, x]) => {
      document.querySelector<HTMLIFrameElement>(`[data-fixture="${n}"] iframe`)!.contentWindow!.postMessage({ ...(x as object), token: (window as unknown as { __token: string }).__token }, "*");
    }, [name, m] as const),
    set: (values: State) => lab.tell({ type: "set", values }),
    call: (action: string) => lab.tell({ type: "call", action }),
    /** Waits until his values are so, and says whether they came to be. */
    until: async (is: (s: State) => boolean, within = 6000) => {
      for (const end = Date.now() + within; Date.now() < end; await page.waitForTimeout(150)) if (is((await lab.said()).state)) return true;
      return false;
    },
    picture: async () => (await iframe.screenshot()).toString("base64"),
    changes: async (before: string, within = 6000) => {
      for (const end = Date.now() + within; Date.now() < end; await page.waitForTimeout(250)) if ((await lab.picture()) !== before) return true;
      return false;
    },
    /** Taps in the rectangle he would point at a part with, at these shares of it. */
    tapPart: async (part: string, x = 0.5, y = 0.5) => {
      const b = await box(), r = (await lab.said()).parts[part];
      if (!r) throw new Error(`${name} has no part ${part} on the stage`);
      await page.mouse.click(b.x + r.x + r.w * x, b.y + r.y + r.h * y);
    },
    drag: async (selector: string, dx: number, dy: number) => {
      const r = (await frame.locator(selector).first().boundingBox())!;
      const x = r.x + r.width / 2, y = r.y + r.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let i = 1; i <= 8; i++) await page.mouse.move(x + (dx * i) / 8, y + (dy * i) / 8);
      await page.mouse.up();
    },
    shot: (what: string) => page.locator(`[data-fixture="${name}"] [data-widget-status]`).first().screenshot({ path: `${shots}/${name}-${what}.png` }),
  };
  return lab;
}

async function frameOf(page: Page, name: string): Promise<Frame> {
  const frame = await (await page.locator(`[data-fixture="${name}"] iframe`).first().elementHandle())?.contentFrame();
  if (!frame) throw new Error(`No frame for ${name}`);
  return frame;
}
const statusOf = (page: Page, name: string) => page.locator(`[data-fixture="${name}"] [data-widget-status]`).first().getAttribute("data-widget-status");
const saidOf = async (page: Page, name: string) => (await page.locator(`[data-fixture="${name}"] [data-said]`).first().textContent()) ?? "";
const frames = (f: Frame) => f.evaluate(`Number(document.querySelector("canvas.scene3d")?.dataset.frames ?? 0)`) as Promise<number>;
const readout = (f: Frame, label: string) => f.evaluate(`(() => { for (const d of document.querySelectorAll(".readouts div")) if (d.querySelector("dt")?.textContent?.trim() === ${JSON.stringify(label)}) return d.querySelector("dd")?.textContent?.trim() ?? null; return null; })()`) as Promise<string | null>;
/** Waits until a lab has drawn nothing for a second and a half: how many frames it drew until then, or null if it goes on. */
async function comesToRest(page: Page, f: Frame, within = 15_000): Promise<number | null> {
  for (const end = Date.now() + within; Date.now() < end;) {
    const n = await frames(f);
    await page.waitForTimeout(1500);
    if ((await frames(f)) === n) return n;
  }
  return null;
}
/** The names on the stage that lie on another or stick out of it. */
const misplaced = (f: Frame) => f.evaluate(`(() => {
  const s = document.querySelector(".scene3d").getBoundingClientRect();
  const all = [...document.querySelectorAll(".label3d:not(.gone)")].map((e) => ({ t: e.textContent, r: e.getBoundingClientRect() }));
  const out = all.filter(({ r }) => r.left < s.left - 1 || r.right > s.right + 1 || r.top < s.top - 1 || r.bottom > s.bottom + 1).map((l) => l.t + " sticks out");
  all.forEach((a, i) => all.slice(i + 1).forEach((b) => { if (a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1) out.push(a.t + " on " + b.t); }));
  return out;
})()`) as Promise<string[]>;
const namesOn = (f: Frame) => f.evaluate(`[...document.querySelectorAll(".label3d:not(.gone)")].map((e) => e.textContent)`) as Promise<string[]>;
async function settle(page: Page, names: string[], timeout = 40_000) {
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

const server = await chromium.launchServer({ args: ARGS });
try {
  const browser = await chromium.connect(server.wsEndpoint());
  const context = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
  await letIn(context, base);
  await context.addInitScript(INIT);
  await context.addInitScript(KEEP);

  if (which.includes("ready")) {
    for (const name of FIXTURES) {
      const { page, frame, shot } = await open(context, name);
      const said = await saidOf(page, name);
      const status = await statusOf(page, name);
      if (name === "broken-3d") check("the broken lab names the error and its line", status === "failed" && /TypeError/.test(said) && /line 3 of the script/.test(said), said);
      else {
        await page.waitForTimeout(1500);
        const wrong = await misplaced(frame).catch(() => ["no stage"]);
        const gl = await frame.evaluate("window.__gl");
        check(`${name} is ready, with one WebGL context and every name in its own place`, status === "ready" && gl === 1 && !wrong.length, [/ready \d+ ms/.exec(said)?.[0] ?? said, gl === 1 ? "" : `${gl} contexts`, ...wrong].filter(Boolean).join(", "));
        await shot("first");
      }
      await page.close();
    }
  }

  if (which.includes("hands")) {
    const lantern = await open(context, "lantern");
    await lantern.page.waitForTimeout(1500);
    let before = await lantern.picture();
    await lantern.drag("canvas.scene3d", 140, 0);
    check("dragging turns the scene", await lantern.changes(before));
    await lantern.page.waitForTimeout(1200);
    before = await lantern.picture();
    await lantern.frame.locator("canvas.scene3d").focus();
    for (let i = 0; i < 4; i++) await lantern.page.keyboard.press("ArrowLeft");
    check("the arrow keys turn it", await lantern.changes(before));
    await lantern.page.waitForTimeout(1200);
    before = await lantern.picture();
    await lantern.frame.locator("input[type=range]:not(.range3d)").first().focus();
    for (let i = 0; i < 5; i++) await lantern.page.keyboard.press("PageUp");
    check("the script's own cut opens it", await lantern.changes(before));
    await lantern.frame.locator(".label3d:not(.gone)", { hasText: "Pole" }).first().click();
    check("its name picks a part, as a tap on it does", (await lantern.until((s) => s.part === "pole")) && (await readout(lantern.frame, "Tapped")) === "Pole", String(await readout(lantern.frame, "Tapped")));
    await lantern.page.keyboard.press("Escape");
    check("Esc goes back to the whole", await lantern.until((s) => s.part === "none"));
    await lantern.page.close();

    const sound = await open(context, "lantern-sound");
    await sound.page.waitForTimeout(1000);
    await sound.tapPart("pole", 0.25, 0.7);
    await sound.page.waitForTimeout(800);
    const heard = await sound.frame.evaluate(`({ starts: window.__starts, state: window.__audio?.state ?? null })`) as { starts: number; state: string | null };
    check("tapping a part picks it and plays the lab's sound", (await readout(sound.frame, "Tapped")) === "Pole" && heard.starts >= 1 && heard.state === "running", JSON.stringify(heard));
    await sound.page.close();

    const arm = await open(context, "robot-arm");
    const d0 = await readout(arm.frame, "Gripper to cube");
    await arm.frame.locator("input[type=range]:not(.range3d)").nth(1).focus();
    for (let i = 0; i < 20; i++) await arm.page.keyboard.press("ArrowLeft");
    await arm.page.waitForTimeout(1500);
    const d1 = await readout(arm.frame, "Gripper to cube");
    check("the arm's shoulder moves its gripper", d0 !== d1, `${d0} → ${d1}`);
    await arm.page.close();

    const heart = await open(context, "heart-walk");
    await heart.frame.locator(".tool3d", { hasText: "Cut open" }).click();
    await heart.until((s) => s.cut === 50);
    await heart.page.waitForTimeout(1500);
    const held = (await heart.frame.locator(".grip3d").boundingBox())!;
    await heart.drag(".grip3d", 60, 0);
    await heart.page.waitForTimeout(1500);
    const cut = (await heart.said()).state.cut, moved = (await heart.frame.locator(".grip3d").boundingBox())!.x - held.x;
    check("the cut follows its handle, and the handle the hand", typeof cut === "number" && cut > 60 && moved > 20, `${cut}, ${Math.round(moved)} px`);
    await heart.shot("cut");
    await heart.page.close();

    // What a cut is for: the layers it opens have their names, though most of each lies on the side that is gone.
    const earth = await open(context, "model:earth");
    await earth.frame.locator(".tool3d.cut").click();
    await earth.until((s) => s.cut === 50);
    let named: string[] = [];
    for (const end = Date.now() + 15_000; Date.now() < end && !named.includes("Inner core"); await earth.page.waitForTimeout(300)) named = await namesOn(earth.frame);
    check("cut open, the Earth's layers are named", ["Upper mantle", "Lower mantle", "Outer core", "Inner core"].every((n) => named.includes(n)), named.join(", "));
    await earth.page.close();
    const volcano = await open(context, "model:volcano");
    await volcano.frame.locator(".tool3d.cut").click();
    await volcano.until((s) => s.cut === 50);
    check("a model that is half already is cut from the side where more shows", (await volcano.frame.locator(".side3d[aria-pressed=true]").textContent()) === "Side");
    await volcano.page.close();

    // By keys alone: the arrows go from part to part, Enter chooses, and the next question can be answered at once.
    const keys = await open(context, "lantern-walk");
    const makers = keys.page.locator('[data-fixture="lantern-walk"] [data-credits]');
    check("under the lab stands who made its model, with its source and licence", await makers.isVisible() && (await makers.innerText()).includes("sbtron and Frank Galligan") && (await makers.locator("a").count()) === 2, await makers.innerText().catch(() => "no line"));
    await keys.frame.locator(".ways3d .btn").last().focus();
    await keys.page.keyboard.press("Enter");
    await keys.until((s) => s.asked === "Chain");
    await keys.page.waitForTimeout(1800);
    let found = false;
    // To the right as far as it goes, then up: from the lamp to the chain it hangs on.
    for (const key of ["ArrowRight", "ArrowRight", "ArrowUp"]) await keys.page.keyboard.press(key);
    await keys.page.waitForTimeout(500);
    await keys.shot("by-keys");
    await keys.page.keyboard.press("Enter");
    found = await keys.until((s) => s.found === 1 && s.first_try === 1);
    check("the practice can be done by keys alone", found);
    await keys.page.keyboard.press("Enter");
    check("and Enter goes on to the next question", await keys.until((s) => s.asked === "Lamp"));
    await keys.page.close();

    // The walk by keys alone: whoever pressed the button that starts it stands on the way on.
    const steps = await open(context, "lantern-walk");
    await steps.frame.locator(".ways3d .btn").first().focus();
    const went: number[] = [];
    for (let i = 1; i <= 3; i++) {
      await steps.page.keyboard.press("Enter");
      if (await steps.until((s) => s.step === i)) went.push(i);
    }
    check("Enter starts the walk and goes on through it, with no Tab in between", went.join() === "1,2,3", went.join(", "));
    await steps.page.close();

    // A clear piece can be seen and tapped, so nothing has to be taken apart or seen through to find it.
    const bulb = await open(context, "light-bulb");
    let bulbNames: string[] = [];
    for (const end = Date.now() + 15_000; Date.now() < end && bulbNames.length < 3; await bulb.page.waitForTimeout(300)) bulbNames = await namesOn(bulb.frame);
    check("a clear piece has its name like any other, and so has what is inside it", ["Glass bulb", "Filament", "Screw cap"].every((n) => bulbNames.includes(n)), bulbNames.join(", "));
    await bulb.frame.locator(".ways3d .btn").last().click();
    await bulb.until((s) => s.asked === "Glass bulb");
    await bulb.page.waitForTimeout(1500);
    const { apart, xray } = (await bulb.said()).state;
    check("the practice leaves the bulb as it is", apart === 0 && xray === false, JSON.stringify({ apart, xray }));
    await bulb.tapPart("glass", 0.5, 0.12);
    check("and a tap on the glass finds the glass", await bulb.until((s) => s.found === 1 && s.first_try === 1), String((await bulb.said()).state.tapped));
    // The lab asks for a lead wire first, which its script never made: the try still belongs to the question that was asked.
    check("a try is told by its question's own number in the lab", (await bulb.said()).tries.map((t) => t.q).join() === "find2", JSON.stringify((await bulb.said()).tries));
    await bulb.page.close();

    // On a stage with no room for both, the card takes the list's place.
    const pen = await open(context, "pen", "w=420&h=560");
    await pen.frame.locator(".tool3d.parts").click();
    await pen.frame.locator(".row3d").first().click();
    await pen.page.waitForTimeout(1200);
    const fits = await pen.frame.evaluate(`(() => { const c = document.querySelector(".card3d"); return { list: !!document.querySelector(".list3d:not([hidden])")?.offsetHeight, wide: c.scrollWidth - c.clientWidth }; })()`) as { list: boolean; wide: number };
    check("on a phone the card takes the list's place, and a long word fits in it", !fits.list && fits.wide <= 0, JSON.stringify(fits));
    await pen.page.close();

    // The most a lab may hold, in long words: the way on stays in sight, however much the card says, and no name is in another tongue.
    const most = await open(context, "most-parts");
    await most.frame.locator(".ways3d .btn").first().click();
    await most.page.waitForTimeout(1200);
    const next = await most.frame.evaluate(`(() => { const c = document.querySelector(".card3d").getBoundingClientRect(), b = document.querySelector(".card3d nav .btn").getBoundingClientRect(); return { below: Math.round(b.bottom - c.bottom), bar: Math.round(document.querySelector(".play3d").getBoundingClientRect().height) }; })()`) as { below: number; bar: number };
    check("with a lot to read, Next stays in sight and the bar stays low", next.below <= 0 && next.bar < 80, JSON.stringify(next));
    const stops = await most.frame.evaluate(`(async () => { const t = document.querySelector(".track3d input"), seen = new Set(); for (let k = 0; k <= 1000; k += 50) { t.value = k; t.dispatchEvent(new Event("input", { bubbles: true })); seen.add(document.querySelector(".where3d").textContent); } return [...seen].filter(Boolean); })()`) as string[];
    check("a German lab's stops are in German", stops.length > 0 && !stops.some((s) => /optic nerve|chiasm|midbrain/i.test(s)), stops.join(", "));
    await most.page.close();

    // The lower jaw is one point in its model, at the chin; a tap further back on it is right too.
    const skull = await open(context, "skull-air");
    await skull.frame.locator(".ways3d .btn").last().click();
    await skull.page.waitForTimeout(1800);
    const on = (await skull.frame.locator(".scene3d").boundingBox())!;
    await skull.page.mouse.click(on.x + 0.42 * on.width, on.y + 0.72 * on.height);
    check("a tap anywhere on the jaw finds the jaw", await skull.until((s) => s.found === 1), String((await skull.said()).state.tapped));
    await skull.page.close();
    const moon = await open(context, "one-part");
    check("a lab about the far side opens on the far side", (await moon.frame.locator(".label3d:not(.gone):not(.behind)").count()) === 1);
    await moon.page.close();
  }

  if (which.includes("his")) {
    // A space between the parts, such as the chamber the fuel burns in.
    const engine = await open(context, "model:engine");
    const pointsAt = async (part: string) => part in (await engine.said()).parts;
    /** On a busy computer the pieces take longer than their second to come to rest. */
    const soon = async (part: string, there: boolean) => {
      for (const end = Date.now() + 15_000; Date.now() < end; await engine.page.waitForTimeout(200)) if ((await pointsAt(part)) === there) return true;
      return false;
    };
    const whole = await soon("combustion_chamber", true);
    await engine.set({ apart: 100 });
    check("a chamber is there while the engine is whole, and gone while it is in pieces", whole && (await soon("combustion_chamber", false)) && (await soon("piston", true)));
    await engine.frame.locator(".tool3d.parts").click();
    await engine.frame.locator(".row3d", { hasText: "Combustion chamber" }).click();
    check("going to the chamber puts the engine back together", await engine.until((s) => s.part === "combustion_chamber" && s.apart === 0));
    await engine.page.close();

    // Pieces that come into view get their names while they are still on their way, also where every frame takes long: a look at
    // what shows waits for one or two frames, never for a queue of them.
    const layers = await open(context, "model:earth");
    await layers.frame.evaluate("window.__waits.length = 0");
    await layers.set({ apart: 100 });
    let inner: string[] = [];
    for (const end = Date.now() + 20_000; Date.now() < end && !inner.includes("Inner core"); await layers.page.waitForTimeout(200)) inner = await namesOn(layers.frame);
    const waits = await layers.frame.evaluate("window.__waits") as number[];
    check("taken apart, the Earth names what came into view, without being turned", ["Upper mantle", "Outer core", "Inner core"].every((n) => inner.includes(n)) && Math.max(...waits) <= 4, `${inner.length} names; the looks waited for ${waits.join(", ")} frames`);
    await layers.page.close();

    // What flows in the whole lab flows again after a walk whose last step showed one of its ways.
    const twice = await open(context, "heart-twice");
    const ways = () => twice.frame.evaluate(`document.querySelectorAll(".key3d").length`) as Promise<number>;
    const all = await ways();
    await twice.set({ step: 2 });
    await twice.until((s) => s.step === 2);
    await twice.page.waitForTimeout(500);
    const one = await ways();
    await twice.set({ step: 0 });
    await twice.until((s) => s.step === 0);
    await twice.page.waitForTimeout(500);
    check("after the walk everything flows again", all === 2 && one === 1 && (await ways()) === 2, `${all}, ${one} on the step, ${await ways()} after`);
    await twice.page.close();

    const walk = await open(context, "lantern-walk");
    await walk.set({ step: 2 });
    check("he sets the step of the walk", await walk.until((s) => s.step === 2));
    check("the step takes it apart", (await walk.frame.locator(".tool3d[aria-pressed=true]", { hasText: "Take apart" }).count()) === 1);
    await walk.page.waitForTimeout(1800);
    await walk.shot("apart");
    await walk.call("look_chain");
    check("he sends them to a part, and reads which", await walk.until((s) => s.part === "chain"));
    await walk.call("find");
    check("he starts the practice", await walk.until((s) => s.asked === "Chain" && s.of === 2));
    await walk.page.waitForTimeout(2000);
    await walk.tapPart("pole", 0.25, 0.7);
    check("a miss says what they tapped", (await walk.until((s) => s.tapped === "Pole" && s.tries === 1)) && /^You tapped Pole\b/.test((await walk.frame.locator(".reply3d .said").textContent()) ?? ""));
    await walk.tapPart("chain");
    check("and they try again until it's right", await walk.until((s) => s.found === 1));
    await walk.shot("found");
    await walk.frame.locator(".reply3d .btn").last().click();
    await walk.until((s) => s.asked === "Lamp");
    await walk.page.waitForTimeout(1500);
    await walk.tapPart("lamp");
    await walk.until((s) => s.found === 2);
    await walk.frame.locator(".reply3d .btn").last().click();
    await walk.page.waitForTimeout(500);
    const { state, marks } = await walk.said();
    check("at the end he hears how it went", marks.length === 1 && state.first_try === 1 && state.missed === "Chain", JSON.stringify(marks));
    // Each try goes to what he remembers about them, right or wrong.
    const { tries } = await walk.said();
    check("and every try is told, the wrong one too", tries.map((t) => t.right).join() === "false,true,true" && tries[0].picked === "Pole", JSON.stringify(tries));
    await walk.shot("over");
    await walk.page.close();

    const eye = await open(context, "skull-air");
    await eye.set({ playing: false, time: 80 });
    check("he stops the flow at a place", await eye.until((s) => s.playing === false && s.time === 80));
    await eye.set({ xray: true });
    check("he turns on the x-ray", await eye.until((s) => s.xray === true));
    check("stopped, it draws nothing more", (await comesToRest(eye.page, eye.frame)) !== null);
    await eye.page.close();
  }

  if (which.includes("two")) {
    const spin = await open(context, "turntable");
    const s0 = await frames(spin.frame), since = Date.now();
    let s1 = s0;
    for (; Date.now() - since < 8000 && s1 <= s0 + 5; await spin.page.waitForTimeout(200)) s1 = await frames(spin.frame);
    check("a looping lab draws while seen", s1 > s0 + 5, `${s1 - s0} frames in ${((Date.now() - since) / 1000).toFixed(1)} s`);
    // Just off the screen: still in the page, no longer seen.
    await spin.page.evaluate(() => { document.querySelector("main")!.append(Object.assign(document.createElement("div"), { style: "height: 3000px" })); window.scrollTo(0, 850); });
    await spin.page.waitForTimeout(500);
    const o0 = await frames(spin.frame);
    await spin.page.waitForTimeout(1000);
    check("off the screen it stands still", (await frames(spin.frame)) === o0, `${(await frames(spin.frame)) - o0} frames in 1 s`);
    await spin.page.close();

    // A lab whose loop has nothing to move draws nothing, and draws again as soon as a control gives it something to do.
    const leaf = await open(context, "leaf-pore");
    await leaf.set({ playing: false });
    const rests = await comesToRest(leaf.page, leaf.frame, 30_000);
    check("a lab with a loop, stopped, stops drawing", rests !== null, rests === null ? "still drawing after 30 s" : `after ${rests} frames`);
    await leaf.set({ dry: true });
    let shut: string[] = [];
    for (const end = Date.now() + 10_000; Date.now() < end && !shut.includes("Pore shut"); await leaf.page.waitForTimeout(200)) shut = await namesOn(leaf.frame);
    const drew = await frames(leaf.frame);
    check("and draws again when a control changes it", shut.includes("Pore shut") && drew > (rests ?? Infinity), `${drew} frames, ${shut.join(", ")}`);
    check("until the pore is shut", (await comesToRest(leaf.page, leaf.frame, 30_000)) !== null);
    await leaf.page.close();

    // Two 3D labs on one page: frame rate while both are seen and one turns, memory over an empty page.
    const pid = server.process().pid!;
    const empty = await context.newPage();
    await empty.goto(`${base}/dev/lab3d?only=none`, { waitUntil: "load" });
    await empty.waitForTimeout(1500);
    const idle = memoryOf(pid);
    await empty.close();
    const two = await context.newPage();
    await two.goto(`${base}/dev/lab3d?only=turntable,lantern-sound`, { waitUntil: "load" });
    await settle(two, ["turntable", "lantern-sound"]);
    check("two 3D labs on one page are both ready", (await statusOf(two, "turntable")) === "ready" && (await statusOf(two, "lantern-sound")) === "ready");
    const spin2 = await frameOf(two, "turntable"), still = await frameOf(two, "lantern-sound");
    await two.waitForTimeout(3000); // past the first frames, which compile the shaders
    const f0 = await frames(spin2), t0 = performance.now();
    await two.waitForTimeout(3000);
    measures.push(`two on a page, the turning one: ${Math.round(((await frames(spin2)) - f0) / ((performance.now() - t0) / 1000))} frames a second`);
    const q1 = await comesToRest(two, still);
    check("the lab beside it, with nothing moving, stops drawing", q1 !== null, q1 === null ? "still drawing after 15 s" : `after ${q1} frames`);
    measures.push(`two on a page: ${memoryOf(pid) - idle} MB of memory over an empty page, in all of the browser`);
    await two.close();
  }

  // What the model wrote last.
  if (which.includes("written")) {
    for (let i = 1; i <= 20; i++) {
      const page = await context.newPage();
      await page.goto(`${base}/dev/lab3d?only=model-${i}&w=700&h=476`, { waitUntil: "load" });
      const there = await page.locator("[data-fixture]").count();
      if (there) {
        await settle(page, [`model-${i}`]);
        const status = await statusOf(page, `model-${i}`);
        check(`model-${i} (written by the model) is ready`, status === "ready", (await saidOf(page, `model-${i}`)).slice(0, 300));
        await page.locator(`[data-fixture="model-${i}"]`).screenshot({ path: `${shots}/model-${i}.png` });
      }
      await page.close();
      if (!there) break;
    }
  }
  await browser.close();
} finally {
  await server.close();
}
for (const m of measures) console.log(`     ${m}`);
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed.`);
process.exitCode = failed.some((r) => !/written by the model/.test(r.what)) ? 1 : 0;
