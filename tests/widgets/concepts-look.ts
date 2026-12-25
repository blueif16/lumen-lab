// Looks at the concept map in a real browser: each fixture in the boxes a board gives it, and the states a student and he
// bring it into. Needs the dev server (its files come from there); calls no model.
//
//   pnpm tsx tests/widgets/concepts-look.ts [http://localhost:3111] [folder for the pictures] [only this name]
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Frame, type Page } from "playwright";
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
  const started = Date.now();
  while (!said.some((m) => m.type === "ready" || m.type === "failed") && Date.now() - started < 20_000) await page.waitForTimeout(50);
  const failed = said.find((m) => m.type === "failed");
  if (failed) throw new Error(String(failed.error));
  if (!said.some((m) => m.type === "ready")) throw new Error("the frame said nothing for 20 s");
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
  const spec = { kind: "concepts", title: "Das Äußerste", data: { ideas, links: links.filter((l, i) => links.findIndex((q) => q.from === l.from && q.to === l.to) === i), end: "Ein Satz, der sagt, was die ganze Karte sagt. ".repeat(5).trim() } };
  for (const box of BOXES) {
    const s = await show(spec, box);
    await s.shot(`most-${box[0]}`);
    await s.tell({ type: "call", action: "open_i5" });
    await s.shot(`most-${box[0]}-open`);
    const tall = await s.frame.evaluate(() => { const p = document.querySelector(".panel")!.getBoundingClientRect(), m = document.querySelector(".map")!.getBoundingClientRect(); return p.top >= m.top && p.bottom <= m.bottom + 1 && p.right <= m.right + 1; });
    check(`the biggest map at ${box.join("x")}: the panel stays inside`, tall && !s.last("failed"), String(s.last("failed")?.error ?? ""));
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
