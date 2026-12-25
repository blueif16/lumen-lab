// In the browser: what they read when a course, a unit or a library course can't be had now, the card of a course that couldn't be
// planned, and the files that were left out of an import.
// Everything is answered here (page.route), so nothing is made. It needs a course that this browser may open, planned from a topic, with no
// slides yet, on a server of your own (a row in courses without an owner, and one in maps that failed):
//   pnpm tsx tests/roadmap/refused.drive.ts <base> <pictures folder> <course id> [a course of imported slides]
import { chromium } from "playwright";
import { copy } from "../../lib/copy";
import { newPage } from "../remote";

const [base, dir, course, imported] = process.argv.slice(2);
let bad = 0;
const check = (ok: boolean, what: string) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "BAD "} ${what}`); };
const USED = "You've used up your day. New lessons start again in 5 hours.";
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const unit = (n: number, status: string) => ({ n, title: `Unit about ${n}`, about: "You can say why.", sections: ["One", "Two"], status, opensAt: null, slideIds: [] });
const map = (more: object) => ({ courseId: course, topic: "Tides", status: "ready", units: [], sources: [], createdAt: Date.now(), ...more });

const browser = await chromium.launch();
try {
  const page = await newPage(browser, base, { viewport: { width: 1280, height: 900 } });
  page.on("pageerror", (e) => { bad++; console.log("BAD  error on the page:", e.message.slice(0, 300)); });
  const box = page.getByRole("combobox").first();

  await page.route("**/api/search?*", (r) => r.fulfill(json({ query: new URL(r.request().url()).searchParams.get("q"), hits: [], close: false })));
  await page.route("**/api/maps", (r) => r.fulfill(json({ error: USED, opensAt: Date.now() + 5 * 3600_000 }, 429)));
  await page.goto(`${base}/about`);
  await box.fill("knots");
  await page.getByRole("button", { name: /Plan a course on/ }).click();
  await page.getByText(USED).waitFor({ timeout: 5000 }).catch(() => {});
  check(await page.getByText(USED).isVisible(), "the search box says in the server's words why there is no course now");
  await page.screenshot({ path: `${dir}/refused-search.png` });

  await page.route(`**/api/courses/${course}/map`, (r) => r.fulfill(json(map({ units: [unit(1, "ready"), unit(2, "planned")] }))));
  await page.route(`**/api/courses/${course}/units/2`, (r) => r.fulfill(json({ error: USED, opensAt: Date.now() + 5 * 3600_000 }, 429)));
  await page.goto(`${base}/courses/${course}`);
  await page.getByRole("button", { name: /unit 2/i }).click();
  await page.getByText(USED).waitFor({ timeout: 5000 }).catch(() => {});
  check(await page.getByText(USED).isVisible(), "a unit says in the server's words why it isn't made now");
  await page.screenshot({ path: `${dir}/refused-unit.png`, fullPage: true });

  await page.route("**/api/catalog/heart", (r) => r.fulfill(json({ error: USED }, 429)));
  await page.goto(`${base}/explore/heart`);
  await page.getByRole("button", { name: copy.explore.add }).click();
  await page.getByText(USED).waitFor({ timeout: 5000 }).catch(() => {});
  check(await page.getByText(USED).isVisible(), "a library course says in the server's words why it isn't added now");

  // Its card is made on the server, from the row as it is: the lines themselves are in tests/return/cards.test.ts.
  await page.goto(`${base}/search`);
  const tile = page.locator("li, div.group").filter({ has: page.locator(`a[href="/courses/${course}"]`) }).last();
  check(/We couldn't plan it|We couldn't tell what to teach|Open it to read where you can get help/.test(await tile.innerText()), "its card under the search box says that it couldn't be planned");
  await page.screenshot({ path: `${dir}/refused-card.png`, fullPage: true });

  if (imported) {
    await page.evaluate((id) => sessionStorage.setItem(`learnease:skipped:${id}`, JSON.stringify(["week 3.odp"])), imported);
    await page.goto(`${base}/courses/${imported}`);
    const left = page.getByText("We couldn't read week 3.odp, so it was left out.");
    await left.waitFor({ timeout: 8000 }).catch(() => {});
    check(await left.isVisible(), "the page of an imported course names the file that was left out");
  }
} finally {
  await browser.close();
}
console.log(bad ? `${bad} wrong` : "all as it should be");
process.exit(bad ? 1 : 0);
