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

export function player(getPage: () => Page) {
  const frame = (): Frame => getPage().frames().find((f) => f !== getPage().mainFrame())!;
  const scale = () => getPage().viewportSize()!.width / CANVAS.width;
  /** The middle of a card, by what it says, or of the nth place, on the canvas. */
  const find = (what: string | number) => frame().evaluate((what) => {
    const shown = [...document.querySelectorAll(typeof what === "number" ? ".place" : ".card")].filter((el) => getComputedStyle(el).visibility !== "hidden");
    const el = typeof what === "number" ? shown[what] : shown.find((c) => (c.querySelector("b:not(.ghost)")?.textContent ?? "").replace(/\s+/g, " ").trim() === what);
    if (!el) throw new Error(`There is no ${what} here`);
    const r = el.getBoundingClientRect();
    return { x: Math.round((r.left + r.width / 2) * 10) / 10, y: Math.round((r.top + r.height / 2) * 10) / 10 };
  }, what);
  const move = async (what: string | number) => {
    const { x, y } = await find(what);
    await getPage().mouse.move(x * scale(), y * scale(), { steps: 4 });
  };
  const me = {
    find,
    async tap(what: string | number) {
      await move(what);
      await getPage().mouse.down();
      await getPage().mouse.up();
    },
    async place(card: string, place: number) {
      await me.tap(card);
      await me.tap(place);
    },
    async drag(card: string, place: number) {
      await move(card);
      await getPage().mouse.down();
      await move(place);
      await getPage().mouse.up();
    },
    /** With the keyboard alone: Tab until it has the focus, then Enter. */
    async key(what: string | number, press = "Enter") {
      for (let i = 0; i < 20; i++) {
        const focused = await frame().evaluate((what) => {
          const el = document.activeElement;
          if (typeof what === "number") return el === document.querySelectorAll(".place")[what];
          return (el?.querySelector("b:not(.ghost)")?.textContent ?? "").replace(/\s+/g, " ").trim() === what;
        }, what);
        if (focused) return getPage().keyboard.press(press);
        await getPage().keyboard.press("Tab");
      }
      throw new Error(`Tab never gets to ${what}`);
    },
    async next() {
      const { x, y } = await frame().evaluate(() => {
        const r = document.querySelector(".next.on")!.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });
      await getPage().mouse.click(x * scale(), y * scale());
    },
    /** Until everything lies still, also what only starts to move when something else lands. */
    async rest() {
      do await frame().evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))).then(() => new Promise<void>((done) => setTimeout(done, 60))));
      while (await frame().evaluate(() => document.getAnimations().some((a) => a.playState === "running")));
    },
    /** Until the game has shown its end. */
    async finished() {
      await frame().waitForFunction(() => document.querySelector(".cloth.done"), undefined, { timeout: 8000 });
      await me.rest();
    },
  };
  return me;
}
