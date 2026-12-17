// The course map, breadcrumbs and end bar in a real browser: keyboard, focus and scrolling.
import type { Browser, Page } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Harness } from "./harness/main";
import { launch, startHarness } from "./harness/server";
import { SESSION } from "./harness/session";

type Win = Window & { harness: Harness };
let harness: Awaited<ReturnType<typeof startHarness>>;
let browser: Browser;
let page: Page;

beforeAll(async () => {
  harness = await startHarness();
  browser = await launch();
  page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
  await page.goto(harness.url);
  await page.waitForFunction(() => "harness" in window);
}, 60_000);
afterAll(async () => {
  await browser?.close();
  await harness?.close();
});

const show = async (id: string, open = true) => {
  await page.evaluate(([nodes, id, open]) => (window as unknown as Win).harness.tree(nodes, id, open), [SESSION, id, open] as const);
  await page.waitForTimeout(250); // the drawer slides in
};
const focused = () => page.evaluate(() => document.activeElement?.getAttribute("data-node") ?? document.activeElement?.tagName);
const jumps = () => page.evaluate(() => (window as unknown as Win).harness.jumps.splice(0));
const current = () => page.locator('[role=treeitem][aria-current="page"]');
const press = async (...keys: string[]) => { for (const k of keys) await page.keyboard.press(k); };

describe("TreeDrawer", () => {
  beforeEach(async () => {
    await page.evaluate(() => { (window as unknown as Win).harness.clear(); (window as unknown as Win).harness.jumps.length = 0; });
    await expect.poll(() => page.getByRole("treeitem").count()).toBe(0); // or the next map is still the last one, with its focus
  });

  it("opens on the current slide, however far down it is", async () => {
    for (const id of ["t1", "4b2a1", "t31", "48a"]) {
      await show(id, false);
      await show(id);
      expect(await focused()).toBe(id);
      await expect.poll(() => current().evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 60 && r.bottom <= innerHeight; })).toBe(true);
    }
  });
  it("is read out as a tree: level, position, what each row says", async () => {
    await show("4b");
    expect(await page.getByRole("tree", { name: "Course map" }).count()).toBe(1);
    expect(await page.getByRole("treeitem").count()).toBe(SESSION.length);
    const row = current();
    expect(await row.evaluate((el) => [...el.attributes].filter((a) => /^aria/.test(a.name)).map((a) => `${a.name}=${a.value}`).sort())).toEqual(
      ["aria-current=page", "aria-expanded=true", "aria-level=2", "aria-posinset=2", "aria-selected=true", "aria-setsize=3"]);
    expect(await row.innerText()).toMatch(/4\.b\s*Picture it: [\s\S]*1 answer/);
    expect(await page.locator('[data-node="4c"]').innerText()).toContain("Building");
    expect(await page.locator('[data-node="9b"]').innerText()).toContain("Didn't work");
  });
  it("walks with the arrow keys and keeps them from the deck", async () => {
    await show("t4");
    await page.evaluate(() => { const w = window as unknown as { leaked: string[] }; w.leaked = []; window.addEventListener("keydown", (e) => w.leaked.push(e.key)); });
    await press("ArrowDown", "ArrowDown", "ArrowRight", "ArrowDown");
    expect(await focused()).toBe("4b2");
    await press("ArrowLeft");
    expect(await focused()).toBe("4b");
    await press("ArrowLeft", "ArrowLeft"); // the second one has nowhere to go
    expect(await focused()).toBe("t4");
    await press("End");
    expect(await focused()).toBe("48a");
    await press("ArrowDown", "Home", "ArrowUp");
    expect(await focused()).toBe("t1");
    await press("3", "1");
    expect(await focused()).toBe("t31");
    await press("t");
    expect(await page.evaluate(() => (window as unknown as { leaked: string[] }).leaked)).toEqual(["t"]);
  });
  it("jumps with Enter, Space and a click, and focus follows the deck", async () => {
    await show("t4");
    await press("ArrowDown", "Enter");
    expect(await jumps()).toEqual(["4a"]);
    expect(await current().getAttribute("data-node")).toBe("4a");
    await press("ArrowDown", " ");
    expect(await jumps()).toEqual(["4b"]);
    await page.locator('[data-node="t2"]').click();
    expect(await jumps()).toEqual(["t2"]);
    expect(await focused()).toBe("t2");
    await show("t9"); // the deck moved by itself
    expect(await focused()).toBe("t9");
    expect(await page.locator('[role=treeitem][tabindex="0"]').count()).toBe(1);
  });
  it("gives the focus back when it closes, and can't be reached while closed", async () => {
    await show("4b", false);
    await page.getByRole("button", { name: "Slide 4" }).focus();
    await show("4b");
    expect(await focused()).toBe("4b");
    await press("Escape");
    await page.waitForTimeout(250);
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Slide 4");
    for (let i = 0; i < 8; i++) {
      await press("Tab");
      expect(await page.evaluate(() => document.querySelector("aside")!.contains(document.activeElement))).toBe(false);
    }
  });
});

describe("Breadcrumbs and BranchEndBar", () => {
  it("show the path and jump to any part of it", async () => {
    await show("4b2", false);
    expect((await page.getByRole("navigation").innerText()).replace(/\s+/g, " ")).toBe("Slide 4 › 4.b › 4.b.2");
    await page.getByRole("button", { name: "4.b", exact: true }).click();
    expect(await jumps()).toEqual(["4b"]);
  });
  it("offer the way out at the end of a branch, and nothing elsewhere", async () => {
    const buttons = async (id: string) => { await show(id, false); return page.getByRole("button", { name: /^(Back|Continue)/ }).allInnerTexts(); };
    expect(await buttons("4a")).toEqual([]);
    expect(await buttons("t4")).toEqual([]);
    expect(await buttons("4c")).toEqual(["Back to slide 4", "Continue to slide 5"]);
    expect(await buttons("4b2")).toEqual(["Back to slide 4.b", "Continue to slide 4.c"]);
    expect(await buttons("48a")).toEqual(["Back to slide 48"]);
    await show("4c", false);
    await page.getByRole("button", { name: "Continue to slide 5" }).click();
    expect(await jumps()).toEqual(["t5"]);
  });
});
