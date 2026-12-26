// Records one short clip of the real app for the front page's interaction tabs (components/front/Moves.tsx,
// docs/design/front.md). Playwright films the page at 1440×900 with a visible pointer (Playwright draws none), the part
// between mark("start") and mark("end") is cut out, and ffmpeg makes a small H.264 MP4 and a poster of its first frame in
// public/front/clips/. Run the clips with: node tools/front-clips/clips.mjs [name ...]   (the app must be up on BASE)
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright";

export const BASE = process.env.BASE ?? "http://localhost:3111";
const OUT = path.resolve(import.meta.dirname, "../../public/front/clips");
const W = 1440, H = 900;
/** What the clip is encoded at: sides divisible by 8, the page's 16:10 kept. */
const SIZE = "1280:800";

/** In the top page only: the pointer, and nothing of the dev server's. */
export function setup(hide) {
  if (window !== window.top) return;
  const put = () => {
    const style = document.createElement("style");
    style.textContent = `nextjs-portal, [data-nextjs-toast], [data-next-badge-root] { display: none !important; } ${hide}
      #rec-dot { position: fixed; left: 0; top: 0; z-index: 2147483647; pointer-events: none; width: 26px; height: 26px; margin: -13px 0 0 -13px;
        border-radius: 50%; background: rgb(21 24 58 / 0.28); border: 3px solid #fff; box-shadow: 0 0 0 1.5px rgb(21 24 58 / 0.55), 0 4px 10px rgb(21 24 58 / 0.3);
        transition: transform 120ms ease, background-color 120ms ease; opacity: 0; }
      #rec-dot[data-down] { transform: scale(0.72); background: rgb(21 24 58 / 0.6); }
      #rec-key { position: fixed; left: 28px; bottom: 96px; z-index: 2147483647; pointer-events: none; display: grid; place-items: center;
        min-width: 64px; height: 64px; padding: 0 18px; border-radius: 18px; background: #15183a; color: #fff; box-shadow: 0 10px 24px rgb(21 24 58 / 0.3);
        font: 600 30px/1 system-ui, sans-serif; opacity: 0; transform: translateY(8px) scale(0.9); transition: opacity 160ms ease, transform 160ms ease; }
      #rec-key[data-on] { opacity: 1; transform: none; }`;
    document.head.append(style);
    const dot = document.createElement("div");
    dot.id = "rec-dot";
    document.body.append(dot);
    const cap = document.createElement("div");
    cap.id = "rec-key";
    document.body.append(cap);
    let off = 0;
    /** The key just pressed, shown in the corner for a moment, since a key press can't be seen. */
    window.__key = (label) => {
      cap.textContent = label;
      cap.setAttribute("data-on", "");
      clearTimeout(off);
      off = setTimeout(() => cap.removeAttribute("data-on"), 900);
    };
    window.__dot = (x, y, down) => {
      dot.style.opacity = "1";
      dot.style.translate = `${x}px ${y}px`;
      dot.toggleAttribute("data-down", !!down);
    };
  };
  if (document.body) put();
  else document.addEventListener("DOMContentLoaded", put);
}

export const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/**
 * Films `run` on `url` and writes public/front/clips/<name>.mp4 and <name>.jpg.
 * run gets { page, mark, wait, move, press, release, click, drag, type, key, place } and calls mark("start") and mark("end").
 */
export async function record(name, url, run, { hide = "", args = [] } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "front-clip-"));
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", ...args] });
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, recordVideo: { dir, size: { width: W, height: H } } });
  await ctx.addInitScript(setup, hide);
  const page = await ctx.newPage();
  const t0 = Date.now();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });

  const marks = {};
  let at = { x: W / 2, y: H / 2 }, down = false;
  const dot = () => page.evaluate(([x, y, d]) => window.__dot?.(x, y, d), [at.x, at.y, down]).catch(() => {});
  const wait = (ms) => page.waitForTimeout(ms);
  /** The pointer glides to (x, y) over ms, as a hand would. */
  const move = async (x, y, ms = 700) => {
    const from = { ...at }, steps = Math.max(2, Math.round(ms / 22));
    for (let i = 1; i <= steps; i++) {
      const k = ease(i / steps);
      at = { x: from.x + (x - from.x) * k, y: from.y + (y - from.y) * k };
      await page.mouse.move(at.x, at.y);
      await dot();
    }
  };
  const press = async () => { down = true; await dot(); await page.mouse.down(); };
  const release = async () => { await page.mouse.up(); down = false; await dot(); };
  const click = async (x, y, ms) => { await move(x, y, ms); await wait(150); await press(); await wait(90); await release(); };
  const drag = async (from, to, ms = 1100) => { await move(from.x, from.y); await wait(200); await press(); await move(from.x + 8, from.y + 6, 120); await move(to.x, to.y, ms); await wait(250); await release(); };
  const type = (text, delay = 70) => page.keyboard.type(text, { delay });
  /** Presses a key and shows it in the corner. */
  const key = async (k, label = k) => { await page.evaluate((l) => window.__key?.(l), label).catch(() => {}); await page.keyboard.press(k); };
  const mark = (k) => { marks[k] = (Date.now() - t0) / 1000; };
  /** Places the pointer without a glide, before the clip starts. */
  const place = async (x, y) => { at = { x, y }; await page.mouse.move(x, y); await dot(); };

  await page.goto(url);
  try {
    await run({ page, mark, wait, move, press, release, click, drag, type, key, place });
  } catch (e) {
    errors.push(`the script failed: ${e.message}`);
    throw e;
  } finally {
    const video = page.video();
    await ctx.close();
    await browser.close();
    const raw = await video.path();
    if (marks.start === undefined || marks.end === undefined) throw new Error(`${name}: no start or end mark`);
    mkdirSync(OUT, { recursive: true });
    const mp4 = path.join(OUT, `${name}.mp4`), jpg = path.join(OUT, `${name}.jpg`);
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-ss", marks.start.toFixed(2), "-to", marks.end.toFixed(2), "-i", raw,
      "-vf", `scale=${SIZE}:flags=lanczos,fps=30`, "-c:v", "libx264", "-preset", "slow", "-crf", "28", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", mp4]);
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", mp4, "-frames:v", "1", "-q:v", "4", jpg]);
    rmSync(dir, { recursive: true, force: true });
    console.log(`${name}: ${(marks.end - marks.start).toFixed(1)} s -> ${path.relative(process.cwd(), mp4)}`);
    if (errors.length) console.log(`${name}: errors on the page:\n  ${errors.join("\n  ")}`);
  }
}
