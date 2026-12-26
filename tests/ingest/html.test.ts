import { fixture } from "./setup";
import { describe, expect, it } from "vitest";
import type { HtmlSlide } from "../../lib/ingest/html";
import type { Measured } from "../../lib/ingest/measure";

const { isPublicAddress, withBrowser } = await import("../../lib/ingest/browser");
const { decodeHtml, findHtmlSlides, keepOnly, splitHtml } = await import("../../lib/ingest/html");
const { measureSlide } = await import("../../lib/ingest/measure");

const read = (html: string) => withBrowser(async (browser) => {
  const found = await findHtmlSlides(browser, html);
  const out: (HtmlSlide & Measured)[] = [];
  await splitHtml(browser, html, found, async (i, s) => {
    if (s instanceof Error) throw s;
    out[i] = { ...s, ...(await measureSlide(browser, s.html, { web: false, style: false, slide: found.elements.length > 1 ? i + 1 : undefined })) };
  });
  return out;
});
const page = (body: string, css = "") => `<!doctype html><html><head><style>body{margin:0;font:30px Arial}${css}</style></head><body>${body}</body></html>`;
const count = (html: string) => withBrowser(async (b) => Math.max(1, (await findHtmlSlides(b, html)).elements.length));

describe("a file that is one slide", () => {
  it("keeps the teacher's page and reads what is visible, after its animations", async () => {
    const [s, ...more] = await read(fixture("lesson.html").toString());
    expect(more).toHaveLength(0);
    expect(s.method).toBe("whole");
    expect(s.title).toBe("How a lock raises a boat");
    expect(s.text).toContain("- Water flows in from above.\n  - No pump is needed.");
    expect(s.text).toContain("Pressure is 10^5 Pa.");
    expect(s.text).toContain("Gate | State\nLower | Closed");
    expect(s.text).not.toContain("hidden");
    expect(s.html).toContain("--brand: #7a3e9d");
    expect(s.shapes.every(({ bbox: [l, t, r, b] }) => l >= 0 && t >= 0 && r <= 1 && b <= 1 && l < r && t < b)).toBe(true);
    // The list slides in from 80px below. Its box has to be where it is when nothing moves.
    const [still] = await read(fixture("lesson.html").toString().replace("animation: in 3s both", ""));
    expect(s.shapes.map((x) => x.bbox)).toEqual(still.shapes.map((x) => x.bbox));
  }, 30_000);

  it("can't reach our server, local files or the cloud's metadata address", async () => {
    const [s] = await read(fixture("lesson.html").toString());
    expect(s.text).not.toContain("LEAKED");
  }, 30_000);

  it("leaves out panels that are folded shut", async () => {
    const [s] = await read(page(`<h1>Gates</h1><div style="height:0;overflow:hidden"><p>Folded</p></div><div style="max-height:200px;overflow:hidden"><p>Open</p></div>`));
    expect(s.text).toContain("Open");
    expect(s.text).not.toContain("Folded");
  }, 30_000);

  it("isn't split because it has sections, cards or a small carousel", async () => {
    const words = "The sea rises and falls with the moon. ".repeat(5);
    expect(await count(page(`<h1>The tide</h1>${[1, 2, 3].map((n) => `<section><h2>Part ${n}</h2><p>${words}</p></section>`).join("")}`))).toBe(1);
    expect(await count(page(`<h1>Harbours</h1><div style="display:flex">${[1, 2, 3].map((n) => `<div class="card" style="flex:1;height:800px"><h2>${n}</h2><p>${words}</p></div>`).join("")}</div>`))).toBe(1);
    expect(await count(page(`<h1>Harbours</h1><p>${words.repeat(3)}</p><div style="position:relative;width:600px;height:300px">${[1, 2].map((n) => `<div class="slide" style="position:absolute;inset:0;display:${n === 1 ? "block" : "none"}">Photo ${n}</div>`).join("")}</div>`))).toBe(1);
  }, 30_000);
});

describe("a file that is a whole deck", () => {
  it("becomes one slide for each slide, in order, with stacks opened up and points revealed", async () => {
    const out = await read(fixture("tides-deck.html").toString());
    expect(out.map((s) => s.title)).toEqual(["Tides follow the moon", "Two bulges", "Why two?", "High water twice a day"]);
    expect(out[1].text).toContain("One faces the moon");
    expect(out[1].text).toContain("One faces away");
    for (const s of out) expect(s.text).not.toMatch(/\d \/ 4|[<>]/); // the deck's counter and arrows
    // The last slide works on its own. The others share a script that needs it, so they keep the whole deck.
    expect(out.map((s) => s.method)).toEqual(["live-full", "live-full", "live-full", "live"]);
  }, 60_000);

  it("splits a page that scrolls from one full screen to the next", async () => {
    const out = await read(fixture("tides-scroll.html").toString());
    expect(out.map((s) => s.text)).toEqual(["Tides follow the moon\nPoint number 1.", "Two bulges\nPoint number 2.", "High water twice a day\nPoint number 3."]);
  }, 60_000);

  // Drawn by its script, with a word that comes and goes, and a link on the first slide that leads to the last one.
  it("keeps slides a script makes alive, on their own slide", async () => {
    const out = await read(page(`<main id="deck"></main><script>var at=0,n=["One","Two","Three"].map(function(t,i){var e=document.createElement("section");e.className="slide";
      e.innerHTML="<h1>"+t+"</h1><p>now and then</p><button>to the last</button>";e.querySelector("button").onclick=function(){show(2)};deck.append(e);return e});
      function show(i){at=Math.max(0,Math.min(2,i));n.forEach(function(e,k){e.style.display=k===at?"block":"none"})}show(0);
      setInterval(function(){n.forEach(function(e){var p=e.querySelector("p");p.style.opacity=p.style.opacity==="0"?"1":"0"})},700);
      addEventListener("keydown",function(e){if(e.key==="ArrowRight")show(at+1);if(e.key==="ArrowLeft")show(at-1)})</script>`, "main,section{position:absolute;inset:0}"));
    expect(out.map((s) => [s.title, s.method])).toEqual([["One", "live-full"], ["Two", "live-full"], ["Three", "live-full"]]);
  }, 60_000);

  it("falls back to a still picture of slides that come out different every time", async () => {
    const out = await read(page(`<div id="deck"></div><script>["One","Two","Three"].forEach(function(t,i){var e=document.createElement("div");e.className="slide"+(i?"":" on");e.innerHTML="<h1>"+t+"</h1><p>"+Math.random()+"</p>";document.getElementById("deck").append(e)});onclick=function(){var a=document.querySelector(".on"),n=a.nextElementSibling;if(n){a.classList.remove("on");n.classList.add("on")}}</script>`, ".slide{position:absolute;inset:0;display:none}.slide.on{display:block}"));
    expect(out.map((s) => [s.title, s.method])).toEqual([["One", "snapshot"], ["Two", "snapshot"], ["Three", "snapshot"]]);
    for (const s of out) expect(s.html).not.toMatch(/<script|\son\w+=/i);
  }, 60_000);

  it("fills our canvas with slides made for another size", async () => {
    const out = await read(page([1, 2].map((n) => `<div class="slide" style="width:960px;height:540px;margin:0 auto 20px;background:#eee"><p style="margin:0">Corner ${n}</p></div>`).join("")));
    for (const s of out) {
      expect(s.shapes[0].bbox[0]).toBeLessThan(0.01);
      expect(s.shapes[0].bbox[1]).toBeLessThan(0.02);
      expect((s.shapes[0].bbox[3] - s.shapes[0].bbox[1]) * 1080).toBeGreaterThan(50); // 30px text, doubled
    }
  }, 60_000);

  it("cuts slides out of the source without touching the rest", () => {
    const html = `<body><nav>menu</nav>\n<main><section id=a>A</section> <section id=b>B &amp; b</section></main><script>go()</script></body>`;
    // Numbers count the elements written in the file: body 0, nav 1, main 2, sections 3 and 4.
    expect(keepOnly(html, { elements: [3, 4] }, 2)).toBe(`<body><nav>menu</nav>\n<main> <section data-le-slide="2" id=b>B &amp; b</section></main><script>go()</script></body>`);
  });
});

it("reads pages in other encodings", () => {
  expect(decodeHtml(Buffer.concat([Buffer.from('<meta charset="windows-1252"><p>caf'), Buffer.from([0xe9])]))).toContain("café");
  expect(decodeHtml(Buffer.from("﻿<p>船</p>", "utf16le"))).toContain("船");
});

it("only fetches from public addresses", () => {
  for (const ip of ["127.0.0.1", "10.0.0.8", "172.20.1.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "nonsense"]) expect(isPublicAddress(ip), ip).toBe(false);
  for (const ip of ["93.184.216.34", "2606:2800:220:1::1"]) expect(isPublicAddress(ip), ip).toBe(true);
});
