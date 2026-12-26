// Makes the pictures in README.md from the real app, so they can be made again when it looks different. No model is called.
//   BASE=http://localhost:3111 node tools/readme/assets.mjs              all of them, at the same time
//   BASE=http://localhost:3111 node tools/readme/assets.mjs banner lab   only these
// They go to .github/readme/, because docs/ isn't on GitHub (scripts/publish-github.sh). His faces: tools/readme/faces.tsx.
//
// Two ways to film. `stepped` holds the page's clock and moves it on by one frame for each picture, so what a script moves (the
// pile, a 3D lab) is smooth however slow this machine draws. `live` keeps what the browser paints as it happens, for the
// deck and the games, whose movement is CSS.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import sharp from "sharp";
import { ease, setup } from "../front-clips/rec.mjs";

const BASE = process.env.BASE ?? "http://localhost:3111";
const OUT = path.resolve(import.meta.dirname, "../../.github/readme");
const GL = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];

/** Frames in a folder, or a list of them with their times, become one animated WebP. */
function webp(name, input, { width, fps, loop = 0, quality = 74, crop }) {
  const out = path.join(OUT, `${name}.webp`);
  const filters = [`fps=${fps}`, crop && `crop=${crop.width}:${crop.height}:${crop.x}:${crop.y}`, `scale=${width}:-2:flags=lanczos`].filter(Boolean).join(",");
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...input, "-vf", filters, "-c:v", "libwebp_anim", "-quality", String(quality),
    "-compression_level", "5", "-loop", String(loop), "-an", out]);
  return out;
}

/** The pointer as a hand would move it. `tick(ms)` lets that much time pass, whichever way the page is filmed. */
function hand(page, tick) {
  let at = { x: 0, y: 0 }, down = false;
  const dot = () => page.evaluate(([x, y, d]) => window.__dot?.(x, y, d), [at.x, at.y, down]);
  const place = async (x, y) => { at = { x, y }; await page.mouse.move(x, y); await dot(); };
  const move = async (x, y, ms = 700, step = 40) => {
    const from = { ...at }, n = Math.max(2, Math.round(ms / step));
    for (let i = 1; i <= n; i++) {
      const k = ease(i / n);
      await place(from.x + (x - from.x) * k, from.y + (y - from.y) * k);
      await tick(step);
    }
  };
  const press = async () => { down = true; await dot(); await page.mouse.down(); };
  const release = async () => { await page.mouse.up(); down = false; await dot(); };
  const click = async (x, y, ms) => { await move(x, y, ms); await tick(120); await press(); await tick(80); await release(); };
  const drag = async (from, to, ms = 1100) => { await move(from.x, from.y); await tick(160); await press(); await move(to.x, to.y, ms); await tick(200); await release(); };
  return { place, move, press, release, click, drag };
}

async function stepped(name, { url, viewport, clip, ready, run, held = false, ...how }) {
  const dir = mkdtempSync(path.join(tmpdir(), "readme-"));
  const browser = await chromium.launch({ args: GL });
  const page = await (await browser.newContext({ viewport })).newPage();
  await page.addInitScript(setup, "");
  await page.clock.install({ time: new Date("2026-12-26T10:00:00") });
  // `held`: the clock stands still from the start, so nothing has moved before the first picture.
  if (held) await page.clock.pauseAt(new Date("2026-12-26T10:00:01"));
  await page.goto(BASE + url);
  // What `ready` finds is found before the clock is held: Playwright's own waiting inside the page hangs on it.
  const found = (await ready(page)) ?? {};
  const box = found.box ?? clip;
  if (!held) await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 500));
  let n = 0;
  const frame = 1000 / how.fps;
  let owed = 0;
  const tick = async (ms) => {
    for (owed += ms; owed >= frame; owed -= frame) {
      await page.clock.runFor(frame);
      await page.screenshot({ path: path.join(dir, `${String(n++).padStart(4, "0")}.png`), clip: box });
    }
  };
  await run({ page, tick, box, ...found, ...hand(page, tick) });
  await browser.close();
  webp(name, ["-framerate", String(how.fps), "-i", path.join(dir, "%04d.png")], how);
  rmSync(dir, { recursive: true, force: true });
}

async function live(name, { url, viewport = { width: 1440, height: 900 }, hide = "", ready, run, ...how }) {
  const dir = mkdtempSync(path.join(tmpdir(), "readme-"));
  const browser = await chromium.launch({ args: GL });
  const page = await (await browser.newContext({ viewport })).newPage();
  await page.addInitScript(setup, hide);
  const wait = (ms) => page.waitForTimeout(ms);
  const with_ = { page, wait, ...hand(page, wait), key: async (k, label = k) => { await page.evaluate((l) => window.__key?.(l), label); await page.keyboard.press(k); } };
  await page.goto(BASE + url);
  await ready(with_);
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    frames.push({ data, at: metadata.timestamp });
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92 });
  await run(with_);
  const end = Date.now() / 1000;
  await cdp.send("Page.stopScreencast");
  await browser.close();
  // Each picture stays until the next one was painted.
  const list = frames.map(({ data, at }, i) => {
    const file = path.join(dir, `${String(i).padStart(4, "0")}.jpg`);
    writeFileSync(file, Buffer.from(data, "base64"));
    return `file '${file}'\nduration ${Math.max(0.001, (frames[i + 1]?.at ?? end) - at).toFixed(4)}`;
  });
  writeFileSync(path.join(dir, "list.txt"), `${list.join("\n")}\n`);
  webp(name, ["-f", "concat", "-safe", "0", "-i", path.join(dir, "list.txt")], how);
  rmSync(dir, { recursive: true, force: true });
}

const HIM = "Ask about this slide, or drag me onto something";
/** The slide's box on a 1440 by 900 page, and a point on the slide by its fractions. */
const SLIDE = { x: 52, y: 62, w: 1336.9, h: 752 };
const on = (fx, fy) => ({ x: SLIDE.x + SLIDE.w * fx, y: SLIDE.y + SLIDE.h * fy });
const fourChambers = async ({ page, wait }) => {
  await page.getByRole("button", { name: HIM }).waitFor({ timeout: 60_000 });
  await wait(2000);
  await page.keyboard.press("ArrowDown");
  await wait(2000);
};

const PICTURES = {
  /** The front page's name, him and the falling shapes, with the demo and the buttons left out. Plays once and stays. */
  banner: () => stepped("banner", {
    url: "/", viewport: { width: 1600, height: 900 }, clip: { x: 0, y: 190, width: 1600, height: 710 }, held: true, fps: 25, width: 1600, loop: 1, quality: 82,
    async ready(page) {
      await page.addStyleTag({ content: `nextjs-portal, .f-courses, .f-take, .f-hero > :not(.f-name), .f-name > :not(.f-logo):not([data-front="wordmark"]) { display: none !important; }
        [data-front="demo"], [data-front="choices"], .f-stage::before, .f-stage::after { opacity: 0 !important; } .f-name { transform: translateY(400px) !important; }` });
      await page.evaluate(() => document.fonts.ready.then(() => {}));
      await page.waitForTimeout(3000);
    },
    async run({ tick }) { await tick(5200); },
  }),
  /** He teaches a slide, is asked something in the middle of it, answers there and goes back to the lesson. */
  lesson: () => live("lesson", {
    url: "/showcase", fps: 15, width: 1080, ready: fourChambers,
    async run({ page, wait, key }) {
      await wait(900);
      await key("ArrowRight", "→"); await wait(3000);
      await key("ArrowRight", "→"); await wait(3200);
      await key("/"); await wait(500);
      await page.keyboard.type("Why is the left on the right?", { delay: 45 });
      await wait(300);
      await key("Enter", "Enter ↵"); await wait(5600);
      await page.getByRole("button", { name: "Resume" }).first().click(); await wait(2600);
    },
  }),
  /** They pick him up and drop him on a part of the drawing. */
  point: () => live("point", {
    url: "/showcase", fps: 15, width: 800, ready: async (r) => { await fourChambers(r); await r.place(1150, 700); },
    async run({ page, wait, drag }) {
      const him = await page.getByRole("button", { name: HIM }).boundingBox();
      await wait(500);
      const spot = on(0.355, 0.619); // the left atrium, where a drop was recorded (tests/deck/mock-api.js)
      await drag({ x: him.x + him.width / 2, y: him.y + him.height / 2 }, { x: spot.x, y: spot.y - 60 }, 1300);
      await wait(5200);
    },
  }),
  /** The sort game: cards into bins, one of them into the wrong one first. */
  game: () => live("game", {
    url: "/design/games", fps: 15, width: 800, crop: { x: 280, y: 60, width: 1160, height: 725 },
    async ready({ page, wait, place }) { await page.getByText("Which kind of action is it?").first().click(); await wait(2500); await place(860, 640); },
    async run({ page, wait, drag }) {
      const game = page.frameLocator("iframe").first();
      const middle = async (l) => { const b = await l.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
      // Every card also holds the other cards' words, unseen, so that all are the same size (.ghost).
      const cardOf = (text) => game.locator(".card").filter({ has: game.locator("b:not(.ghost)").getByText(text, { exact: true }) }).first();
      const bin = async (text) => { const m = await middle(game.getByRole("heading", { name: text })); return { x: m.x, y: m.y + 110 }; };
      const text = "Actions as text", flows = "Actions as flows";
      await wait(400);
      for (const [card, to] of [["RT-2", flows], ["RT-2", text], ["π0", flows], ["50 bin tokens", text], ["Octo", flows]]) {
        await drag(await middle(cardOf(card)), await bin(to), 700);
        await wait(to === flows && card === "RT-2" ? 2200 : 700);
      }
      await wait(1200);
    },
  }),
  /** The 3D heart: the blood flows, they turn it, and take it apart. */
  lab: () => stepped("lab", {
    url: "/dev/lab3d?model=heart-inside&w=960&h=600", viewport: { width: 1100, height: 900 }, fps: 16, width: 800, quality: 78,
    async ready(page) {
      const lab = page.frameLocator("iframe").first();
      await lab.getByText("Take apart").waitFor({ timeout: 60_000 });
      await page.waitForTimeout(9000); // the model loads
      const at = async (name) => { const b = await lab.getByRole("button", { name, exact: true }).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
      return { box: await page.locator("iframe").first().boundingBox(), play: await at("Play"), apart: await at("Take apart") };
    },
    async run({ box, play, apart, tick, place, click, drag }) {
      const mid = { x: box.x + box.width / 2, y: box.y + box.height * 0.42 };
      await place(mid.x + 260, mid.y + 120);
      await tick(400);
      await click(...play, 600);
      await tick(2200);
      await drag({ x: mid.x + 40, y: mid.y + 120 }, { x: mid.x - 190, y: mid.y + 90 }, 1500);
      await tick(700);
      await click(...apart, 700);
      await tick(3200);
    },
  }),
  /** Nine things that can stand on a board, each live in its frame. */
  async board() {
    const names = ["graph-tangent", "steps-equation", "quiz-mountain", "timeline-moon", "concepts-ring", "lab-wave", "flashcards-gaps", "image-spots", "lab-projectile"];
    const browser = await chromium.launch({ args: GL });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1.5 });
    await page.goto(`${BASE}/dev/widgets`);
    const tiles = [];
    for (const name of names) {
      const box = page.locator(`[data-fixture="${name}"] > div`).last();
      await box.scrollIntoViewIfNeeded();
      await page.waitForTimeout(2500);
      tiles.push(await sharp(await box.screenshot()).resize(640, 420, { fit: "cover", position: "top" }).toBuffer());
    }
    await browser.close();
    const gap = 24, W = 3 * 640 + 4 * gap, H = 3 * 420 + 4 * gap;
    const round = Buffer.from('<svg width="640" height="420"><rect width="640" height="420" rx="16"/></svg>');
    const cards = await Promise.all(tiles.map((t) => sharp(t).composite([{ input: round, blend: "dest-in" }]).png().toBuffer()));
    await sharp({ create: { width: W, height: H, channels: 4, background: "#e9f1fc" } })
      .composite(cards.map((input, i) => ({ input, left: gap + (i % 3) * (640 + gap), top: gap + Math.floor(i / 3) * (420 + gap) })))
      .webp({ quality: 84 }).toFile(path.join(OUT, "board.webp"));
  },
  /** Where their own slides go in. */
  async courses() {
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${BASE}/courses`);
    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
    await page.waitForTimeout(5000);
    await sharp(await page.screenshot()).webp({ quality: 84 }).toFile(path.join(OUT, "courses.webp"));
    await browser.close();
  },
};

mkdirSync(OUT, { recursive: true });
const want = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(PICTURES);
const failed = (await Promise.all(want.map(async (name) => {
  const t0 = Date.now();
  try {
    await PICTURES[name]();
    console.log(`${name}: ${(statSync(path.join(OUT, `${name}.webp`)).size / 1e6).toFixed(2)} MB in ${Math.round((Date.now() - t0) / 1000)} s`);
  } catch (e) { console.log(`${name} failed: ${e.message.slice(0, 500)}`); return name; }
}))).filter(Boolean);
process.exit(failed.length ? 1 : 0);
