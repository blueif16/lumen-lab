// How long after his words show his voice starts, in the real app in headless Chromium: the first line of a lesson, then the
// first line of each answer. Run it by hand against a dev server, or a deployed site once in a while (docs/TESTING.md):
//   pnpm tsx tests/player/voice-start.ts http://localhost:3111 <courseId>
//   WHOLE=1: the browser can't play a growing mp3, so he waits for the whole recording (as before Dec 21, and as in Firefox).
//   ENGINE=webkit: Safari's engine, as far as Playwright's build of it goes.
// Prints each line and the averages. About half a minute.
import { chromium, webkit } from "playwright";
import { newPage } from "../remote";

const [base = "http://localhost:3111", course = "c_c78ejs2amrtx"] = process.argv.slice(2);
const ASKS = ["What is the most important idea on this slide?", "Can you say that with an example from a kitchen?", "Why does that matter in real life?", "What do people usually get wrong about it?"];
interface W { __shown: { t: number; text: string }[]; __playing: { t: number; src: string; growing: boolean }[]; __dry: number }

const WATCH = `(() => {
  try { localStorage.setItem("learnease:play", JSON.stringify({ play: true, pause: "normal", speed: "normal" })); } catch {}
  ${process.env.WHOLE ? "delete window.MediaSource; delete window.ManagedMediaSource;" : ""}
  window.__shown = []; window.__playing = []; window.__dry = 0;
  let last = "";
  const look = () => {
    const text = document.querySelector("[data-says] [data-say]")?.textContent ?? "";
    if (text && text !== last) window.__shown.push({ t: performance.now(), text });
    last = text;
  };
  new MutationObserver(look).observe(document, { childList: true, subtree: true, characterData: true });
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    if (!this.__seen) {
      this.__seen = true;
      this.addEventListener("playing", () => window.__playing.push({ t: performance.now(), src: this.src, growing: !isFinite(this.duration) }));
      this.addEventListener("waiting", () => { if (this.currentTime > 0.05 && !this.ended) window.__dry++; });
    }
    return play.call(this);
  };
})();`;

const engine = process.env.ENGINE === "webkit" ? webkit : chromium;
const browser = await engine.launch(engine === chromium ? { args: ["--autoplay-policy=no-user-gesture-required"], env: { ...process.env, PULSE_SERVER: "unix:/nonexistent" } } : {});
const rows: { what: string; words: number; voice: number }[] = [];
try {
  const page = await newPage(browser, base, { viewport: { width: 1440, height: 810 } });
  page.on("pageerror", (e) => console.log("page error:", e.message));
  await page.addInitScript({ content: WATCH });
  const made = await page.request.post(`${base}/api/sessions`, { data: { courseId: course } });
  if (!made.ok()) throw new Error(`no session on ${course}: ${made.status()}`);
  const { id } = await made.json() as { id: string };
  const lesson = page.waitForResponse((r) => r.url().endsWith("/lessons"), { timeout: 15_000 });
  await page.goto(`${base}/learn/${id}`);
  console.log(`plays a growing mp3: ${await page.evaluate(() => typeof MediaSource !== "undefined" && MediaSource.isTypeSupported("audio/mpeg"))}`);

  /** From `from` on: when new words showed (not `before`), and when the first sound after them began. */
  const next = async (what: string, from: number, before: string) => {
    const got = await page.waitForFunction(([from, before]) => {
      const w = window as unknown as W;
      const shown = w.__shown.find((x) => x.t > from && x.text !== before);
      const playing = shown && w.__playing.find((x) => x.t >= shown.t);
      return playing ? { shown: shown.t, playing: playing.t, growing: playing.growing, text: shown.text } : null;
    }, [from, before] as const, { timeout: 12_000, polling: 20 });
    const { shown, playing, growing, text } = (await got.jsonValue())!;
    rows.push({ what, words: (shown - from) / 1000, voice: (playing - shown) / 1000 });
    console.log(`${what}: words after ${((shown - from) / 1000).toFixed(2)} s, voice ${((playing - shown) / 1000).toFixed(2)} s later${growing ? ", while it was being recorded" : ""}: "${text.slice(0, 60)}"`);
  };
  // A new session stays quiet until the student does something: they press Space as soon as the page is there.
  await lesson;
  await page.keyboard.press("Space");
  await next("lesson", 0, "");
  for (const ask of ASKS) {
    await page.waitForTimeout(1500); // he is in the middle of a line, as when a student cuts in
    const before = await page.evaluate(() => document.querySelector("[data-says] [data-say]")?.textContent ?? "");
    await page.keyboard.press("/");
    await page.waitForSelector("textarea", { timeout: 5000 });
    await page.keyboard.insertText(ask);
    const from = await page.evaluate(() => performance.now());
    await page.keyboard.press("Enter");
    await next("answer", from, before);
  }
  await page.waitForTimeout(3000);
  const avg = (x: number[]) => (x.reduce((a, b) => a + b, 0) / x.length).toFixed(2);
  const answers = rows.filter((r) => r.what === "answer");
  console.log(`answers, average of ${answers.length}: words after ${avg(answers.map((r) => r.words))} s, voice ${avg(answers.map((r) => r.voice))} s later. The sound ran dry ${await page.evaluate(() => (window as unknown as W).__dry)} times.`);
} finally {
  await browser.close();
}
