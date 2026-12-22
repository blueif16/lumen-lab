// What a student sees when the connection dies while he is thinking about their question: the server has the answer, and
// nothing of it comes. In the real app in headless Chromium, through a proxy of our own that kills the 2nd question's:
//   pnpm tsx tests/player/dead-connection.ts http://localhost:3111 <courseId> stream      its own stream, the others go on
//   pnpm tsx tests/player/dead-connection.ts http://localhost:3111 <courseId> connection  all of them, as they share one (HTTP/2,
//                                                                                          as on the deployed site)
// Nothing is closed, so the browser isn't told. New connections work. Prints how long each answer took to show. LIMIT: seconds
// to wait for it (60). Under half a minute when the page notices.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import http2 from "node:http2";
import net, { type AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { newPage } from "../remote";

const [target = "http://localhost:3111", courseId = "c_fg5nnk27ymum", what = "stream"] = process.argv.slice(2);
const LIMIT = Number(process.env.LIMIT) || 60;
const dir = mkdtempSync(path.join(os.tmpdir(), "dead-connection-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=localhost", "-keyout", `${dir}/key.pem`, "-out", `${dir}/cert.pem`], { stdio: "ignore" });
const tls = { key: readFileSync(`${dir}/key.pem`), cert: readFileSync(`${dir}/cert.pem`) };
rmSync(dir, { recursive: true });

let asks = 0, diedAt = 0;
const after: string[] = [];
const wires = new Set<{ dead: boolean }>();
const HOP = new Set(["connection", "keep-alive", "transfer-encoding", "upgrade", "proxy-connection"]);
const app = http2.createSecureServer({ ...tls, allowHTTP1: true }, (req, res) => {
  const dies = req.method === "POST" && req.url.endsWith("/ask") && ++asks === 2;
  if (diedAt && req.url.startsWith("/api/")) after.push(`${((Date.now() - diedAt) / 1000).toFixed(1)} s ${req.url.split("/").at(-1)}`);
  const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !k.startsWith(":") && !HOP.has(k)));
  const out = http.request(target + req.url, { method: req.method, headers: { ...headers, host: req.headers[":authority"] ?? req.headers.host } }, (r) => {
    res.writeHead(r.statusCode!, Object.fromEntries(Object.entries(r.headers).filter(([k]) => !HOP.has(k))));
    if (!dies) return void r.pipe(res);
    // "accepted" gets through, and nothing after it.
    r.once("data", (first: Buffer) => {
      res.write(first);
      r.resume();
      setTimeout(() => { diedAt = Date.now(); if (what === "connection") for (const w of wires) w.dead = true; }, 100);
    });
  });
  out.on("error", () => res.stream?.destroy?.());
  res.on("close", () => out.destroy());
  req.pipe(out);
}).listen(0);
/** The wire itself: a dead one swallows everything, both ways. */
const wire = net.createServer((left) => {
  const me = { dead: false }, right = net.connect((app.address() as AddressInfo).port);
  wires.add(me);
  for (const [a, b] of [[left, right], [right, left]]) {
    a.on("data", (d) => { if (!me.dead) b.write(d); });
    a.on("error", () => {}).on("close", () => { b.destroy(); wires.delete(me); });
  }
}).listen(0);
const base = `https://localhost:${(wire.address() as AddressInfo).port}`;

const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"], env: { ...process.env, PULSE_SERVER: "unix:/nonexistent" } });
let ok = true;
try {
  const page = await newPage(browser, base, { viewport: { width: 1440, height: 810 }, ignoreHTTPSErrors: true });
  await page.addInitScript(`try { localStorage.setItem("learnease:play", JSON.stringify({ play: true, pause: "normal", speed: "normal" })); } catch {}`);
  const { id } = await (await page.request.post(`${base}/api/sessions`, { data: { courseId } })).json() as { id: string };
  const lesson = page.waitForResponse((r) => r.url().endsWith("/lessons"), { timeout: 20_000 });
  await page.goto(`${base}/learn/${id}`);
  await lesson;
  console.log(`${what}: the page's connection is ${await page.evaluate(() => (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming).nextHopProtocol)}`);
  await page.keyboard.press("Space");
  const said = "[data-says] [data-say]";
  await page.waitForSelector(said, { timeout: 15_000 });
  for (const question of ["What is the most important idea on this slide?", "Why does that matter in real life?"]) {
    await page.waitForTimeout(3000); // he is in the middle of a line
    const before = await page.textContent(said);
    await page.keyboard.press("/");
    await page.waitForSelector("textarea", { timeout: 5000 });
    await page.keyboard.insertText(question);
    const t0 = Date.now();
    await page.keyboard.press("Enter");
    const came = await page.waitForFunction(([said, before]) => { const now = document.querySelector(said!)?.textContent; return !!now && now !== before; }, [said, before], { timeout: LIMIT * 1000, polling: 50 }).then(() => true, () => false);
    ok &&= came;
    console.log(`${what}: ${asks === 2 ? "the answer that died" : "an answer"} ${came ? `showed after ${((Date.now() - t0) / 1000).toFixed(1)} s` : `hasn't shown in ${LIMIT} s`}`);
  }
  console.log(`${what}: asked of the server after that: ${after.slice(0, 14).join(", ") || "nothing"}`);
} finally {
  await browser.close();
}
process.exit(ok ? 0 : 1);
