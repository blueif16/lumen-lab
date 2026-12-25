// What the companion can point at, and what a tap lands on, in a real browser.
import { fileURLToPath } from "node:url";
import { type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PRINT } from "../../lib/slide-kit/messages";
import { CANVAS, MAX_TARGETS, type FrameTarget, type SlideFrameProps } from "../../lib/types";
import { player, solutionOf } from "./harness/player";
import { filled, GAMES, PICTURE, SHORT, slide, SLIDER } from "./harness/samples";
import { launch, startHarness } from "./harness/server";
import type { Bench } from "./targets.page";

type Win = Window & { bench: Bench };
const VIEW = { width: 1280, height: 720 };

let harness: Awaited<ReturnType<typeof startHarness>>;
let browser: Browser;
let page: Page;
const problems: string[] = [];

beforeAll(async () => {
  harness = await startHarness();
  browser = await launch();
  page = await browser.newPage({ viewport: VIEW });
  page.on("console", (m) => { if (m.text().startsWith("slide frame:")) problems.push(m.text()); });
  await page.goto(harness.url);
  await page.waitForFunction(() => "harness" in window);
  await page.addScriptTag({ type: "module", url: `/@fs${fileURLToPath(new URL("./targets.page.tsx", import.meta.url))}` });
  await page.waitForFunction(() => "bench" in window);
  await show(SHORT.concept_bullets);
}, 60_000);
afterAll(async () => {
  await browser?.close();
  await harness?.close();
  expect(problems).toEqual([]);
});

const bench = <T,>(get: (b: Bench) => T | Promise<T>) => page.evaluate(`(${get})(window.bench)`) as Promise<T>;
async function show(html: string, props: Partial<SlideFrameProps> = {}, withTap = true) {
  await page.evaluate(([html, props, withTap]) => (window as unknown as Win).bench.show({ ...props, html }, withTap), [html, props, withTap] as const);
  await page.waitForFunction(() => (window as unknown as Win).bench.reports > 0, undefined, { timeout: 4000 });
}
const list = async () => (await bench((b) => b.targets())) as FrameTarget[];
const targetsOf = async (html: string, props: Partial<SlideFrameProps> = {}) => {
  await show(html, props);
  return list();
};
const said = (list: FrameTarget[]) => list.map((t) => `${t.kind} ${t.text}`.trim());
const frameOf = () => page.frames().find((f) => f.parentFrame() === page.mainFrame() && f.url().startsWith("about:srcdoc"))!;
/** Where an element is on the slide, from 0 to 1. */
const boxOf = (selector: string, i = 0) => frameOf().locator(selector).nth(i).evaluate((el, [w, h]) => {
  const r = el.getBoundingClientRect();
  return [r.left / w, r.top / h, r.right / w, r.bottom / h];
}, [CANVAS.width, CANVAS.height]);
const tap = async (x: number, y: number) => {
  await page.mouse.click(x * VIEW.width, y * VIEW.height);
  await page.waitForTimeout(80);
  return bench((b) => b.taps.splice(0));
};
/** Clicks on an element where it lies on the page. */
const press = async (selector: string) => {
  const [x0, y0, x1, y1] = await boxOf(selector);
  return tap((x0 + x1) / 2, (y0 + y1) / 2);
};
const middle = ({ bbox: [x0, y0, x1, y1] }: FrameTarget) => [(x0 + x1) / 2, (y0 + y1) / 2] as const;
const whole = (body: string, css = "") => `<!doctype html><html><head><style>body{margin:0;width:1920px;height:1080px;font:32px Arial}${css}</style></head><body>${body}</body></html>`;

describe("the list", () => {
  it("a drawing of boxes and arrows: the title, each box, each arrow with its ends", async () => {
    const t = await targetsOf(SHORT.concept_diagram);
    expect(t[0]).toMatchObject({ n: 1, kind: "title", text: "How rain reaches the garden" });
    const boxes = await frameOf().locator(".flow .box").count();
    const arrows = await frameOf().locator(".flow .arrows > li").count();
    expect(t.filter((x) => x.kind === "box").length).toBeGreaterThanOrEqual(boxes);
    const named = t.filter((x) => x.kind === "arrow");
    expect(named).toHaveLength(arrows);
    for (const a of named) expect(a.text).toContain(" → ");
    // The place is the box on the slide.
    const real = await boxOf(".flow .box");
    const first = t.find((x) => x.kind === "box")!;
    first.bbox.forEach((v, i) => expect(v).toBeCloseTo(real[i], 2));
  });

  it("a picture: the whole of it, its boxes, and the labels that stand on their own", async () => {
    const t = await targetsOf(PICTURE);
    expect(t.filter((x) => x.kind === "figure")).toHaveLength(1);
    const texts = await frameOf().locator(".body svg text").allTextContents();
    const all = said(t).join("\n");
    for (const text of texts) expect(all).toContain(text.replace(/\s+/g, " ").trim());
  });

  it("a question: its options by their first line, without what they say once opened", async () => {
    const t = await targetsOf(SHORT.check_question);
    const summaries = await frameOf().locator(".options summary").allInnerTexts();
    expect(t.filter((x) => x.kind === "option").map((x) => x.text)).toEqual(summaries.map((s) => s.replace(/\s+/g, " ").trim()));
    const answers = await frameOf().locator(".options details > p").allTextContents();
    for (const a of answers) expect(said(t).join("\n")).not.toContain(a.trim().slice(0, 30));
  });

  it("a slider is a control", async () => {
    const t = await targetsOf(SLIDER);
    expect(t.filter((x) => x.kind === "control")).toHaveLength(1);
  });

  it.each(Object.entries({ ...SHORT, PICTURE, SLIDER, ...Object.fromEntries(Object.entries(filled(1)).map(([k, v]) => [`full ${k}`, v])) }))("%s: numbered from 1, on the slide, in reading order, and the same each time", async (_, html) => {
    const t = await targetsOf(html);
    expect(t.map((x) => x.n)).toEqual(t.map((_, i) => i + 1));
    expect(t.length).toBeGreaterThan(2);
    for (const { bbox: [x0, y0, x1, y1] } of t) expect(x0 >= 0 && y0 >= 0 && x1 <= 1 && y1 <= 1 && x1 > x0 && y1 > y0).toBe(true);
    expect(t.filter((x) => x.kind === "title")).toHaveLength(1);
    expect(t.every((x) => x.text.length <= 160)).toBe(true);
    expect(await list()).toEqual(t);
    expect(await targetsOf(html)).toEqual(t);
  });

  it("the same in a frame that's hidden behind the current slide", async () => {
    const t = await targetsOf(SHORT.concept_diagram);
    expect(await targetsOf(SHORT.concept_diagram, { interactive: false })).toEqual(t);
  });

  it("never too many: single labels are left out before boxes and paragraphs", async () => {
    const labels = Array.from({ length: 120 }, (_, i) => `<text x="${20 + (i % 12) * 90}" y="${30 + Math.floor(i / 12) * 40}">L${i}</text>`).join("");
    const paragraphs = Array.from({ length: 20 }, (_, i) => `<p style="position:absolute;margin:0;left:1250px;top:${i * 50}px">Paragraph ${i}</p>`).join("");
    const t = await targetsOf(whole(`<h1>Many</h1><svg width="1200" height="800" viewBox="0 0 1200 800">${labels}</svg>${paragraphs}`), { source: "upload" });
    expect(t).toHaveLength(MAX_TARGETS);
    expect(t.filter((x) => x.text.startsWith("Paragraph"))).toHaveLength(20);
    expect(t.filter((x) => x.kind === "label").map((x) => x.text)).toEqual(Array.from({ length: MAX_TARGETS - 22 }, (_, i) => `L${i}`));
  });

  it("a teacher's slide: paragraphs, pictures, cards and cells, but no decoration and nothing that's hidden", async () => {
    const t = await targetsOf(whole(`
      <h1>Pumps</h1>
      <img aria-hidden="true" style="position:absolute;left:0;top:0;width:1920px;height:20px" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
      <p>A pump <b>pushes</b> water.</p><p style="display:none">Secret</p><p style="opacity:0">Faded</p>
      <div class="card"><h3>Cost</h3><p>About 40 euros</p></div><div class="card">Alone</div>
      <img alt="A hand pump" width="400" height="300" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
      <table><tr><td>Tap</td><td>Pipe</td></tr></table><p>— · —</p>`, ".card{background:#eef;width:400px;padding:20px}"), { source: "upload" });
    expect(said(t)).toEqual(["title Pumps", "text A pump pushes water.", "box Cost About 40 euros", "text Cost", "text About 40 euros", "box Alone", "figure A hand pump", "text Tap", "text Pipe"]);
  });

  it("a title without its own mark: the largest short text near the top, and none where everything looks the same", async () => {
    const t = await targetsOf(whole('<p>Chapter 2</p><div style="font-size:60px">How pumps work</div><p>One pushes.</p><p>One pulls.</p>'), { source: "upload" });
    expect(said(t)).toEqual(["title How pumps work", "text Chapter 2", "text One pushes.", "text One pulls."]);
    expect(said(await targetsOf(whole("<p>One</p><p>Two</p>"), { source: "upload" }))).toEqual(["text One", "text Two"]);
  });

  it("a label written over two lines with <br> keeps its words apart", async () => {
    const t = await targetsOf(whole(`<h1>Four chambers</h1>
      <span style="position:absolute;left:300px;top:320px">Right<br>atrium</span><p style="position:absolute;left:300px;top:600px">Left<br>ventricle wall</p>`), { source: "upload" });
    expect(said(t)).toEqual(["title Four chambers", "text Right atrium", "text Left ventricle wall"]);
  });

  it("a slide from PowerPoint goes by its own reading order", async () => {
    const part = (read: number, kind: string, text: string, y: number) => `<div data-le-kind="${kind}" data-le-read="${read}" style="position:absolute;left:100px;top:${y}px;width:800px"><p>${text}</p></div>`;
    const t = await targetsOf(whole(part(3, "shape", "Second", 600) + part(1, "title", "The title", 50) + part(2, "shape", "First", 300)), { source: "upload" });
    expect(said(t)).toEqual(["title The title", "text First", "text Second"]);
  });

  it("a card that a slide names itself", async () => {
    const t = await targetsOf(slide("game", '<div data-target="card" style="width:300px;height:80px"><b>Yeast</b><p>A fungus</p></div><div data-target="nonsense">Plain</div>'));
    expect(said(t)).toContain("card Yeast A fungus");
    expect(said(t).filter((x) => x.includes("fungus"))).toHaveLength(1);
  });

  describe("a quiz or a game", () => {
    const { tap: play, place } = player(() => page);
    const of = (t: FrameTarget[], kind: string) => t.filter((x) => x.kind === kind).map((x) => x.text);

    it.each(Object.entries(GAMES))("%s: what can be pointed at, and not where it belongs", async (name, html) => {
      const t = await targetsOf(html);
      const right = solutionOf(html);
      const kind = name === "pop_quiz" ? "option" : "card";
      if (name === "game_guess") { // a scale for each question, and no answer anywhere
        expect(of(t, "text").join(" ") + of(t, "control").join(" ")).toContain("How long does sunlight take to reach us?");
        return expect(t.map((x) => x.text).join(" ")).not.toMatch(/8 minutes|71 %/);
      }
      expect(of(t, kind).length).toBeGreaterThan(1);
      if (name !== "pop_quiz") for (const { card } of right) expect(of(t, "card")).toContain(card);
      // Everything else on the slide keeps quiet about the cards, also the sizes of places and the ends of arrows.
      if (name === "game_label" || name === "game_gap" || name === "game_order") {
        for (const { card } of right) for (const x of t) if (!["card", "title"].includes(x.kind)) expect(` ${x.text} `).not.toContain(` ${card} `);
      }
      if (name === "game_label") expect(of(t, "arrow").some((x) => /\b1\b/.test(x))).toBe(true);
      if (name === "game_sort") expect(of(t, "text")).not.toContain(of(t, "box")[0]);
      if (name === "game_gap") expect(of(t, "text").filter((x) => x.includes("___"))).toHaveLength(2);
    });

    it("a card that's been put in its place is found there", async () => {
      const html = GAMES.game_order;
      const before = await targetsOf(html);
      const { card, place: to } = solutionOf(html)[0];
      await place(card, to);
      await expect.poll(() => bench((b) => b.plays)).toEqual([{ item: card, right: true, tries: 1, got: 1, total: 4, done: false }]);
      await expect.poll(() => bench((b) => b.moved.length)).toBeGreaterThan(0);
      await page.waitForTimeout(900);
      const now = (await bench((b) => b.moved.at(-1))) as FrameTarget[];
      const spot = before.find((x) => x.kind === "box" && x.text === String(to + 1))!;
      now.find((x) => x.text === card)!.bbox.forEach((v, i) => expect(v).toBeCloseTo(spot.bbox[i], 1));
      expect(await list()).toEqual(now);
    });

    it("pressing a card is the game's, and beside the cards it's a tap", async () => {
      await show(GAMES.game_order);
      await play(solutionOf(GAMES.game_order)[0].card);
      expect(await bench((b) => b.taps)).toEqual([]);
      expect(await bench((b) => b.touches)).toBe(1);
      expect(await tap(0.003, 0.995)).toEqual([{ selection: null, n: null }]);
    });
  });

  it("says so when things have moved, and only then", async () => {
    await targetsOf(slide("game", '<p id="a" style="width:400px">One</p><button id="b">Go</button>', { after: '<script>document.getElementById("b").onclick = () => { document.getElementById("a").textContent = "Two"; };</script>' }));
    await page.waitForTimeout(700);
    expect(await bench((b) => b.moved.length)).toBe(0);
    await press("#b");
    await expect.poll(() => bench((b) => b.moved.length)).toBe(1);
    expect(said((await bench((b) => b.moved[0])) as FrameTarget[])).toContain("text Two");
    expect(await bench((b) => b.touches)).toBe(1);
  });
});

describe("a tap", () => {
  it("has the number of what's under it, and what the student would be asking about", async () => {
    const t = await targetsOf(SHORT.concept_diagram);
    const box = t.filter((x) => x.kind === "box").sort((a, b) => a.bbox[0] - b.bbox[0])[0];
    const [got, ...more] = await tap(...middle(box));
    expect(more).toEqual([]);
    expect(got.n).toBe(box.n);
    expect(got.selection).toMatchObject({ kind: "region" });
  });

  it("finds each thing at its own middle, unless something smaller lies there", async () => {
    for (const html of [SHORT.concept_diagram, PICTURE, SHORT.concept_bullets]) {
      const t = await targetsOf(html);
      for (const x of t) {
        const at = middle(x);
        const [{ n }] = await tap(...at);
        const hit = t.find((y) => y.n === n)!;
        const size = ({ bbox: [x0, y0, x1, y1] }: FrameTarget) => (x1 - x0) * (y1 - y0);
        expect(hit, `${x.kind} ${x.text}`).toBeDefined();
        expect(size(hit)).toBeLessThanOrEqual(size(x) + 1e-9);
      }
    }
  });

  it("beside everything: no number and nothing to ask about", async () => {
    await show(SHORT.concept_bullets);
    expect(await tap(0.003, 0.995)).toEqual([{ selection: null, n: null }]);
  });

  it("comes to onSelect as before when nobody listens for taps", async () => {
    await show(SHORT.concept_bullets, {}, false);
    await page.mouse.click(0.003 * VIEW.width, 0.995 * VIEW.height);
    await expect.poll(() => bench((b) => b.selections)).toEqual([null]);
  });

  it("on the slide's own control is the control's", async () => {
    await show(SHORT.check_question);
    expect(await press(".options summary")).toEqual([]);
    expect(await bench((b) => b.touches)).toBe(1);
    expect(await frameOf().locator(".options details[open]").count()).toBe(1);
  });
});

describe("messages from a slide", () => {
  it("a key that's held down says so", async () => {
    await show(SHORT.concept_bullets);
    const [x, y0, , y1] = await boxOf("h1");
    await tap(x + 0.01, (y0 + y1) / 2); // on a word, so the frame has the focus
    await page.keyboard.down("ArrowRight");
    await page.keyboard.down("ArrowRight");
    await page.keyboard.up("ArrowRight");
    await expect.poll(() => bench((b) => b.keys)).toEqual([["ArrowRight", false], ["ArrowRight", true]]);
  });
});

describe("the print: where the slide has something on it", () => {
  /** Is there something within this box, from 0 to 1? */
  const has = (print: string, [x0, y0, x1, y1]: number[]) => {
    for (let y = Math.ceil(y0 * PRINT.rows); y < Math.floor(y1 * PRINT.rows); y++) for (let x = Math.ceil(x0 * PRINT.columns); x < Math.floor(x1 * PRINT.columns); x++) if (print[y * PRINT.columns + x] === "1") return true;
    return false;
  };
  const printOf = async (html: string) => { await show(html); await list(); return bench((b) => b.prints.at(-1)!); };

  it("lines, bars, pictures and words, but not the air between them", async () => {
    const print = await printOf(whole(`<h1 style="position:absolute;left:96px;top:54px;width:1700px;margin:0;font-size:64px">One line</h1>
      <svg style="position:absolute;left:0;top:216px" width="1920" height="648"><path d="M192 540 L960 108" stroke="black" fill="none"/><rect x="1152" y="216" width="96" height="324"/><rect x="960" y="20" width="900" height="600" fill="#eee"/><path d="M0 600H1900" stroke="none" fill="none"/></svg>
      <div style="position:absolute;left:1500px;top:950px;width:200px;height:60px;background:teal"></div>`));
    expect(has(print, [0.05, 0.05, 0.15, 0.11])).toBe(true); // the words of the title
    expect(has(print, [0.4, 0.05, 0.9, 0.11])).toBe(false); // its box goes on, its words don't
    expect(has(print, [0.28, 0.46, 0.34, 0.54])).toBe(true); // on the line
    expect(has(print, [0.12, 0.25, 0.25, 0.4])).toBe(false); // beside it, in the box around it
    expect(has(print, [0.61, 0.45, 0.64, 0.6])).toBe(true); // a bar
    expect(has(print, [0.7, 0.3, 0.9, 0.7])).toBe(false); // the panel the bar stands on
    expect(has(print, [0.79, 0.89, 0.88, 0.93])).toBe(true); // a filled box without words
    expect(has(print, [0.1, 0.74, 0.45, 0.78])).toBe(false); // a line nobody can see
  });

  it("is sent again when the slide changes, and the page that asks again gets it again", async () => {
    await printOf(whole('<p style="margin:60px">Words</p><div id="later" style="position:absolute;left:900px;top:700px;width:300px;height:200px"></div>'));
    const before = await bench((b) => b.prints.length);
    await list();
    expect(await bench((b) => b.prints.length)).toBe(before + 1);
    await frameOf().evaluate(() => { document.getElementById("later")!.style.background = "teal"; });
    await page.waitForFunction((n) => (window as unknown as Win).bench.prints.length > n, before + 1, { timeout: 3000 });
    expect(has(await bench((b) => b.prints.at(-1)!), [0.48, 0.66, 0.6, 0.8])).toBe(true);
  });

  it("a question asked while the slide is still loading is answered all the same", async () => {
    const found = await page.evaluate(async (html) => {
      const { bench } = window as unknown as Win;
      const before = document.querySelector("iframe");
      bench.show({ html });
      while (document.querySelector("iframe") === before || !document.querySelector("iframe")) await new Promise((done) => setTimeout(done));
      if (bench.reports) throw new Error("It has loaded already, so this shows nothing.");
      return bench.targets();
    }, SHORT.concept_diagram);
    expect(found?.length).toBeGreaterThan(3);
  });

  it("a question to a slide that's taken off the page ends at once, so the next frame can be asked", async () => {
    const waited = await page.evaluate(async ([first, second]) => {
      const { bench } = window as unknown as Win;
      const before = document.querySelector("iframe");
      bench.show({ html: first });
      while (document.querySelector("iframe") === before || !document.querySelector("iframe")) await new Promise((done) => setTimeout(done));
      const answer = bench.targets();
      const t0 = performance.now();
      bench.show({ html: second });
      return { answer: await answer, ms: performance.now() - t0 };
    }, [SHORT.concept_diagram, SHORT.concept_bullets]);
    expect(waited.answer).toBe(null);
    expect(waited.ms).toBeLessThan(1500);
  });
});
