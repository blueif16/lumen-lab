// Headless Chromium for uploaded files. They are untrusted, so every request a page makes ends up in here:
// our own files come from memory or disk, public web files are fetched by us after an address check, all else fails.
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { lookup } from "node:dns";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Frame, type Page, type Route } from "playwright";
import { framePolicy } from "../slide-kit/srcdoc";
import { findAsset } from "./files";

/** Never resolves. Pages think they live here; nothing is ever sent to it. */
export const FAKE_ORIGIN = "https://slide.invalid";

export async function launchBrowser(): Promise<Browser> {
  const args = ["--force-webrtc-ip-handling-policy=disable_non_proxied_udp", "--disable-background-networking"];
  return chromium.launch({ chromiumSandbox: true, args }).catch((e) => {
    console.warn("[browser] Chromium's own sandbox isn't available here, starting without it:", String(e).split("\n")[0]);
    return chromium.launch({ args });
  });
}

export async function withBrowser<T>(run: (browser: Browser) => Promise<T>): Promise<T> {
  // Its own process for each upload, so a file that kills Chromium can't hurt the next one.
  const browser = await launchBrowser();
  try {
    return await run(browser);
  } finally {
    await browser.close().catch(() => {});
  }
}

/** What the page at FAKE_ORIGIN can load. Keys are paths. */
export type Served = Record<string, ({ body: string | Buffer } | { path: string }) & { contentType: string; /** Content-Security-Policy, which an iframe's srcdoc inherits. */ policy?: string }>;

export interface PageOptions {
  served: Served;
  /** Let stylesheets, fonts, images and media come from public web servers, as they will when the student sees the slide. */
  web?: boolean;
  /** Play animations as most students will see them. Off by default: then pages that can are asked to skip them. */
  motion?: boolean;
  /** Off for a document that has already run and only has to be looked at. */
  scripts?: boolean;
}

export async function openPage(browser: Browser, opts: PageOptions): Promise<{ page: Page; context: BrowserContext }> {
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 }, reducedMotion: opts.motion ? "no-preference" : "reduce", serviceWorkers: "block", acceptDownloads: false,
    javaScriptEnabled: opts.scripts ?? true,
  });
  context.setDefaultTimeout(20_000);
  await context.routeWebSocket(/.*/, (ws) => ws.close());
  await context.route("**/*", (route) => serve(route, opts).catch(() => route.abort().catch(() => {})));
  // tsx names functions with a helper that doesn't exist inside the page.
  await context.addInitScript("globalThis.__name ??= (f) => f");
  const page = await context.newPage();
  context.on("page", (other) => { if (other !== page) void other.close().catch(() => {}); });
  page.on("dialog", (d) => void d.dismiss().catch(() => {}));
  return { page, context };
}

const WEB_TYPES = new Set(["stylesheet", "font", "image", "media"]);

async function serve(route: Route, { served, web }: PageOptions) {
  const request = route.request();
  const url = new URL(request.url());
  if (url.origin === FAKE_ORIGIN) {
    const hit: Served[string] | null = Object.hasOwn(served, url.pathname) ? served[url.pathname] : fromDisk(url.pathname);
    if (!hit) return route.fulfill({ status: 404, body: "" });
    const headers = { "access-control-allow-origin": "*", "content-type": hit.contentType, ...(hit.policy && { "content-security-policy": hit.policy }) };
    return route.fulfill("path" in hit ? { path: hit.path, headers } : { body: hit.body, headers });
  }
  if (!web || request.method() !== "GET" || !WEB_TYPES.has(request.resourceType())) return route.abort();
  const { body, contentType } = await fetchPublic(url);
  return route.fulfill({ body, headers: { "access-control-allow-origin": "*", "content-type": contentType } });
}

function fromDisk(pathname: string): { path: string; contentType: string } | null {
  const [, courseId, name] = /^\/api\/assets\/([^/]+)\/([^/]+)$/.exec(pathname) ?? [];
  const asset = name ? findAsset(courseId, name) : null;
  if (asset) return { path: asset.file, contentType: asset.contentType };
  const kit = /^\/slide-frame\/([a-z0-9-]+\.(css|js))$/.exec(pathname);
  const file = kit && path.join(process.cwd(), "public", "slide-frame", kit[1]);
  return file && fs.existsSync(/*turbopackIgnore: true*/ file) ? { path: file, contentType: kit[2] === "css" ? "text/css" : "text/javascript" } : null;
}

/* ---------- a slide in the same conditions as the student's frame ---------- */

/** Rejects after `ms`. A page stuck in a loop never answers, and Playwright has no limit of its own on evaluate(). */
export async function within<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  work.catch(() => {}); // it may still fail after we stopped listening
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} took too long`)), ms); })]);
  } finally {
    clearTimeout(timer);
  }
}

const SHELL = '<!doctype html><meta charset="utf-8"><style>body{margin:0}iframe{display:block;border:0}</style><iframe sandbox="allow-scripts" width="1920" height="1080"></iframe>';
/** Fake time given to a slide to finish what it does on its own. */
const SETTLE_MS = 20_000;

export interface Stage {
  page: Page;
  frame: Frame;
  /** Script errors so far. */
  errors: string[];
  settle(ms?: number): Promise<void>;
  close(): Promise<void>;
}

/** Loads a document into a sandboxed iframe under the frame's policy, so what works here works for the student. */
export async function openStage(browser: Browser, doc: string, opts: { web: boolean }): Promise<Stage> {
  const { page, context } = await openPage(browser, {
    web: opts.web, motion: true,
    served: { "/": { body: SHELL, contentType: "text/html; charset=utf-8", policy: framePolicy("upload", FAKE_ORIGIN) } },
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    // With a clock of our own, timers and scripted animations run to their end in an instant.
    await page.clock.install();
    await page.goto(FAKE_ORIGIN);
    // A picture that never arrives must not cost us the slide, so being loaded is a wish and not a condition.
    await within(page.evaluate((html) => new Promise<void>((done) => {
      const f = document.querySelector("iframe")!;
      f.addEventListener("load", () => done());
      f.srcdoc = html;
    }), doc), 15_000, "Loading the slide").catch((e) => { if (!page.frames()[1]) throw e; });
    const frame = page.frames()[1];
    const settle = async (ms = SETTLE_MS) => {
      // Some things wait for a real frame and not for the clock, such as "animate when it scrolls into view".
      await within(frame.evaluate(finishAnimations), 8_000, "Settling the slide");
      await within(page.clock.runFor(ms), 15_000, "Running the slide");
      await within(frame.evaluate(finishAnimations), 8_000, "Settling the slide");
    };
    return { page, frame, errors, settle, close: () => context.close().catch(() => {}) };
  } catch (e) {
    await context.close().catch(() => {});
    throw e;
  }
}

/** Runs inside the page: ends every animation, then again, as one often starts when another is over. */
async function finishAnimations() {
  // requestAnimationFrame follows the clock we control. The end of a real animation doesn't.
  const frame = () => document.documentElement.animate([], { duration: 1 }).finished;
  for (let round = 0; round < 3; round++) {
    await frame();
    await frame();
    let ended = 0;
    for (const a of document.getAnimations()) try { if (a.playState !== "finished") { a.finish(); ended++; } } catch { /* endless ones can't finish */ }
    if (!ended) break;
  }
}

/* ---------- public web files ---------- */

const PRIVATE = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const) PRIVATE.addSubnet(net, bits, "ipv4");

/** IPv6 is allowed only in the public range, and not where it can carry an IPv4 address inside it. */
const PUBLIC6 = new BlockList();
PUBLIC6.addSubnet("2000::", 3, "ipv6");
const CARRIES4 = new BlockList();
CARRIES4.addSubnet("2001::", 23, "ipv6");
CARRIES4.addSubnet("2002::", 16, "ipv6");

export function isPublicAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return !PRIVATE.check(ip, "ipv4");
  return v === 6 && PUBLIC6.check(ip, "ipv6") && !CARRIES4.check(ip, "ipv6");
}

// The check runs on the address the socket then connects to, so a name can't point somewhere else a moment later.
const publicLookup: LookupFunction = (hostname, options, callback) =>
  lookup(hostname, { ...options, all: true }, (err, found) => {
    if (err) return callback(err, "", 4);
    const ok = found.filter((a) => isPublicAddress(a.address));
    if (!ok.length) return callback(new Error(`${hostname} isn't a public address`), "", 4);
    if (options.all) callback(null, ok);
    else callback(null, ok[0].address, ok[0].family);
  });

const WEB_LIMIT = 20 * 1024 * 1024;

/** Redirects are followed here and checked again at every step: the browser wouldn't show them to us. */
export async function fetchPublic(url: URL, hops = 3): Promise<{ body: Buffer; contentType: string }> {
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("not a web address");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && !isPublicAddress(host)) throw new Error("not a public address");
  const result = await new Promise<{ body: Buffer; contentType: string } | URL>((resolve, reject) => {
    const get = url.protocol === "https:" ? https.get : http.get;
    const req = get(url, { lookup: publicLookup, signal: AbortSignal.timeout(6_000), headers: { "user-agent": "Mozilla/5.0 Chrome/140" } }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        try { resolve(new URL(res.headers.location, url)); } catch (e) { reject(e); }
        return;
      }
      if (status !== 200) { res.resume(); reject(new Error(`status ${status}`)); return; }
      const parts: Buffer[] = [];
      let size = 0;
      res.on("data", (d: Buffer) => {
        size += d.length;
        if (size > WEB_LIMIT) req.destroy(new Error("too large")); else parts.push(d);
      });
      res.on("end", () => resolve({ body: Buffer.concat(parts), contentType: res.headers["content-type"] ?? "application/octet-stream" }));
      res.on("error", reject);
    });
    req.on("error", reject);
  });
  if (!(result instanceof URL)) return result;
  if (hops === 0) throw new Error("too many redirects");
  return fetchPublic(result, hops - 1);
}
