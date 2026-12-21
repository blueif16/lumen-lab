// Checks pictures in headless Chromium, in one of two ways:
//   dev:   opens /dev/images: every picture says ready, its <img> really loaded (a web one from its own address, sending no
//          referrer), its source line shows, the picture route answers with its headers, and an unknown picture is a 404.
//          Only a dev server has that page (it spends credits, so production refuses it).
//   board: what a student does, so it runs on a deployed site too: opens a board from the sample course's slide and asks for a
//          picture he makes and then for one from the web, each timed from sending to in view. Checks: each is an image of the
//          source asked for, its <img> loaded, a made one comes from our route with its headers and is a 404 for anyone else,
//          a web one sends no referrer and shows its source as a link, an unknown picture is a 404, no page errors.
//          It makes one picture with the image service (one credit).
// Screenshots in the folder.
//   pnpm tsx tests/images/drive.ts http://localhost:3127 /some/folder [dev|board] [courseId]
// Without dev or board: dev where /dev/images is served, board elsewhere.
import { strict as assert } from "node:assert";
import { mkdirSync } from "node:fs";
import { chromium, request, type Page } from "playwright";
import { newPage, siteHeaders } from "../remote";

const [base = "http://localhost:3127", out = "/tmp/image-shots", how, course = "c_c78ejs2amrtx"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });

// As a person's Chrome: some picture hosts (Mayo Clinic's Akamai, Dec 20) refuse a browser that says it is headless, in its
// user agent or its client hints, and answer a person's Chrome. Seen: the same picture fails with ERR_BLOCKED_BY_ORB headless
// and loads at 632x734 with these two.
const PERSON = {
  userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  extraHTTPHeaders: { "sec-ch-ua": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"' },
};
const IMMUTABLE = "private, max-age=31536000, immutable";

/** dev where /dev/images is served for real: production answers 404, or the page that says it's only on a dev server. */
async function pick(): Promise<"dev" | "board"> {
  if (how === "dev" || how === "board") return how;
  const res = await fetch(`${base}/dev/images`, { headers: siteHeaders() }).catch(() => null);
  if (!res?.ok || !res.body) return "board";
  // Only the page's first part: on a dev server the rest waits for the pictures.
  const reader = res.body.getReader();
  let text = "";
  for (const end = Date.now() + 5000; Date.now() < end && text.length < 200_000 && !/<main/.test(text);) {
    const { value, done } = await reader.read();
    if (done) break;
    text += new TextDecoder().decode(value);
  }
  await reader.cancel().catch(() => {});
  return /Only on a dev server/.test(text) ? "board" : "dev";
}

async function dev() {
  const browser = await chromium.launch();
  try {
    const page = await newPage(browser, base, { viewport: { width: 1320, height: 1000 }, ...PERSON });
    await page.goto(`${base}/dev/images`, { waitUntil: "networkidle", timeout: 300_000 });
    await page.waitForFunction(() => [...document.querySelectorAll("[data-dev-image]")].every((el) => /ready|failed/.test(el.querySelector("[data-events]")?.textContent ?? "")),
      null, { timeout: 120_000 });
    const cards = await page.locator("[data-dev-image]").evaluateAll((els) => els.map((el) => {
      const img = el.querySelector("img");
      return {
        title: el.getAttribute("data-dev-image"), events: el.querySelector("[data-events]")?.textContent,
        src: img?.getAttribute("src"), referrer: img?.getAttribute("referrerpolicy") ?? null,
        loaded: !!img && img.complete && img.naturalWidth > 0, natural: img ? `${img.naturalWidth}x${img.naturalHeight}` : null,
        credit: el.querySelector("figcaption")?.textContent ?? null, link: el.querySelector("figcaption a")?.getAttribute("href") ?? null,
        note: el.querySelector("p")?.textContent,
      };
    }));
    for (const c of cards) console.log(JSON.stringify(c));
    const web = cards.filter((c) => !c.src?.startsWith("/api/images/"));
    const notReady = cards.filter((c) => !(c.events === "ready" && c.loaded)).map((c) => `${c.title}: ${c.events ?? c.note}`);
    console.log(`${cards.length - notReady.length} of ${cards.length} ready and loaded${notReady.length ? `; not: ${notReady.join(" | ")}` : ""}`);
    assert(cards.length === 10 && notReady.length === 0, "every picture says ready and has loaded");
    assert(web.length === 8 && web.every((c) => c.referrer === "no-referrer" && /Source: /.test(c.credit ?? "") && c.link),
      "every web picture loads from its address with no referrer and shows its source as a link");
    await page.screenshot({ path: `${out}/dev-images.png`, fullPage: true });

    // The route, from this browser (the dev session has no owner, so it is everyone's, as the board routes have it).
    const res = await page.request.get(`${base}${cards[0].src}`);
    console.log("route:", res.status(), res.headers()["content-type"], res.headers()["cache-control"], (await res.body()).length, "bytes");
    assert(res.status() === 200 && res.headers()["cache-control"] === IMMUTABLE);
    const missing = await page.request.get(`${base}/api/images/img_000000000000`);
    assert(missing.status() === 404, "an unknown picture is a 404");

    // Close up on one card of each kind.
    for (const [i, name] of [[0, "generated-card"], [2, "web-card"], [8, "web-address-card"]] as const) {
      await page.locator("[data-dev-image]").nth(i).screenshot({ path: `${out}/${name}.png` });
    }
    console.log("ok, screenshots in", out);
  } finally {
    await browser.close();
  }
}

/* ---------- board: through a real board, as a student asks ---------- */

const ASK = "Teach me this on a board, step by step.";
const ASKS = {
  generated: "Show me a picture you make of a robot arm putting a cup on a shelf.",
  web: "Find me a real photo from the web of an industrial robot arm.",
} as const;

interface W {
  __boardCheck?: { things: () => { id: string; kind: string; status: string }[]; doing: () => string; voice: () => { started: number | null }[] };
}
interface Shown { at: number; src: string; referrer: string | null; natural: string; credit: string | null; link: string | null; size: string; onScreen: boolean }

const ms = (x: number, from: number) => `${Math.round(x - from)}`;

async function board() {
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"], env: { ...process.env, PULSE_SERVER: "unix:/nonexistent" } });
  const page: Page = await newPage(browser, base, { viewport: { width: 1440, height: 900 }, ...PERSON });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let boardId = "";
  page.on("request", (r) => { boardId ||= r.url().match(/\/api\/boards\/([^/]+)\/turn$/)?.[1] ?? ""; });
  const now = () => page.evaluate(() => performance.now());
  const ids = async () => new Set(await page.evaluate(() => (window as unknown as W).__boardCheck!.things().map((t) => t.id)));
  const idle = () => page.waitForFunction(() => JSON.parse((window as unknown as W).__boardCheck!.doing()).doing === "idle", null, { timeout: 90_000 }).catch(() => {});
  const lines: string[] = [];
  try {
    await page.addInitScript(() => { try { localStorage.setItem("learnease:play", JSON.stringify({ play: true, pause: "normal", speed: "normal" })); } catch { /* no storage */ } });
    const session = await (await page.request.post(`${base}/api/sessions`, { data: { courseId: course } })).json() as { id: string };
    await page.goto(`${base}/learn/${session.id}`);
    await page.waitForSelector("[data-says]", { timeout: 120_000 });
    await page.keyboard.press("/");
    await page.waitForSelector("textarea", { timeout: 5000 });
    await page.keyboard.insertText(ASK);
    await page.keyboard.press("Enter");
    await page.waitForSelector("[data-board-stage]", { timeout: 30_000 });
    await page.waitForFunction(() => (window as unknown as W).__boardCheck?.voice().some((v) => v.started), null, { timeout: 30_000 });

    const made: Record<string, { id: string; shown: Shown }> = {};
    for (const source of ["generated", "web"] as const) {
      await idle();
      const before = await ids();
      await page.click("[data-board-guide]");
      await page.waitForSelector("[data-board-options] textarea");
      await page.keyboard.insertText(ASKS[source]);
      const at = await now();
      await page.keyboard.press("Enter");
      const id = await page.waitForFunction((had) => (window as unknown as W).__boardCheck!.things().find((t) => t.kind === "image" && !had.includes(t.id))?.id ?? null,
        [...before], { timeout: 90_000, polling: 100 }).then((h) => h.jsonValue() as Promise<string>)
        .catch(() => { throw new Error(`no picture was put on the board in 90 s after asking for a ${source} one`); });
      // Placed, its card gone, its frame showing, and its picture loaded.
      const shown = await page.waitForFunction(([i, t]) => {
        if (performance.now() < (t as number)) return null;
        const el = document.querySelector(`[data-thing="${CSS.escape(i as string)}"]`);
        if (!el || el.hasAttribute("data-measuring")) return null;
        const f = el.querySelector(".bd-frame:not([data-hidden])");
        if (!f || !el.querySelector(".bd-wait[data-gone]")) return null;
        const img = f.querySelector("img");
        if (!img || !(img.complete && img.naturalWidth > 0)) return null;
        const r = f.getBoundingClientRect();
        if (!r.width || !r.height) return null;
        return {
          at: performance.now(), src: img.getAttribute("src") ?? "", referrer: img.getAttribute("referrerpolicy"), natural: `${img.naturalWidth}x${img.naturalHeight}`,
          credit: f.querySelector("figcaption")?.textContent ?? null, link: f.querySelector("figcaption a")?.getAttribute("href") ?? null,
          size: `${Math.round(r.width)}x${Math.round(r.height)}`, onScreen: r.bottom > 0 && r.top < innerHeight,
        };
      }, [id, at] as const, { timeout: 180_000, polling: 100 }).then((h) => h.jsonValue() as Promise<Shown>)
        .catch(async () => {
          const state = await page.evaluate((i) => (window as unknown as W).__boardCheck!.things().find((t) => t.id === i)?.status, id);
          throw new Error(`the ${source} picture ${id} wasn't in view 180 s after asking (it is ${state})`);
        });
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${out}/board-${source}.png` });
      made[source] = { id, shown };
      lines.push(`${source} picture ${id} in view ${ms(shown.at, at)} ms after sending, ${shown.natural} shown at ${shown.size}${shown.onScreen ? "" : " (off screen)"}`);
    }

    // What the server has: each picture of the source asked for.
    const view = await (await page.request.get(`${base}/api/boards/${boardId}`)).json() as { things: { id: string; item: { widget?: { kind: string; data: { source: string } } } }[] };
    for (const source of ["generated", "web"] as const) {
      const spec = view.things.find((t) => t.id === made[source].id)?.item.widget;
      assert.equal(spec?.data.source, source, `asked for a ${source} picture and got ${spec?.data.source ?? "nothing"}`);
    }

    // A made one: from our own route, kept for good, and nobody else's to see.
    const mine = made.generated.shown;
    assert(mine.src.startsWith("/api/images/"), `the made picture isn't from our route: ${mine.src}`);
    const res = await page.request.get(`${base}${mine.src}`);
    const bytes = (await res.body()).length;
    assert(res.status() === 200 && res.headers()["cache-control"] === IMMUTABLE && /^image\//.test(res.headers()["content-type"] ?? ""),
      `the picture route answered ${res.status()} ${res.headers()["content-type"]} ${res.headers()["cache-control"]}`);
    const stranger = await request.newContext({ extraHTTPHeaders: siteHeaders() });
    const theirs = await stranger.get(`${base}${mine.src}`);
    await stranger.dispose();
    assert.equal(theirs.status(), 404, "someone else can see the made picture");
    const missing = await page.request.get(`${base}/api/images/img_000000000000`);
    assert.equal(missing.status(), 404, "an unknown picture isn't a 404");
    lines.push(`route: ${res.status()} ${res.headers()["content-type"]}, ${Math.round(bytes / 1024)} KB, ${res.headers()["cache-control"]}; someone else 404, unknown 404`);

    // A web one: from its own address, no referrer, its source a link.
    const web = made.web.shown;
    assert(/^https?:\/\//.test(web.src), `the web picture isn't from its address: ${web.src}`);
    assert.equal(web.referrer, "no-referrer", "the web picture sends a referrer");
    assert(/Source: /.test(web.credit ?? "") && /^https?:\/\//.test(web.link ?? ""), `the web picture doesn't show its source as a link: ${web.credit}`);
    lines.push(`web: ${new URL(web.src).hostname}, source ${web.link}`);
    assert.equal(errors.length, 0, `page errors: ${errors.join(" | ")}`);
    for (const l of lines) console.log(`ok  ${l}`);
    console.log("ok, screenshots in", out);
  } catch (e) {
    await page.screenshot({ path: `${out}/board-failed.png` }).catch(() => {});
    for (const l of lines) console.log(`ok  ${l}`);
    console.log(`FAIL board ${boardId}: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

const mode = await pick();
console.log(`pictures: ${mode} (${base})`);
await (mode === "dev" ? dev() : board());
