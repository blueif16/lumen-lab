// Scenes in a real browser: they pass the check every slide goes through, the steps move the drawing, and the companion can
// name, point at and go to what is on them.
import type { Browser, Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { SCENES, slideOf } from "../../app/design/scenes/examples";
import type { FrameReport, SlideFrameProps } from "../../lib/types";
import type { Harness } from "./harness/main";
import { DECKS } from "./harness/samples";
import { launch, startHarness } from "./harness/server";

type Win = Window & { harness: Harness };
vi.setConfig({ testTimeout: 60_000 });

let harness: Awaited<ReturnType<typeof startHarness>>;
let browser: Browser;
let page: Page;
beforeAll(async () => {
  harness = await startHarness();
  browser = await launch();
  page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(harness.url);
  await page.waitForFunction(() => "harness" in window);
}, 60_000);
afterAll(async () => {
  await browser?.close();
  await harness?.close();
});

const slide = (id: string) => slideOf(SCENES.find((s) => s.id === id)!);
const frame = (p = page) => p.frames().find((f) => f !== p.mainFrame())!;
async function show(html: string, props: Partial<SlideFrameProps> = {}, p = page): Promise<FrameReport> {
  await p.evaluate(([html, props]) => (window as unknown as Win).harness.frame({ ...props, html }), [html, props] as const);
  await p.waitForFunction(() => (window as unknown as Win).harness.reports.length > 0, undefined, { timeout: 20_000 });
  return p.evaluate(() => (window as unknown as Win).harness.reports[0]);
}
/** With the mouse, where the student would click: the frame is scaled down, which locator.click() doesn't take into account. */
async function click(step: number) {
  const [x, y] = await frame().evaluate((i) => { const r = document.querySelectorAll(".scene-steps > li")[i - 1].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, step);
  await page.mouse.click((x * 1280) / 1920, (y * 1280) / 1920);
}
/** What is drawn now, which step is on, and what stands back. */
const now = (p = page) => frame(p).evaluate(() => ({
  on: [...document.querySelectorAll(".scene-steps > li")].findIndex((li) => li.classList.contains("on")) + 1,
  drawn: document.querySelector(".scene-view > svg")!.innerHTML,
  labels: [...document.querySelectorAll(".scene-over .scene-label")].map((l) => l.textContent),
  dim: [...document.querySelectorAll(".scene-over .scene-label.dim")].map((l) => l.textContent),
}));
/** Waits until this step is on and nothing has moved for a while. */
async function settled(step: number, p = page) {
  await frame(p).evaluate(() => Object.assign(window, { was: "", same: 0 }));
  await frame(p).waitForFunction((step) => {
    const w = window as unknown as { was: string; same: number };
    const html = document.querySelector(".scene-view")!.innerHTML;
    w.same = html === w.was ? w.same + 1 : 0;
    w.was = html;
    return [...document.querySelectorAll(".scene-steps > li")].findIndex((li) => li.classList.contains("on")) + 1 === step && w.same > 12;
  }, step, { polling: 40, timeout: 15_000 });
}

describe("scenes in the browser", () => {
  it.each([["light", 0], ["dark", 1], ["loud", 2]] as const)("pass the layout check on a %s deck", async (deck, third) => {
    // Every scene on one deck each, a third of them at a time.
    for (const s of SCENES.filter((_, i) => i % 3 === third)) {
      const report = await show(slideOf(s), { tokens: DECKS[deck] });
      expect(report.issues, `${s.id} on ${deck}`).toEqual([]);
    }
  });
  it("move from step to step at a tap or a key, change only what the step changes, and go back to the whole", async () => {
    await show(slide("slope"));
    const whole = await now();
    expect(whole).toMatchObject({ on: 0, dim: [] });
    await click(2);
    await settled(2);
    const pulls = await now();
    expect(pulls.labels).toEqual(expect.arrayContaining([expect.stringContaining("49")]));
    expect(pulls.drawn).not.toBe(whole.drawn);
    await frame().locator(".scene-steps > li").nth(3).press("Enter");
    await settled(4);
    expect((await now()).drawn).not.toBe(pulls.drawn);
    await click(4);
    await settled(0);
    expect(await now()).toEqual(whole);
  });
  it("show the numbers of a step the way there, too", async () => {
    await show(slide("light-water"));
    await click(1);
    await settled(1);
    await click(3);
    const seen = new Set<string>();
    for (let i = 0; i < 12; i++) { for (const l of (await now()).labels) if (l?.endsWith("°")) seen.add(l); await page.waitForTimeout(60); }
    await settled(3);
    expect((await now()).labels).toEqual(expect.arrayContaining(["75°", "47°"]));
    expect([...seen].some((l) => { const n = parseFloat(l); return n > 3 && n < 72 && n !== 47; }), [...seen].join()).toBe(true);
  });
  it("list their parts and their steps for the companion, who can go to a step by its words", async () => {
    await page.evaluate(() => { (window as unknown as { heard: unknown[] }).heard = []; window.addEventListener("message", (e) => { if (e.data?.type === "targets") (window as unknown as { heard: unknown[] }).heard.push(e.data.targets); }); });
    await show(slide("pulley"));
    const ask = async () => {
      await page.evaluate(() => (document.querySelector("iframe") as HTMLIFrameElement).contentWindow!.postMessage({ type: "targets", id: "t1" }, "*"));
      await page.waitForFunction(() => (window as unknown as { heard: unknown[] }).heard.length > 0);
      return page.evaluate(() => (window as unknown as { heard: { kind: string; text: string }[][] }).heard.at(-1)!);
    };
    const targets = await ask();
    expect(targets.map((t) => t.text).join("\n")).toMatch(/Sack 240 N[\s\S]*Your pull 120 N/);
    const four = targets.find((t) => t.text.startsWith("Four ropes"))!;
    expect(four.kind).toBe("control");
    await page.evaluate((text) => (document.querySelector("iframe") as HTMLIFrameElement).contentWindow!.postMessage({ type: "point", text }, "*"), four.text);
    await settled(3);
    expect((await now()).labels.join()).toContain("60 N");
  });
  it("stand still where the slide can't be operated, with everything in the picture, and can be kept without a script", async () => {
    await show(slide("same-fraction"), { interactive: false });
    const still = await now();
    expect(still.labels).toEqual(expect.arrayContaining(["1/2", "2/4", "4/8"]));
    expect(await frame().locator(".scene-steps > li[tabindex]").count()).toBe(0);
    const kept = await page.evaluate(() => (window as unknown as Win).harness.snapshot([0, 0, 1, 1]));
    expect(kept!.html).toContain("4/8");
    expect(kept!.html).not.toContain('"draw"');
  });
  it("move for everyone, also where the computer asks for less movement", async () => {
    const calm = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: "reduce" });
    await calm.goto(harness.url);
    await calm.waitForFunction(() => "harness" in window);
    await show(slide("throw"), {}, calm);
    await frame(calm).waitForSelector(".scene-steps.live > li:nth-child(3)");
    const pictures = await frame(calm).evaluate(async () => {
      const seen = new Set<string>();
      (document.querySelectorAll(".scene-steps > li")[2] as HTMLElement).click();
      for (let i = 0; i < 10; i++) { await new Promise((r) => setTimeout(r, 60)); seen.add(document.querySelector(".scene-view > svg")!.innerHTML); }
      return seen.size;
    });
    expect(pictures).toBeGreaterThan(3);
    await calm.close();
  });
  it("leave the keys to the lesson after a click, and take a double click as one", async () => {
    await show(slide("pulley"));
    await frame().waitForSelector(".scene-steps.live");
    // The lesson hears a key itself while it has the keys, and from the slide after a click into it.
    await page.evaluate(() => {
      const w = window as unknown as { keys: string[] };
      w.keys = [];
      window.addEventListener("message", (e) => { if (e.data?.type === "key" && !e.data.up) w.keys.push(e.data.key); });
      window.addEventListener("keydown", (e) => w.keys.push(e.key));
    });
    await click(2);
    await settled(2);
    expect(await frame().evaluate(() => document.activeElement === document.body)).toBe(true);
    // Space and the arrows go on in the lesson, and don't take the step back.
    for (const key of [" ", "ArrowRight"]) await page.keyboard.press(key);
    await settled(2);
    expect(await page.evaluate(() => (window as unknown as { keys: string[] }).keys)).toEqual([" ", "ArrowRight"]);
    const [x, y] = await frame().evaluate(() => { const r = document.querySelectorAll(".scene-steps > li")[2].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    await page.mouse.dblclick((x * 1280) / 1920, (y * 1280) / 1920);
    await settled(3);
  });
  it("go on from where they are for someone who is quick, and are never without a drawing", async () => {
    await show(slide("light-water"));
    await frame().waitForSelector(".scene-steps.live");
    const seen = await frame().evaluate(async () => {
      const at = () => [...document.querySelectorAll(".scene-over .scene-label")].map((l) => l.textContent!).filter((t) => t.endsWith("°")).map(parseFloat);
      const step = (i: number) => (document.querySelectorAll(".scene-steps > li")[i - 1] as HTMLElement).click();
      const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
      step(1); await wait(1500);
      step(3); await wait(350);
      const before = Math.max(...at());
      step(1); await wait(50);
      return { before, after: Math.max(...at()) };
    });
    // On the way from 0 to 75 degrees it turns round where it is, and doesn't jump to 75 first.
    expect(seen.before).toBeLessThan(74);
    expect(seen.after).toBeLessThanOrEqual(seen.before + 3);
    await settled(1);

    // From 2 molecules to 4 the reaction isn't balanced on the way, and the drawing stays until it is.
    const text = JSON.stringify({ draw: "reaction", title: "Water from hydrogen and oxygen", from: [{ id: "h", n: 2, of: "H2" }, { id: "o", n: 1, of: "O2" }], to: [{ id: "w", n: 2, of: "H2O" }], steps: [{ name: "Two", line: "Two of them." }, { name: "Four", line: "Four of them.", set: { h: { n: 4 }, o: { n: 2 }, w: { n: 4 } } }, { name: "Two again", line: "And back.", set: { h: { n: 2 }, o: { n: 1 }, w: { n: 2 } } }] });
    const report = await show(slide("burning").replace(/(<script[^>]*class="scene"[^>]*>)[\s\S]*?(<\/script>)/, (_, open, close) => `${open}${text}${close}`));
    expect(report.issues).toEqual([]);
    await frame().waitForSelector(".scene-steps.live");
    const fewest = await frame().evaluate(async () => {
      (document.querySelectorAll(".scene-steps > li")[1] as HTMLElement).click();
      let least = Infinity;
      for (let i = 0; i < 40; i++) { least = Math.min(least, document.querySelectorAll(".scene-view > svg .atom-H").length); await new Promise((r) => setTimeout(r, 25)); }
      return least;
    });
    expect(fewest).toBeGreaterThanOrEqual(8);
    await settled(2);
  });
  it("say so when they can't be drawn, as any slide does", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const report = await show(slide("burning").replace('"n":2,"of":"H2O"', '"n":1,"of":"H2O"'));
    expect(report.ok).toBe(false);
    expect(report.issues.map((i) => i.message).join()).toMatch(/isn't balanced/);
  });
});
