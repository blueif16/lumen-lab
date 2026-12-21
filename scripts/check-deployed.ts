// Checks a running Lumen Lab end to end in headless Chromium, the way a student uses it, and prints one summary: pass or fail
// and seconds for each check. It works the same on a deployed site (a Vercel preview, production, Fly) and a dev server:
// everything it looks at comes through the site itself, never its database or files.
//
//   pnpm tsx scripts/check-deployed.ts <base> <folder> [--short] [--dev] [--only=page,speed,player,interface,pictures,dev]
//
// --short is the one for production. Run it by hand, now and then, never from a deploy: every run spends the Hobby plan's
// function calls, active CPU and Workflow events, and model calls. It runs the wake, the page loads, one ask on a slide, one
// spoken question, and the upload of a one-slide HTML deck (tests/fixtures/one-slide-deck.html) until its slide is ready.
// The upload is what runs differently on Vercel than here: serverless Chromium, the Supabase bucket and a Workflow run. The
// summary has each check's seconds, so a run is also a set of timings. It costs a few model calls (his first line, the ask,
// the spoken question, the slide's digest and the course's summary), a few seconds of Deepgram, one import (one Workflow
// run, one Chromium, the slide's files in the bucket), and the function calls of the pages and of the polls (four a second
// while it waits). No picture, no course map, no drives. Measure everything else on a dev server.
//
// Without --short, in order:
//   wake:       the first answer (a site that sleeps takes a few seconds to wake);
//   page:       each public page loads: its status, first byte and load time, no page errors, no 5xx;
//   speed:      search; ask on a slide; talk with a pretend microphone (tests/fixtures/ask-joint-state.wav) and check the
//               words heard became his question; upload an HTML deck (7 slides) until every slide is ready; plan a course
//               map (both polled every 0.25 s, so their seconds are right to a quarter of one);
//   player:     tests/player/drive.ts, CASES=early and CASES=widget, one round each;
//   interface:  tests/interface/drive.ts, one round (a lab with a mark: mark, now, set, call);
//   pictures:   tests/images/drive.ts board: a made picture and a web one through a real board (one image credit).
// Dev-only (they need /dev pages, which a deployed site doesn't serve): tests/widgets, lab3d, ui and board drives. They run
// with --dev, and only where /dev/widgets answers; otherwise they're listed as skipped.
//
// It costs what a student's session costs: a few model turns, one generated picture, one upload, one course map.
//
// Each run makes new guests (its browser's, and each drive's), all marked with the run's label, "scripts/check-deployed
// <start time>" (tests/remote.ts, lib/account/check.ts): `pnpm tsx scripts/guests.ts` counts them apart from real people.
// Logs and screenshots go to <folder>. A Vercel preview behind Deployment Protection needs VERCEL_AUTOMATION_BYPASS_SECRET
// (tests/remote.ts). Sound: Chromium's own pretend output (PULSE_SERVER=/nonexistent).
import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium, type BrowserContext, type Request } from "playwright";
import { CHECK_RUN, letIn, siteHeaders } from "../tests/remote";

const args = process.argv.slice(2);
const withDev = args.includes("--dev");
const short = args.includes("--short");
/** --only=speed,player: just the checks whose names start so (the wake and the summary always). */
const only = args.find((a) => a.startsWith("--only="))?.slice(7).split(",").filter(Boolean) ?? [];
/** What --short runs (see the top), by the start of their names. */
const SHORT = ["page", "speed ask", "speed talk", "speed upload one slide"];
const chosen = (name: string) => name === "wake" ||
  ((!short || SHORT.some((s) => name.startsWith(s))) && (!only.length || only.some((o) => name.startsWith(o))));
const [baseArg, folderArg] = args.filter((a) => !a.startsWith("--"));
if (!baseArg || !folderArg) {
  console.error("usage: pnpm tsx scripts/check-deployed.ts <base> <folder> [--short] [--dev] [--only=...]");
  process.exit(2);
}
const base = baseArg.replace(/\/+$/, "");
const folder = path.resolve(folderArg);
const ROOT = path.resolve(import.meta.dirname, "..");
const COURSE = process.env.COURSE ?? "c_c78ejs2amrtx";
const DECK = path.join(ROOT, "samples/vla-deck.html");
const ONE_SLIDE = path.join(ROOT, "tests/fixtures/one-slide-deck.html");
const VOICE = path.join(ROOT, "tests/fixtures/ask-joint-state.wav");
process.env.PULSE_SERVER = "/nonexistent";
mkdirSync(folder, { recursive: true });

interface Result { name: string; state: "pass" | "fail" | "skip"; seconds: number | null; note: string }
const results: Result[] = [];
// performance.now(): the wall clock can step back under WSL (it did here: a search took -0.7 s).
const secs = (t: number) => (performance.now() - t) / 1000;
/** How often a wait for something to be ready asks again: its seconds are right to this. */
const POLL_MS = 250;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const s1 = (x: number) => `${x.toFixed(1)} s`;
const firstLine = (e: unknown) => (e instanceof Error ? e.message : String(e)).split("\n")[0].slice(0, 220);

function record(r: Result) {
  results.push(r);
  console.log(`${r.state.padEnd(4)} ${r.seconds == null ? "" : s1(r.seconds).padStart(7)}  ${r.name}: ${r.note}`);
}
/** One check: its note when it passes, an error when it fails. */
async function check(name: string, run: () => Promise<string>) {
  if (!chosen(name)) return;
  const t = performance.now();
  try {
    const note = await run();
    record({ name, state: "pass", seconds: secs(t), note });
  } catch (e) {
    record({ name, state: "fail", seconds: secs(t), note: firstLine(e) });
  }
}
const skip = (name: string, note: string) => record({ name, state: "skip", seconds: null, note });
function must(ok: unknown, why: string): asserts ok {
  if (!ok) throw new Error(why);
}
/** The events of an SSE body: `event: x\ndata: {...}`. */
const events = (sse: string) => sse.split("\n").filter((l) => l.startsWith("data: "))
  .flatMap((l) => { try { return [JSON.parse(l.slice(6)) as { type: string; [k: string]: unknown }]; } catch { return []; } });

/* ---------- a drive of tests/, as its own process ---------- */

function drive(name: string, file: string, argv: string[], env: Record<string, string> = {}, timeoutMs = 15 * 60_000): Promise<void> {
  if (!chosen(name)) return Promise.resolve();
  return check(name, () => new Promise((resolve, reject) => {
    const log = createWriteStream(path.join(folder, `${name.replace(/\W+/g, "-")}.log`));
    const child = spawn(path.join(ROOT, "node_modules/.bin/tsx"), [path.join(ROOT, file), ...argv], { cwd: ROOT, env: { ...process.env, ...env } });
    let text = "";
    const take = (b: Buffer) => { text += b; log.write(b); for (const l of b.toString().split("\n")) if (l.trim()) console.log(`       | ${l.slice(0, 260)}`); };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    const timer = setTimeout(() => child.kill("SIGTERM"), timeoutMs);
    child.on("close", (code) => {
      clearTimeout(timer);
      log.end();
      const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
      const fails = lines.filter((l) => l.startsWith("FAIL"));
      const oks = lines.filter((l) => /^ok\b/.test(l));
      if (code === 0) resolve(oks.map((l) => l.replace(/^ok\s+/, "")).join("; ").slice(0, 400) || lines.at(-1) || "passed");
      else reject(new Error(fails.join("; ").slice(0, 400) || lines.findLast((l) => /Error|assert|failed/i.test(l)) || `exit ${code}`));
    });
  }));
}

/* ---------- wake ---------- */

await check("wake", async () => {
  const t = performance.now();
  for (let i = 0; ; i++) {
    const res = await fetch(`${base}/`, { headers: siteHeaders(), signal: AbortSignal.timeout(30_000) }).catch((e: unknown) => e as Error);
    if (res instanceof Response && res.status < 500) return `${res.status} after ${s1(secs(t))}`;
    if (performance.now() - t > 120_000) throw new Error(`no answer in 120 s: ${res instanceof Response ? res.status : firstLine(res)}`);
    await new Promise((r) => setTimeout(r, 2000 + i * 500));
  }
});

/* ---------- the browser of the page and speed checks ---------- */

const browser = await chromium.launch({
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-audio-capture=${VOICE}`, "--autoplay-policy=no-user-gesture-required"],
  env: { ...process.env, PULSE_SERVER: "/nonexistent" },
});
const origin = new URL(base).origin;
const context: BrowserContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["microphone"] });
await context.grantPermissions(["microphone"], { origin });
await letIn(context, base);
const api = context.request;
const json = async <T>(r: Awaited<ReturnType<typeof api.get>>, what: string): Promise<T> => {
  must(r.ok(), `${what}: ${r.status()} ${(await r.text()).slice(0, 160)}`);
  return r.json() as Promise<T>;
};

/** A page with its errors and failed answers counted. */
async function watched() {
  const page = await context.newPage();
  const errors: string[] = [];
  const bad: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message.split("\n")[0]));
  page.on("response", (r) => { if (r.status() >= 400 && r.url().startsWith(origin)) bad.push(`${r.status()} ${r.url().slice(origin.length)}`); });
  return { page, errors, bad };
}

/* ---------- page loads ---------- */

const asking = chosen("speed ask on a slide") || chosen("speed talk with a pretend mic");
const session = !chosen("page /learn/<session>") && !asking ? null
  : await json<{ id: string }>(await api.post(`${base}/api/sessions`, { data: { courseId: COURSE } }), "a study session of the sample course")
    .catch((e: unknown) => { record({ name: "session", state: "fail", seconds: null, note: firstLine(e) }); return null; });
const PAGES = ["/", "/about", "/explore", "/explore/heart", "/search?q=heart", "/courses", `/courses/${COURSE}`, "/library", "/tour", "/showcase",
  ...(session ? [`/learn/${session.id}`] : [])];
for (const where of PAGES) {
  await check(`page ${where.startsWith("/learn/") ? "/learn/<session>" : where}`, async () => {
    const { page, errors, bad } = await watched();
    try {
      const res = await page.goto(`${base}${where}`, { waitUntil: "load", timeout: 90_000 });
      must(res && res.status() < 400, `answered ${res?.status()}`);
      const nav = await page.evaluate(() => {
        const n = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
        return { byte: n.responseStart / 1000, load: n.loadEventEnd / 1000 };
      });
      let extra = "";
      if (where.startsWith("/learn/")) {
        await page.waitForSelector("[data-says]", { timeout: 120_000 }).catch(async () => {
          await page.screenshot({ path: path.join(folder, "page-learn-failed.png") });
          const shown = (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, " ").slice(0, 160);
          throw new Error(`his first line didn't show in 120 s${bad.length ? ` (${bad.slice(0, 3).join(", ")})` : ""}; the page says: ${shown}`);
        });
        extra = `, his first line shown ${s1(await page.evaluate(() => performance.now() / 1000))}`;
      }
      await page.waitForTimeout(500);
      must(errors.length === 0, `page errors: ${errors.slice(0, 2).join(" | ")}`);
      const broken = bad.filter((b) => /^5/.test(b) || /\/_next\//.test(b));
      must(broken.length === 0, `failed answers: ${broken.slice(0, 3).join(", ")}`);
      return `${res.status()}, first byte ${s1(nav.byte)}, loaded ${s1(nav.load)}${extra}${bad.length ? `; also ${bad.slice(0, 2).join(", ")}` : ""}`;
    } finally {
      await page.close();
    }
  });
}

/* ---------- speed: search, ask, talk, upload, course map ---------- */

await check("speed search", async () => {
  const t = performance.now();
  const body = await json<{ hits: { id: string; title: string }[] }>(await api.get(`${base}/api/search?q=heart`), "search");
  must(body.hits.length > 0, "no hits for heart");
  return `${body.hits.length} hits in ${s1(secs(t))}, first "${body.hits[0].title}"`;
});

if (session && asking) {
  const { page, errors } = await watched();
  const asks: { req: Request; body: string; failed?: string }[] = [];
  const replies = new Map<Request, Promise<string>>();
  page.on("request", (r) => { if (/\/api\/sessions\/[^/]+\/ask$/.test(r.url())) asks.push({ req: r, body: r.postData() ?? "" }); });
  page.on("requestfailed", (r) => { const a = asks.find((x) => x.req === r); if (a) a.failed = r.failure()?.errorText ?? "failed"; });
  page.on("response", (r) => { if (/\/api\/sessions\/[^/]+\/ask$/.test(r.url())) replies.set(r.request(), r.text().catch(() => "")); });
  const reply = async (req: Request, timeout = 120_000) => {
    const end = Date.now() + timeout;
    while (!replies.has(req) && !asks.find((a) => a.req === req)?.failed && Date.now() < end) await page.waitForTimeout(100);
    const got = replies.get(req) ?? (asks.find((a) => a.req === req)?.failed ? Promise.resolve("") : undefined);
    must(got, "the question was never answered");
    const text = await Promise.race([got, new Promise<string>((_, no) => setTimeout(() => no(new Error("the answer didn't finish")), Math.max(1, end - Date.now())))]);
    return events(text);
  };
  const judge = (ev: { type: string; [k: string]: unknown }[]) => {
    const error = ev.find((e) => e.type === "error");
    must(!error, `the answer failed: ${String(error?.message ?? "")}`);
    must(ev.some((e) => e.type === "done"), "the answer never said done");
    const steps = ev.filter((e) => e.type === "lesson.step").length;
    const words = ev.filter((e) => e.type === "answer.delta").map((e) => String(e.text)).join("").length;
    must(steps > 0 || words > 0, "the answer has no steps and no words");
    return `${steps} steps`;
  };
  /**
   * The answer to a question whose own stream the page let go: past four open streams it drops the oldest question that the
   * server has taken and follows its answer through the session instead (lib/client/session-store.ts, freeConnection). So
   * here too: its answer in GET /api/sessions/:id/tree, ready.
   */
  const followed = async (source: string, question: string, timeout = 90_000) => {
    for (const end = Date.now() + timeout; Date.now() < end;) {
      const view = await json<{ nodes: { answers: { source: string; question: string | null; status: string; text: string }[] }[] }>(
        await api.get(`${base}/api/sessions/${session.id}/tree`), "the session");
      const answer = view.nodes.flatMap((n) => n.answers).findLast((a) => a.source === source && a.question === question);
      must(answer?.status !== "failed", "the answer failed");
      if (answer?.status === "ready") return `its stream let go by the page, the answer followed through the session (${answer.text.length} characters)`;
      await page.waitForTimeout(1000);
    }
    throw new Error("the answer wasn't ready in the session in 90 s");
  };
  await page.goto(`${base}/learn/${session.id}`);
  await page.waitForSelector("[data-says]", { timeout: 120_000 });

  await check("speed ask on a slide", async () => {
    const t = performance.now();
    const before = asks.length;
    await page.keyboard.press("/");
    await page.waitForSelector("textarea", { timeout: 5000 });
    await page.keyboard.insertText("Can you explain this slide more simply?");
    const answer = page.waitForResponse((r) => /\/ask$/.test(r.url()), { timeout: 90_000 });
    await page.keyboard.press("Enter");
    const started = await answer;
    const first = secs(t);
    const mine = asks[before];
    const ev = await reply(mine?.req ?? started.request());
    const how = ev.length || !mine?.failed ? judge(ev) : await followed("popover", String((JSON.parse(mine.body) as { question?: string }).question));
    return `${started.status()}, answer starts ${s1(first)}, done ${s1(secs(t))}, ${how}`;
  });

  await check("speed talk with a pretend mic", async () => {
    await page.keyboard.press("Escape").catch(() => {});
    await page.waitForTimeout(300);
    const before = asks.length;
    const t = performance.now();
    await page.keyboard.down("v");
    let released = false;
    try {
      // Their words as they're heard (the line said "asked" before, with the question typed earlier).
      const heard = await page.waitForFunction(() => document.querySelector("[data-you=hearing]")?.textContent?.trim() || null, null, { timeout: 15_000 })
        .then(() => secs(t)).catch(() => null);
      must(heard != null, "no words heard in 15 s");
      // As a person does: let go once the sentence is said and has gone to him.
      const end = Date.now() + 20_000;
      while (Date.now() < end && !asks.slice(before).some((a) => /"source":"voice"/.test(a.body) && /camera/i.test(a.body))) await page.waitForTimeout(100);
      const askedAt = secs(t);
      await page.keyboard.up("v");
      released = true;
      const voiced = () => asks.slice(before).filter((a) => /"source":"voice"/.test(a.body));
      // Words that come after a question has gone make it a longer one: it's asked again and the first is dropped (aborted).
      // The answer that counts is the last question's.
      let last: (typeof asks)[number] | undefined;
      let ev: ReturnType<typeof events> = [];
      for (const end = Date.now() + 30_000; Date.now() < end;) {
        await page.waitForTimeout(1500);
        last = voiced().at(-1);
        if (!last) continue;
        ev = await reply(last.req);
        if (ev.length || voiced().at(-1) === last) break;
      }
      const words = await page.evaluate(() => document.querySelector("[data-you]")?.textContent?.trim() ?? "");
      must(last, `nothing was asked; heard "${words.slice(0, 80)}"`);
      const question = String((JSON.parse(last.body) as { question?: string }).question ?? "");
      must(/joint/i.test(question) && /camera/i.test(question), `his question isn't what was said: "${question}"`);
      const sent = voiced().map((a) => `"${String((JSON.parse(a.body) as { question?: string }).question).slice(0, 40)}…"${a.failed ? ` ${a.failed}` : ""}`).join(", ");
      must(ev.length || last.failed, `no answer came back (voice asks: ${sent})`);
      const how = ev.length ? judge(ev) : await followed("voice", question);
      return `first words ${s1(heard)}, asked ${s1(askedAt)}: "${question.slice(0, 70)}", answer done ${s1(secs(t))}, ${how}${voiced().length > 1 ? ` (asked ${voiced().length} times as the sentence went on)` : ""}`;
    } finally {
      if (!released) await page.keyboard.up("v").catch(() => {});
    }
  });
  if (errors.length) record({ name: "speed page errors", state: "fail", seconds: null, note: errors.slice(0, 2).join(" | ") });
  await page.close();
} else if (asking) {
  for (const name of ["speed ask on a slide", "speed talk with a pretend mic"]) if (chosen(name)) skip(name, "no study session");
}

/** Uploads an HTML deck to a new course, as the course page does, and waits until every slide is ready. */
const upload = (name: string, file: string, title: string) => check(name, async () => {
  const t = performance.now();
  const course = await json<{ id: string }>(await api.post(`${base}/api/courses`, { data: { title } }), "a new course");
  const up = await api.post(`${base}/api/courses/${course.id}/uploads`, { multipart: { files: { name: path.basename(file), mimeType: "text/html", buffer: readFileSync(file) } } });
  const sent = (await json<{ slideIds?: string[] }>(up, "the upload")).slideIds?.length ?? 0;
  const taken = secs(t);
  for (const end = Date.now() + 240_000; Date.now() < end;) {
    const { slides = [] } = await json<{ slides?: { status: string }[] }>(await api.get(`${base}/api/courses/${course.id}`), "the course");
    const ready = slides.filter((x) => x.status === "ready").length;
    const failed = slides.filter((x) => x.status === "failed").length;
    if (slides.length && ready + failed === slides.length) {
      must(failed === 0, `${failed} of ${slides.length} slides failed`);
      return `${ready}/${slides.length} slides ready in ${s1(secs(t))} (${sent} sent, the upload answered in ${s1(taken)})`;
    }
    await pause(POLL_MS);
  }
  throw new Error("not ready in 4 min");
});
if (short) await upload("speed upload one slide", ONE_SLIDE, "Check: one slide");
else await upload("speed upload an HTML deck", DECK, "Check: upload");

await check("speed plan a course map", async () => {
  const t = performance.now();
  const r = await api.post(`${base}/api/maps`, { data: { topic: "How rainbows form" } });
  const { courseId } = await json<{ courseId: string }>(r, "the map");
  for (const end = Date.now() + 450_000; Date.now() < end;) {
    const m = await (await api.get(`${base}/api/courses/${courseId}/map`)).json() as { status?: string; error?: string; units?: unknown[] };
    if (m.status === "ready") return `planned in ${s1(secs(t))}${m.units ? `, ${m.units.length} units` : ""}`;
    must(m.status !== "failed", `failed: ${m.error}`);
    await pause(POLL_MS);
  }
  throw new Error("not planned in 7.5 min");
});
await browser.close();

/* ---------- the drives ---------- */

await drive("player early", "tests/player/drive.ts", [base, COURSE, path.join(folder, "player")], { CASES: "early", ROUNDS: "1" });
await drive("player widget", "tests/player/drive.ts", [base, COURSE, path.join(folder, "player")], { CASES: "widget", ROUNDS: "1" });
await drive("interface", "tests/interface/drive.ts", [base, COURSE, path.join(folder, "interface")], { ROUNDS: "1" });
await drive("pictures", "tests/images/drive.ts", [base, path.join(folder, "pictures"), "board", COURSE]);

/* ---------- dev-only ---------- */

const DEV = [["widgets", "tests/widgets/drive.ts"], ["lab3d", "tests/lab3d/drive.ts"], ["ui", "tests/ui/drive.ts"], ["board", "tests/board/drive.ts"]] as const;
const devServed = !DEV.some(([name]) => chosen(`dev ${name}`)) ? false
  : await fetch(`${base}/dev/widgets`, { method: "HEAD", headers: siteHeaders() }).then((r) => r.ok, () => false);
for (const [name, file] of DEV) {
  if (!chosen(`dev ${name}`)) continue;
  if (!devServed) skip(`dev ${name}`, "dev-only: this site doesn't serve /dev pages");
  else if (!withDev) skip(`dev ${name}`, "dev-only: run with --dev");
  else await drive(`dev ${name}`, file, [base, path.join(folder, name)]);
}

/* ---------- summary ---------- */

const total = results.reduce((n, r) => n + (r.seconds ?? 0), 0);
const count = (s: Result["state"]) => results.filter((r) => r.state === s).length;
const width = Math.max(...results.map((r) => r.name.length));
const lines = [
  "",
  `== ${base}, ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC${short ? ", short" : ""}, guests marked "${CHECK_RUN}"`,
  ...results.map((r) => `${r.state.padEnd(4)} ${r.seconds == null ? "".padStart(7) : s1(r.seconds).padStart(7)}  ${r.name.padEnd(width)}  ${r.note}`),
  `${count("pass")} passed, ${count("fail")} failed, ${count("skip")} skipped, ${s1(total)} in all`,
];
console.log(lines.join("\n"));
writeFileSync(path.join(folder, "summary.txt"), lines.join("\n") + "\n");
writeFileSync(path.join(folder, "summary.json"), JSON.stringify({ base, at: new Date().toISOString(), short, checkRun: CHECK_RUN, results }, null, 1));
process.exit(count("fail") ? 1 : 0);
