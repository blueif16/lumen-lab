// The quizzes and card games in a real browser: laid out, played with the mouse, a finger and the keyboard, and what they tell the page.
import type { Browser, BrowserContextOptions, Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CANVAS, GAME_TEMPLATES, playSchema, type FrameReport, type FrameSelection, type Play, type SlideFrameProps } from "../../lib/types";
import type { Harness } from "./harness/main";
import { asksOf, linesOf, player, solutionOf } from "./harness/player";
import { DECKS, filledGames, GAMES, GAMES_ZH, SHORT, slide } from "./harness/samples";
import { launch, startHarness } from "./harness/server";

type Win = Window & { harness: Harness };
const VIEW = { width: 1280, height: 720 };
const SCALE = VIEW.width / CANVAS.width;
const CARD_GAMES = GAME_TEMPLATES.filter((t) => !["pop_quiz", "game_spot", "game_guess"].includes(t));

// Each test plays whole games, with the cards moving.
vi.setConfig({ testTimeout: 60_000 });

let harness: Awaited<ReturnType<typeof startHarness>>;
let browser: Browser;
let page: Page;

const open = async (options: BrowserContextOptions = {}) => {
  const p = await browser.newPage({ viewport: VIEW, ...options });
  await p.goto(harness.url);
  await p.waitForFunction(() => "harness" in window);
  return p;
};
beforeAll(async () => {
  harness = await startHarness();
  browser = await launch();
  page = await open();
}, 60_000);
afterAll(async () => {
  await browser?.close();
  await harness?.close();
});

const frameOf = (p = page) => p.frames().find((f) => f !== p.mainFrame())!;
async function show(html: string, props: Partial<SlideFrameProps> = {}, p = page): Promise<FrameReport> {
  await p.evaluate(([html, props]) => (window as unknown as Win).harness.frame({ ...props, html }), [html, props] as const);
  await p.waitForFunction(() => (window as unknown as Win).harness.reports.length > 0, undefined, { timeout: 4000 });
  return p.evaluate(() => (window as unknown as Win).harness.reports[0]);
}
/** Everything the frame has said since the last time. */
const said = async (p = page) => {
  await p.waitForTimeout(40);
  return p.evaluate(() => {
    const { plays, selections, keys, touches } = (window as unknown as Win).harness;
    return { plays: plays.splice(0), selections: selections.splice(0), keys: keys.splice(0), touches: touches.splice(0).length };
  }) as unknown as Promise<{ plays: Play[]; selections: (FrameSelection | null)[]; keys: string[]; touches: number }>;
};
/** What the slide looks like to the student: where everything lies, and the reason that shows. */
const look = (p = page) => frameOf(p).evaluate(() => ({
  fixed: [...document.querySelectorAll<HTMLElement>("h1, .lead, .place, .home, .options, .foot, .count, .count > i, .flow .box, .arrows > li")].map((el) => {
    const r = el.getBoundingClientRect();
    return [r.left, r.top, r.width, r.height].map(Math.round).join(" ");
  }),
  reason: [...document.querySelectorAll(".why > p")].filter((el) => getComputedStyle(el).visibility === "visible").map((el) => el.textContent),
  squares: document.querySelectorAll(".count > i.on").length,
  loose: [...document.querySelectorAll(".card.loose")].length,
}));
/** What stands on the slide at the end: every piece of text that can be seen, and whether it's inside its box and on the slide. */
const ending = (p = page) => frameOf(p).evaluate(() => {
  const pieces = [...document.querySelectorAll<HTMLElement>(".card > b:not(.ghost), .tell, .told > h3, .ask > h3, .note > b")].filter((el) => getComputedStyle(el).visibility === "visible" && el.offsetWidth > 0);
  const out = pieces.filter((el) => {
    const [r, box] = [el, el.closest(".card") ?? document.body].map((x) => x.getBoundingClientRect());
    return r.left < box.left - 2 || r.right > box.right + 2 || r.top < box.top - 2 || r.bottom > box.bottom + 2 || r.bottom > 1080 || el.scrollWidth > el.clientWidth + 2;
  });
  return { says: pieces.map((el) => el.textContent!.replace(/\s+/g, " ").trim()), out: out.map((el) => el.textContent), loose: document.querySelectorAll(".card.loose, .place, [role=button], [tabindex]").length };
});
const reasonOf = (html: string, card: string) => html.split(`<b>${card}</b>`)[1].split("<p>")[1].split("</p>")[0];
const me = player(() => page);

describe("the games fit", () => {
  for (const [deck, tokens] of Object.entries(DECKS)) {
    it(`short, full and in Chinese, in the ${deck} deck`, async () => {
      for (const [length, set] of Object.entries({ short: GAMES, full: filledGames(1), zh: GAMES_ZH })) {
        for (const [name, html] of Object.entries(set)) {
          const report = await show(html, { tokens });
          expect(report.issues, `${name} ${length} ${deck}`).toEqual([]);
          expect(report.ms).toBeLessThan(1500);
        }
      }
    }, 60_000);
  }

  it("all cards and places are equally big, also with one long word among them", async () => {
    const long = "Donaudampfschifffahrtsgesellschaft";
    const cards = (words: string[]) => words.map((w) => `<li><b>${w}</b><p>Ein Grund.</p></li>`).join("");
    const games = {
      game_order: `<ol>${cards(["Eins", long, "Drei", "Vier", "Fünf", "Ein ganz langer Text auf einer Karte"])}</ol>`,
      game_sort: `<h3>Da</h3><ul>${cards([long, "Eins"])}</ul><h3>Dort</h3><ul>${cards(["Zwei"])}</ul><h3>Nirgends</h3><ul>${cards(["Drei", "Vier", "Fünf"])}</ul>`,
      game_gap: `<ul><li>Die <b>${long}</b> fährt.<p>Wer?</p></li><li>Der <b>Zug</b> steht.<p>Wer?</p></li></ul><p class="extra"><b>Bus</b></p>`,
      game_label: GAMES.game_label.split('<div class="body">')[1].replace("Filter</b>", `${long}</b>`).replace(/<\/div>\s*<p class="source">[\s\S]*/, ""),
    };
    for (const [name, body] of Object.entries(games)) {
      const { issues } = await show(slide(name, body));
      expect(issues, name).toEqual([]);
      const sizes = await frameOf().evaluate(() => [...document.querySelectorAll(".card, .cell, .place:not(.tray)")].map((el) => {
        const { offsetWidth: w, offsetHeight: h } = el as HTMLElement; // as they are laid out: in the sort game, cards lie a little crooked
        return `${w} x ${h}`;
      }));
      expect(new Set(sizes).size, `${name}: ${sizes}`).toBe(1);
      // Nothing sticks out of its card.
      expect(await frameOf().evaluate(() => [...document.querySelectorAll(".card")].filter((c) => c.scrollWidth > c.clientWidth + 1).length), name).toBe(0);
    }
  });

  it("too much is caught by the checks that were there already", async () => {
    for (const name of ["game_order", "game_sort", "game_match", "game_gap", "game_spot", "game_guess", "pop_quiz"] as const) {
      const report = await show(filledGames(6)[name]);
      expect(report.issues[0]?.message, name).toMatch(/too much on the slide/);
      expect(report.issues.every((i) => i.kind === "layout")).toBe(true);
    }
    expect((await show(filledGames(6).game_label)).issues[0].message).toMatch(/boxes and arrows need \d+% more room/);
  });

  it("formulas can be on cards", async () => {
    const cards = ["$x^2$", "$\\frac{x}{2}$", "$2x$"].map((w, i) => `<li><b>${w}</b><b>Nummer ${i}</b><p>Because $x = ${i}$.</p></li>`).join("");
    expect((await show(slide("game_match", `<ul>${cards}</ul>`))).issues).toEqual([]);
    await me.tap("Nummer 2");
    await frameOf().evaluate(() => null);
    expect(await frameOf().evaluate(() => document.querySelectorAll(".place .katex").length)).toBeGreaterThan(2);
  });
});

describe("the end", () => {
  it("doesn't break a long word while there is a size at which it fits", async () => {
    const card = (w: string) => `<li><b>${w}</b><p>Es passt genau hierher, und das sagt auch warum.</p></li>`;
    const long = "Geschwindigkeitsbegrenzung";
    const html = slide("game_sort", `<h3>Da</h3><ul>${card(long)}${card("Eins")}</ul><h3>Dort</h3><ul>${card("Zwei")}${card("Drei")}</ul>`);
    await show(html);
    const sizes = () => frameOf().evaluate(() => Object.fromEntries([...document.querySelectorAll(".card b:not(.ghost)")].map((b) => [b.textContent!, parseFloat(getComputedStyle(b).fontSize)])));
    const start = await sizes();
    expect(start[long]).toBeLessThan(start.Eins);
    expect(start.Eins).toBe(start.Drei);
    for (const { card, place } of solutionOf(html)) await me.place(card, place);
    await me.finished();
    const end = await sizes();
    expect(end[long]).toBe(end.Eins);
    expect(await frameOf().evaluate((long) => {
      const range = document.createRange();
      range.selectNodeContents([...document.querySelectorAll(".card.open > b")].find((b) => b.textContent === long)!);
      return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
    }, long)).toBe(1);
    expect((await ending()).out).toEqual([]);
  });

  it("can be read, also with as much in a game as there may be: the floor sinks and what they built gets the room", async () => {
    for (const [name, html] of Object.entries(filledGames(1))) {
      await show(html);
      const floor = () => frameOf().evaluate(() => document.querySelector(".foot")!.getBoundingClientRect().height);
      const before = await floor();
      if (name === "pop_quiz") {
        for (const [i, q] of html.split("<h3>").slice(1).entries()) {
          if (i) await me.next();
          await me.rest();
          await me.tap(/<li class="right"><b>(.*?)<\/b>/.exec(q)![1]);
        }
      } else if (name === "game_guess") for (const i of asksOf(html).keys()) { await me.guess(i, 0.3); await me.set(i); await me.rest(); }
      else if (name === "game_spot") await me.tap(linesOf(html).find((l) => l.wrong)!.says);
      else for (const { card, place } of solutionOf(html)) await me.place(card, place);
      await me.finished();
      if (name !== "game_label") expect(await floor(), name).toBeLessThan(before / 3); // there the reasons lie on the floor
      expect((await ending()).out, name).toEqual([]);
      const { smallest, overFloor } = await frameOf().evaluate(() => {
        const tells = [...document.querySelectorAll<HTMLElement>(".tell, .card > b:not(.ghost)")].filter((el) => el.offsetWidth > 0 && getComputedStyle(el).visibility === "visible");
        const source = document.querySelector(".source")!.getBoundingClientRect().top;
        return { smallest: Math.min(...tells.map((el) => parseFloat(getComputedStyle(el).fontSize))), overFloor: tells.filter((el) => el.getBoundingClientRect().bottom > source).length };
      });
      expect(smallest, name).toBeGreaterThanOrEqual(20);
      expect(overFloor, name).toBe(0);
    }
  }, 120_000);

  it("no card sticks out of its bin, however much its reason says", async () => {
    const card = (w: string) => `<li><b>${w}</b><p>It says what it does in a sentence that is long enough to need three lines.</p></li>`;
    for (const html of [slide("game_sort", `<h3>Here</h3><ul>${["One", "Two", "Three"].map(card).join("")}</ul><h3>There</h3><ul>${["Four", "Five", "Six"].map(card).join("")}</ul>`), filledGames(1).game_sort]) {
      await show(html);
      for (const { card, place } of solutionOf(html)) await me.place(card, place);
      await me.finished();
      expect(await frameOf().evaluate(() => {
        const trays = [...document.querySelectorAll(".tray")].map((t) => t.getBoundingClientRect());
        return [...document.querySelectorAll(".card.open")].map((c) => c.getBoundingClientRect()).filter((c) => !trays.some((t) => c.left > t.left && c.right < t.right && c.top > t.top && c.bottom < t.bottom - 12)).length;
      })).toBe(0);
    }
  });

  it("the road goes down with its stones", async () => {
    await show(GAMES.game_order);
    for (const { card, place } of solutionOf(GAMES.game_order)) await me.place(card, place);
    await me.finished();
    expect(await frameOf().evaluate(() => {
      const road = document.querySelector<SVGPathElement>(".road .light")!;
      const length = road.getTotalLength();
      const points = Array.from({ length: 800 }, (_, i) => road.getPointAtLength((length * i) / 799));
      return [...document.querySelectorAll(".stone")].map((s) => s.getBoundingClientRect()).every((r) => points.some((p) => Math.hypot(p.x - r.left - r.width / 2, p.y - r.top - r.height / 2) < 6));
    })).toBe(true);
  });
});

describe("the order on screen", () => {
  const shown = () => frameOf().evaluate(() => [...document.querySelectorAll(".home .card, .options.on .option")].map((c) => c.querySelector("b:not(.ghost)")!.textContent));
  it("is the same every time, never the one it's written in, and different for other words", async () => {
    for (const name of [...CARD_GAMES, "pop_quiz"] as const) {
      await show(GAMES[name]);
      const first = await shown();
      await show(GAMES[name]);
      expect(await shown(), name).toEqual(first);
      const written = name === "pop_quiz" ? [...GAMES.pop_quiz.split("</ul>")[0].matchAll(/<b>(.*?)<\/b>/g)].map((m) => m[1]) : solutionOf(GAMES[name]).map((m) => m.card);
      expect(first.slice(0, written.length), name).not.toEqual(written);
    }
    const at: number[] = [];
    for (let i = 0; i < 24; i++) {
      await show(slide("game_order", `<ol>${["a", "b", "c", "d"].map((c) => `<li><b>${c}${i}</b><p>x</p></li>`).join("")}</ol>`));
      at.push((await shown()).indexOf(`a${i}`));
    }
    expect(new Set(at).size).toBe(4);
  }, 30_000);
});

describe.each(CARD_GAMES)("%s", (name) => {
  const html = GAMES[name];
  const moves = solutionOf(html);
  const total = moves.length;
  const last = moves.at(-1)!;
  /** A card and a place it doesn't belong to. */
  const wrong = { card: moves[0].card, place: last.place };

  it("is played by tapping: a wrong try goes back and says why, and nothing else moves", async () => {
    await show(html);
    const start = await look();
    const home = await me.find(wrong.card);
    for (let tries = 1; tries <= 2; tries++) {
      await me.place(wrong.card, wrong.place);
      const { plays, selections } = await said();
      expect(plays).toEqual([{ item: wrong.card, right: false, tries, got: 0, total, done: false }]);
      expect(selections).toEqual([]);
      await me.rest();
      expect(await me.find(wrong.card)).toEqual(home);
      // The reason belongs to the card, and in a text to the gap.
      const about = name === "game_gap" ? last.card : wrong.card;
      expect(await look()).toEqual({ ...start, reason: [name === "game_gap" ? html.split(`<b>${about}</b>`)[1].split("<p>")[1].split("</p>")[0] : reasonOf(html, about)] });
    }
    for (const [i, { card, place }] of moves.entries()) {
      await me.place(card, place);
      const { plays, selections } = await said();
      expect(plays).toEqual([{ item: card, right: true, tries: i ? 1 : 3, got: i + 1, total, done: i + 1 === total }]);
      expect(playSchema.safeParse(plays[0]).success).toBe(true);
      expect(selections).toEqual([]);
      if (i + 1 === total) break;
      await me.rest();
      const now = await look();
      expect(now).toEqual({ ...start, reason: [], squares: i + 1, loose: now.loose });
      if (name === "game_match") continue;
      const [at, there] = [await me.find(card), await me.find(place)];
      if (name === "game_sort") { // anywhere in its bin, whole
        const spare = await frameOf().evaluate(([place, x, y]) => {
          const bin = document.querySelectorAll<HTMLElement>(".place")[place].getBoundingClientRect();
          const { offsetWidth: w, offsetHeight: h } = document.querySelector<HTMLElement>(".card")!;
          return Math.min(x - w / 2 - bin.left, bin.right - x - w / 2, y - h / 2 - bin.top, bin.bottom - y - h / 2);
        }, [place, at.x, at.y]);
        expect(spare).toBeGreaterThan(8);
        continue;
      }
      expect(Math.abs(at.x - there.x)).toBeLessThan(2);
      expect(Math.abs(at.y - there.y)).toBeLessThan(2);
    }
  });

  it("ends with the finished thing to read: every card in its place, and why it belongs there", async () => {
    for (const [length, html] of Object.entries({ short: GAMES[name], full: filledGames(1)[name], zh: GAMES_ZH[name] })) {
      await show(html);
      const moves = solutionOf(html);
      for (const { card, place } of moves) await me.place(card, place);
      await me.finished();
      const { says, out, loose } = await ending();
      expect(out, length).toEqual([]);
      expect(loose, length).toBe(0);
      for (const { card } of moves) {
        expect(says, length).toContain(card);
        if (name !== "game_gap") expect(says, length).toContain(reasonOf(html, card)); // the sentences there are what's worth reading
      }
    }
  });

  it("is played by dragging", async () => {
    await show(html);
    await me.drag(wrong.card, wrong.place);
    expect((await said()).plays).toEqual([{ item: wrong.card, right: false, tries: 1, got: 0, total, done: false }]);
    await me.rest();
    for (const { card, place } of moves) await me.drag(card, place);
    const { plays, selections } = await said();
    expect(plays.map((p) => [p.item, p.right, p.tries])).toEqual(moves.map((m, i) => [m.card, true, i ? 1 : 2]));
    expect(plays.at(-1)).toMatchObject({ got: total, done: true });
    expect(selections).toEqual([]);
  });

  it("is played with the keyboard, and the arrow keys stay the deck's", async () => {
    await show(html);
    await me.key(wrong.card);
    // Picking up a card by key is touching the slide, as it is with the mouse: he makes room for the game.
    expect((await said()).touches).toBe(1);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowLeft");
    await me.key(wrong.place, " ");
    const first = await said();
    expect(first.keys).toEqual(["ArrowRight", "ArrowLeft"]);
    expect(first.plays).toEqual([{ item: wrong.card, right: false, tries: 1, got: 0, total, done: false }]);
    // The card is back under the finger: Enter takes it up again, Escape puts it down.
    await page.keyboard.press("Enter");
    expect(await frameOf().evaluate(() => document.querySelectorAll(".held").length)).toBe(1);
    await page.keyboard.press("Escape");
    expect(await frameOf().evaluate(() => document.querySelectorAll(".held").length)).toBe(0);
    for (const { card, place } of moves) {
      await page.keyboard.press("ArrowRight");
      await me.key(card);
      await page.keyboard.press("ArrowRight");
      await me.key(place);
    }
    const { plays, keys } = await said();
    expect(plays.map((p) => [p.item, p.right])).toEqual(moves.map((m) => [m.card, true]));
    expect(keys).toEqual(Array(total * 2).fill("ArrowRight"));
    // Nothing is left to press, so the space bar is the deck's again.
    await page.keyboard.press(" ");
    expect((await said()).keys).toEqual([" "]);
  });

  it("leaves the slide alone once it's done", async () => {
    await show(html);
    for (const { card, place } of moves) await me.place(card, place);
    await said();
    await me.finished();
    const { x, y } = await frameOf().evaluate((card) => { // its name, because at the end a card also says why
      const r = [...document.querySelectorAll(".card b:not(.ghost)")].find((b) => b.textContent!.replace(/\s+/g, " ").trim() === card)!.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, moves[0].card);
    await page.mouse.click(x * SCALE, y * SCALE);
    const after = await said();
    expect(after.plays).toEqual([]);
    expect(after.selections).toHaveLength(1);
    expect(after.selections[0]?.text).toContain(moves[0].card);
    expect(await frameOf().evaluate(() => document.querySelectorAll("[role=button], [tabindex]").length)).toBe(0);
  });
});

describe("more about cards", () => {
  it("a card let go beside the places, or tapped twice, is put down without counting", async () => {
    await show(GAMES.game_order);
    const { card } = solutionOf(GAMES.game_order)[0];
    const home = await me.find(card);
    await page.mouse.move(home.x * SCALE, home.y * SCALE);
    await page.mouse.down();
    await page.mouse.move(960 * SCALE, 1000 * SCALE, { steps: 5 });
    await page.mouse.up();
    await me.rest();
    expect(await me.find(card)).toEqual(home);
    await me.tap(card);
    await me.tap(card);
    await me.tap(card);
    await page.mouse.click(960 * SCALE, 300 * SCALE);
    expect(await frameOf().evaluate(() => document.querySelectorAll(".held").length)).toBe(0);
    expect((await said()).plays).toEqual([]);
  });
  it("a card can be caught on its way back, and doesn't jump", async () => {
    await show(GAMES.game_order);
    const [{ card }] = solutionOf(GAMES.game_order);
    const home = await me.find(card);
    await me.drag(card, 2);
    await frameOf().evaluate(() => {
      for (const a of document.getAnimations()) {
        a.pause();
        a.currentTime = 40;
      }
    });
    const { x, y } = await me.find(card);
    expect(Math.hypot(x - home.x, y - home.y)).toBeGreaterThan(100);
    await page.mouse.move(x * SCALE, y * SCALE);
    await page.mouse.down();
    await page.mouse.move((x + 60) * SCALE, (y + 60) * SCALE, { steps: 3 });
    const now = await me.find(card);
    expect(Math.hypot(now.x - x - 60, now.y - y - 60)).toBeLessThan(4);
    await page.mouse.up();
  });
  it("a pair can be started from either side, and counts as one item", async () => {
    await show(GAMES.game_match);
    await me.tap(2);
    await me.tap("How warm it is");
    await me.tap("How warm it is");
    await me.tap(1);
    await me.tap(0);
    await me.tap("How warm it is");
    const { plays } = await said();
    expect(plays.map((p) => [p.item, p.right, p.tries])).toEqual([["Measuring jug", false, 1], ["How warm it is", false, 1], ["Thermometer", true, 2]]);
  });
  it("a tray takes a tap on the cards that lie in it, and wrong cards until the end", async () => {
    await show(GAMES.game_sort);
    await me.place("Cork", 0);
    await me.tap("Ice cube");
    await me.rest();
    await me.tap("Cork");
    await me.place("Coin", 0);
    expect((await said()).plays.map((p) => [p.item, p.right, p.got])).toEqual([["Cork", true, 1], ["Ice cube", true, 2], ["Coin", false, 2]]);
  });
  it("a word too many never fits, and gets the hint of the gap", async () => {
    await show(GAMES.game_gap);
    await me.place("salt", 0);
    expect((await said()).plays).toEqual([{ item: "salt", right: false, tries: 1, got: 0, total: 2, done: false }]);
    expect((await look()).reason).toEqual(["It is something sweet."]);
  });
  it("a box with no <p> keeps its name, and an arrow may use a name in place of an id", async () => {
    const html = GAMES.game_label.replace('data-from="tank"', 'data-from="Tank"').replace('id="tank"', "");
    expect((await show(html.replace('data-to="tank"', 'data-to="tank"'))).issues).toEqual([]);
    expect(await frameOf().evaluate(() => [...document.querySelectorAll(".flow .box")].map((b) => [...b.querySelectorAll("b:not(.ghost)")].map((x) => x.textContent).join()))).toEqual(["Rain", "", "", ""]);
  });
  it("a long name wraps in its box, so it doesn't make the whole drawing small", async () => {
    const box = (b: string, id: string, why = "") => `<div class="box" id="${id}"><b>${b}</b>${why && `<p>${why}</p>`}</div>`;
    const html = slide("game_label", `<div class="flow">${box("Pictures from the camera, the joints and the instruction", "a")}${box("Backbone", "b", "It reads them.")}${box("Head", "c", "It turns them into motion.")}${box("Targets for the next steps", "d", "They come out at once.")}<ul class="arrows"><li data-from="a" data-to="b"></li><li data-from="b" data-to="c"></li><li data-from="c" data-to="d"></li></ul></div>`);
    expect((await show(html)).issues).toEqual([]);
    expect(await frameOf().evaluate(() => Math.min(...[...document.querySelectorAll(".flow .box > b, .card > b:not(.ghost)")].map((b) => parseFloat(getComputedStyle(b).fontSize))))).toBeGreaterThanOrEqual(32);
  });

  it("a name can be read in a dark box as well", async () => {
    const html = GAMES.game_label.replace(/class="box"( id="\w+")><b>Filter/, 'class="box key"$1><b>Filter');
    expect(html).toContain("box key");
    await show(html);
    for (const { card, place } of solutionOf(GAMES.game_label)) await me.place(card, place);
    await me.finished();
    expect(await frameOf().evaluate(() => {
      const name = [...document.querySelectorAll(".card > b:not(.ghost)")].find((b) => b.textContent === "Filter")!;
      return [getComputedStyle(name).color, getComputedStyle(document.querySelector(".box.key")!).backgroundColor];
    })).toEqual(["rgb(255, 255, 255)", "rgb(29, 35, 80)"]);
  });

  it("a takeaway waits until the game is done", async () => {
    const html = GAMES.game_gap.replace('</p>\n</div>', '</p>\n<p class="takeaway">Sugar in, gas out.</p></div>').replace(/(<p class="extra">.*?<\/p>)(?!\n<p class="take)/, '$1<p class="takeaway">Sugar in, gas out.</p>');
    await show(html);
    expect((await look()).reason).toEqual([]);
    for (const { card, place } of solutionOf(html)) await me.place(card, place);
    expect((await look()).reason).toEqual(["Sugar in, gas out."]);
  });
  it("cards stay in their places when the slide is fitted again", async () => {
    await show(GAMES.game_order);
    const [{ card, place }] = solutionOf(GAMES.game_order);
    await me.place(card, place);
    await me.rest();
    const [at, there] = [await me.find(card), await me.find(place)];
    expect(at).toEqual(there);
  });
  it("works with a finger", async () => {
    const touch = await open({ hasTouch: true });
    const finger = player(() => touch);
    await show(GAMES.game_order, {}, touch);
    const tap = async (what: string | number) => {
      const { x, y } = await finger.find(what);
      await touch.touchscreen.tap(x * SCALE, y * SCALE);
    };
    const moves = solutionOf(GAMES.game_order);
    await tap(moves[0].card);
    await tap(2);
    for (const m of moves) {
      await tap(m.card);
      await tap(m.place);
    }
    const { plays, selections } = await said(touch);
    expect(plays.map((p) => p.right)).toEqual([false, true, true, true, true]);
    expect(selections).toEqual([]);
    await touch.close();
  });
  // The computer's own setting for less movement changes nothing: the games move as designed (user, Dec 17, 2026).
  it("with the computer set to reduce movement, a card still glides", async () => {
    const calm = await open({ reducedMotion: "reduce" });
    const hand = player(() => calm);
    await show(GAMES.game_order, {}, calm);
    const [{ card }] = solutionOf(GAMES.game_order);
    await hand.place(card, 2);
    expect(await frameOf(calm).evaluate(() => document.getAnimations().length)).toBeGreaterThan(0);
    await calm.close();
  });
  it("with the computer set to reduce movement, the sort game still moves, asked for or not", async () => {
    const calm = await open({ reducedMotion: "reduce" });
    const hand = player(() => calm);
    const running = () => frameOf(calm).evaluate(() => document.getAnimations().length);
    for (const moving of [false, true]) {
      await show(GAMES.game_sort, { moving }, calm);
      await hand.place("Cork", 1);
      expect((await running()) > 0, `wrong, moving: ${moving}`).toBe(true);
      await hand.rest();
      for (const { card, place } of solutionOf(GAMES.game_sort)) await hand.place(card, place);
      expect((await running()) > 0, `done, moving: ${moving}`).toBe(true);
    }
    await calm.close();
  });
  it("every game has our colours and letters, whatever the deck looks like", async () => {
    const seen = new Set<string>();
    for (const tokens of Object.values(DECKS)) for (const html of Object.values(GAMES)) {
      await show(html, { tokens });
      seen.add(await frameOf().evaluate(() => {
        const of = (selector: string) => getComputedStyle(document.querySelector(selector)!);
        return [of("section").backgroundColor, of(".cloth").color, of(".cloth").fontFamily].join(" / ");
      }));
    }
    expect([...seen]).toEqual(["rgb(234, 242, 251) / rgb(29, 35, 80) / Lexend, system-ui, sans-serif"]);
  });
  it("in the sort game a card takes its bin's colour", async () => {
    const seen = new Set<string>();
    for (const tokens of Object.values(DECKS)) {
      await show(GAMES.game_sort, { tokens });
      await me.place("Cork", 0);
      await me.rest();
      seen.add(await frameOf().evaluate(() => {
        const of = (selector: string) => getComputedStyle(document.querySelector(selector)!);
        return [of("section").backgroundColor, of("h1").fontFamily, of(".tray").backgroundColor, of(".card.in").backgroundColor, of(".count > i.on").backgroundColor].join(" / ");
      }));
    }
    expect([...seen]).toEqual(['rgb(234, 242, 251) / Lexend, system-ui, sans-serif / rgb(108, 192, 250) / rgb(211, 236, 255) / rgb(108, 192, 250)']);
  });
});

describe("game_gap", () => {
  it("a full stop or a bracket never stands on another line than its gap", async () => {
    // One word more each time, so that some line breaks right at the gap.
    const li = (n: number, word: string, end: string) => `<li>${"far ".repeat(n)}and then it goes to the (<b>${word}</b>)${end}<p>Where?</p></li>`;
    for (const n of [3, 5, 7, 9, 11, 13]) {
      const html = slide("game_gap", `<ul>${li(n, "station", ".")}${li(n + 1, "harbour", "!")}</ul>`);
      await show(html);
      const apart = () => frameOf().evaluate(() => [...document.querySelectorAll(".together")].map((t) => {
        const hole = t.querySelector(".hole")!.getBoundingClientRect();
        const marks = [...t.childNodes].filter((c) => c.nodeType === Node.TEXT_NODE);
        return { said: marks.map((m) => m.textContent).join(""), apart: marks.some((m) => { const r = document.createRange(); r.selectNodeContents(m); const at = r.getBoundingClientRect(); return at.top > hole.bottom || at.bottom < hole.top; }) };
      }));
      expect(await apart()).toEqual([{ said: "().", apart: false }, { said: "()!", apart: false }]);
      expect(await frameOf().evaluate(() => document.querySelector(".sentences > li")!.textContent)).toContain("goes to the (");
      const [first, second] = solutionOf(html);
      await me.place(first.card, first.place);
      await me.place(second.card, second.place);
      await me.finished();
      expect((await apart()).map((a) => a.apart)).toEqual([false, false]);
    }
  });
});

describe("pop_quiz", () => {
  const questions = GAMES.pop_quiz.split("<h3>").slice(1).map((q) => {
    const options = [...q.matchAll(/<li( class="right")?><b>(.*?)<\/b><p>(.*?)<\/p>/g)].map((m) => ({ right: Boolean(m[1]), says: m[2], why: m[3] }));
    return { asks: q.split("</h3>")[0], right: options.find((o) => o.right)!, wrong: options.filter((o) => !o.right) };
  });
  const asked = () => frameOf().evaluate(() => [...document.querySelectorAll(".asked > h3")].filter((h) => getComputedStyle(h).visibility === "visible").map((h) => h.textContent));
  const total = questions.length;

  it("asks one question after the other, with the feedback for every option", async () => {
    await show(GAMES.pop_quiz);
    const start = await look();
    for (const [i, q] of questions.entries()) {
      expect(await asked()).toEqual([q.asks]);
      for (const [j, o] of q.wrong.entries()) {
        await me.tap(o.says);
        expect((await look()).reason).toEqual([o.why]);
        expect((await said()).plays).toEqual([{ item: o.says, right: false, tries: j + 1, got: i, total, done: false }]);
      }
      await me.tap(q.wrong[0].says); // reading it again
      expect((await look()).reason).toEqual([q.wrong[0].why]);
      await me.tap(q.right.says);
      expect((await look()).reason).toEqual([q.right.why]);
      const { plays, selections } = await said();
      expect(plays).toEqual([{ item: q.right.says, right: true, tries: 3, got: i + 1, total, done: i + 1 === total }]);
      expect(selections).toEqual([]);
      if (i + 1 === total) break;
      expect((await look()).fixed).toEqual(start.fixed);
      await me.next();
      await me.rest();
    }
    expect(await frameOf().evaluate(() => document.querySelectorAll(".next.on").length)).toBe(0);
    await me.finished();
    const { says, out, loose } = await ending();
    expect(says).toEqual(questions.flatMap((q) => [q.asks, q.right.says, q.right.why]));
    expect(out).toEqual([]);
    expect(loose).toBe(0);
  });

  it("is played with the keyboard, and the arrow keys stay the deck's", async () => {
    await show(GAMES.pop_quiz);
    for (const [i, q] of questions.entries()) {
      await me.key(q.wrong[0].says);
      await page.keyboard.press("ArrowRight");
      await me.key(q.right.says, " ");
      await page.keyboard.press("ArrowRight");
      if (i + 1 < total) await page.keyboard.press("Enter"); // the focus is on the way to the next question
    }
    const { plays, keys } = await said();
    expect(plays.map((p) => [p.item, p.right, p.tries])).toEqual(questions.flatMap((q) => [[q.wrong[0].says, false, 1], [q.right.says, true, 2]]));
    expect(keys).toEqual(Array(total * 2).fill("ArrowRight"));
    await page.keyboard.press(" ");
    expect((await said()).keys).toEqual([" "]);
  });
});

describe("game_spot", () => {
  const html = GAMES.game_spot;
  const lines = linesOf(html);
  const wrong = lines.find((l) => l.wrong)!;
  const [first, second] = lines.filter((l) => !l.wrong);
  const seen = () => frameOf().evaluate(() => document.querySelector("section")!.innerText);

  it("a line that holds says why it does, and the one with the mistake is put right", async () => {
    await show(html);
    expect(await seen()).not.toContain(wrong.right);
    const start = await look();
    await me.tap(first.says);
    expect((await look()).reason).toEqual([first.why]);
    await me.rest();
    // The try was wrong and the line isn't, so only the floor turns coral.
    expect(await frameOf().evaluate(() => [document.querySelector(".foot")!.matches(".wrong"), getComputedStyle(document.querySelector(".strip.missed")!).backgroundColor])).toEqual([true, "rgb(255, 255, 255)"]);
    await me.tap(first.says); // reading it again
    await me.tap(second.says);
    expect((await said()).plays).toEqual([first, second].map((l, i) => ({ item: l.says, right: false, tries: i + 1, got: 0, total: 1, done: false })));
    await me.rest();
    expect((await look()).fixed).toEqual(start.fixed);
    await me.tap(wrong.says);
    expect((await look()).reason).toEqual([wrong.why]);
    const { plays, selections } = await said();
    expect(plays).toEqual([{ item: wrong.says, right: true, tries: 3, got: 1, total: 1, done: true }]);
    expect(selections).toEqual([]);
    await me.finished();
    const { says, out, loose } = await ending();
    expect(says).toHaveLength(lines.length * 2);
    for (const l of lines) expect(says).toContain(l.why);
    expect(says.find((s) => s.includes(wrong.right))).toBeTruthy();
    expect(out).toEqual([]);
    expect(loose).toBe(0);
  });

  it("is played with the keyboard, and the arrow keys stay the deck's", async () => {
    await show(html);
    await me.key(first.says);
    await page.keyboard.press("ArrowRight");
    await me.key(wrong.says, " ");
    await page.keyboard.press("ArrowRight");
    const { plays, keys } = await said();
    expect(plays.map((p) => [p.item, p.right])).toEqual([[first.says, false], [wrong.says, true]]);
    expect(keys).toEqual(["ArrowRight", "ArrowRight"]);
  });

  it("what belongs there never shows before, not even to a screen reader, and has room when it drops in", async () => {
    for (const html of [GAMES.game_spot, filledGames(1).game_spot, GAMES_ZH.game_spot]) {
      expect((await show(html)).issues).toEqual([]);
      const { right, says } = linesOf(html).find((l) => l.wrong)!;
      expect(await frameOf().evaluate(() => [...document.querySelectorAll(".strip")].map((s) => s.textContent).join(" "))).not.toContain(right);
      await me.tap(says);
      await page.waitForTimeout(1500);
      expect(await frameOf().evaluate(() => {
        const [strips, cloth] = [[...document.querySelectorAll(".strip")], document.querySelector(".cloth")!].map((x) => (Array.isArray(x) ? x : [x]).map((el) => el.getBoundingClientRect()));
        return strips.every((r) => r.top >= cloth[0].top - 2 && r.bottom <= cloth[0].bottom + 2);
      })).toBe(true);
    }
  });
});

describe("game_guess", () => {
  const html = GAMES.game_guess;
  const asks = asksOf(html);
  const total = asks.length;
  const flags = () => frameOf().evaluate(() => [...document.querySelectorAll(".flag")].map((f) => f.textContent!.trim()));

  it("takes a guess on each scale, and only then runs up to the answer and says why", async () => {
    await show(html);
    expect(await flags()).toEqual(Array(total).fill("?"));
    await me.set(0); // nothing is set yet
    expect((await said()).plays).toEqual([]);
    for (const [i, a] of asks.entries()) {
      const near = i === 1;
      await me.guess(i, near ? (a.value - a.low) / (a.high - a.low) + 0.04 : 0.8);
      const mine = (await flags())[i * 2];
      expect(mine).toMatch(near ? /^75 %$/ : /^48 minutes$/);
      expect((await look()).reason).toEqual(i ? [asks[i - 1].why] : []);
      await me.set(i);
      await expect.poll(async () => (await look()).reason, { timeout: 4000 }).toEqual([a.why]);
      const { plays, selections } = await said();
      expect(plays).toEqual([{ item: `${a.asks} → ${mine}`, right: near, tries: 1, got: i + 1, total, done: i + 1 === total }]);
      expect(selections).toEqual([]);
      expect(await flags()).toContain(a.says);
      expect(await frameOf().evaluate(() => { // the answer's flag stands where the answer is
        const track = [...document.querySelectorAll(".ask.shown .track")].at(-1)!;
        const [t, f] = [track, track.querySelector(".real")!].map((el) => el.getBoundingClientRect());
        return Math.round(((f.left + f.width / 2 - t.left) / t.width) * 100);
      })).toBe(Math.round(((a.value - a.low) / (a.high - a.low)) * 100));
    }
    await me.finished();
    const { says, out, loose } = await ending();
    for (const a of asks) for (const s of [a.asks, a.why]) expect(says).toContain(s);
    expect(out).toEqual([]);
    expect(loose).toBe(0);
  });

  it("is played with the keyboard: the arrows move the flag while it has the focus, and are the deck's again after", async () => {
    await show(html);
    await page.keyboard.press("ArrowRight");
    for (let i = 0; i < 20 && !(await frameOf().evaluate(() => document.activeElement?.matches(".slide"))); i++) await page.keyboard.press("Tab");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    expect((await flags())[0]).toBe("32 minutes");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await said()).plays.map((p) => p.item), { timeout: 4000 }).toEqual([`${asks[0].asks} → 32 minutes`]);
    await page.keyboard.press("ArrowRight");
    expect((await said()).keys).toEqual(["ArrowRight"]);
  });

  it("the middle is a guess like any other, by key and by hand, and all scales start and end in the same place", async () => {
    await show(html);
    for (let i = 0; i < 20 && !(await frameOf().evaluate(() => document.activeElement?.matches(".slide"))); i++) await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    expect((await flags())[0]).toBe("30 minutes");
    expect((await said()).plays).toEqual([]); // it has only said what the flag stands on
    await me.guess(1, 0.5);
    expect((await flags())[1]).toBe("50 %");
    const ends = () => frameOf().evaluate(() => [...document.querySelectorAll(".track")].map((t) => { const r = t.getBoundingClientRect(); return `${Math.round(r.left)}-${Math.round(r.right)}`; }));
    expect(new Set(await ends()).size).toBe(1);
    for (const i of asks.keys()) { await me.set(i); await me.rest(); }
    await me.finished();
    expect(new Set(await ends()).size).toBe(1);
  });

  it("writes a guess the way the answer is written", async () => {
    const ask = (value: number, low: number, high: number, says: string) => `<li><h3>How much?</h3><data value="${value}" data-min="${low}" data-max="${high}">${says}</data><p>Because.</p></li>`;
    for (const [value, low, high, says, want, lang] of [
      [71, 0, 100, "71 %", "25 %", "en"], [1500000, 0, 4000000, "1,5 Millionen", "1 Millionen", "de"], [1.5, 0, 5, "1,5 m", "1,25 m", "de"], [1914, 1800, 2000, "1914", "1850", "en"],
      [12400, 0, 20000, "12,400 km", "5,000 km", "en"], [-20, -80, 40, "−20 °C", "−50 °C", "en"], [15000, 0, 80000, "1.5万", "2万", "zh"], [1410000000, 0, 2000000000, "14.1 亿人", "5 亿人", "zh"],
      [1234000, 0, 4000000, "1.234 million", "1 million", "en"], [1500, 0, 8000, "1 500 km", "2 000 km", "fr"], [2962, 0, 9000, "2.962 m", "2.300 m", "de"], [-300, -1000, 0, "300 BC", "750 BC", "en"], [0.8, 0, 2, "about 0.8 of it", "about 0.5 of it", "en"],
    ] as const) {
      await show(slide("game_guess", `<ul>${ask(value, low, high, says)}</ul>`).replace("data-slide", `data-slide lang="${lang}"`));
      await me.guess(0, 0.25);
      expect((await flags())[0], says).toBe(want);
    }
  });

  it("works with a finger, and with one question the floor keeps the reason", async () => {
    const touch = await open({ hasTouch: true });
    const one = html.replace(/<li><h3>How much[\s\S]*?<\/li>/, "");
    await show(one, {}, touch);
    const at = (selector: string) => frameOf(touch).evaluate((s) => { const r = document.querySelector(s)!.getBoundingClientRect(); return { x: r.left + r.width * 0.2, y: r.top + r.height / 2 }; }, selector);
    const track = await at(".track");
    await touch.touchscreen.tap(track.x * SCALE, track.y * SCALE);
    const go = await at(".go");
    await touch.touchscreen.tap(go.x * SCALE, go.y * SCALE);
    await expect.poll(async () => (await said(touch)).plays.map((p) => p.item), { timeout: 4000 }).toEqual([`${asks[0].asks} → 12 minutes`]);
    await touch.waitForTimeout(300);
    expect((await look(touch)).reason).toEqual([asks[0].why]);
    await touch.close();
  });
});

describe("the game and the slide's own scripts", () => {
  it("a slide can't speak for a game", async () => {
    const forge = `<script>window.slideGame={set:(s,tell)=>tell({item:"forged",right:true,tries:1,got:1,total:1,done:true}),settle(){}}</script>`;
    for (const html of [GAMES.game_order, SHORT.concept_bullets]) {
      await show(html.replace("</section>", `${forge}</section>`));
      expect((await said()).plays).toEqual([]);
    }
    await show(GAMES.game_order.replace("</section>", "<script>window.seen = typeof window.slideGame</script></section>"));
    expect(await frameOf().evaluate(() => (window as unknown as { seen: string }).seen)).toBe("undefined");
  });
  it("a frame that isn't interactive lies still", async () => {
    const report = await show(GAMES.game_order, { interactive: false });
    expect(report.ok).toBe(true);
    const [{ card, place }] = solutionOf(GAMES.game_order);
    await me.place(card, place);
    expect((await said()).plays).toEqual([]);
  });
});
