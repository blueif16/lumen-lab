// Plays the quizzes and games in the harness with real input, the way a student would.
import type { Frame, Page } from "playwright";
import { CANVAS } from "../../../lib/types";

const strip = (html: string) => html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const tags = (html: string, tag: string) => [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "g"))].map((m) => strip(m[1]));

/** Which card goes to which place, read off the source: the place is its number in the order the slide was written. */
export function solutionOf(html: string): { card: string; place: number }[] {
  if (html.includes('class="game_sort"')) {
    return html.split("<h3>").slice(1).flatMap((group, place) => tags(group, "b").map((card) => ({ card, place })));
  }
  if (html.includes('class="game_match"')) return tags(html, "b").filter((_, i) => i % 2).map((card, place) => ({ card, place }));
  if (html.includes('class="game_label"')) {
    return html.split('<div class="box').slice(1).filter((box) => box.split("</div>")[0].includes("<p>")).map((box, place) => ({ card: tags(box, "b")[0], place }));
  }
  return tags(html.split('<p class="extra">')[0], "b").map((card, place) => ({ card, place }));
}

export function player(page: Page, frame: () => Frame) {
  const scale = () => page.viewportSize()!.width / CANVAS.width;
  /** The middle of a card, by what it says, or of the nth place, on the canvas. */
  const find = (what: string | number) => frame().evaluate((what) => {
    const shown = [...document.querySelectorAll(typeof what === "number" ? ".place" : ".card")].filter((el) => getComputedStyle(el).visibility !== "hidden");
    const el = typeof what === "number" ? shown[what] : shown.find((c) => (c.querySelector("b:not(.ghost)")?.textContent ?? "").replace(/\s+/g, " ").trim() === what);
    if (!el) throw new Error(`There is no ${what} here`);
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, what);
  const move = async (what: string | number) => {
    const { x, y } = await find(what);
    await page.mouse.move(x * scale(), y * scale(), { steps: 4 });
  };
  const me = {
    find,
    async tap(what: string | number) {
      await move(what);
      await page.mouse.down();
      await page.mouse.up();
    },
    async place(card: string, place: number) {
      await me.tap(card);
      await me.tap(place);
    },
    async drag(card: string, place: number) {
      await move(card);
      await page.mouse.down();
      await move(place);
      await page.mouse.up();
    },
    /** Until every card lies still. */
    rest: () => frame().evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))).then(() => undefined)),
  };
  return me;
}
