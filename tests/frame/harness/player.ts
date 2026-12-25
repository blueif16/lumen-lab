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
  if (html.includes('class="game_spot"')) return linesOf(html).filter((l) => l.wrong).map((l) => ({ card: l.says, place: 0 }));
  return tags(html.split('<p class="extra">')[0], "b").map((card, place) => ({ card, place }));
}

/** The lines of game_spot as the student first reads them, with the reason of each. */
export const linesOf = (html: string) => [...html.matchAll(/<li>([\s\S]*?)<p>([\s\S]*?)<\/p><\/li>/g)].map(([, line, why]) =>
  ({ says: strip(line.replace(/<ins>[\s\S]*?<\/ins>/, "")), wrong: line.includes("<del>"), right: strip(/<ins>([\s\S]*?)<\/ins>/.exec(line)?.[1] ?? ""), why: strip(why) }));
/** The questions of game_guess. */
export const asksOf = (html: string) => [...html.matchAll(/<h3>(.*?)<\/h3><data value="(.*?)" data-min="(.*?)" data-max="(.*?)">(.*?)<\/data><p>(.*?)<\/p>/g)].map(([, asks, value, low, high, says, why]) =>
  ({ asks, value: Number(value), low: Number(low), high: Number(high), says, why }));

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
          return el !== document.body && (el?.querySelector("b:not(.ghost)")?.textContent ?? "").replace(/\s+/g, " ").trim() === what;
        }, what);
        if (focused) return getPage().keyboard.press(press);
        await getPage().keyboard.press("Tab");
      }
      throw new Error(`Tab never gets to ${what}`);
    },
    /** Drags the flag of the nth question from where it stands to `part` of its scale, from 0 to 1. */
    async guess(n: number, part: number) {
      const { x, y, to } = await frame().evaluate(([n, part]) => {
        const ask = document.querySelectorAll(".ask")[n];
        const [flag, track] = [".mine", ".track"].map((s) => ask.querySelector(s)!.getBoundingClientRect());
        return { x: flag.left + flag.width / 2, y: flag.top + flag.height / 2, to: track.left + track.width * part };
      }, [n, part] as const);
      await getPage().mouse.move(x * scale(), y * scale());
      await getPage().mouse.down();
      await getPage().mouse.move(to * scale(), y * scale(), { steps: 5 });
      await getPage().mouse.up();
    },
    /** The button that says: that's my guess. */
    async set(n: number) {
      const { x, y } = await frame().evaluate((n) => {
        const r = document.querySelectorAll(".ask")[n].querySelector(".go")!.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, n);
      await getPage().mouse.click(x * scale(), y * scale());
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
