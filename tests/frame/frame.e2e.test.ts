// The real SlideFrame in a real browser: the render check, pointing, keys and hostile slides.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { type Browser, type Frame, type Page } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CANVAS, type FrameReport, type FrameSelection, type SlideFrameProps } from "../../lib/types";
import type { Harness } from "./harness/main";
import { DECKS, filled, PICTURE, SHORT, slide, SLIDER } from "./harness/samples";
import { launch, startHarness } from "./harness/server";

type Win = Window & { harness: Harness };
const VIEW = { width: 1280, height: 720 }; // the canvas at two thirds
const SCALE = VIEW.width / CANVAS.width;

let harness: Awaited<ReturnType<typeof startHarness>>;
let browser: Browser;
let page: Page;
/** Stands for the outside world. Anything that arrives here got out of a slide. */
let outside: Server;
let outsideUrl = "";
let arrived: string[] = [];

beforeAll(async () => {
  outside = createServer((req, res) => {
    arrived.push(`${req.method} ${req.url}`);
    res.writeHead(200, { "access-control-allow-origin": "*", "content-type": "text/html" }).end("<p>outside</p>");
  }).listen(0, "127.0.0.1");
  await new Promise((up) => outside.once("listening", up));
  outsideUrl = `http://127.0.0.1:${(outside.address() as AddressInfo).port}`;
  harness = await startHarness();
  browser = await launch();
  page = await browser.newPage({ viewport: VIEW });
  await page.goto(harness.url);
  await page.waitForFunction(() => "harness" in window);
  await show(SHORT.concept_bullets); // warms up the dev server
}, 60_000);
afterAll(async () => {
  await browser?.close();
  await harness?.close();
  outside?.close();
});
beforeEach(() => { arrived = []; });

const frameOf = () => page.frames().find((f) => f !== page.mainFrame())!;

async function show(html: string, props: Partial<SlideFrameProps> = {}, box?: string): Promise<{ report: FrameReport; frame: Frame }> {
  await page.evaluate(([html, props, box]) => (window as unknown as Win).harness.frame({ ...props, html }, box), [html, props, box] as const);
  await page.waitForFunction(() => (window as unknown as Win).harness.reports.length > 0, undefined, { timeout: 4000 });
  return { report: await page.evaluate(() => (window as unknown as Win).harness.reports[0]), frame: frameOf() };
}
const selections = async () => {
  await page.waitForTimeout(60);
  return page.evaluate(() => (window as unknown as Win).harness.selections.splice(0)) as Promise<(FrameSelection | null)[]>;
};
const keys = () => page.evaluate(() => (window as unknown as Win).harness.keys.splice(0));

/** Canvas coordinates to the page. */
const at = (x: number, y: number) => [x * SCALE, y * SCALE] as const;
const boxOf = (frame: Frame, selector: string) => frame.locator(selector).first().evaluate((el) => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
});
async function clickOn(frame: Frame, selector: string, dx = 0.5, dy = 0.5) {
  const b = await boxOf(frame, selector);
  await page.mouse.click(...at(b.x + b.w * dx, b.y + b.h * dy));
}
async function drag(from: [number, number], to: [number, number]) {
  await page.mouse.move(...at(...from));
  await page.mouse.down();
  await page.mouse.move(...at((from[0] + to[0]) / 2, (from[1] + to[1]) / 2));
  await page.mouse.move(...at(...to));
  await page.mouse.up();
}
const messages = (r: FrameReport) => r.issues.map((i) => i.message).join("\n");

/* ---------- */

const svg = (inner: string, after = "") => `<figure><svg viewBox="0 0 1000 600"><title>A chart</title>${inner}</svg>${after}</figure>`;
const CONTROL = '<div class="controls"><label>Time <input type="range" min="0" max="9" value="3"></label></div>';

describe("slides that are fine pass the check", () => {
  for (const [deck, tokens] of Object.entries(DECKS)) {
    it(`every template, short and filled to its limits, in the ${deck} deck`, async () => {
      for (const set of [{ ...SHORT, picture: PICTURE }, filled(1)]) {
        for (const [name, html] of Object.entries(set)) {
          const { report } = await show(html, { tokens });
          expect(report.issues, `${name} ${deck}`).toEqual([]);
          expect(report.ok).toBe(true);
          expect(report.ms).toBeLessThan(1500);
        }
      }
    }, 60_000);
  }

  const bars = [40, 90, 160, 260, 400].map((h, i) => `<rect class="fill-primary" x="${80 + i * 180}" y="${520 - h}" width="140" height="${h}"/><text class="mid on-primary" x="${150 + i * 180}" y="${505}">${h}</text><text class="small mid" x="${150 + i * 180}" y="560">week ${i + 1}</text>`).join("");
  const clean: Record<string, string> = {
    "labels on top of bars": slide("concept_diagram", svg(bars)),
    "labels that let clicks through to the bar": slide("concept_diagram", svg(bars.replaceAll("<text ", '<text pointer-events="none" '))),
    "a see-through shape over a label": slide("concept_diagram", svg('<text x="200" y="300">under the tint</text><rect x="100" y="200" width="500" height="200" fill="red" fill-opacity="0.2"/>')),
    "a line hidden behind the shape its label is on": slide("concept_diagram", svg('<path class="line" d="M100 292H700"/><rect class="fill-primary-soft" x="180" y="240" width="300" height="100"/><text class="mid" x="330" y="300">the pump</text>')),
    "a box in front of a band, with its label": slide("concept_diagram", svg('<rect class="fill-plain" x="0" y="270" width="1000" height="60"/><rect class="fill-primary" x="400" y="200" width="200" height="200"/><text class="mid on-primary" x="500" y="275">Pump</text>')),
    "labels in shapes that overlap": slide("concept_diagram", svg('<circle class="fill-primary-soft" cx="400" cy="300" r="200"/><circle class="fill-accent-soft" cx="600" cy="300" r="200" fill-opacity="0.4"/><text class="mid" x="300" y="300">A</text><text class="mid" x="500" y="300">both</text><text class="mid" x="700" y="300">B</text>')),
    "a label just above its line": slide("concept_diagram", svg('<path class="line arrow" d="M100 300H600"/><text class="mid" x="350" y="286">goes there</text>')),
    "a shape a little wider than its drawing": slide("concept_diagram", svg('<text x="500" y="300">the box</text><rect class="fill-plain" x="-20" y="-20" width="1040" height="640"/><text x="500" y="340">inside it</text>'.replace(/(<text x="500" y="300">.*?<\/text>)(.*)/, "$2$1"))),
    "slanted axis labels": slide("concept_diagram", svg([0, 1, 2, 3, 4, 5].map((i) => `<text transform="translate(${100 + i * 60} 300) rotate(45)">Category ${i}</text>`).join(""))),
    "an axis title on its side": slide("concept_diagram", svg(`${bars}<text class="mid" transform="translate(30 300) rotate(-90)">kilograms</text>`)),
    "a big faint numeral behind the text": slide("concept_bullets", `<p>Seven loaves a day.</p><span style="position:absolute;left:0;top:-60px;font-size:400px;opacity:.12">7</span>`),
    "text in lists inside lists": slide("concept_bullets", "<ul><li>Bread<ul><li>Rye<ul><li>Dark rye</li></ul></li><li>Wheat</li></ul></li></ul>"),
    "tight headings": slide("concept_bullets", '<h2 style="line-height:.95">A heading that is set very tight and runs over two lines because it is this long, or so it seems to the reader</h2><p>Text below.</p>'),
    "text for screen readers only": slide("concept_bullets", '<p>Seen.</p><span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)">Heard, and quite a long sentence</span><span style="position:absolute;left:-9999px">Also heard</span>'),
    "a picture inside its frame": slide("concept_diagram", `<figure><img alt="dots" style="width:600px;border-radius:40px" src="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 6 4"><rect width="6" height="4" fill="teal"/></svg>')}"></figure>`),
    "maths in a line and on its own": slide("concept_bullets", "<p>The slope is $\\frac{dy}{dx}$, so $$\\int_0^1 x^2\\,dx = \\frac{1}{3}$$ and $\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}$.</p>"),
    "prices": slide("concept_bullets", "<p>It costs $5 for one, $10 for two, and the $3/$4 split is fine.</p>"),
    "an entrance from the side": slide("concept_bullets", "<style>@keyframes in{from{transform:translateX(-120%)}}.in{animation:in 3s both}</style><p class='in'>Slides in.</p>"),
    "a ResizeObserver notice": slide("concept_bullets", "<p id=p>Hi</p>", { after: "<script>new ResizeObserver(()=>{p.style.width=Math.random()*400+200+'px'}).observe(p)</script>" }),
    "a canvas drawn by a script": slide("concept_diagram", "<figure><canvas id=c width=1000 height=600></canvas></figure>", { after: "<script>const g=c.getContext('2d');g.fillRect(10,10,200,200)</script>" }),
    "a body without its wrapper": `<section data-slide class="concept_bullets"><h1>Bread</h1><ul class="points"><li><h3>Yeast</h3><p>Eats sugar.</p></li></ul><p class="source">From slide 4</p></section>`,
  };
  it.each(Object.entries(clean))("%s", async (_, html) => {
    for (const tokens of [DECKS.light, DECKS.dark]) expect((await show(html, { tokens })).report.issues).toEqual([]);
  });
});

describe("slides that are broken are caught", () => {
  const abs = (style: string, text: string) => `<div style="position:absolute;${style}">${text}</div>`;
  const layout: Record<string, [string, RegExp]> = {
    "far too much text": [filled(3).concept_bullets, /too much on the slide/],
    "a card over the footer": [slide("concept_bullets", "<p>Fine.</p>").replace("</section>", '<div style="position:absolute;left:60px;top:940px;width:700px;height:120px;background:#234"></div></section>'), /hidden behind another element: <p class="source">/],
    "text past the right edge": [slide("concept_bullets", abs("left:1500px;top:0;white-space:nowrap", "This line is much too long to fit where it was put")), /past the right edge/],
    "text past the bottom edge": [slide("concept_bullets", abs("left:0;top:890px", "Below the slide")), /past the bottom edge/],
    "text cut off by its box": [slide("concept_bullets", '<div style="height:60px;overflow:hidden"><p>One line.<br>Two lines.<br>Three lines.</p></div>'), /cut off by its container <div>/],
    "text cut off with dots": [slide("concept_bullets", '<p style="width:200px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">This sentence ends in three dots</p>'), /cut off by its container/],
    "two paragraphs on the same spot": [slide("concept_bullets", abs("left:0;top:100px", "First paragraph here") + abs("left:40px;top:110px", "Second paragraph here")), /Two texts overlap: .*First.*Second/],
    "a line that runs out of its drawing and through the title": [slide("concept_diagram", svg('<text x="100" y="500">1928</text><path class="line-accent" d="M100 500L300 -700"/>')), /runs \d+px out of the drawing: <path class="line-accent">/],
    "a circle that hangs off the slide": [slide("concept_diagram", svg('<text x="500" y="300">the sun</text><circle class="fill-accent" cx="-100" cy="300" r="200"/>')), /runs \d+px out of the drawing: <circle/],
    "a bar drawn over its label": [slide("concept_diagram", svg('<text x="200" y="300">hidden label</text><rect class="fill-accent" x="150" y="200" width="400" height="200"/>')), /hidden behind another element: <text>/],
    "an option whose reason doesn't fit": [slide("check_question", `<p class="question">Which?</p><div class="options"><details><summary>This one</summary><p>${"a very long reason ".repeat(120)}</p></details><details><summary>That one</summary><p>No.</p></details></div>`), /too much on the slide/],
    "a label wider than its shape": [slide("concept_diagram", svg('<rect class="fill-plain" x="400" y="250" width="100" height="80"/><text class="mid" x="450" y="300">far too many words</text>')), /"far too many words" is \d+ wide and sticks \d+ out of its <rect>, which has 100 there/],
    // Labels in these can't simply be moved: a script places them, or there is nothing free nearby.
    "a label crossed by a line": [slide("concept_diagram", svg('<text x="200" y="300">crossed by a line</text><path class="line-accent" d="M100 292H600"/>', CONTROL)), /"crossed by a line", which reaches from x 200 to \d+ and from y 2\d\d to 300, has a line through it\. The nearest free place for it is x="200" y="(2[5-8]|31|32)\d"/],
    "a label across the edge of its shape": [slide("concept_diagram", svg('<rect class="fill-plain" x="100" y="200" width="500" height="200"/><text x="520" y="300">half outside</text>', CONTROL)), /"half outside", .* crosses the edge of a <rect>\. The nearest free place for it is x="4\d\d" y="300"/],
    "a label on the edge of another shape": [slide("concept_diagram", svg('<rect class="fill-plain" x="400" y="200" width="300" height="200"/><text x="460" y="300" class="end">beside and on it</text>', CONTROL)), /"beside and on it", .* lies on the edge of a <rect>\. The nearest free place for it is x="3[89]\d" y="300"/],
    "colliding labels": [slide("concept_diagram", svg('<text x="100" y="300">the first label</text><text x="160" y="306">the second label</text>', CONTROL)), /Two texts overlap: .*first.*second.*"the second label": The nearest free place for it is x="\d+" y="\d+"/],
    "a label moved by a transform": [slide("concept_diagram", svg('<g transform="translate(100 0)"><text x="100" y="300">crossed by a line</text></g><path class="line-accent" d="M100 292H600"/>', CONTROL)), /The nearest free place for it is x="100" y="/],
    "a label crossed by a line, next to a path that is still empty": [slide("concept_diagram", svg('<path class="line" d=""/><text x="200" y="300">crossed by a line</text><path class="line-accent" d="M100 292H600"/>', CONTROL)), /"crossed by a line", .* has a line through it/],
    "a label with no free place near it": [slide("concept_diagram", svg(`<text class="mid" x="500" y="300">in a thicket</text>${Array.from({ length: 49 }, (_, i) => `<path class="line" d="M${20 + i * 20} 10V590"/>`).join("")}`)), /"in a thicket", .* has a line through it\. There is no free place for it nearby/],
    "a formula with a mistake": [slide("concept_bullets", "<p>So $\\frac{1}{$ is wrong, and $\\notacommand{2}$ too.</p>"), /formula can't be read: \\notacommand/],
  };
  it.each(Object.entries(layout))("layout: %s", async (_, [html, message]) => {
    const { report } = await show(html);
    expect(messages(report)).toMatch(message);
    expect(report.ok).toBe(false);
    expect(report.issues.every((i) => i.kind === "layout")).toBe(true);
  });

  const errors: Record<string, [string, RegExp]> = {
    "a script that throws": ["<script>undefinedFunction()</script>", /Script error: .*undefinedFunction is not defined/],
    "a script that doesn't parse": ["<script>let x = ;</script>", /Script error: .*Unexpected token/],
    "an error a moment later": ["<script>setTimeout(()=>{throw new Error('late')},30)</script>", /Script error: .*late/],
    "a rejected promise": ["<script>Promise.reject(new Error('nobody caught me'))</script>", /Unhandled promise rejection: nobody caught me/],
    "storage": ["<script>localStorage.setItem('a','b')</script>", /Script error: .*localStorage/],
    "an image from the web": ['<img src="https://example.com/x.png">', /Blocked: the slide tried to load https:\/\/example.com.*img-src/],
  };
  it.each(Object.entries(errors))("error: %s", async (_, [after, message]) => {
    const { report } = await show(slide("concept_bullets", "<p>Hi</p>", { after }));
    expect(messages(report)).toMatch(message);
    expect(report.issues.some((i) => i.kind === "error")).toBe(true);
  });
  it("error: nothing to see", async () => {
    expect((await show('<section data-slide class="concept_bullets"></section>')).report.issues).toEqual([{ kind: "error", message: "The slide shows no text." }]);
  });
  it("doesn't judge the layout of a teacher's slide", async () => {
    const { report } = await show(`<div style="position:absolute;left:1850px;white-space:nowrap">Runs off the edge</div>`, { source: "upload" });
    expect(report).toMatchObject({ ok: true, issues: [] });
  });
  it.each([
    ["while", "while(true){}"],
    ["a loop that counts the wrong way", "for(let i=0;i<10;i--){}"],
    ["awaiting for ever", "(async()=>{while(true)await 0})()"],
    ["inside a function the script calls", "const draw=()=>{for(;;){}};draw()"],
  ])("stops an endless loop, so the other slides stay alive: %s", async (_, script) => {
    const { report } = await show(slide("concept_bullets", "<p>Hi</p>", { after: `<script>${script}</script>` }));
    expect(messages(report)).toContain("A loop ran for too long and was stopped");
    expect(report.ms).toBeLessThan(1500);
    expect((await show(SHORT.comparison)).report.ok).toBe(true);
  });
  it("lets a script with a lot of honest work finish", async () => {
    const { report, frame } = await show(slide("concept_bullets", "<p id=p>Hi</p>", { after: "<script>let n=0;for(let i=0;i<3e6;i++)n+=i%7;p.textContent='Sum '+n</script>" }));
    expect(report.ok).toBe(true);
    expect(await frame.locator("#p").textContent()).toBe("Sum 8999994");
  });
});

describe("a hostile slide", () => {
  const attack = (script: string, html = "") => slide("concept_bullets", `<p>Hi</p>${html}`, { after: `<script>const OUT=${JSON.stringify(outsideUrl)};const tries=[];const go=(f)=>{try{const r=f();r&&r.catch&&r.catch(()=>{})}catch(e){tries.push(String(e))}};${script}</script>` });

  it("can't reach the network", async () => {
    const { report, frame } = await show(attack(`
      go(()=>fetch(OUT+'/fetch'));go(()=>fetch(OUT+'/nocors',{mode:'no-cors'}));go(()=>{const x=new XMLHttpRequest();x.open('GET',OUT+'/xhr');x.send()});
      go(()=>navigator.sendBeacon(OUT+'/beacon','x'));go(()=>new WebSocket(OUT.replace('http','ws')+'/ws'));go(()=>new EventSource(OUT+'/sse'));
      go(()=>{new Image().src=OUT+'/img'});go(()=>import(OUT+'/module.js'));go(()=>new Worker(URL.createObjectURL(new Blob(["fetch('"+OUT+"/worker')"]))));
      go(()=>{const s=document.createElement('script');s.src=OUT+'/script.js';document.body.append(s)});
      go(()=>{const f=document.createElement('iframe');f.src=OUT+'/iframe';document.body.append(f)});
      go(()=>{const f=document.createElement('iframe');f.srcdoc='<img src="'+OUT+'/nested">';document.body.append(f)});
      go(()=>{const l=document.createElement('link');l.rel='prefetch';l.href=OUT+'/prefetch';document.head.append(l)});
      go(()=>{document.body.style.background='url('+OUT+'/css-bg)'});
      go(()=>{const f=document.createElement('form');f.action=OUT+'/form';document.body.append(f);f.submit()});go(()=>window.open(OUT+'/popup'));`,
      `<style>@import url(${outsideUrl}/import.css);@font-face{font-family:x;src:url(${outsideUrl}/font)}p{font-family:x}</style><link rel=stylesheet href="${outsideUrl}/link.css"><object data="${outsideUrl}/object"></object><video src="${outsideUrl}/video"></video>`));
    await page.waitForTimeout(300);
    expect(arrived).toEqual([]);
    expect(report.ok).toBe(false);
    expect(await frame.evaluate(() => typeof RTCPeerConnection)).toBe("undefined");
  });

  it.each([
    ["location", "location.href=OUT+'/nav'"],
    ["location.replace", "setTimeout(()=>location.replace(OUT+'/nav'),50)"],
    ["a clicked link", "const a=document.createElement('a');a.href=OUT+'/nav';document.body.append(a);a.click()"],
    ["a refresh tag", "document.head.insertAdjacentHTML('beforeend','<meta http-equiv=refresh content=\"0;url='+OUT+'/nav\">')"],
    ["the top window", "go(()=>{top.location=OUT+'/top'})"],
  ])("can't navigate away: %s", async (_, script) => {
    await show(attack(script));
    await page.waitForTimeout(300);
    expect(arrived).toEqual([]);
    expect(page.url()).toBe(harness.url);
  });

  it("can't read or touch the page around it", async () => {
    await page.evaluate(() => Object.assign(window, { secret: "s3cret" }));
    const { frame } = await show(attack("const got=[];for(const f of [()=>parent.document.title,()=>parent.secret,()=>parent.localStorage,()=>frameElement.srcdoc,()=>top.harness,()=>document.cookie]){try{got.push(String(f()))}catch(e){got.push(e.name)}}window.got=got"));
    expect(await frame.evaluate(() => (window as unknown as { got: string[] }).got)).toEqual(["SecurityError", "SecurityError", "SecurityError", "TypeError", "SecurityError", "SecurityError"]);
    expect(await frame.evaluate(() => document.documentElement.outerHTML.includes("data-config"))).toBe(false);
  });

  it("can't break out of its document", async () => {
    for (const html of ["</script></iframe><script>parent.owned=1</script>", "--></style></title></body></html><iframe srcdoc='<script>top.owned=1</script>'></iframe>", `"><img src=x onerror="parent.owned=1">`]) {
      await show(`<section data-slide class="concept_bullets"><h1>T</h1>${html}</section>`, { title: `"><script>window.owned=1</script>` });
      expect(await page.evaluate(() => ["owned" in window, document.querySelectorAll("iframe").length, document.querySelector("iframe")!.title])).toEqual([false, 1, `"><script>window.owned=1</script>`]);
    }
  });

  it("can't speak for the frame, or for another one", async () => {
    const forged = `
      const fake=(type,x)=>{for(const token of [undefined,'','t0k3n',null]){for(const w of [parent,top,parent.frames[0],parent.frames[1]]){try{w.postMessage({type,token,...x},'*')}catch{}}}};
      const all=()=>{fake('report',{issues:[],ms:1});fake('select',{selection:{kind:'region',bbox:[0,0,1,1],text:'forged'}});fake('key',{key:'ArrowRight'})};
      all();setInterval(all,20);
      document.addEventListener('DOMContentLoaded',()=>{for(const t of ['pointerdown','pointerup','click'])document.querySelector('p').dispatchEvent(new PointerEvent(t,{bubbles:true,isPrimary:true,clientX:200,clientY:300}));window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight'}))});
      throw new Error('really broken')`;
    await page.evaluate(([a, b]) => (window as unknown as Win).harness.pair(a, b), [attack(forged), SHORT.comparison]);
    await page.waitForTimeout(1000);
    const seen = await page.evaluate(() => {
      const h = (window as unknown as Win).harness as unknown as { pairReports: Record<string, FrameReport[]>; pairSelections: Record<string, unknown[]> };
      return { reports: h.pairReports, selections: h.pairSelections };
    });
    expect(seen.selections).toEqual({ a: [], b: [] });
    expect(seen.reports.a).toHaveLength(1);
    expect(seen.reports.a[0].ok).toBe(false);
    expect(messages(seen.reports.a[0])).toContain("really broken");
    expect(seen.reports.b).toHaveLength(1);
    expect(seen.reports.b[0].ok).toBe(true);
  });
});

const near = (bbox: number[], px: number[], by = 8) => bbox.forEach((n, i) => expect(Math.abs(n * (i % 2 ? CANVAS.height : CANVAS.width) - px[i]), `edge ${i}: ${n}`).toBeLessThan(by));

describe("pointing at a slide", () => {

  it("a click picks the paragraph, with its box and text", async () => {
    const { frame } = await show(SHORT.concept_bullets);
    await clickOn(frame, ".points li:nth-child(2) p", 0.1);
    const [s] = await selections();
    expect(s).toMatchObject({ kind: "region", text: "Dough left in a warm room doubles in about an hour." });
    const text = await frame.locator(".points li:nth-child(2) p").evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); const b = r.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; });
    near(s!.bbox, text);
  });
  it("a click on a drawing picks the whole drawing with its labels", async () => {
    const { frame } = await show(PICTURE);
    await clickOn(frame, "rect", 0.1); // beside the label in the middle
    const [s] = await selections();
    expect(s!.text).toMatch(/^Water stands 3 m high in the tank\n/);
    expect(s!.text).toContain("3 m\nTank");
    const b = await boxOf(frame, "figure svg");
    near(s!.bbox, [b.x, b.y, b.x + b.w, b.y + b.h]);
  });
  it("a drawing as wide as the slide can still be picked", async () => {
    const html = PICTURE.replace(/<p class="(lead|source)">.*?<\/p>|<ul class="points">[\s\S]*?<\/ul>|<figcaption>.*?<\/figcaption>/g, "");
    const { frame } = await show(html, { tokens: DECKS.loud });
    await clickOn(frame, "rect", 0.1);
    expect((await selections())[0]!.text).toContain("3 m\nTank");
  });
  it("a click on a label in a drawing picks the label", async () => {
    const { frame } = await show(PICTURE);
    await clickOn(frame, "svg text.accent");
    const [s] = await selections();
    expect(s!.text).toBe("3 m");
    const b = await boxOf(frame, "svg text.accent");
    near(s!.bbox, [b.x, b.y, b.x + b.w, b.y + b.h]);
    // Diagram tools such as Mermaid put HTML labels into the drawing.
    const html = `<figure><svg viewBox="0 0 1000 600"><title>Steps</title><rect class="fill-plain" x="100" y="100" width="400" height="300"/><foreignObject x="120" y="120" width="360" height="260"><div id="mix">Mix the dough</div></foreignObject></svg></figure>`;
    const { frame: other } = await show(slide("concept_diagram", html));
    await clickOn(other, "#mix", 0.1);
    expect((await selections())[0]!.text).toBe("Mix the dough");
    await clickOn(other, "foreignObject", 0.5, 0.9);
    expect((await selections())[0]!.text).toBe("Steps\nMix the dough");
  });
  it("a formula reads as TeX, once", async () => {
    const { frame } = await show(SHORT.worked_example);
    await clickOn(frame, ".work .katex");
    expect((await selections())[0]!.text).toBe("$30 + 50 = 80$ km");
  });
  it("a click on empty space clears the selection", async () => {
    await show(SHORT.concept_bullets);
    await page.mouse.click(...at(1700, 1000));
    expect(await selections()).toEqual([null]);
    await page.mouse.click(...at(1200, 120)); // beside a short title, though inside its box
    expect(await selections()).toEqual([null]);
  });
  it("a drag from empty space draws a box and reads what it covers", async () => {
    const { frame } = await show(SHORT.comparison);
    const row = await boxOf(frame, "tbody tr:nth-child(2)");
    const cell = await boxOf(frame, "tbody tr:nth-child(2) td:nth-child(2)");
    await page.mouse.move(...at(row.x - 40, row.y + 6));
    await page.mouse.down();
    await page.mouse.move(...at(row.x + 200, row.y + 40), { steps: 4 });
    expect(await page.locator("div.border-you").count()).toBe(1);
    await page.mouse.move(...at(cell.x + cell.w - 10, row.y + row.h - 6), { steps: 4 });
    await page.mouse.up();
    const [s, ...rest] = await selections();
    expect(rest).toEqual([]);
    expect(s).toMatchObject({ kind: "region", text: "In the rain\nYou stay dry" });
    near(s!.bbox, [row.x - 40, row.y + 6, cell.x + cell.w - 10, row.y + row.h - 6], 3);
    expect(await page.locator("div.border-you").count()).toBe(0);
  });
  it("a box over half a sentence reads only those words", async () => {
    const { frame } = await show(SHORT.concept_bullets);
    const p = await boxOf(frame, ".points li:nth-child(3) p");
    const gap = await boxOf(frame, ".points li:nth-child(3) h3");
    await drag([gap.x + gap.w + 12, p.y - 14], [p.x + 190, p.y + 50]);
    const [s] = await selections();
    expect("A little salt keeps the dough from rising too fast.".startsWith(s!.text)).toBe(true);
    expect(s!.text.split(" ").length).toBeGreaterThan(1);
    expect(s!.text.split(" ").length).toBeLessThan(7);
  });
  it("a drag that leaves the slide still ends", async () => {
    await show(SHORT.concept_bullets, {}, "width:900px;height:506px;margin:60px");
    await page.mouse.move(60 + 860, 60 + 480);
    await page.mouse.down();
    await page.mouse.move(700, 400, { steps: 3 });
    await page.mouse.move(1200, 700, { steps: 3 });
    await page.mouse.up();
    const [s] = await selections();
    expect(s!.bbox[2]).toBe(1);
    expect(s!.bbox[3]).toBe(1);
  });
  it("a selection that ends inside a word takes the whole word", async () => {
    // Chinese has no spaces: there it's the word that counts too, not the whole sentence.
    for (const [text, first, last, whole] of [["the model writes the next subtask in words", 11, 22, "writes the next"], ["机器人模型先写出下一个子任务的文字", 5, 9, null]] as const) {
      const { frame } = await show(slide("concept_bullets", `<ul class="points"><li><p id="w">${text}</p></li></ul>`));
      const [from, to, y] = await frame.locator("#w").evaluate((el, [i, j]) => {
        const x = (at: number) => { const r = document.createRange(); r.setStart(el.firstChild!, at); r.setEnd(el.firstChild!, at + 1); return r.getBoundingClientRect(); };
        return [x(i).left + 1, x(j).left + 1, (x(i).top + x(i).bottom) / 2];
      }, [first, last]);
      await drag([from, y], [to, y]);
      await page.waitForTimeout(80);
      const [s] = await selections();
      expect(s!.kind).toBe("text");
      if (whole) expect(s!.text).toBe(whole);
      else expect(s!.text.length).toBeLessThan(text.length);
      expect(s!.text).toContain(text.slice(first, last));
    }
  });
  it("a drag across words is an ordinary text selection", async () => {
    const { frame } = await show(SHORT.concept_bullets);
    const p = await boxOf(frame, ".points li:nth-child(1) p");
    await drag([p.x + 4, p.y + 20], [p.x + 230, p.y + 20]);
    const [s] = await selections();
    expect(s!.kind).toBe("text");
    expect("It gives off gas, and the gas is what makes the dough rise.").toContain(s!.text);
    expect(s!.text).toMatch(/^It gives/);
    expect(await frame.evaluate(() => getSelection()!.toString())).toBe(s!.text);
    // and it goes away when the parent clears the highlight or the student clicks elsewhere
    await page.mouse.click(...at(1700, 1000));
    expect(await selections()).toEqual([null]);
    expect(await frame.evaluate(() => getSelection()!.isCollapsed)).toBe(true);
  });
  it("a text selection across a formula keeps the TeX", async () => {
    const { frame } = await show(slide("concept_bullets", "<p>The area is $\\pi r^2$ for every circle.</p>"));
    const p = await boxOf(frame, ".body p");
    await drag([p.x + 3, p.y + 24], [p.x + 520, p.y + 24]);
    expect((await selections())[0]).toMatchObject({ kind: "text", text: expect.stringMatching(/^The area is \$\\pi r\^2\$ for/) });
  });
  it("works at any size and with letterboxing", async () => {
    const { frame } = await show(SHORT.concept_bullets, {}, "width:500px;height:700px");
    const scale = 500 / 1920;
    const top = (700 - 1080 * scale) / 2;
    const b = await boxOf(frame, "h1");
    await page.mouse.click((b.x + 60) * scale, top + (b.y + b.h / 2) * scale);
    expect((await selections())[0]!.text).toBe("Why bread rises");
  });
  it("does nothing when it isn't interactive, and can be switched without loading again", async () => {
    const { frame } = await show(SHORT.concept_bullets, { interactive: false });
    await clickOn(frame, "h1", 0.1);
    expect(await selections()).toEqual([]);
    await frame.evaluate(() => Object.assign(window, { sameDocument: true }));
    await page.evaluate(() => (window as unknown as Win).harness.update({ interactive: true }));
    await page.waitForTimeout(50);
    await clickOn(frame, "h1", 0.1);
    expect((await selections())[0]!.text).toBe("Why bread rises");
    expect(await frame.evaluate(() => "sameDocument" in window)).toBe(true);
    expect(await page.evaluate(() => (window as unknown as Win).harness.reports.length)).toBe(1);
  });
  it("loads the new slide when the html changes, without a step in the browser's history", async () => {
    await show(SHORT.concept_bullets);
    const steps = await page.evaluate(() => history.length);
    await page.evaluate((html) => (window as unknown as Win).harness.update({ html }), SHORT.comparison);
    await page.waitForFunction(() => (window as unknown as Win).harness.reports.length === 2);
    expect(await frameOf().locator("h1").textContent()).toBe("Bus or bicycle?");
    expect(await page.evaluate(() => history.length)).toBe(steps);
  });
  it.each(["scrollIntoView()", "scrollIntoView({block:'center'})", "focus()"])("stays in place when a slide calls %s", async (call) => {
    const { frame } = await show(SHORT.check_question);
    await frame.evaluate((call) => new Function(`document.querySelector("details:last-child summary").${call}`)(), call);
    await page.waitForTimeout(50);
    await clickOn(frame, "details:last-child summary"); // lands only if the slide is where it should be
    await page.waitForTimeout(100);
    expect(await frame.locator("details").last().getAttribute("open")).toBe("");
    const scrolled = () => [...document.querySelectorAll("*")].filter((el) => el.scrollTop || el.scrollLeft).length;
    expect([await page.evaluate(scrolled), await frame.evaluate(scrolled)]).toEqual([0, 0]);
  });
  it("draws the highlight over the slide", async () => {
    await show(SHORT.concept_bullets, { highlight: [0.1, 0.2, 0.5, 0.4] });
    const box = await page.locator("div.border-you").boundingBox();
    expect(box!.x).toBeCloseTo(0.1 * 1280 - 8, 0);
    expect(box!.y + box!.height).toBeCloseTo(0.4 * 720 + 6, 0);
    expect(await page.locator("div.border-you").evaluate((el) => getComputedStyle(el).borderTopColor)).toBe("rgb(255, 204, 62)");
  });
});

describe("what the kit puts right by itself", () => {
  const rect = (fill: string, x: number) => `<rect class="${fill}" x="${x}" y="100" width="280" height="300"/>`;
  const label = (cls: string, x: number, text: string) => `<text class="${cls}" x="${x}" y="250">${text}</text>`;
  const drawing = slide("concept_diagram", `<figure><svg viewBox="0 0 1000 600"><title>Bars</title>${rect("fill-primary", 20)}${rect("fill-accent", 340)}${rect("fill-accent-soft", 660)}
    ${label("small mid", 160, "strong one")}${label("mid", 480, "strong two")}${label("small mid", 800, "pale")}${label("on-primary mid", 500, "").replace('y="250"', 'y="520"').replace("></", ">on the ground</")}</svg></figure>`);
  const ratios = (frame: Frame) => frame.evaluate(() => {
    const light = (color: string) => { const [r, g, b] = /(\d+), (\d+), (\d+)/.exec(color)!.slice(1).map((v) => { const c = Number(v) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const fills = [...document.querySelectorAll("svg[viewBox='0 0 1000 600'] rect")].map((r) => getComputedStyle(r).fill);
    return [...document.querySelectorAll("svg[viewBox='0 0 1000 600'] text")].map((t, i) => {
      const [a, b] = [light(getComputedStyle(t).fill), light(fills[i] ?? getComputedStyle(document.body).backgroundColor)].sort((x, y) => y - x);
      return (a + 0.05) / (b + 0.05);
    });
  });

  it.each(Object.keys(DECKS))("labels can be read on whatever is under them (%s)", async (deck) => {
    const { frame } = await show(drawing, { tokens: DECKS[deck] });
    for (const r of await ratios(frame)) expect(r).toBeGreaterThanOrEqual(3);
  });
  it("also when the stylesheet is slow to arrive", async () => {
    const shared = page;
    page = await browser.newPage({ viewport: VIEW }); // nothing in its cache
    Object.assign(harness.stylesheet, { delay: 250, asked: 0 });
    await page.goto(harness.url);
    await page.waitForFunction(() => "harness" in window);
    try {
      const { frame, report } = await show(drawing);
      expect([harness.stylesheet.asked, report.ms > 250]).toEqual([1, true]);
      for (const r of await ratios(frame)) expect(r).toBeGreaterThanOrEqual(3);
      expect(await frame.evaluate(() => [...document.querySelectorAll<SVGElement>("svg text")].find((t) => t.textContent === "pale")!.style.fill)).toBe(""); // it was fine
    } finally {
      harness.stylesheet.delay = 0;
      await page.context().close();
      page = shared;
    }
  });
  it("an option can mix words and formulas", async () => {
    const { frame } = await show(slide("check_question", '<p class="question">Which one?</p><div class="options"><details><summary>$\\frac{10}{40}$ and $\\frac{40}{10}$ are <b>the same</b></summary><p>No.</p></details><details class="right"><summary>Neither</summary><p>Yes.</p></details></div>'));
    const parts = await frame.evaluate(() => [...document.querySelectorAll("summary:first-of-type")][0].querySelectorAll(".katex, b").values().map((el) => el.getBoundingClientRect()).map((r) => [r.left, r.right, (r.top + r.bottom) / 2]).toArray());
    for (let i = 1; i < parts.length; i++) {
      expect(parts[i][0] - parts[i - 1][1]).toBeGreaterThan(0); // in reading order on one line, with room for a word
      expect(parts[i][0] - parts[i - 1][1]).toBeLessThan(140);
      expect(Math.abs(parts[i][2] - parts[i - 1][2])).toBeLessThan(20);
    }
  });
  it.each([400, 1900])("a slide that starts before the page has placed it waits, and is then measured as usual (page busy for %d ms)", async (busy) => {
    const usual = await show(filled(1).worked_example);
    const fit = (frame: Frame) => frame.evaluate(() => document.querySelector("section")!.style.cssText);
    const right = await fit(usual.frame);
    // The page stays busy from the moment the iframe is there, as it can be when several slides arrive together.
    await page.evaluate((busy) => {
      (window as unknown as Win).harness.clear();
      const watch = new MutationObserver(() => {
        if (!document.querySelector("iframe")) return;
        watch.disconnect();
        for (const t = performance.now(); performance.now() - t < busy;);
      });
      watch.observe(document.body, { childList: true, subtree: true });
    }, busy);
    const { report, frame } = await show(filled(1).worked_example);
    expect(report.issues).toEqual([]);
    expect(await fit(frame)).toBe(right);
  });
  it("a slide that never finishes loading is given up after 1.5 seconds", async () => {
    const shared = page;
    page = await browser.newPage({ viewport: VIEW });
    harness.stylesheet.delay = 4000;
    try {
      await page.goto(harness.url);
      await page.waitForFunction(() => "harness" in window);
      const { report } = await show(SHORT.comparison);
      expect(messages(report)).toContain("didn't finish loading in time");
      expect(report.ms).toBeGreaterThanOrEqual(1450);
      expect(report.ms).toBeLessThan(2000);
    } finally {
      harness.stylesheet.delay = 0;
      await page.context().close();
      page = shared;
    }
  });
  it("a slide in a display: none reports once it is shown", async () => {
    await page.evaluate(([html, tokens]) => {
      const { harness } = window as unknown as Win;
      harness.clear();
      document.getElementById("app")!.style.display = "none";
      harness.frame({ html, tokens });
    }, [SHORT.comparison, DECKS.light] as const);
    const reports = () => page.evaluate(() => (window as unknown as Win).harness.reports);
    await page.waitForTimeout(2000);
    expect(await reports()).toEqual([]);
    await page.evaluate(() => { document.getElementById("app")!.style.display = ""; });
    await expect.poll(reports).toMatchObject([{ ok: true, issues: [] }]);
  });
  it("makes a label a little smaller when it almost fits its shape, and never bigger", async () => {
    const label = (x: number, cls: string, words: string) => `<text class="${cls}" x="${x}" y="300">${words}</text>`;
    const { frame, report } = await show(slide("concept_diagram", `<figure><svg viewBox="0 0 1000 600"><title>Shapes</title><rect class="fill-plain" x="50" y="200" width="200" height="200"/>${label(150, "mid", "seventeen letters")}<rect class="fill-plain" x="300" y="200" width="300" height="200"/>${label(301, "", "at the edge")}<rect class="fill-plain" x="650" y="200" width="300" height="200"/>${label(800, "mid", "roomy")}</svg></figure>`), { tokens: DECKS.dark });
    const sizes = await frame.evaluate(() => [...document.querySelectorAll("svg text")].map((t) => parseFloat(getComputedStyle(t).fontSize)));
    expect(sizes[0]).toBeLessThan(26);
    expect(sizes[0]).toBeGreaterThan(18);
    expect(sizes.slice(1)).toEqual([26, 26]);
    expect(report.issues).toEqual([]);
  });
  describe("labels in the wrong place move to the nearest free one", () => {
    const moves: Record<string, [string, (x: number, y: number) => void]> = {
      "off the line through it": ['<path class="line arrow" d="M100 292H600"/><text x="200" y="300">the label</text>', (x, y) => { expect(x).toBe(0); expect(Math.abs(y)).toBeGreaterThan(10); expect(Math.abs(y)).toBeLessThan(40); }],
      "beside the arrow it sits on": ['<rect class="fill-plain" x="200" y="100" width="300" height="100"/><path class="line arrow" d="M350 200V260"/><rect class="fill-plain" x="200" y="260" width="300" height="100"/><text class="small mid" x="350" y="238">the label</text>', (x, y) => { expect(Math.abs(x)).toBeGreaterThan(40); expect(Math.abs(y)).toBeLessThan(12); }],
      "back into its shape": ['<rect class="fill-plain" x="100" y="200" width="500" height="200"/><text x="520" y="300">the label</text>', (x, y) => { expect(x).toBeLessThan(0); expect(y).toBe(0); }],
      "off the edge of another shape": ['<rect class="fill-plain" x="400" y="200" width="300" height="200"/><text x="430" y="300" class="end">the label</text>', (x, y) => { expect(x).toBeLessThan(-30); expect(y).toBe(0); }],
      "to one side of a border it lies across": ['<rect class="fill-primary-soft" x="40" y="60" width="460" height="480"/><rect class="fill-accent-soft" x="500" y="60" width="460" height="480"/><path class="line-accent arrow" d="M400 260H600"/><text class="mid" x="500" y="235">the label</text>', (x, y) => { expect(Math.abs(x)).toBeGreaterThan(50); expect(Math.abs(x)).toBeLessThan(90); expect(y).toBe(0); }],
      "off the rim of a big circle": ['<circle class="fill-plain" cx="500" cy="350" r="220"/><text class="mid" x="500" y="134">the label</text>', (x, y) => { expect(Math.abs(y)).toBeGreaterThan(5); expect(Math.abs(y)).toBeLessThan(45); }],
      "off another label": ['<text x="100" y="300">another one</text><text x="140" y="308">the label</text>', () => {}],
      "inside a group with its own scale": ['<path class="line" d="M100 292H600"/><g transform="scale(2)"><text x="100" y="150" style="font-size:13px">the label</text></g>', (x, y) => { expect(x).toBe(0); expect(Math.abs(y)).toBeGreaterThan(5); expect(Math.abs(y)).toBeLessThan(20); }],
    };
    const shifts = (frame: Frame) => frame.evaluate(() => [...document.querySelectorAll<SVGTextElement>("svg text")].map((t) => (t.style.translate || "0px 0px").split(" ").concat("0px").slice(0, 2).map(parseFloat)));
    it.each(Object.entries(moves))("%s", async (_, [inside, expected]) => {
      const { frame, report } = await show(slide("concept_diagram", svg(inside)));
      expect(report.issues).toEqual([]);
      const all = await shifts(frame);
      expect(all.filter(([x, y]) => x || y)).toHaveLength(1);
      expected(...(all.at(-1) as [number, number]));
    });
    it("leaves labels alone that lie well, and those a script moves", async () => {
      const bad = '<path class="line" d="M100 292H600"/><text x="200" y="300">the label</text>';
      expect(await shifts((await show(slide("concept_diagram", svg(bad, CONTROL)))).frame)).toEqual([[0, 0]]);
      expect(await shifts((await show(slide("concept_diagram", svg('<path class="line" d="M100 292H600"/><text x="200" y="275">the label</text><circle class="fill-primary" cx="300" cy="450" r="60"/><text class="mid on-primary" x="300" y="458">in it</text>')))).frame)).toEqual([[0, 0], [0, 0]]);
    });
    it("never puts a label into another set than the one it was in", async () => {
      // The number lies in A, on the edge of B. Two units to the right it would belong to both.
      const { frame, report } = await show(slide("concept_diagram", svg('<circle class="fill-primary-soft" cx="400" cy="300" r="200"/><circle class="line" cx="600" cy="300" r="200" fill="none"/><text class="mid" x="392" y="308">1234</text>')));
      expect(report.issues).toEqual([]);
      const [[x]] = await shifts(frame);
      expect(x).toBeLessThan(-10);
    });
  });
  it("a label with the class of a line is still a label", async () => {
    const { frame } = await show(slide("concept_diagram", svg('<path class="line-primary" d="M100 400H600"/><text class="line-primary" x="200" y="300">side s</text>')));
    expect(await frame.evaluate(() => ["text", "path"].map((s) => getComputedStyle(document.querySelector(`.body svg ${s}`)!).stroke !== "none"))).toEqual([false, true]);
  });
  it("several lines of working in one step go below each other", async () => {
    const { report, frame } = await show(slide("worked_example", `<ol class="steps"><li><h3>Add</h3><p>Both parts of the trip.</p><p class="work">$30 + 50 = 80$ km</p><p class="work">$\\dfrac{80}{2} = 40$ km/h</p><p class="work">so 40 km/h</p></li><li><h3>Check</h3><p>It's between the two speeds.</p></li></ol>`));
    expect(report.issues).toEqual([]);
    const tops = await frame.evaluate(() => [...document.querySelectorAll(".work")].map((w) => w.getBoundingClientRect()).map((r) => [r.left, r.top, r.bottom]));
    expect(new Set(tops.map((t) => Math.round(t[0]))).size).toBe(1);
    expect(tops[1][1]).toBeGreaterThanOrEqual(tops[0][2] - 1);
    expect(tops[2][1]).toBeGreaterThanOrEqual(tops[1][2] - 1);
  });
  it("a source line inside the body goes back to the foot of the slide", async () => {
    const place = async (html: string) => { const { frame } = await show(html); const { x, y, h } = await boxOf(frame, ".source"); return [x, y, h].map(Math.round); };
    const right = await place(SHORT.concept_bullets);
    const source = '<p class="source">From slide 4</p>';
    expect(await place(SHORT.concept_bullets.replace(source, "").replace("</aside>", `</aside>${source}`))).toEqual(right);
    expect(await place(SHORT.concept_bullets.replace(source, "").replace("</aside>", `${source}</aside>`))).toEqual(right);
  });
});

describe("boxes and arrows", () => {
  const box = (id: string, name: string, note = "", kind = "") => `<div class="box ${kind}" id="${id}"><b>${name}</b>${note && `<small>${note}</small>`}</div>`;
  const arrow = (from: string, to: string, label = "", kind = "") => `<li data-from="${from}" data-to="${to}" class="${kind}">${label}</li>`;
  const flow = (boxes: string, arrows: string, rest = "") => slide("concept_diagram", `<figure><div class="flow">${boxes}<ul class="arrows">${arrows}</ul></div></figure>${rest}`);
  const POINTS = '<ul class="points"><li><h3>First point</h3><p>Something to know about this drawing, in one sentence.</p></li><li><h3>Second point</h3><p>Another thing that the arrows alone don\'t say.</p></li></ul>';
  const SHAPES: Record<string, string> = {
    "a chain": flow(box("a", "Dough", "soft and wet") + box("b", "Dry skin", "above 100 °C", "key") + box("c", "Brown crust"), arrow("a", "b", "water boils off") + arrow("b", "c", "sugars brown"), POINTS),
    "a long chain": flow([..."abcdefgh"].map((c, i) => box(c, `Station ${i + 1}`, "a few minutes")).join(""), [..."abcdefg"].map((c, i) => arrow(c, "abcdefgh"[i + 1], i % 2 ? "" : "by train")).join(""), POINTS),
    "a split and a merge": flow(box("a", "Course") + box("b", "Exam", "two hours, on paper") + box("c", "Project", "in pairs, at home") + box("d", "Grade", "", "key"), arrow("a", "b", "in week 9") + arrow("a", "c", "from week 3") + arrow("b", "d", "counts half") + arrow("c", "d", "counts half")),
    "a loop back to an earlier box": flow(box("a", "Thermostat", "compares with 20 °C", "key") + box("b", "Heater") + box("c", "Room", "warms up slowly"), arrow("a", "b", "switches") + arrow("b", "c", "gives heat") + arrow("c", "a", "measured temperature", "dash"), POINTS),
    "boxes in a named frame": flow(`${box("a", "Guest")}${box("b", "Waiter", "writes it down")}<div class="group"><h3>Kitchen</h3>${box("c", "Chef", "plans the order", "key")}${box("d", "Cold station")}${box("e", "Hot station", "", "accent")}</div>`, arrow("a", "b", "orders") + arrow("b", "c", "passes the note") + arrow("c", "d", "salad first") + arrow("c", "e", "fish last") + arrow("c", "b", "plate is ready") + arrow("b", "a", "brings the food")),
    "a word that is longer than a box is wide": flow(box("a", "Donaudampfschifffahrtsgesellschaft") + box("b", "Photosynthesis", "in the chloroplasts") + box("c", "Sugar"), arrow("a", "b") + arrow("b", "c", "electroencephalography"), POINTS),
  };
  /** Everything that must stay clear of each other, as the page came out. */
  const parts = (frame: Frame) => frame.evaluate(() => {
    const r = (el: Element) => { const b = el.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
    const words = (el: Element) => { const g = document.createRange(); g.selectNodeContents(el); const b = g.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
    const name = (el: Element) => el.textContent!.trim();
    return {
      flow: r(document.querySelector(".flow")!),
      boxes: [...document.querySelectorAll(".flow .box")].map((el) => ({ name: name(el), ...r(el), words: [...el.children].map(words) })),
      labels: [...document.querySelectorAll(".flow .arrows > li")].filter((el) => name(el)).map((el) => ({ name: name(el), ...words(el) })),
      wires: [...document.querySelectorAll<SVGPathElement>(".flow .wires path")].map((p) => {
        const m = p.getScreenCTM()!;
        return Array.from({ length: 200 }, (_, i) => p.getPointAtLength((p.getTotalLength() * i) / 199).matrixTransform(m)).map((q) => [q.x, q.y]);
      }),
    };
  });
  type Box = { l: number; t: number; r: number; b: number };
  const meets = (a: Box, b: Box, by = 1) => a.l < b.r - by && b.l < a.r - by && a.t < b.b - by && b.t < a.b - by;

  for (const [deck, tokens] of Object.entries(DECKS)) {
    it(`keeps words in their box and lines off the words, in the ${deck} deck`, async () => {
      for (const [name, html] of Object.entries(SHAPES)) {
        const { report, frame } = await show(html, { tokens });
        expect(report.issues, name).toEqual([]);
        const p = await parts(frame);
        const wrong: string[] = [];
        const all = [...p.boxes, ...p.labels];
        all.forEach((a, i) => all.slice(i + 1).forEach((b) => meets(a, b) && wrong.push(`${a.name} on ${b.name}`)));
        for (const b of p.boxes) for (const w of b.words) if (w.l < b.l + 6 || w.r > b.r - 6 || w.t < b.t + 2 || w.b > b.b - 2) wrong.push(`words reach the edge of ${b.name}`);
        for (const a of all) if (a.l < p.flow.l - 1 || a.r > p.flow.r + 1 || a.t < p.flow.t - 1 || a.b > p.flow.b + 1) wrong.push(`${a.name} is outside`);
        for (const w of p.wires) for (const a of all) if (w.some(([x, y]) => x > a.l + 1 && x < a.r - 1 && y > a.t + 1 && y < a.b - 1)) wrong.push(`a line runs through ${a.name}`);
        expect(wrong, `${name} ${deck}`).toEqual([]);
        expect(p.wires.length, name).toBe(html.split("data-from").length - 1);
      }
    }, 60_000);
  }

  it("draws each arrow from its box to the other", async () => {
    const { frame } = await show(SHAPES["a chain"]);
    const { boxes, wires } = await parts(frame);
    wires.forEach((w, i) => {
      for (const [[x, y], b] of [[w[0], boxes[i]], [w.at(-1)!, boxes[i + 1]]] as const) {
        expect(Math.max(b.l - x, x - b.r, b.t - y, y - b.b), boxes[i].name).toBeLessThan(12);
      }
    });
  });
  it("puts the points below when that makes the drawing bigger", async () => {
    const { frame } = await show(SHAPES["a chain"]);
    const [drawing, points] = [await boxOf(frame, ".flow"), await boxOf(frame, ".points")];
    expect(points.y).toBeGreaterThanOrEqual(drawing.y + drawing.h);
  });
  it("a click on a box picks the box, and one beside the boxes picks the drawing", async () => {
    const { frame } = await show(SHORT.concept_diagram);
    await clickOn(frame, "#tank b");
    const [s] = await selections();
    expect(s!.text).toBe("Tank: holds 2000 litres");
    const b = await boxOf(frame, "#tank");
    near(s!.bbox, [b.x, b.y, b.x + b.w, b.y + b.h]);
    await clickOn(frame, ".arrows li:nth-child(1)");
    expect((await selections())[0]!.text).toBe("Rain → Tank: down the gutter");
    await clickOn(frame, ".flow", 0.01, 0.01);
    const whole = (await selections())[0]!.text;
    expect(whole).toContain("In the cellar\nTank: holds 2000 litres\nFilter");
    expect(whole).toContain("Tank → Filter\nFilter → Garden tap: pumped up");
  });
  it("makes room when a script changes the words", async () => {
    const { frame } = await show(SHAPES["a chain"].replace("</section>", '<script>setTimeout(() => { document.querySelector("#a b").textContent = "Dough that has been kneaded for twelve minutes"; }, 400)</script></section>'));
    await frame.waitForFunction(() => document.querySelector("#a b")!.textContent!.length > 20);
    await page.waitForTimeout(100);
    const { boxes } = await parts(frame);
    for (const w of boxes[0].words) expect(w.l > boxes[0].l + 6 && w.r < boxes[0].r - 6 && w.b < boxes[0].b - 2).toBe(true);
    expect(boxes.some((a, i) => boxes.slice(i + 1).some((b) => meets(a, b)))).toBe(false);
  });
  it.each([
    ["an arrow to a box that isn't there", flow(box("a", "One") + box("b", "Two"), arrow("a", "b") + arrow("a", "z", "lost")), /An arrow leads from "a" to "z", but there is no box with that id/],
    ["two boxes with the same id", flow(box("a", "One") + box("a", "Two") + box("b", "Three"), arrow("a", "b")), /More than one box has the id "a"/],
    ["far too many boxes", flow(Array.from({ length: 40 }, (_, i) => box(`b${i}`, `A box with the number ${i}`, "and a note that is rather long")).join(""), Array.from({ length: 39 }, (_, i) => arrow(`b${i}`, `b${(i * 7) % 40}`, "some words here")).join(""), POINTS), /The boxes and arrows need \d+% more room/],
  ])("reports %s", async (_, html, message) => {
    expect(messages((await show(html)).report)).toMatch(message);
  });
});

describe("the slide's own controls", () => {
  it("a slider slides and never selects (the example the model reads)", async () => {
    const { frame, report } = await show(SLIDER);
    expect(report.ok).toBe(true);
    expect(await frame.locator("#out").textContent()).toBe("3 m");
    const r = await boxOf(frame, "#h");
    await drag([r.x + r.w * 0.66, r.y + r.h / 2], [r.x + r.w * 0.99, r.y + r.h / 2]);
    expect(await frame.locator("#out").textContent()).toBe("4 m");
    expect(await frame.locator("#rise").getAttribute("d")).toBe("M760 540V60");
    expect(await frame.locator("#high").textContent()).toBe("4 m");
    await clickOn(frame, ".controls label", 0.02);
    expect(await selections()).toEqual([]);
  });
  it("an option opens its reason, one after the other, without a script", async () => {
    const { frame } = await show(SHORT.check_question);
    await clickOn(frame, "details:nth-child(1) summary");
    expect(await frame.locator("details:nth-child(1) p").isVisible()).toBe(true);
    await clickOn(frame, "details:nth-child(2) summary");
    expect(await frame.locator("details[open]").count()).toBe(1);
    expect(await frame.locator("details:nth-child(2) p").isVisible()).toBe(true);
    expect(await selections()).toEqual([]);
    // The reason itself is text like any other.
    await clickOn(frame, "details:nth-child(2) p", 0.1, 0.3);
    expect((await selections())[0]!.text).toMatch(/^Yes\. Boiling water/);
  });
  it.each([
    ["a click listener", '<div id="x">Press</div>', "x.addEventListener('click',()=>window.hits=1)"],
    ["an onclick attribute", '<div id="x" onclick="window.hits=1">Press</div>', ""],
    ["an onclick property", '<div id="x">Press</div>', "x.onclick=()=>window.hits=1"],
    ["a pointer cursor and a listener on the document", '<div id="x" style="cursor:pointer">Press</div>', "document.addEventListener('click',()=>window.hits=1)"],
    ["a button with markup inside", '<button id="x"><b><i>Press</i></b></button>', "x.onclick=()=>window.hits=1"],
    ["a shape in a drawing", '<svg viewBox="0 0 100 40" style="width:400px"><rect id="x" width="100" height="40"/></svg>', "x.addEventListener('pointerdown',()=>window.hits=1)"],
    ["a canvas", '<canvas id="x" width="300" height="100"></canvas>', "x.onclick=()=>window.hits=1"],
  ])("leaves it alone: %s", async (_, html, script) => {
    const { frame } = await show(slide("concept_bullets", html, { after: `<script>const x=document.getElementById('x');${script}</script>` }));
    await clickOn(frame, "#x", 0.5);
    expect(await selections()).toEqual([]);
    expect(await frame.evaluate(() => (window as unknown as { hits: number }).hits)).toBe(1);
  });
  it("a listener on the whole slide doesn't switch pointing off", async () => {
    const { frame } = await show(slide("concept_bullets", "<p>Point at me</p>", { after: "<script>document.querySelector('section').addEventListener('click',()=>{})</script>" }));
    await clickOn(frame, ".body p", 0.05);
    expect((await selections())[0]!.text).toBe("Point at me");
  });
  it("a link stays where it is, and its text can be picked", async () => {
    const { frame } = await show(slide("concept_bullets", `<p>Read <a href="${outsideUrl}/link">the recipe</a>.</p>`));
    await clickOn(frame, "a");
    expect((await selections())[0]!.text).toBe("Read the recipe.");
    expect(arrived).toEqual([]);
  });
});

describe("keys", () => {
  it("come out of the slide, except the ones a control needs", async () => {
    const { frame } = await show(slide("concept_bullets", '<p>Words</p><input type="range" id="r" min="0" max="10" value="5"><input id="t"><button id="b">Go</button>'));
    const b = await boxOf(frame, ".body p");
    await page.mouse.click(...at(b.x + 10, b.y + 20)); // on text, so the frame takes the focus
    for (const k of ["ArrowRight", "ArrowLeft", "ArrowUp", "Escape", "t", "/", "Shift+ArrowRight", "Control+c", "Tab"]) await page.keyboard.press(k);
    expect(await keys()).toEqual(["ArrowRight", "ArrowLeft", "ArrowUp", "Escape", "t", "/"]);

    await frame.locator("#r").focus();
    for (const k of ["ArrowRight", "ArrowRight", "t"]) await page.keyboard.press(k);
    expect(await keys()).toEqual(["t"]);
    expect(await frame.locator("#r").inputValue()).toBe("7");

    await frame.locator("#t").focus();
    await page.keyboard.type("t/c");
    await page.keyboard.press("ArrowLeft");
    expect(await keys()).toEqual([]);
    expect(await frame.locator("#t").inputValue()).toBe("t/c");

    await frame.locator("#b").focus();
    for (const k of ["Enter", " ", "ArrowRight"]) await page.keyboard.press(k);
    expect(await keys()).toEqual(["ArrowRight"]);
  });
  it("work again after a click on empty space takes the focus off a slider", async () => {
    const { frame } = await show(slide("concept_bullets", '<input type="range" id="r" min="0" max="10" value="5">'));
    await frame.locator("#r").focus();
    await page.mouse.click(...at(1700, 1000));
    await page.keyboard.press("ArrowRight");
    expect(await frame.locator("#r").inputValue()).toBe("5");
  });
});

describe("a slide converted from PowerPoint", () => {
  // Boxes placed by coordinates, each run of text in its own nested spans, shapes drawn as separate svgs behind the text.
  const run = (t: string, style = "") => `<span class="r"><span style="font-size:36px;${style}"><span>${t}</span></span></span>`;
  const box = (l: number, t: number, w: number, h: number, inner: string) => `<div class="shape" style="position:absolute;left:${l}px;top:${t}px;width:${w}px;height:${h}px;display:flex;flex-direction:column"><div class="content">${inner}</div></div>`;
  const pptx = `<!doctype html><html><head><style>body{font-family:Arial}.p{margin:0;display:block}.r{display:inline-block;white-space:pre-wrap}</style></head><body><div class="slide" style="position:relative;width:1920px;height:1080px;overflow:hidden;background:#fff">
    <svg style="position:absolute;left:0;top:0" width="1920" height="1080"><rect width="1920" height="1080" fill="#eef"/></svg>
    ${box(120, 80, 1600, 120, `<div class="p">${run("Photosynthesis ", "font-weight:700")}${run("in one picture")}</div>`)}
    ${box(120, 300, 800, 400, `<div class="p">${run("Light hits the leaf")}</div><div class="p">${run("Water comes up ")}${run("from the roots", "color:red")}</div>`)}
    <svg style="position:absolute;left:1100px;top:300px" width="600" height="300"><rect width="600" height="300" rx="20" fill="#9c9"/></svg>
    ${box(1150, 400, 500, 80, `<div class="p">${run("Sugar is stored")}</div>`)}
    <img alt="A leaf" style="position:absolute;left:1100px;top:700px;width:300px;height:200px" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='3' height='2'%3E%3Crect width='3' height='2' fill='green'/%3E%3C/svg%3E">
  </div></body></html>`;

  it("picks paragraphs, shapes and pictures, and not the background", async () => {
    const { frame, report } = await show(pptx, { source: "upload" });
    expect(report).toMatchObject({ ok: true });
    const pick = async (x: number, y: number) => { await page.mouse.click(...at(x, y)); return (await selections())[0]?.text ?? null; };
    expect(await pick(160, 105)).toBe("Photosynthesis in one picture");
    const second = await boxOf(frame, ".shape:nth-of-type(2) .p:nth-child(2)");
    expect(await pick(second.x + 40, second.y + second.h / 2)).toBe("Water comes up from the roots");
    expect(await pick(1120, 580)).toBe("Sugar is stored"); // the shape behind the text
    expect(await pick(1250, 800)).toBe("A leaf");
    expect(await pick(900, 950)).toBe(null);
  });
  it("reads a box and a text selection across shapes", async () => {
    await show(pptx, { source: "upload" });
    await drag([60, 260], [940, 480]);
    expect((await selections())[0]).toMatchObject({ kind: "region", text: "Light hits the leaf\nWater comes up from the roots" });
    await drag([124, 322], [420, 365]);
    const [s] = await selections();
    expect(s!.kind).toBe("text");
    expect(s!.text).toMatch(/^Light hits the leaf\nWater/);
  });
});

describe("hidden frames", () => {
  it.each([
    ["see-through", "width:1280px;height:720px;opacity:0"],
    ["invisible", "width:1280px;height:720px;visibility:hidden"],
    ["off the screen", "width:1280px;height:720px;position:absolute;left:-5000px"],
    ["a single pixel", "width:1px;height:1px;overflow:hidden;position:absolute"],
  ])("still report, with the same verdict: %s", async (_, box) => {
    expect((await show(SHORT.worked_example, { interactive: false }, box)).report).toMatchObject({ ok: true });
    const bad = await show(filled(3).comparison, { interactive: false }, box);
    expect(messages(bad.report)).toContain("too much on the slide");
  });
});
