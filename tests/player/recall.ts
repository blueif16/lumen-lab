// Coming back to a course on a later day, in the real app in headless Chromium and without the model: his welcome and the
// questions that are due, the lesson after them, the end of the course, and the page "What you know". Run it by hand on a dev
// server whose database this machine can write to, because it puts a short lesson of its own into the session it makes:
//   pnpm tsx --env-file=.env.local tests/player/recall.ts http://localhost:3111 [courseId]
//   SHOTS=<folder>: a picture of each state.
// Its guest carries the mark of a check. Half a minute on a quiet machine.
import path from "node:path";
import { chromium } from "playwright";
import type { Lesson, LessonStep, SessionView, TrailEvent } from "../../lib/types";
import { newPage } from "../remote";

const [base = "http://localhost:3111", courseId = "c_fg5nnk27ymum"] = process.argv.slice(2);
const { saveLesson } = await import("../../lib/agents/lesson-store");
const DAY = 86_400_000;
const plain = { detour: false, move: "none", at: null, to: null, face: "attentive", pace: "press", check: null, anchors: [] } satisfies Omit<LessonStep, "id" | "say">;
const question = (say: string, right: string, wrong: string): LessonStep => ({
  ...plain, id: "s2", say, face: "curious",
  act: { type: "choose", options: [{ label: wrong, right: false, reply: `It isn't "${wrong}". Think of which way it has to go.` }, { label: right, right: true, reply: "Yes, that's it." }] },
});

let failed = 0;
const check = (what: string, ok: boolean, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${more && `  (${more})`}`); };

const browser = await chromium.launch();
try {
  const page = await newPage(browser, base, { viewport: { width: 1440, height: 810 } });
  page.on("pageerror", (e) => check(`no error on the page: ${e.message}`, false));
  const api = page.context().request;
  const session = (await (await api.post(`${base}/api/sessions`, { data: { courseId } })).json()) as SessionView;
  const trunk = session.nodes.filter((n) => n.kind === "trunk"), last = trunk.at(-1)!;
  const asked = [question("Which side of the heart sends blood to the lungs?", "The right side", "The left side"), question("What do valves do?", "They stop blood from flowing back", "They push the blood")];
  const put = async (i: number, steps: LessonStep[]) => {
    const node = trunk[i], lesson: Lesson = { id: `l_${node.id.slice(2)}`, nodeId: node.id, version: 1, status: "ready", steps };
    await saveLesson(session.id, lesson, "open");
    return lesson;
  };
  const lessons = [
    await put(0, [{ ...plain, id: "s1", say: "This is where the lesson begins." }, asked[0], { ...plain, id: "s3", say: "That was the first slide." }]),
    await put(1, [{ ...plain, id: "s1", say: "This is the second slide." }, asked[1], { ...plain, id: "s3", say: "That was the second slide." }]),
  ];
  await put(trunk.length - 1, [{ ...plain, id: "s1", say: "This is the last slide." }]);
  const at = Date.now() - 4 * DAY;
  const events = lessons.flatMap((l, i): TrailEvent[] => {
    const spot = { nodeId: l.nodeId, lessonId: l.id };
    return [{ type: "step", ...spot, stepId: "s2", at: at + i * 9000, by: "next", target: null }, { type: "chose", ...spot, stepId: "s2", at: at + i * 9000 + 4000, option: i, right: i === 1 }];
  });
  check("their answers of four days ago are taken", (await api.post(`${base}/api/sessions/${session.id}/trail`, { data: { events, place: { nodeId: trunk[0].id, lessonId: lessons[0].id, stepId: "s2", done: false } } })).status() === 204);

  const says = page.locator("[data-says] [data-say]"), option = (label: string) => page.locator("[data-says] button", { hasText: label });
  const shot = (name: string) => (process.env.SHOTS ? page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) }) : undefined);
  const waitFor = async (what: string, text: string | RegExp) => {
    const ok = await says.filter({ hasText: text }).first().waitFor({ timeout: 20_000 }).then(() => true, () => false);
    check(what, ok, ok ? "" : `he says: ${await says.first().textContent({ timeout: 500 }).catch(() => "nothing")}`);
  };
  const next = () => page.keyboard.press("ArrowRight");

  await page.goto(`${base}/learn/${session.id}`);
  const opened = Date.now();
  await waitFor("he welcomes them back and offers two questions", /Welcome back.*2 questions/);
  console.log(`     ${((Date.now() - opened) / 1000).toFixed(1)} s after the page was there`);
  await page.waitForTimeout(1800); // his words come line by line
  await shot("1-welcome");
  await page.reload();
  await waitFor("he does so again when the page is loaded again before they've begun", /Welcome back.*2 questions/);
  const tab = await page.context().newPage();
  await tab.goto(`${base}/learn/${session.id}`);
  check("and in a second tab", await tab.locator("[data-says] [data-say]", { hasText: /Welcome back.*2 questions/ }).first().waitFor({ timeout: 20_000 }).then(() => true, () => false));
  await tab.close();
  await option("Ask me").click();
  await waitFor("the one they got right comes first", "What do valves do?");
  check("it says which slide it's from", /slide 2/.test(await page.locator("[data-note]").textContent() ?? ""));
  await option("They stop blood").click();
  await page.locator('[data-reply="right"]').waitFor();
  await next();
  await waitFor("then the one they missed", "Which side of the heart");
  await option("The left side").click();
  check("a miss shows the reason", /which way it has to go/.test(await page.locator('[data-reply="wrong"]').textContent() ?? ""));
  await shot("2-miss");
  await option("The right side").click();
  await next();
  await waitFor("after them the lesson goes on where they left it", "Which side of the heart");

  // Their moves go to the server a moment later.
  let standing: string[] = [];
  for (let i = 0; i < 20 && !standing.includes("solid"); i++) {
    await page.waitForTimeout(500);
    const { items } = await (await api.get(`${base}/api/sessions/${session.id}/recall`)).json() as { items: { standing: string }[] };
    standing = items.map((x) => x.standing);
  }
  check("known alone on a later day is solid, a miss isn't", standing.join() === "shaky,solid", standing.join());

  await page.reload();
  await waitFor("the same day they aren't asked again", /We stopped here last time/);

  await page.evaluate(([key, id]) => localStorage.setItem(key, id), [`learnease:position:${session.id}`, last.id]);
  await page.reload();
  await waitFor("the last slide", /We stopped here last time/);
  await option("Go on").click();
  await waitFor("its lesson", "This is the last slide.");
  await next();
  await waitFor("the end of the course", "That's the last slide.");
  await page.locator("[data-course-end] [data-solid]").waitFor({ timeout: 15_000 });
  check("it says what stayed and what isn't sure", /stayed/.test(await page.locator("[data-solid]").textContent() ?? "") && /isn't sure yet/.test(await page.locator("[data-shaky]").textContent() ?? ""));
  await shot("3-end");
  const [list] = await Promise.all([page.context().waitForEvent("page"), page.getByRole("link", { name: "See what you know" }).click()]);
  check("its link leads to the questions he asked", await list.locator("[data-item]").first().waitFor({ timeout: 15_000 }).then(() => true, () => false));
  if (process.env.SHOTS) await list.screenshot({ path: path.join(process.env.SHOTS, "3-end-link.png") });
  await list.close();
  await option("Ask me the ones I missed").click();
  await waitFor("the missed one is asked once more", "Which side of the heart");
  await option("The right side").click();
  await page.locator('[data-reply="right"]').waitFor();
  await next();
  await waitFor("and then it's the end again", "That's the last slide.");
  await page.locator("[data-course-end] [data-shaky]").waitFor({ timeout: 15_000 });
  await page.waitForTimeout(1500);
  check("there's nothing left to ask once more", await page.locator("[data-again]").count() === 0);

  await page.goto(`${base}/recall`);
  const item = page.locator('[data-standing="shaky"] [data-item]');
  // The day it comes back is written once the page can be used.
  const listed = () => item.locator("[data-when]", { hasText: /I'll ask/ }).waitFor({ timeout: 30_000 });
  await listed();
  await shot("4-list");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("5-list-phone");
  check("nothing on it is cut off on a phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 1440, height: 810 });
  await item.getByRole("button", { name: "Ask me again" }).click();
  await item.locator("[data-when]", { hasText: "the next time you open the course" }).waitFor({ timeout: 10_000 });
  await page.goto(`${base}/learn/${session.id}`);
  await waitFor("\"Ask me again\" brings it with the next visit, also today", /Welcome back.*one question/);
  await option("Not now").click();
  // They had finished the course, and it stays at its end.
  await waitFor("\"Not now\" leads back to where they were, the end of the course", "That's the last slide.");
  await page.waitForTimeout(1500);
  await page.reload();
  await waitFor("and that's it for today", "That's the last slide.");
  await page.goto(`${base}/recall`);
  await listed();
  await item.getByRole("button", { name: "I know this" }).click();
  check("\"I know this\" takes it off the questions to come", await page.locator('[data-standing="known"] [data-item]').waitFor({ timeout: 10_000 }).then(() => true, () => false));
  const known = page.locator('[data-standing="known"] [data-item]');
  await known.getByRole("button", { name: "Remove" }).dblclick();
  await page.waitForTimeout(800);
  check("a double click removes nothing: what keeps it comes under the pointer", await known.count() === 1);
  check("and whoever uses the keyboard is on Remove again", await page.evaluate(() => document.activeElement?.textContent) === "Remove");
  await page.getByRole("button", { name: "Log in or sign up" }).click();
  await page.locator("dialog[open]").getByRole("link", { name: "What you know" }).click();
  check("the account's card closes, also when its way leads to the page they're on", await page.locator("dialog[open]").waitFor({ state: "detached", timeout: 5_000 }).then(() => true, () => false));
  await known.getByRole("button", { name: "Remove" }).click();
  await known.getByRole("button", { name: "Yes, for good" }).click();
  check("\"Remove\" takes it off the list", await page.locator('[data-standing="known"]').waitFor({ state: "detached", timeout: 10_000 }).then(() => true, () => false));
} finally {
  await browser.close();
}
console.log(failed ? `\n${failed} failed` : "\nAll of it works.");
process.exit(failed ? 1 : 0);
