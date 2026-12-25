// A student in the real app while the model is away, in headless Chromium. Run it by hand against a dev server whose model
// refuses (a plan that is over, or scripts/stand-in-model.ts told to be away):
//   pnpm tsx tests/outage/drive.ts http://localhost:3111 /some/folder
// Checks: a small deck can still be imported and opened; he says on the slide that he can't explain it, on the next one shortly, that a question is kept and offers no
// retry; a course on a topic and one from pasted text are refused in true words, with what was typed still there. Then the
// model "works again" (this page alone is told so, with a scripted lesson and answer): the lesson begins by itself where they
// are, the question is offered again, and one press gets its answer.
import { strict as assert } from "node:assert";
import { mkdirSync } from "node:fs";
import { chromium, type Page } from "playwright";
import { copy } from "@/lib/copy";
import { makePptx } from "../fixtures/make-pptx";
import { letIn } from "../remote";
import { step } from "../lesson/fixtures";

const [base = "http://localhost:3111", out = "/tmp/outage-shots"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const ok = (what: string) => console.log(`ok  ${what}`);
const says = (page: Page) => page.locator("[data-say]").first();
const hears = async (page: Page, words: string, ms = 30_000) => {
  // A long step is cut into pages, so its first sentence is what can be waited for.
  await page.locator("[data-say]", { hasText: words.split(". ")[0] }).first().waitFor({ timeout: ms }).catch(async (e: Error) => {
    throw new Error(`he didn't say "${words.split(". ")[0]}" but "${await says(page).innerText().catch(() => "nothing")}" (${e.message.split("\n")[0]})`);
  });
};
const heard = (page: Page, words: string) => page.waitForFunction((w) => (window as unknown as { __said: string[] }).__said.some((t) => t.includes(w)), words, { timeout: 30_000 })
  .catch(async () => { throw new Error(`he never said "${words}" but ${JSON.stringify(await page.evaluate(() => (window as unknown as { __said: string[] }).__said))}`); });
const sse = (events: { type: string; [k: string]: unknown }[]) => ({ status: 200, contentType: "text/event-stream", body: events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join("") });

const DECK = await makePptx([["Two pumps", "The heart is two pumps side by side. The right one sends blood to the lungs."], ["Four chambers", "Each pump has a small chamber that fills and a large one that pushes."]]
  .map(([title, text]) => ({ items: [{ kind: "title", lines: [title] }, { kind: "body", lines: [text] }] })));

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await letIn(context, base);
  const page = await context.newPage();
  const broken: string[] = [];
  page.on("pageerror", (e) => broken.push(e.message));

  /* ---------- away ---------- */
  const health = await context.request.get(`${base}/api/health`);
  const { services } = await health.json();
  assert.equal(health.status(), 503, "this check needs a model that is away");
  ok(`GET /api/health: 503, the model is ${services.model.state}`);

  const { id: courseId } = await (await context.request.post(`${base}/api/courses`, { data: { title: "Check: outage" } })).json();
  await context.request.post(`${base}/api/courses/${courseId}/uploads`, { multipart: { files: { name: "heart.pptx", mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation", buffer: Buffer.from(DECK) } } });
  for (let i = 0; !(await (await context.request.get(`${base}/api/courses/${courseId}`)).json()).ready; i++) {
    assert.ok(i < 60, "the deck wasn't read in a minute");
    await new Promise((r) => setTimeout(r, 1000));
  }
  const made = await context.request.post(`${base}/api/sessions`, { data: { courseId } });
  const session = await made.json();
  assert.ok(made.ok(), `no session: ${made.status()} ${JSON.stringify(session)}`);
  await page.goto(`${base}/learn/${session.id}`);
  await page.locator("[data-guide]").waitFor({ timeout: 60_000 });
  ok("a deck is imported and opened while the model is away");
  await page.keyboard.press("ArrowRight");
  await hears(page, copy.away.lesson);
  await page.screenshot({ path: `${out}/1-slide.png` });
  ok("on the slide he says that he can't explain it, and what still works");

  // He goes on talking on the slide they go to, so nothing is pressed there: one more step would be past its only one.
  await page.keyboard.press("ArrowDown");
  await hears(page, copy.away.lessonAgain);
  ok("on the next slide he says it shortly");

  await page.keyboard.press("/");
  await page.keyboard.type("Why does it have four chambers?");
  await page.keyboard.press("Enter");
  await hears(page, copy.away.question);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/2-question.png` });
  assert.equal(await page.locator("[data-bubble]").getByRole("button", { name: copy.ask.retry }).count(), 0);
  ok("a question: he says that it is kept, and offers no retry that can't help");

  const other = await context.newPage();
  other.on("pageerror", (e) => broken.push(e.message));
  const pasted = "Volcanoes let hot rock out of the ground. ".repeat(40).trim();
  const [topic, text] = await Promise.all([
    context.request.post(`${base}/api/maps`, { data: { topic: "Volcanoes of Iceland" } }),
    context.request.post(`${base}/api/maps/document`, { data: { text: pasted } }),
  ]);
  assert.deepEqual([topic.status(), await topic.json(), text.status(), await text.json()], [503, { error: copy.maps.error.modelDown }, 503, { error: copy.maps.error.modelDown }]);
  ok("a course on a topic and one from pasted text: both routes refuse with the same true words");
  await other.goto(`${base}/courses`);
  await other.getByRole("button", { name: copy.importer.paste }).first().click();
  await other.locator("textarea").first().fill(pasted);
  await other.locator('form:has(textarea) button[type="submit"]').first().click();
  await other.getByText(copy.maps.error.modelDown).first().waitFor({ timeout: 15_000 });
  assert.equal(await other.locator("textarea").first().inputValue(), pasted);
  await other.screenshot({ path: `${out}/4-import.png` });
  await other.close();
  ok("the import box says so too, and the pasted text is still in it");

  /* ---------- it works again ---------- */
  // All he says from here on, as a step may be over before the next check looks.
  await page.evaluate(() => {
    const said = ((window as unknown as { __said: string[] }).__said = []) as string[];
    setInterval(() => { for (const el of document.querySelectorAll<HTMLElement>("[data-say]")) if (said.at(-1) !== el.innerText) said.push(el.innerText); }, 100);
  });
  await page.route("**/api/health**", (r) => r.fulfill({ json: { ok: true, services: { model: { state: "working" } } } }));
  await page.route("**/api/sessions/*/lessons", (r) => {
    const { nodeId } = r.request().postDataJSON();
    return r.fulfill(sse([{ type: "lesson.ready", lesson: { id: `l_${nodeId}`, nodeId, version: 1, status: "ready", steps: [step("s1", { say: "Now I can explain it." }), step("s2", { say: "And this is the next step." })] } }]));
  });
  let asked: { question?: string } | null = null;
  await page.route("**/api/sessions/*/ask", (r) => {
    asked = r.request().postDataJSON();
    const { nodeId } = r.request().postDataJSON();
    const aside = { id: "ls_answer", nodeId, aside: { eventId: "ev_1", after: null }, version: 1, status: "writing", steps: [] };
    return r.fulfill(sse([{ type: "accepted", eventId: "ev_1" }, { type: "lesson.started", lesson: aside }, { type: "lesson.step", lessonId: "ls_answer", step: step("ls_answer.1", { say: "Two for the lungs and two for the body." }) },
      { type: "lesson.ready", lesson: { ...aside, version: 2, status: "ready", steps: [step("ls_answer.1", { say: "Two for the lungs and two for the body." })] } }, { type: "done", eventId: "ev_1" }]));
  });
  // While he is still at the question he asks whether they want the answer now. Once he has gone on with the slide, the
  // question is offered beside what he says. Either way it is one press.
  const again = page.getByRole("button", { name: new RegExp(`^(${copy.away.yes}|${copy.ask.retry})$`) }).first();
  await again.waitFor({ timeout: 45_000 });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/3-back.png` });
  ok("it works again: the question is offered, without anything being pressed");
  await again.click();
  await heard(page, "Two for the lungs and two for the body");
  assert.equal((asked as { question?: string } | null)?.question, "Why does it have four chambers?");
  ok("one press asks the same question again, and he answers it");
  await heard(page, "Now I can explain it");
  ok("and the slide's lesson begins by itself");
  assert.deepEqual(broken, []);
} finally {
  await browser.close();
}
