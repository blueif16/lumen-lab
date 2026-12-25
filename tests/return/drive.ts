// Coming back, in a real browser on the running app: the card on /courses, "Study unit 2", and a course that couldn't be
// planned. No model is needed: the slides are uploaded, and what a plan would have written into the local database is written
// here. It never runs on anything but a database on this machine.
//   npx tsx --env-file=.env.local tests/return/drive.ts [folder for the pictures] [http://localhost:3111]
import { mkdirSync } from "node:fs";
import pg from "pg";
import { chromium, type Page } from "playwright";
import { newPage } from "../remote";

const [dir = "/tmp/return", base = "http://localhost:3111"] = process.argv.slice(2);
const url = process.env.DATABASE_URL ?? "";
if (!/@(172\.|127\.|localhost|10\.|192\.168\.)/.test(url)) throw new Error("DATABASE_URL isn't a database on this machine.");
mkdirSync(dir, { recursive: true });
let bad = 0;
const check = (ok: boolean, what: string) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "BAD "} ${what}`); };
const H = 3600_000;

const slide = (title: string, body: string) => ({
  name: `${title.toLowerCase().replace(/\W+/g, "-")}.html`, mimeType: "text/html",
  buffer: Buffer.from(`<!doctype html><html><head><title>${title}</title></head><body style="font-family:sans-serif;padding:80px"><h1>${title}</h1><p style="font-size:32px">${body}</p></body></html>`),
});
const ONE = [slide("What pulls the sea", "The Moon pulls the water nearest to it a little harder than the rest of the Earth."), slide("Two high tides a day", "The Earth turns under both bulges, so most coasts see two high tides a day.")];
const TWO = [slide("Spring tides", "When the Sun and the Moon pull along one line, high tides are higher."), slide("Neap tides", "When they pull at a right angle, high tides are lower.")];

const db = new pg.Client({ connectionString: url });
await db.connect();
const browser = await chromium.launch();
const made: string[] = [];
try {
  const page = await newPage(browser, base, { viewport: { width: 1440, height: 810 } });
  page.context().setDefaultTimeout(120_000); // the dev server is shared, and slow when many work at once
  page.on("pageerror", (e) => { bad++; console.log("BAD  error on the page:", e.message.slice(0, 300)); });
  const shot = (what: string, p: Page = page) => p.screenshot({ path: `${dir}/${what}.png` });
  /** The dev server reloads a page whenever anybody saves a file, also in the middle of opening it. */
  const go = (to: string) => page.goto(to).catch(async (e: Error) => { if (!/ERR_ABORTED|interrupted/.test(e.message)) throw e; await page.waitForTimeout(1500); return page.goto(to); });
  const card = async (id: string) => { await go(`${base}/courses`); return page.locator(`a[href="/courses/${id}"] .c-card-note`).innerText(); };

  /* a course of two units, the first one made and the second one waiting */
  const upload = async (id: string, files: typeof ONE) => {
    const form = new FormData();
    for (const x of files) form.append("files", new File([x.buffer], x.name, { type: x.mimeType }));
    const res = await page.request.post(`${base}/api/courses/${id}/uploads`, { multipart: form, timeout: 120_000 });
    if (!res.ok()) throw new Error(`the upload: ${res.status()} ${await res.text()}`);
  };
  const { id } = await (await page.request.post(`${base}/api/courses`, { data: { title: "Why the sea rises and falls" } })).json() as { id: string };
  made.push(id);
  await upload(id, ONE);
  const slides = async (n: number) => {
    for (let i = 0; i < 90; i++) {
      const d = await (await page.request.get(`${base}/api/courses/${id}`)).json() as { ready: boolean; slides: { id: string }[] };
      if (d.ready && d.slides.length >= n) return d.slides.map((s) => s.id);
      await page.waitForTimeout(1000);
    }
    throw new Error(`the course never had ${n} slides`);
  };
  const first = await slides(2);
  const owner = (await db.query(`select owner_id from lumen.courses where id = $1`, [id])).rows[0].owner_id as string;
  const now = Date.now();
  const mapRow = (course: string, status: string, error: string | null, at: number) => db.query(
    `insert into lumen.maps (course_id, topic, owner, status, error, created_at) values ($1, 'why the sea rises and falls', $2, $3, $4, $5)`, [course, owner, status, error, at]);
  await mapRow(id, "ready", null, now - 10 * H);
  const unit = (n: number, title: string, phase: string, ids: string[], at: number | null) => db.query(
    `insert into lumen.map_units (course_id, n, title, about, sections, phase, started_at, slide_ids) values ($1, $2, $3, 'You can say why.', $4, $5, $6, $7)`,
    [id, n, title, JSON.stringify([{ title, point: "", facts: [], from: [] }]), phase, at, JSON.stringify(ids)]);
  await unit(1, "What pulls the sea", "imported", first, now - 10 * H);
  await unit(2, "Higher and lower tides", "planned", [], null);
  const fresh = await card(id);
  check(fresh === "Unit 1 is ready for you", `the card, before anything was opened: ${fresh}`);
  await shot("1-card");

  await go(`${base}/courses/${id}`);
  const study = page.getByRole("button", { name: "Study unit 1" });
  await study.waitFor({ timeout: 120_000 }).catch(async (e: Error) => { await shot("x-no-button"); console.log((await page.locator("body").innerText()).slice(0, 600)); throw e; });
  await study.click();
  await page.waitForURL(/\/learn\//, { timeout: 120_000 });
  await page.locator("[data-rail]").waitFor({ timeout: 120_000 });
  const lesson = page.url();
  const place = () => page.locator("[data-rail] p[aria-label]").getAttribute("aria-label");
  check(await place() === "Slide 1 of 2", `"Study unit 1" opens ${await place()}`);

  /* the second unit arrives while the lesson of the first is still open in another tab */
  await upload(id, TWO);
  const all = await slides(4);
  await db.query(`update lumen.map_units set phase = 'imported', started_at = $2, slide_ids = $3 where course_id = $1 and n = 2`, [id, now, JSON.stringify(all.slice(2))]);
  console.log(`     the card, with unit 2 there: ${await card(id)}`);
  await go(`${base}/courses/${id}`);
  await page.waitForTimeout(1500);
  await shot("2-course");
  await page.getByRole("button", { name: "Study unit 2" }).click();
  await page.waitForURL(/\/learn\//, { timeout: 120_000 });
  await page.locator("[data-rail]").waitFor({ timeout: 120_000 });
  await page.waitForTimeout(3000);
  check(page.url() === lesson, `it's the same study session, and the address says nothing more: ${page.url()}`);
  check(await place() === "Slide 3 of 4", `"Study unit 2" opens ${await place()}`);
  await shot("3-unit2");
  await page.reload();
  await page.locator("[data-rail]").waitFor({ timeout: 120_000 });
  check(await place() === "Slide 3 of 4", `loading the page again keeps them there: ${await place()}`);

  /* the same lesson on a phone, with everything that stands around it on /learn */
  const phone = await page.context().browser()!.newContext({ viewport: { width: 390, height: 664 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, storageState: await page.context().storageState() });
  phone.setDefaultTimeout(120_000);
  const small = await phone.newPage();
  small.on("pageerror", (e) => { bad++; console.log("BAD  error on the phone's page:", e.message.slice(0, 300)); });
  await small.goto(lesson);
  await small.locator("[data-rail]").waitFor({ timeout: 120_000 });
  await small.waitForTimeout(2500);
  await shot("4-phone", small);
  check(!(await small.locator(".fixed.bottom-5 > button").isVisible()), "nothing stands over his words");
  await small.locator("button[aria-label=More]").tap();
  await small.waitForTimeout(300);
  await shot("5-phone-more", small);
  const doubt = await small.locator(".fixed.bottom-5 > button").boundingBox(), more = await small.locator("[data-more]").boundingBox();
  check(!!doubt && !!more && doubt.width > 100 && more.y + more.height <= doubt.y && more.y > 0 && doubt.y + doubt.height <= 664, `"something is wrong here" comes with More: ${JSON.stringify([doubt, more])}`);
  await phone.close();

  /* one that failed before today, with words that blamed the topic, and one whose planning was cut off long ago */
  for (const [what, status, error] of [["failed", "failed", "I couldn't plan this course. A few more words about what you'd like to learn may help."], ["stuck", "planning", null]] as const) {
    const course = `c_drive${what}${now.toString(36)}`;
    made.push(course);
    await db.query(`insert into lumen.courses (id, title, created_at, owner_id) select $1, 'Why the sea rises and falls', $2, owner_id from lumen.courses where id = $3`, [course, now - 72 * H, id]);
    await mapRow(course, status, error, now - 72 * H);
    // What really happened to the first: the model refused. Every call is written down, so that is known.
    if (what === "failed") await db.query(
      `insert into lumen.calls (id, role, served_model, affinity_key, total_ms, reasoning_effort, retries, status, error, created_at) values ($1, 'map_plan', 'drive', $2, 1, 'none', 0, 'error', '402 Payment Required', $3)`, [`drive_${course}`, `${course}:map`, now - 72 * H]);
    // The second was picked up once before, and cut off again.
    await db.query(`update lumen.maps set resumed = 1 where course_id = $1`, [course]);
    console.log(`     the card of the ${what} one: ${await card(course)}`);
    await go(`${base}/courses/${course}`);
    const again = page.getByRole("button", { name: "Plan it again" });
    // The server looks for work that was cut off once a minute.
    const since = Date.now();
    await again.waitFor({ timeout: 150_000 }).catch(() => {});
    console.log(`     after ${Math.round((Date.now() - since) / 1000)} s:`);
    check(await again.isVisible(), `the ${what} one says what happened and has one button: ${(await page.locator("main").innerText()).replace(/\s*\n\s*/g, " | ").slice(0, 400)}`);
    await shot(`6-${what}`);
    if (what === "failed") {
      await again.click();
      await page.waitForTimeout(4000);
      const rows = (await db.query(`select count(*)::int n from lumen.maps where owner = $1`, [owner])).rows[0].n as number;
      check(rows === 2, `pressing it makes no second course: ${rows} maps, and the page says: ${(await page.locator("main").innerText()).replace(/\s*\n\s*/g, " | ").slice(0, 300)}`);
      await shot("7-again");
    }
  }
} finally {
  // The app takes away what it made itself, with its slides and sessions.
  if (made[0]) await (await browser.contexts()[0]?.request.delete(`${base}/api/courses/${made[0]}`).catch(() => null))?.dispose();
  await browser.close();
  await db.query(`delete from lumen.calls where served_model = 'drive'`);
  for (const id of made) for (const [table, column] of [["map_units", "course_id"], ["maps", "course_id"], ["courses", "id"]] as const) {
    await db.query(`delete from lumen.${table} where ${column} = $1`, [id]).catch((e: Error) => console.log(`     left in the local database: ${table} of ${id} (${e.message.split("\n")[0]})`));
  }
  await db.end();
}
console.log(bad ? `\n${bad} not right` : "\nall right");
process.exit(bad ? 1 : 0);
