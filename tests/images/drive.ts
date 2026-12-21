// Opens /dev/images in headless Chromium: every picture says ready, its <img> really loaded (a web one from its own address,
// sending no referrer), its source line shows, the picture route answers with its headers, and an unknown picture is a 404.
// Screenshots.
//   pnpm tsx tests/images/drive.ts http://localhost:3127 /some/folder
import { strict as assert } from "node:assert";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const [base = "http://localhost:3127", out = "/tmp/image-shots"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
try {
  // As a person's Chrome: some picture hosts (Mayo Clinic's Akamai, Dec 20) refuse a browser that says it is headless, in
  // its user agent or its client hints, and answer a person's Chrome. Seen: the same picture fails with ERR_BLOCKED_BY_ORB
  // headless and loads at 632x734 with these two.
  const page = await browser.newPage({
    viewport: { width: 1320, height: 1000 },
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    extraHTTPHeaders: { "sec-ch-ua": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"' },
  });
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
  assert(res.status() === 200 && res.headers()["cache-control"] === "private, max-age=31536000, immutable");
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
