// A student in the real app while the model is away, in headless Chromium. Run it by hand against a dev server whose model
// refuses (a plan that is over, or scripts/stand-in-model.ts told to be away):
//   pnpm tsx tests/outage/drive.ts http://localhost:3111 /some/folder
// Checks: a small deck can still be imported and opened; he says on the slide that he can't explain it, on the next one shortly, that a question is kept and offers no
// retry; a course on a topic and one from pasted text are refused in true words, with what was typed still there; a question
// asked without internet is kept too; both are still there after loading the page again; and an error page in place of the
// health route isn't taken for the end of the outage. Then the model "works again" (this page alone is told so, with a scripted lesson and answer): the lesson begins by itself where they
// are, the questions are offered again, and one press gets an answer.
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
  context.setDefaultTimeout(120_000); // the dev server builds a page the first time it's asked for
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
  await page.locator("[data-guide]").waitFor();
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

  // Without internet the health route can't be asked either, so he says something else.
  const QUESTIONS = ["Why does it have four chambers?", "And what is a valve?"];
  await context.setOffline(true);
  await page.keyboard.press("/");
  await page.keyboard.type(QUESTIONS[1]);
  await page.keyboard.press("Enter");
  await hears(page, copy.away.questionOffline);
  await page.screenshot({ path: `${out}/5-offline.png` });
  await context.setOffline(false);
  const kept = () => page.evaluate((id) => (JSON.parse(localStorage.getItem(`learnease:kept:${id}`) ?? "[]") as { event: { question: string } }[]).map((k) => k.event.question), session.id as string);
  assert.deepEqual((await kept()).sort(), [...QUESTIONS].sort());
  ok("a question asked without internet: he says that he can't get through, and it is kept beside the first");

  // From here on this page is told what the check wants it to hear.
  let answer: () => { status?: number; body?: string; json?: object } = () => ({ status: 502, body: "<h1>Bad gateway</h1>" });
  let looks = 0;
  await page.route("**/api/health**", (r) => { looks++; return r.fulfill(answer()); });
  await page.reload();
  await page.locator("[data-guide]").waitFor();
  for (let i = 0; looks < 2; i++) { assert.ok(i < 60, "the page doesn't look again"); await page.waitForTimeout(1000); }
  await page.waitForTimeout(1000);
  assert.deepEqual((await kept()).sort(), [...QUESTIONS].sort());
  assert.equal(await page.getByRole("button", { name: new RegExp(`^(${copy.away.yes}|${copy.ask.retry})$`) }).count(), 0);
  ok("the page loaded again still has both, and an error page in place of the health route isn't taken for the end of the outage");

  /* ---------- it works again ---------- */
  // All he says from here on, as a step may be over before the next check looks.
  await page.evaluate(() => {
    const said = ((window as unknown as { __said: string[] }).__said = []) as string[];
    setInterval(() => { for (const el of document.querySelectorAll<HTMLElement>("[data-say]")) if (said.at(-1) !== el.innerText) said.push(el.innerText); }, 100);
  });
  await page.route("**/api/sessions/*/lessons", (r) => {
    const { nodeId } = r.request().postDataJSON();
    return r.fulfill(sse([{ type: "lesson.ready", lesson: { id: `l_${nodeId}`, nodeId, version: 1, status: "ready", steps: [step("s1", { say: "Now I can explain it." }), step("s2", { say: "And this is the next step." })] } }]));
  });
  const asked: string[] = [];
  await page.route("**/api/sessions/*/ask", (r) => {
    const { nodeId, question } = r.request().postDataJSON();
    asked.push(question);
    const aside = { id: "ls_answer", nodeId, aside: { eventId: "ev_1", after: null }, version: 1, status: "writing", steps: [] };
    return r.fulfill(sse([{ type: "accepted", eventId: "ev_1" }, { type: "lesson.started", lesson: aside }, { type: "lesson.step", lessonId: "ls_answer", step: step("ls_answer.1", { say: "Two for the lungs and two for the body." }) },
      { type: "lesson.ready", lesson: { ...aside, version: 2, status: "ready", steps: [step("ls_answer.1", { say: "Two for the lungs and two for the body." })] } }, { type: "done", eventId: "ev_1" }]));
  });
  answer = () => ({ json: { ok: true, services: { model: { state: "working" } } } });
  // While he is still at the question he asks whether they want the answer now. Once he has gone on with the slide, the
  // question is offered beside what he says. Either way it is one press.
  const again = page.getByRole("button", { name: new RegExp(`^(${copy.away.yes}|${copy.ask.retry})$`) }).first();
  await again.waitFor({ timeout: 45_000 });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/3-back.png` });
  ok("it works again: the questions are offered, without anything being pressed");
  await again.click();
  await heard(page, "Two for the lungs and two for the body");
  assert.ok(asked.length && asked.every((q) => QUESTIONS.includes(q)), JSON.stringify(asked));
  ok(`one press asks again what they asked, and he answers it (${asked.length} of ${QUESTIONS.length})`);
  await heard(page, "Now I can explain it");
  ok("and the slide's lesson begins by itself");
  if (asked.length < QUESTIONS.length) {
    await again.waitFor({ timeout: 30_000 });
    await page.screenshot({ path: `${out}/6-second.png` });
    await again.click();
    for (let i = 0; asked.length < QUESTIONS.length; i++) { assert.ok(i < 100, "the second question isn't asked"); await page.waitForTimeout(100); }
  }
  assert.deepEqual([...asked].sort(), [...QUESTIONS].sort());
  for (let i = 0; (await kept()).length; i++) { assert.ok(i < 100, `still kept: ${await kept()}`); await page.waitForTimeout(100); }
  ok("the other question is offered after it, one press each, and nothing answered is kept any longer");
  assert.deepEqual(broken, []);
} finally {
  await browser.close();
}
