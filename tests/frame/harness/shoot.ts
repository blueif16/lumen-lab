// Screenshots of every template in every deck, for looking at: pnpm tsx tests/frame/harness/shoot.ts <folder> [filter]
// The filter is a regular expression for names like "game_sort-full-dark".
// Games are shot at the start, after a wrong try, halfway and when they're done.
import { GAME_TEMPLATES, type GameTemplate } from "../../../lib/types";
import type { Harness } from "./main";
import { asksOf, linesOf, player, solutionOf } from "./player";
import { DECKS, filled, filledGames, GAMES, GAMES_ZH, SHORT, SLIDER } from "./samples";
import { launch, startHarness } from "./server";

const [out, filter = ""] = process.argv.slice(2);
if (!out) throw new Error("Where should the screenshots go?");
const { url, close } = await startHarness();
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on("console", (m) => m.type() !== "debug" && console.log("  console:", m.text().slice(0, 200)));
page.on("pageerror", (e) => console.log("  error:", e.message));
await page.goto(url);
await page.waitForFunction(() => "harness" in window);
const me = player(() => page);

async function shootGame(name: string, html: string) {
  const shoot = async (moment: string) => {
    await me.rest();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${out}/${name}-${moment}.png` });
  };
  await shoot("1-start");
  if (name.startsWith("pop_quiz")) {
    const questions = html.split("<h3>").slice(1);
    for (const [i, q] of questions.entries()) {
      const options = [...q.matchAll(/<li( class="right")?><b>(.*?)<\/b>/g)];
      if (i === 0) {
        await me.tap(options.find((o) => !o[1])![2]);
        await shoot("2-wrong");
      }
      await me.tap(options.find((o) => o[1])![2]);
      if (i === 0) await shoot("3-half");
      if (i < questions.length - 1) await me.next();
      await me.rest(); // the next question comes in from the side, and a click on its way would miss it
    }
  } else if (name.startsWith("game_spot")) {
    const lines = linesOf(html);
    await me.tap(lines.find((l) => !l.wrong)!.says);
    await shoot("2-wrong");
    await me.tap(lines.find((l) => l.wrong)!.says);
    await page.waitForTimeout(1700);
    await shoot("3-half");
  } else if (name.startsWith("game_guess")) {
    for (const [i, { value, low, high }] of asksOf(html).entries()) {
      await me.guess(i, i ? (value - low) / (high - low) : 0.35);
      if (!i) await shoot("2-guess");
      await me.set(i);
      await shoot("3-half");
    }
  } else {
    const moves = solutionOf(html);
    const half = Math.ceil(moves.length / 2);
    const last = moves.at(-1)!;
    await me.place(moves[0].card, last.place);
    await shoot("2-wrong");
    for (const m of moves.slice(0, half)) await me.place(m.card, m.place);
    await me.tap(last.card);
    await shoot("3-half");
    await me.tap(last.card);
    for (const m of moves.slice(half)) await me.place(m.card, m.place);
  }
  await page.mouse.move(1, 1);
  await me.finished();
  await shoot("4-done");
}

for (const [length, slides] of Object.entries({ short: { ...SHORT, ...GAMES, slider: SLIDER }, full: { ...filled(1), ...filledGames(1) }, over: { ...filled(1.6), ...filledGames(1.6) }, zh: GAMES_ZH })) {
  for (const [template, html] of Object.entries(slides)) {
    for (const [deck, tokens] of Object.entries(DECKS)) {
      const name = `${template}-${length}-${deck}`;
      if (!new RegExp(filter).test(name)) continue;
      await page.evaluate(([html, tokens]) => (window as unknown as { harness: Harness }).harness.frame({ html, tokens }), [html, tokens] as const);
      await page.waitForFunction(() => (window as unknown as { harness: Harness }).harness.reports.length > 0);
      const report = await page.evaluate(() => (window as unknown as { harness: Harness }).harness.reports[0]);
      const frame = page.frames()[1];
      const fit = await frame.evaluate(() => document.querySelector("section")!.style.cssText);
      console.log(name, report.ms, fit, report.ok ? "ok" : report.issues.map((i) => i.message));
      if (GAME_TEMPLATES.includes(template as GameTemplate)) {
        await shootGame(name, html);
        continue;
      }
      // With the mouse: Playwright's own click misses in a scaled frame that has its own process.
      if (template === "check_question") {
        const { x, y } = await frame.evaluate(() => document.querySelectorAll("summary")[1].getBoundingClientRect());
        await page.mouse.click(((x + 60) * 1280) / 1920, ((y + 20) * 1280) / 1920);
        await page.waitForTimeout(100);
      }
      await page.screenshot({ path: `${out}/${name}.png` });
    }
  }
}
await browser.close();
await close();
