// Looks at the concept map in a real browser: each fixture in the boxes a board gives it, and the states a student and he
// bring it into. Needs the dev server (its files come from there); calls no model.
//
//   pnpm tsx tests/widgets/concepts-look.ts [http://localhost:3111] [folder for the pictures] [only this name]
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Frame, type Page, type Request } from "playwright";
import { checkWidget } from "../../lib/widgets";
import { buildWidgetDoc } from "../../lib/widgets/srcdoc";

const base = process.argv[2] ?? "http://localhost:3111";
const shots = process.argv[3] ?? path.join(import.meta.dirname, "../../../research-2026-12-24/build/concepts");
const only = process.argv[4];
mkdirSync(shots, { recursive: true });
const FIXTURES = path.join(import.meta.dirname, "fixtures");
export const BOXES = [[420, 360], [700, 450], [1200, 750]] as const;

const said: { type: string; [k: string]: unknown }[] = [];
let failures = 0;
const check = (what: string, ok: boolean, note = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${note && `: ${note}`}`);
};

interface Shown { page: Page; frame: Frame; tell(message: object): Promise<void>; shot(name: string): Promise<void>; last(type: string): Record<string, unknown> | undefined }
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1240, height: 790 } });
await page.exposeFunction("heard", (m: { type: string }) => { said.push(m); });
page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log("     console:", m.text().slice(0, 200)); });
// The dev server is shared, and while it compiles it can hold a frame's files back for 20 s and more. Only a frame that has
// all its files and still says nothing is a silent one.
const owed = new Set<Request>();
page.on("request", (r) => owed.add(r));
page.on("requestfinished", (r) => owed.delete(r));
page.on("requestfailed", (r) => owed.delete(r));
await page.goto(`${base}/slide-frame/lexend-licence.txt`);
await page.evaluate("window.addEventListener('message', (e) => window.heard(e.data))");

async function show(spec: unknown, [w, h]: readonly [number, number]): Promise<Shown> {
  const ok = checkWidget(spec);
  if (!ok.ok) throw new Error(ok.issues.join("; "));
  said.length = 0;
  const doc = buildWidgetDoc(ok.spec, { token: "t", origin: base, interactive: true });
  await page.evaluate(([html, width, height]) => {
    document.body.style.margin = "0";
    const f = document.createElement("iframe");
    f.sandbox.add("allow-scripts");
    f.style.cssText = `width:${width}px;height:${height}px;border:0;display:block`;
    f.srcdoc = html as string;
    document.body.replaceChildren(f);
  }, [doc, w, h] as const);
  const handle = await page.waitForSelector("iframe");
  const frame = (await handle.contentFrame())!;
  for (let quiet = 0, all = 0; !said.some((m) => m.type === "ready" || m.type === "failed") && quiet < 10_000 && all < 90_000; all += 50) {
    await page.waitForTimeout(50);
    quiet = owed.size ? 0 : quiet + 50;
  }
  const failed = said.find((m) => m.type === "failed");
  if (failed) throw new Error(String(failed.error));
  if (!said.some((m) => m.type === "ready")) throw new Error(owed.size ? `the server still owes ${[...owed].map((r) => new URL(r.url()).pathname).join(", ")}` : "the frame has its files and said nothing for 10 s");
  await page.waitForTimeout(250);
  return {
    page, frame,
    tell: (message) => page.evaluate((m) => document.querySelector("iframe")!.contentWindow!.postMessage({ ...m, token: "t" }, "*"), message),
    shot: async (name) => { await page.waitForTimeout(900); await page.screenshot({ path: path.join(shots, `${name}.png`), clip: { x: 0, y: 0, width: w, height: h } }); },
    last: (type) => said.findLast((m) => m.type === type),
  };
}

const read = (name: string) => JSON.parse(readFileSync(path.join(FIXTURES, `${name}.json`), "utf8"));
const wanted = (name: string) => !only || name.includes(only);

/* ---------- every fixture in every box: it lays out, and no words stick out of their box ---------- */

const names = readdirSync(FIXTURES).filter((f) => f.startsWith("concepts-")).map((f) => f.slice(0, -5)).filter(wanted);
for (const name of names) {
  for (const box of BOXES) {
    try {
      const s = await show(read(name), box);
      await s.shot(`${name}-${box[0]}`);
      const { em, out } = await s.frame.evaluate(() => ({
        em: parseFloat((document.querySelector(".world") as HTMLElement).style.fontSize),
        out: [...document.querySelectorAll<HTMLElement>(".world > .here")].filter((el) => {
          const [a, b] = [el, el.firstElementChild!].map((x) => x.getBoundingClientRect());
          return b.width > a.width + 1 || b.height > a.height + 1;
        }).map((el) => el.textContent),
      }));
      check(`${name} at ${box.join("x")}`, !out.length, `type ${em.toFixed(1)} px${out.length ? `, sticking out: ${out.join(", ")}` : ""}`);
    } catch (e) { check(`${name} at ${box.join("x")}`, false, (e as Error).message); }
  }
}

/* ---------- the most a map may hold ---------- */

if (wanted("most")) {
  const long = "Wärmeaustauschbewegungen in Gewässerschichten der Nordhalbkugel"; // 60 characters are allowed
  const ideas = Array.from({ length: 16 }, (_, i) => ({ id: `i${i}`, name: `${i} ${long}`.slice(0, 60).trim(), about: "Etwas mehr dazu, in einem ganzen Satz. ".repeat(6).trim(), example: "Ein Beispiel aus dem Alltag, das jeder kennt. ".repeat(5).trim() }));
  const links = Array.from({ length: 24 }, (_, e) => ({ from: `i${e < 15 ? Math.floor(e / 2) : e - 15}`, to: `i${e < 15 ? e + 1 : e - 15 + 6}`, says: "beschleunigt im Lauf der Jahrzehnte die" }));
  Object.assign(links[3], { why: long.repeat(3), not: Object.fromEntries(["verlangsamt", "beendet", "ist ein Bestandteil von"].map((t) => [t, "Erst erwärmt sich die Oberfläche, danach das tiefere Wasser. ".repeat(3).trim()])) });
  const spec = { kind: "concepts", title: "Das Äußerste", data: { ideas, links: links.filter((l, i) => links.findIndex((q) => q.from === l.from && q.to === l.to) === i), end: "Ein Satz, der sagt, was die ganze Karte sagt. ".repeat(5).trim() } };
  for (const box of BOXES) {
    const s = await show(spec, box);
    await s.shot(`most-${box[0]}`);
    await s.tell({ type: "call", action: "open_i5" });
    await s.shot(`most-${box[0]}-open`);
    const tall = await s.frame.evaluate(() => { const p = document.querySelector(".panel")!.getBoundingClientRect(), m = document.querySelector(".map")!.getBoundingClientRect(); return p.top >= m.top && p.bottom <= m.bottom + 1 && p.right <= m.right + 1; });
    check(`the biggest map at ${box.join("x")}: the panel stays inside`, tall && !s.last("failed"), String(s.last("failed")?.error ?? ""));
    await s.tell({ type: "call", action: "ask" });
    await s.frame.locator(".choice", { hasText: "verlangsamt" }).click();
    await s.shot(`most-${box[0]}-missed`);
    await s.frame.locator(".choice", { hasText: "beschleunigt" }).click();
    await page.waitForTimeout(500);
    const inSight = await s.frame.evaluate(() => { const b = document.querySelector(".panel > .btn")!.getBoundingClientRect(), p = document.querySelector(".panel")!.getBoundingClientRect(); return b.top >= p.top && b.bottom <= p.bottom; });
    check(`the biggest map at ${box.join("x")}: the way on is in sight`, inSight);
  }
}

/* ---------- what a student does with one ---------- */

if (wanted("play")) {
  for (const box of BOXES) {
    const at = box[0];
    const s = await show(read("concepts-bread"), box);
    const f = s.frame;
    const name = (t: string) => f.getByRole("button", { name: t, exact: true });
    await f.locator(".name.open.here").first().click();
    await s.shot(`play-${at}-1-asked`);
    await f.locator(".choice", { hasText: /needs|turns into/ }).click();
    await s.shot(`play-${at}-2-missed`);
    check(`${at}: a miss says why, in place`, (await f.locator(".choice.missed + .said.miss").count()) === 1);
    await f.locator(".choice", { hasText: /gives off|traps/ }).click();
    await s.shot(`play-${at}-3-right`);
    await name("Next place").click();
    await f.locator(".choice", { hasText: /gives off|traps/ }).click();
    await name("Draw the link").click();
    await s.shot(`play-${at}-4-find`);
    // The missing link, wrongly first: between two the map says nothing about.
    await f.locator(".world .idea", { hasText: "Kneading" }).click();
    await f.locator(".world .idea", { hasText: "Yeast" }).click();
    await f.locator(".write input").fill("feeds");
    await s.shot(`play-${at}-5-naming`);
    await name("Join them").click();
    await s.shot(`play-${at}-6-own`);
    check(`${at}: a link of their own reaches him`, /Kneading “feeds” Yeast/.test(String(s.last("mark")?.note)), String(s.last("mark")?.note));
    await s.tell({ type: "set", values: { link_holds: false } });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(shots, `play-${at}-7-not-so.png`), clip: { x: 0, y: 0, width: box[0], height: box[1] } });
    await page.waitForTimeout(2200);
    check(`${at}: one that doesn't hold goes away`, (await f.locator(".name.own").count()) === 0);
    // By dragging, the wrong way round, then turned.
    const from = (await f.locator(".world .idea", { hasText: "Yeast" }).boundingBox())!;
    const to = (await f.locator(".world .idea", { hasText: "oven" }).boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2 + 40, to.y + to.height + 30, { steps: 8 });
    await page.screenshot({ path: path.join(shots, `play-${at}-8-drag.png`), clip: { x: 0, y: 0, width: box[0], height: box[1] } });
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 4 });
    await page.mouse.up();
    await f.locator(".chip", { hasText: "kills" }).click();
    await name("Join them").click();
    await s.shot(`play-${at}-9-turned`);
    await name("Turn it around").click();
    await s.shot(`play-${at}-10-found`);
    check(`${at}: done, and he hears what went wrong`, s.last("mark")?.mark === "done", String(s.last("mark")?.note));
    await name("See the whole map").click();
    await page.waitForTimeout(500);
    await s.shot(`play-${at}-11-finished`);
    await f.locator(".world .idea", { hasText: "Stretchy gluten" }).click();
    await s.shot(`play-${at}-12-idea`);
    await page.keyboard.press("Escape");
    check(`${at}: Escape closes it`, (await f.locator(".panel").count()) === 0);
    // His hands on it.
    await s.tell({ type: "set", values: { kneading: true, loaf: true } });
    await s.shot(`play-${at}-13-path`);
    check(`${at}: nothing failed`, !s.last("failed"), JSON.stringify(s.last("state")?.values ?? {}).slice(0, 300));
  }
}
/* ---------- what is judged, by the map and by him ---------- */

if (wanted("judged")) {
  const s = await show(read("concepts-bread"), BOXES[1]);
  const f = s.frame;
  const press = (t: string) => f.getByRole("button", { name: t, exact: true }).click();
  const draw = async (from: string, to: string, says: string) => {
    await press("Draw the link");
    for (const t of [from, to]) await f.locator(".world > .idea", { hasText: t }).click();
    await f.locator(".write input").fill(says);
    await press("Join them");
    await page.waitForTimeout(200);
  };
  const marks = () => said.filter((m) => m.type === "mark").map((m) => String(m.note));
  const value = (name: string) => (s.last("state")?.values as Record<string, unknown>)[name];
  await f.locator(".name.open.here").first().click();
  await f.locator(".choice", { hasText: /needs|turns into/ }).click();
  await page.keyboard.press("Escape");
  await f.locator(".name.open.here").first().click();
  check("a choice that missed stays crossed out, with why, when they come back", (await f.locator('.choice.missed[aria-disabled="true"] + .said.miss').count()) === 1);
  await f.locator(".choice", { hasText: /gives off|traps/ }).click();
  await press("Next place");
  await f.locator(".choice", { hasText: /gives off|traps/ }).click();
  await f.locator(".shut").click();
  // Two of their own right after each other: he has heard of the first only, so his word is about that one.
  await draw("Kneading", "Yeast", "feeds");
  await draw("Kneading", "loaf", "helps");
  await s.tell({ type: "set", values: { link_holds: false } });
  await page.waitForTimeout(2600);
  check("his word is about the link he has heard of", (await f.locator(".name.own").allTextContents()).join() === "helps");
  check("and leaves what they have open alone", (await f.locator(".panel").count()) === 1);
  await page.waitForTimeout(9500);
  check("he hears of the second one a little later", /“helps”/.test(marks()[1] ?? ""), marks()[1]);
  await s.tell({ type: "set", values: { link_holds: true } });
  // The missing link in a word that isn't the map's: neither right nor wrong until he has said so.
  await draw("oven", "Yeast", "eats");
  check("a word of their own waits for his", value("done") === true && value("right") === 1 && (await f.locator(".far > .theirs").count()) === 1, JSON.stringify(s.last("state")?.values));
  await s.shot("judged-other-words");
  await page.waitForTimeout(10_500);
  await s.tell({ type: "set", values: { link_holds: false } });
  await page.waitForTimeout(300);
  check("and counts as a miss when he says so", /“eats”/.test(String(value("mistakes"))) && (await f.locator(".far > .theirs").count()) === 0, marks().at(-1));
}

/* ---------- keyboard, finger ---------- */

if (wanted("hands")) {
  let s = await show(read("concepts-bread"), BOXES[1]);
  await s.frame.getByRole("button", { name: "Draw a link" }).press("Enter");
  for (const key of ["ArrowRight", "Enter", "ArrowDown", "ArrowDown", "Enter"]) await page.keyboard.press(key);
  await page.keyboard.type("holds up");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  check("a link of their own by keyboard alone", /“holds up”/.test(String(s.last("mark")?.note)), String(s.last("mark")?.note));

  s = await show(read("concepts-ring"), BOXES[0]);
  const touch = await page.context().newCDPSession(page);
  const middle = async (t: string) => { const b = (await s.frame.locator(".world > .idea", { hasText: t }).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const [a, b] = [await middle("A cue"), await middle("The habit")];
  const finger = (type: "touchStart" | "touchMove" | "touchEnd", touchPoints: { x: number; y: number }[]) => touch.send("Input.dispatchTouchEvent", { type, touchPoints });
  await finger("touchStart", [a]);
  for (let k = 1; k <= 8; k++) await finger("touchMove", [{ x: a.x + ((b.x - a.x) * k) / 8, y: a.y + ((b.y - a.y) * k) / 8 }]);
  await finger("touchEnd", []);
  await page.waitForTimeout(300);
  check("a link of their own with a finger", (await s.frame.locator(".write input").count()) === 1);
}
if (wanted("steps")) {
  const box = BOXES[1];
  const s = await show(read("concepts-grow"), box);
  for (let i = 1; i <= 4; i++) {
    if (i % 2) await s.tell({ type: "call", action: "next" });
    else await s.frame.getByRole("button", { name: "Next idea" }).click();
    await s.shot(`steps-${i}`);
  }
}
await browser.close();
process.exitCode = failures ? 1 : 0;
