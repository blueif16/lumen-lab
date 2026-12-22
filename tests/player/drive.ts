// Drives the board in the real app, in headless Chromium, the way a student meets it in Play. Run it by hand against a dev
// server whose data folder has the sample course, or a deployed site that has it (scripts/check-deployed.ts):
//   pnpm tsx tests/player/drive.ts http://localhost:3124 [courseId] [folder for screenshots]
//   CASES=early,mid ROUNDS=3 (the defaults); CASES=widget for a widget on the board; CASES=stall for a sound that freezes
// Each round opens a new session, lets the lesson talk, and asks him to teach it on a board:
//   early: while the lesson's first line is asked for and not playing yet (its answer is held back for a moment here, so the
//          moment comes every time and the line's sound arrives after the board has taken over);
//   mid:   in the middle of a sentence of the lesson's voice.
// Checks: the board opens, his voice starts and goes on past his first line, things are written, only one voice sounds at a
// time and once the board is open it's the board's, typing stops him at once, his answer comes with `cut` and plays, and
// Return brings the lesson back and its voice goes on.
// stall: his sound freezes in the middle of a line, as this machine's sound output did: the element says it is playing and its
// clock stops. Checks: the board notices within about STALL_MS, goes on in words, and his next line and the writing come.
// widget: on an open board they ask him to quiz them. Checks: his widget is written, gets ready and is playable in its frame,
// saving it puts it in their library and says so, and it opens alone and closes with Escape.
//
// The browser plays through Chromium's own pretend sound output, not this machine's. Under WSL, sound goes through WSLg's
// PulseAudio to Windows, and that path now and then freezes every stream that is open at that moment for minutes: a page
// with nothing but a looping mp3 froze with them (2026-12-20, 17:02:21 onwards, while three board runs froze in the same
// minute with their audio loaded, unpaused and not moving). That is the machine, not what's tested here.
import { strict as assert } from "node:assert";
import { mkdirSync } from "node:fs";
import { chromium, type Page } from "playwright";
import { newPage } from "../remote";

const [base = "http://localhost:3124", course = "c_c78ejs2amrtx", out = "/tmp/board-player-shots"] = process.argv.slice(2);
const CASES = (process.env.CASES ?? "early,mid").split(",") as ("early" | "mid" | "widget" | "stall" | "jobs")[];
const ROUNDS = Number(process.env.ROUNDS ?? 3);
const ASK = "Teach me this on a board, step by step.";
const HOLD_MS = 2500;
mkdirSync(out, { recursive: true });

interface Heard { t: number; n: number; e: string; src: string; at: number; sounding: number; board: boolean; boards: boolean }
interface W {
  __ev: Heard[];
  __boardCheck?: {
    marks: { what: string; turn: number | null; at: number }[];
    voice: () => { key: string; asked: number; came: number | null; started: number | null; ended: number | null; stalled: number | null; silent: boolean }[];
    things: () => { id: string; kind: string; status: string; job: string | null }[];
    said: () => { sayId: string; text: string }[];
    fail: (id: string, error: string) => void;
    doing: () => string;
    sound: () => { src: string | null; paused: boolean; at: number } | null;
  };
}

/** Every audio element the page makes, what each one does, how many sound at once, and whether it's the board's. */
const WATCH = `(() => {
  try { localStorage.setItem("learnease:play", JSON.stringify({ play: true, pause: "normal", speed: "normal" })); } catch {}
  const all = [], ev = window.__ev = [];
  const watch = (el) => {
    if (el.__n !== undefined) return;
    el.__n = all.length; all.push(el);
    for (const e of ["play", "playing", "pause", "ended", "error", "emptied"]) el.addEventListener(e, () => {
      const sounding = all.filter((a) => !a.paused && !a.ended && a.volume > 0.5).length;
      const open = !!document.querySelector("[data-board-stage]");
      const mine = window.__boardCheck?.sound()?.src === el.src;
      ev.push({ t: performance.now(), n: el.__n, e, src: (el.src || "").slice(-6), at: el.currentTime, sounding, board: open, boards: mine });
    });
  };
  // For the stall case: window.__freeze() stops the clock of every sound playing now, as a frozen sound output does. A frozen
  // sound never ends or pauses either, so it goes round until the player lets go of it.
  const time = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime");
  Object.defineProperty(HTMLMediaElement.prototype, "currentTime", {
    get() { return this.__frozen ?? time.get.call(this); },
    set(v) { time.set.call(this, v); },
  });
  window.__freeze = () => { for (const a of all) if (!a.paused && !a.ended) { a.__frozen = time.get.call(a); a.loop = true; } };
  const A = window.Audio;
  window.Audio = function (src) { const el = new A(src); watch(el); return el; };
  window.Audio.prototype = A.prototype;
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () { watch(this); return play.call(this); };
})();`;

const ms = (x: number | null | undefined, from: number) => (x == null ? "-" : `${Math.round(x - from)}`);

async function round(kind: "early" | "mid", n: number): Promise<string> {
  const browser = await chromium.launch({
    args: ["--autoplay-policy=no-user-gesture-required"],
    env: { ...process.env, PULSE_SERVER: "unix:/nonexistent" },
  });
  const page: Page = await newPage(browser, base, { viewport: { width: 1440, height: 810 } });
  const tag = `${kind}-${n}`;
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.addInitScript({ content: WATCH });
    // The lesson's voice, held back before they ask: so they ask while it's asked for and not playing yet.
    let asked = false;
    let lessonAsked = false;
    if (kind === "early") {
      await page.route("**/api/sessions/*/speech", async (route) => {
        if (!asked) {
          lessonAsked = true;
          await new Promise((r) => setTimeout(r, HOLD_MS));
        }
        await route.continue().catch(() => {});
      });
    }
    const turns: string[] = [];
    page.on("request", (r) => { if (r.url().endsWith("/turn")) turns.push(r.postData() ?? ""); });

    const session = await (await page.request.post(`${base}/api/sessions`, { data: { courseId: course } })).json() as { id: string };
    await page.goto(`${base}/learn/${session.id}`);
    await page.waitForSelector("[data-says]", { timeout: 120_000 });
    const ev = () => page.evaluate(() => (window as unknown as W).__ev);
    const lessonText = () => page.evaluate(() => (document.querySelector("[data-says] [data-say]") as HTMLElement | null)?.innerText ?? "");
    const said = () => page.evaluate(() => document.querySelectorAll("[data-says] [data-say] [data-word=said]").length);

    if (kind === "early") {
      for (let i = 0; i < 100 && !lessonAsked; i++) await page.waitForTimeout(50);
      assert(lessonAsked, "the lesson never asked for its voice");
      assert(!(await ev()).some((x) => x.e === "playing"), "the lesson's voice was already playing");
    } else {
      // A new session waits for them before he talks (docs/TEACHING.md, "Play mode"). Then in the middle of a sentence: past its
      // second word and not at its end.
      await page.waitForSelector("[data-says] [data-say]", { timeout: 30_000 });
      await page.keyboard.press("Space");
      await page.waitForFunction(() => (window as unknown as W).__ev.some((x) => x.e === "playing"), null, { timeout: 40_000 });
      await page.waitForFunction(() => {
        const say = document.querySelector("[data-says] [data-say]");
        const lit = say?.querySelectorAll("[data-word=said]").length ?? 0;
        return lit >= 2 && lit < (say?.querySelectorAll("span").length ?? 0) - 2;
      }, null, { timeout: 30_000, polling: 50 });
    }
    const before = { text: await lessonText(), said: await said() };
    await page.keyboard.press("/");
    await page.waitForSelector("textarea", { timeout: 5000 });
    await page.keyboard.insertText(ASK);
    const askedAt = await page.evaluate(() => performance.now());
    asked = true;
    await page.keyboard.press("Enter");

    /* the board opens and his voice goes on past his first line */
    await page.waitForSelector("[data-board-stage]", { timeout: 30_000 });
    const openedAt = await page.evaluate(() => performance.now());
    await page.waitForFunction(() => (window as unknown as W).__boardCheck?.voice().some((v) => v.started), null, { timeout: 30_000 });
    await page.waitForFunction(() => document.querySelectorAll(".bd-thing:not([data-measuring])").length > 0, null, { timeout: 45_000 })
      .catch(async (e) => { await page.screenshot({ path: `${out}/${tag}-nothing-written.png` }); throw e; });
    const check = await page.evaluate(() => { const c = (window as unknown as W).__boardCheck!; return { marks: c.marks, voice: c.voice() }; });
    const firstSound = Math.min(...check.voice.filter((v) => v.started).map((v) => v.started!));
    const firstWrite = check.marks.find((m) => m.what.startsWith("carried write"))?.at;
    // How long before the end of his line the first thing went up: his next line starts as that one ends.
    const nextLine = firstWrite == null ? null : await page.waitForFunction((t) => {
      const later = (window as unknown as W).__boardCheck!.voice().map((v) => v.started ?? Infinity).filter((s) => s > t && Number.isFinite(s));
      return later.length ? Math.min(...later) : null;
    }, firstWrite, { timeout: 30_000 }).then((h) => h.jsonValue() as Promise<number>, () => null);
    const ahead = nextLine != null ? `${Math.round(nextLine - firstWrite!)} ms before his line ended` : "?";
    // Where the wait for the first write goes: the step's sentence said on the board first, then his first line, and when the
    // lesson's own sound last played.
    const lines = (await page.evaluate(() => (window as unknown as W).__boardCheck!.voice()));
    const span = (v: (typeof lines)[number] | undefined) => v ? `voice asked ${ms(v.asked, askedAt)}, came ${ms(v.came, askedAt)}, played ${ms(v.started, askedAt)}-${ms(v.ended, askedAt)}` : "none";
    // The lesson's own sounds: the elements that played before the board opened.
    const all = await ev();
    const lessonEls = new Set(all.filter((x) => x.e === "playing" && x.t < openedAt).map((x) => x.n));
    const lessonOff = all.filter((x) => lessonEls.has(x.n) && (x.e === "pause" || x.e === "emptied" || x.e === "ended")).at(-1)?.t;
    const lessonOn = all.filter((x) => x.e === "playing" && x.t > askedAt && !x.boards).length;
    const wait = `wait to first write: step sentence [${span(lines.find((v) => v.key.startsWith("step ")))}]; his first line [${span(lines.find((v) => v.key.startsWith("board ")))}]; `
      + `lesson sound last stopped ${ms(lessonOff, askedAt)} ms, lesson sounds started after asking: ${lessonOn}`;
    await page.screenshot({ path: `${out}/${tag}-written.png` });

    /* one voice at a time, and the board's once it's open */
    const heard = (await ev()).filter((x) => x.t >= openedAt);
    const two = heard.find((x) => x.e === "playing" && x.sounding > 1);
    assert(!two, `two voices at once after the board opened (element ${two?.n})`);
    const other = heard.find((x) => x.e === "playing" && !x.boards);
    assert(!other, `a voice that isn't the board's played over it (element ${other?.n} at ${ms(other?.t, askedAt)} ms)`);

    /* typing in the middle of a line stops him, and he answers on the board */
    await page.waitForFunction(() => {
      const s = (window as unknown as W).__boardCheck?.sound();
      return !!s && !s.paused && s.at > 0.6;
    }, null, { timeout: 40_000, polling: 50 });
    await page.click("[data-board-guide]");
    await page.waitForSelector("[data-board-options] textarea");
    const typedAt = await page.evaluate(() => performance.now());
    await page.keyboard.type("W");
    // The sound itself: its element let go after a fade of a few dozen ms. Letting go of it reloads it empty, which drops the
    // "pause" event the browser had queued, so "emptied" is what says it.
    const stop = (x: Heard, t: number) => (x.e === "pause" || x.e === "emptied") && x.t >= t;
    await page.waitForFunction((t) => (window as unknown as W).__ev.some((x) => (x.e === "pause" || x.e === "emptied") && x.t >= t), typedAt, { timeout: 1000, polling: 10 });
    const stoppedAt = (await ev()).find((x) => stop(x, typedAt))!.t;
    await page.keyboard.type("hy does that matter for the robot?");
    const sentAt = await page.evaluate(() => performance.now());
    await page.keyboard.press("Enter");
    await page.waitForFunction((t) => (window as unknown as W).__ev.some((x) => x.e === "playing" && x.t > t), sentAt, { timeout: 40_000 });
    const answered = (await ev()).find((x) => x.e === "playing" && x.t > sentAt)!.t;
    const cut = JSON.parse(turns.at(-1) ?? "{}") as { input?: { cut?: boolean; source?: string } };
    assert.equal(cut.input?.source, "typed");
    assert.equal(cut.input?.cut, true, "the turn after talking over him isn't marked cut");
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${out}/${tag}-answer.png` });

    /* Return: the lesson comes back, and its voice goes on in the step they left */
    const returnAt = await page.evaluate(() => performance.now());
    await page.click(".bd-return");
    await page.waitForSelector("[data-board-stage]", { state: "detached", timeout: 5000 });
    await page.waitForFunction((t) => (window as unknown as W).__ev.some((x) => x.e === "playing" && x.t > t), returnAt, { timeout: 20_000 });
    await page.waitForTimeout(300);
    const after = await lessonText();
    assert.equal(after, before.text, "the lesson came back at another step");
    assert.equal(errors.length, 0, `page errors: ${errors.join(" | ")}`);
    return `ok  ${tag}: lesson ${kind === "early" ? "asked for, not playing" : `${before.said} words in`}; from asking: board ${ms(openedAt, askedAt)} ms, first sound ${ms(firstSound, askedAt)}, first write ${ms(firstWrite, askedAt)} (${ahead}); typing stopped him in ${ms(stoppedAt, typedAt)} ms; answer sound ${ms(answered, sentAt)} ms after sending; lesson voice back ${ms((await ev()).find((x) => x.e === "playing" && x.t > returnAt)!.t, returnAt)} ms after Return\n    ${wait}`;
  } catch (e) {
    await page.screenshot({ path: `${out}/${tag}-failed.png` }).catch(() => {});
    return `FAIL ${tag}: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`;
  } finally {
    await browser.close();
  }
}

async function stallRound(n: number): Promise<string> {
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"], env: { ...process.env, PULSE_SERVER: "unix:/nonexistent" } });
  const page: Page = await newPage(browser, base, { viewport: { width: 1440, height: 810 } });
  const tag = `stall-${n}`;
  try {
    await page.addInitScript({ content: WATCH });
    const session = await (await page.request.post(`${base}/api/sessions`, { data: { courseId: course } })).json() as { id: string };
    await page.goto(`${base}/learn/${session.id}`);
    await page.waitForSelector("[data-says]", { timeout: 120_000 });
    await page.keyboard.press("/");
    await page.waitForSelector("textarea", { timeout: 5000 });
    await page.keyboard.insertText(ASK);
    await page.keyboard.press("Enter");
    await page.waitForSelector("[data-board-stage]", { timeout: 30_000 });
    // In the middle of the first line he says on the board.
    await page.waitForFunction(() => {
      const c = (window as unknown as W).__boardCheck;
      const s = c?.sound();
      return !!s && !s.paused && s.at > 0.8 && c!.voice().some((v) => v.key.startsWith("board") && v.started);
    }, null, { timeout: 40_000, polling: 50 });
    const frozeAt = await page.evaluate(() => { (window as unknown as { __freeze: () => void }).__freeze(); return performance.now(); });
    const written = await page.evaluate(() => document.querySelectorAll(".bd-thing:not([data-measuring])").length);
    await page.waitForFunction(() => (window as unknown as W).__boardCheck?.voice().some((v) => v.stalled), null, { timeout: 8000 });
    const noticed = await page.evaluate(() => Math.max(...(window as unknown as W).__boardCheck!.voice().map((v) => v.stalled ?? 0)));
    // He goes on: his next line sounds, and the board gets more on it.
    await page.waitForFunction((t) => (window as unknown as W).__ev.some((x) => x.e === "playing" && x.t > t), noticed, { timeout: 30_000 });
    const nextSound = (await page.evaluate(() => (window as unknown as W).__ev)).find((x) => x.e === "playing" && x.t > noticed)!.t;
    await page.waitForFunction((k) => document.querySelectorAll(".bd-thing:not([data-measuring])").length > k, written, { timeout: 30_000 });
    await page.screenshot({ path: `${out}/${tag}-went-on.png` });
    return `ok  ${tag}: noticed ${ms(noticed, frozeAt)} ms after the sound froze; his next line sounded ${ms(nextSound, noticed)} ms later; the board went on writing`;
  } catch (e) {
    await page.screenshot({ path: `${out}/${tag}-failed.png` }).catch(() => {});
    return `FAIL ${tag}: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`;
  } finally {
    await browser.close();
  }
}

// jobs: on an open board they ask for a lab (a job writes it while he talks; when it's ready he gets a turn of his own and
// tells them to try it), its frame is made to fail (its job rewrites it), and they ask for a generated picture and a web one.
// Each is timed from sending to being in view: placed, its card gone, its frame showing (and a picture loaded).
const LAB_ASK = "Build me a lab here where I can change the chunk size H and watch how the arm's path changes.";
const MADE_ASK = "Show me a picture you make of a robot arm putting a cup on a shelf.";
const WEB_ASK = "Find me a real photo from the web of an industrial robot arm.";
const FORCED = "The check marked this widget failed on purpose, to test the rewrite; nothing is known to be wrong with it.";

async function jobsRound(n: number): Promise<string> {
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"], env: { ...process.env, PULSE_SERVER: "unix:/nonexistent" } });
  const page: Page = await newPage(browser, base, { viewport: { width: 1440, height: 810 } });
  const tag = `jobs-${n}`;
  const errors: string[] = [];
  const parts: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const check = () => (window as unknown as W).__boardCheck!;
  const now = () => page.evaluate(() => performance.now());
  const markAfter = (what: RegExp, t: number) => page.evaluate(([w, from]) => (window as unknown as W).__boardCheck!.marks.find((m) => new RegExp(w as string).test(m.what) && m.at >= (from as number))?.at ?? null, [what.source, t] as const);
  const waitMark = (what: RegExp, t: number, timeout: number) =>
    page.waitForFunction(([w, from]) => (window as unknown as W).__boardCheck!.marks.some((m) => new RegExp(w as string).test(m.what) && m.at >= (from as number)), [what.source, t] as const, { timeout, polling: 100 });
  /** A thing of this kind that wasn't on the board before. */
  const newThing = async (kind: string, before: Set<string>, timeout: number) => {
    const h = await page.waitForFunction(([k, ids]) => (window as unknown as W).__boardCheck!.things().find((t) => t.kind === k && !(ids as string[]).includes(t.id)) ?? null,
      [kind, [...before]] as const, { timeout, polling: 100 });
    return (await h.jsonValue()) as { id: string; kind: string; status: string; job: string | null };
  };
  /** Placed, its card gone and its frame showing; a picture has loaded. When, and whether it's on the screen. */
  const inView = async (id: string, after: number, timeout: number) => {
    const h = await page.waitForFunction(([i, t]) => {
      if (performance.now() < (t as number)) return null;
      const el = document.querySelector(`[data-thing="${CSS.escape(i as string)}"]`);
      if (!el || el.hasAttribute("data-measuring")) return null;
      const f = el.querySelector(".bd-frame:not([data-hidden])");
      if (!f || !el.querySelector(".bd-wait[data-gone]")) return null;
      const img = f.querySelector("img");
      if (img && !(img.complete && img.naturalWidth > 0)) return null;
      const r = f.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      return { at: performance.now(), onScreen: r.bottom > 0 && r.top < innerHeight, size: `${Math.round(r.width)}x${Math.round(r.height)}` };
    }, [id, after] as const, { timeout, polling: 100 });
    return (await h.jsonValue()) as { at: number; onScreen: boolean; size: string };
  };
  const type = async (text: string) => {
    await page.click("[data-board-guide]");
    await page.waitForSelector("[data-board-options] textarea");
    await page.keyboard.insertText(text);
    const at = await now();
    await page.keyboard.press("Enter");
    return at;
  };
  const ids = async () => new Set((await page.evaluate(() => (window as unknown as W).__boardCheck!.things().map((t) => t.id))));
  try {
    await page.addInitScript({ content: WATCH });
    const session = await (await page.request.post(`${base}/api/sessions`, { data: { courseId: course } })).json() as { id: string };
    await page.goto(`${base}/learn/${session.id}`);
    await page.waitForSelector("[data-says]", { timeout: 120_000 });
    await page.keyboard.press("/");
    await page.waitForSelector("textarea", { timeout: 5000 });
    await page.keyboard.insertText(ASK);
    await page.keyboard.press("Enter");
    await page.waitForSelector("[data-board-stage]", { timeout: 30_000 });
    await page.waitForFunction(() => (window as unknown as W).__boardCheck?.voice().some((v) => v.started), null, { timeout: 30_000 });
    void check;

    /* a lab: written by a job while he talks, then his own turn about it */
    let before = await ids();
    const labAt = await type(LAB_ASK);
    const lab = await newThing("lab", before, 90_000);
    const labSeen = await inView(lab.id, labAt, 180_000);
    const t = {
      item: await markAfter(new RegExp(`^(building|job) ${lab.id}`), labAt), carried: await markAfter(new RegExp(`^carried (job|widget) ${lab.id}$`), labAt),
      widget: await markAfter(new RegExp(`^job ${lab.id} widget$`), labAt), ready: await markAfter(new RegExp(`^widget ready ${lab.id}$`), labAt),
    };
    await page.screenshot({ path: `${out}/${tag}-lab.png` });
    parts.push(`lab ${lab.id} (${lab.job ? "a job" : "written by him"}): from sending, item ${ms(t.item, labAt)} ms, his voice reached it ${ms(t.carried, labAt)}, widget in ${ms(t.widget, labAt)}, frame ready ${ms(t.ready, labAt)}, in view ${ms(labSeen.at, labAt)} (${labSeen.size}${labSeen.onScreen ? "" : ", off screen"})`);
    if (lab.job) {
      await waitMark(/^sent job$/, labAt, 120_000);
      const sentJob = (await markAfter(/^sent job$/, labAt))!;
      const turnSaid = await page.waitForFunction(([from]) => {
        const c = (window as unknown as W).__boardCheck!;
        const v = c.voice().find((x) => x.key.startsWith("board ") && x.started && x.started > (from as number));
        return v ? { at: v.started, said: c.said().filter((s) => `board ${s.sayId}` === v.key || v.key.endsWith(s.sayId)).map((s) => s.text) } : null;
      }, [sentJob] as const, { timeout: 60_000, polling: 100 }).then((h) => h.jsonValue() as Promise<{ at: number; said: string[] }>);
      parts.push(`his own turn sent ${ms(sentJob, labAt)} ms, he spoke ${ms(turnSaid.at, sentJob)} ms later: "${turnSaid.said[0] ?? "?"}"`);
      await page.waitForFunction(() => JSON.parse((window as unknown as W).__boardCheck!.doing()).doing === "idle", null, { timeout: 90_000 });

      /* its frame fails: the job rewrites it */
      const failAt = await now();
      await page.evaluate(([i, e]) => (window as unknown as W).__boardCheck!.fail(i, e), [lab.id, FORCED] as const);
      await waitMark(new RegExp(`^job ${lab.id} (widget|failed)$`), failAt, 150_000);
      const failed = await markAfter(new RegExp(`^job ${lab.id} failed$`), failAt);
      assert(failed === null, "the rewrite failed");
      const again = await inView(lab.id, failAt, 30_000);
      await page.screenshot({ path: `${out}/${tag}-rewritten.png` });
      parts.push(`rewrite in view ${ms(again.at, failAt)} ms after its frame failed`);
    }

    /* pictures: one made, one from the web */
    for (const [what, text] of [["made", MADE_ASK], ["web", WEB_ASK]] as const) {
      await page.waitForFunction(() => JSON.parse((window as unknown as W).__boardCheck!.doing()).doing === "idle", null, { timeout: 90_000 }).catch(() => {});
      before = await ids();
      const at = await type(text);
      const pic = await newThing("image", before, 90_000);
      const seen = await inView(pic.id, at, 120_000);
      await page.screenshot({ path: `${out}/${tag}-${what}.png` });
      parts.push(`${what} picture ${pic.id} in view ${ms(seen.at, at)} ms after sending (${seen.size})`);
    }
    assert.equal(errors.length, 0, `page errors: ${errors.join(" | ")}`);
    return `ok  ${tag}: ${parts.join("; ")}`;
  } catch (e) {
    await page.screenshot({ path: `${out}/${tag}-failed.png` }).catch(() => {});
    return `FAIL ${tag}: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}${parts.length ? ` (so far: ${parts.join("; ")})` : ""}`;
  } finally {
    await browser.close();
  }
}

async function widgetRound(n: number): Promise<string> {
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"], env: { ...process.env, PULSE_SERVER: "unix:/nonexistent" } });
  const page: Page = await newPage(browser, base, { viewport: { width: 1440, height: 810 } });
  const tag = `widget-${n}`;
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.addInitScript({ content: WATCH });
    const session = await (await page.request.post(`${base}/api/sessions`, { data: { courseId: course } })).json() as { id: string };
    await page.goto(`${base}/learn/${session.id}`);
    await page.waitForSelector("[data-says]", { timeout: 120_000 });
    await page.keyboard.press("/");
    await page.waitForSelector("textarea", { timeout: 5000 });
    await page.keyboard.insertText(ASK);
    await page.keyboard.press("Enter");
    await page.waitForSelector("[data-board-stage]", { timeout: 30_000 });
    await page.waitForFunction(() => (window as unknown as W).__boardCheck?.voice().some((v) => v.started), null, { timeout: 30_000 });

    /* they ask for a quiz: his widget is written, gets ready, and can be played */
    await page.click("[data-board-guide]");
    await page.waitForSelector("[data-board-options] textarea");
    await page.keyboard.insertText(process.env.WIDGET_ASK ?? "Quiz me on this, with a few questions I can answer here.");
    const sentAt = await page.evaluate(() => performance.now());
    await page.keyboard.press("Enter");
    const mark = (what: string) => page.evaluate((w) => (window as unknown as W).__boardCheck?.marks.find((m) => m.what.startsWith(w))?.at ?? null, what);
    await page.waitForFunction(() => (window as unknown as W).__boardCheck?.marks.some((m) => m.what.startsWith("item widget")), null, { timeout: 60_000 });
    const arrived = await mark("item widget");
    await page.waitForFunction(() => (window as unknown as W).__boardCheck?.marks.some((m) => m.what.startsWith("carried widget")), null, { timeout: 60_000 });
    const carried = await mark("carried widget");
    await page.waitForFunction(() => (window as unknown as W).__boardCheck?.marks.some((m) => /^widget (ready|failed)/.test(m.what)), null, { timeout: 30_000 });
    const ready = await mark("widget ready");
    assert(ready !== null, `the widget failed: ${await mark("widget failed")}`);
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${out}/${tag}-ready.png` });
    const frame = page.locator(".bd-frame:not([data-hidden]) iframe").first();
    assert(await frame.isVisible(), "no widget frame to be seen");
    const box = (await frame.boundingBox())!;

    /* saving it: in their library, and the board says so */
    // The widget's own save: every thing on the board has one now, shown while it's hovered, so it's this one's, as a student
    // would press it, with the pointer on the widget.
    await frame.hover();
    await page.locator(".bd-thing", { has: frame }).getByRole("button", { name: "Save to my library" }).click();
    await page.waitForSelector("[data-board-note] a", { timeout: 10_000 });
    const href = await page.getAttribute("[data-board-note] a", "href");
    const library = await (await page.request.get(`${base}/api/library`)).json() as { widgets: { id: string }[] };
    assert(href && library.widgets.some((w) => href.endsWith(w.id)), "the saved widget isn't in their library");

    /* opening it alone, and Escape closes it */
    await frame.hover();
    await page.locator(".bd-thing", { has: frame }).getByRole("button", { name: "Open alone" }).click();
    await page.waitForSelector("[data-board-focus] iframe", { timeout: 5000 });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${out}/${tag}-alone.png` });
    await page.keyboard.press("Escape");
    await page.waitForSelector("[data-board-focus]", { state: "detached", timeout: 5000 });
    assert.equal(errors.length, 0, `page errors: ${errors.join(" | ")}`);
    return `ok  ${tag}: from sending: widget item ${ms(arrived, sentAt)} ms, carried (his voice reached it) ${ms(carried, sentAt)}, ready ${ms(ready, sentAt)}; frame ${Math.round(box.width)}x${Math.round(box.height)} px; saved as ${href}`;
  } catch (e) {
    await page.screenshot({ path: `${out}/${tag}-failed.png` }).catch(() => {});
    return `FAIL ${tag}: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`;
  } finally {
    await browser.close();
  }
}

let failed = 0;
for (const kind of CASES) {
  for (let n = 1; n <= ROUNDS; n++) {
    const line = kind === "widget" ? await widgetRound(n) : kind === "stall" ? await stallRound(n) : kind === "jobs" ? await jobsRound(n) : await round(kind, n);
    console.log(line);
    if (line.startsWith("FAIL")) failed++;
  }
}
console.log(failed ? `${failed} of ${CASES.length * ROUNDS} rounds failed` : `all ${CASES.length * ROUNDS} rounds passed`);
process.exit(failed ? 1 : 0);
