// Goes through the lessons that come with the app as a student does, in the real page, while the model is away: every step is
// said, a wrong pick gets its nudge, the right one its reply, a tap finds its thing. Run it by hand against a server whose
// model is refused or told to be away (scripts/stand-in-model.ts, /outage):
//   pnpm tsx tests/lesson/drive-kept.ts http://localhost:3111 heart=<course id> [first slide] [last slide] [folder for pictures]
import { strict as assert } from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { onSlide } from "../../lib/teaching/prepared";
import { keptLesson } from "../../lib/teaching/kept";
import type { Target } from "../../lib/types";
import { letIn } from "../remote";

const [base, pair, from = "1", to = "99", out] = process.argv.slice(2);
const [catalog, courseId] = pair.split("=");
const decks = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../fixtures/deck-targets.json"), "utf8")) as Record<string, { order: number; title: string; targets: Target[] }[]>;
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await letIn(context, base);
  const { id } = await (await context.request.post(`${base}/api/sessions`, { data: { courseId } })).json() as { id: string };
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  // A dev server that several people save into loads the page again now and then: said below when a step doesn't come.
  const heard: string[] = [];
  page.on("load", () => heard.push("the page loaded"));
  page.on("requestfailed", (r) => { if (/lessons|tree/.test(r.url())) heard.push(`${r.url().split("/").at(-1)} broke off: ${r.failure()?.errorText}`); });
  page.on("response", (r) => { if (/lessons|tree/.test(r.url())) heard.push(`${r.url().split("/").at(-1)} ${r.status()}`); });
  /** After a load in the middle he asks whether to go on, and an arrow key says yes. Without one, a first step that doesn't come is a fault. */
  const loadedAgain = () => heard.filter((h) => h === "the page loaded").length > 1;
  await page.goto(`${base}/learn/${id}`);
  const bubble = page.locator("[data-bubble]"), next = page.getByRole("button", { name: "Next slide" });
  await next.waitFor();
  for (const slide of decks[catalog]) {
    if (slide.order > Number(to)) break;
    if (slide.order > 1) await next.click();
    if (slide.order < Number(from)) continue;
    const t0 = performance.now();
    let firstMs = 0;
    const steps = onSlide(keptLesson(catalog, slide.title)!, slide.targets);
    for (const [i, step] of steps.entries()) {
      // The bubble shows a longer step a sentence or two at a time, and an arrow key turns that page too.
      const begins = bubble.getByText(step.say.split(/(?<=[.?!:]) /)[0].slice(0, 40)).first();
      for (let presses = 0; !(await begins.waitFor({ timeout: i ? 1200 : 15_000 }).then(() => true, () => false)); presses++) {
        assert((i || loadedAgain()) && presses < 4, `slide ${slide.order}, step ${i + 1} never came: "${step.say}". The bubble says: ${await bubble.allInnerTexts()}. So far: ${heard.join(", ")}`);
        await page.keyboard.press("ArrowRight");
      }
      firstMs ||= performance.now() - t0;
      if (step.act?.type === "choose") {
        for (const o of [step.act.options.find((x) => !x.right)!, step.act.options.find((x) => x.right)!]) {
          const option = bubble.getByRole("button", { name: o.label });
          if (!(await option.waitFor({ timeout: 1500 }).then(() => true, () => false))) await page.keyboard.press("ArrowRight"); // the page with the question
          await option.click({ timeout: 4000 });
          await bubble.getByText(o.reply.slice(0, 40)).first().waitFor({ timeout: 4000 });
        }
        if (out) await page.screenshot({ path: path.join(out, `${catalog}-${slide.order}-${i + 1}.png`) });
      }
      if (step.check) {
        const [x0, y0, x1, y1] = slide.targets.find((t) => t.n === step.check!.n)!.bbox!;
        const box = (await page.locator("div:not([inert]) > div iframe:not([inert])").first().boundingBox())!;
        await page.mouse.click(box.x + ((x0 + x1) / 2) * box.width, box.y + ((y0 + y1) / 2) * box.height);
        await bubble.getByText(step.check.right.slice(0, 40)).first().waitFor({ timeout: 4000 });
      }
      if (i < steps.length - 1) await page.keyboard.press("ArrowRight");
    }
    console.log(`${catalog} ${slide.order}: ${steps.length} steps, the first after ${(firstMs / 1000).toFixed(1)} s${loadedAgain() ? " (the page was loaded again on the way)" : ""}`);
  }
  assert.deepEqual(problems, []);
} finally {
  await browser.close();
}
process.exit(0);
