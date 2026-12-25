// Looks at one 3D lab the way we do before anyone else sees it: opens it at a size, does a few things in it, and takes a
// picture after each step asked for.
//   pnpm tsx tests/lab3d/look.ts <lab[@WxH],…> <folder> '[["tap",0.5,0.4],["wait",900],["shot","tapped"],["click",".tool.cut"]]'
// A lab is a fixture's name, or model:eye for one of our models with nothing said about it.
// Steps: ["tap", x, y] and ["hover", x, y] at shares of the stage; ["drag", x, y, x2, y2]; ["click", selector]; ["press", key];
// ["slide", selector, value]; ["wheel", dy]; ["wait", ms]; ["shot", name]; ["eval", js] prints what it gives; ["part", name, x, y] taps
// where he would point at a part, at those shares of it (the middle if left out), ["touch", x, y] taps with a finger; ["set", name, value] and ["call", name] are what he does
// with it; ["said"] prints the values he reads. BASE is the server.
// STAGE=<folder> looks at the stage3d.js and stage3d.css of that folder instead of the server's, to try a change without the
// others who use the server seeing it half done. GPU=1 draws on the graphics card (./browser.ts).
import { mkdirSync, readFileSync } from "node:fs";
import { newPage } from "../remote";
import { openBrowser } from "./browser";

const BASE = process.env.BASE ?? "http://localhost:3111";
const [labs, folder, stepsJson = "[]"] = process.argv.slice(2);
if (!labs || !folder) throw new Error("look.ts <lab[@WxH],…> <folder> '[steps]'");
mkdirSync(folder, { recursive: true });
type Step = [string, ...(string | number | boolean)[]];
const steps = JSON.parse(stepsJson) as Step[];
const browser = await openBrowser();
try {
  for (const lab of labs.split(",")) {
    const [asked, size = "700x476"] = lab.split("@");
    const name = asked.replace(/^model:/, "");
    const [w, h] = size.split("x").map(Number);
    const page = await newPage(browser, BASE, { viewport: { width: Math.max(w + 60, 500), height: h + 220 }, hasTouch: true, deviceScaleFactor: Number(process.env.DPR ?? 1) });
    if (process.env.STAGE) {
      const own = (file: string) => readFileSync(`${process.env.STAGE}/${file}`, "utf8");
      await page.context().route("**/widget-frame/stage3d.js*", (r) => r.fulfill({ contentType: "text/javascript", headers: { "access-control-allow-origin": "*" }, body: own("stage3d.js") }));
    }
    // What the frames say to the page, kept: the values he reads, and where the parts are.
    await page.addInitScript(`if (window === top) { window.__said = {}; window.addEventListener("message", (e) => { const m = e.data; if (m && m.token) window.__token = m.token; if (m && m.type) window.__said[m.type] = m.type === "mark" ? [...(window.__said.mark ?? []), m.note] : m.values ?? m.parts ?? m; }); }`);
    page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log(`[${m.type()}] ${m.text().slice(0, 400)}`); });
    await page.goto(`${BASE}/dev/lab3d?${asked === name ? "only" : "model"}=${name}&w=${w}&h=${h}`, { waitUntil: "load", timeout: 60_000 });
    const box = page.locator(`[data-fixture="${name}"]`);
    await page.waitForFunction((n) => /ready|failed|rejected/.test(document.querySelector(`[data-fixture="${n}"] [data-widget-status]`)?.getAttribute("data-widget-status") ?? ""), name, { timeout: 25_000 }).catch(() => {});
    console.log(`${lab}: ${await box.locator("[data-widget-status]").first().getAttribute("data-widget-status")} | ${await box.locator("[data-said]").first().textContent()}`);
    await page.waitForTimeout(700);
    const frame = await (await box.locator("iframe").first().elementHandle())?.contentFrame();
    const target = box.locator("[data-widget-status]").first();
    const shot = async (n: string) => target.screenshot({ path: `${folder}/${name}-${size}-${n}.png` });
    if (!steps.length) await shot("first");
    if (!frame) { await page.context().close(); continue; }
    if (process.env.STAGE) {
      // A route doesn't always see a frame's stylesheets, so its link is swapped here, and the lab laid out anew with it.
      await frame.evaluate(`(() => { const old = document.querySelector('link[href*="stage3d.css"]'); old?.replaceWith(Object.assign(document.createElement("style"), { textContent: ${JSON.stringify(readFileSync(`${process.env.STAGE}/stage3d.css`, "utf8"))} })); })()`);
      for (const by of [3, 0]) {
        await box.locator("iframe").first().evaluate((f, n) => { f.parentElement!.style.paddingBottom = `${n}px`; }, by);
        await page.waitForTimeout(250);
      }
    }
    const at = async (x: number, y: number) => {
      const f = (await box.locator("iframe").first().boundingBox())!;
      const r = await frame.evaluate(`(() => { const r = document.querySelector(".scene3d").getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`) as { x: number; y: number; w: number; h: number };
      return [f.x + r.x + x * r.w, f.y + r.y + y * r.h] as const;
    };
    const tell = (message: Record<string, unknown>) => page.evaluate(([name, m]) => {
      const f = document.querySelector<HTMLIFrameElement>(`[data-fixture="${name}"] iframe`)!;
      f.contentWindow!.postMessage({ ...(m as object), token: (window as unknown as { __token: string }).__token }, "*");
    }, [name, message] as const);
    for (const [what, ...a] of steps) {
      const n = a.map(Number);
      if (what === "wait") await page.waitForTimeout(n[0]);
      else if (what === "shot") await shot(String(a[0]));
      else if (what === "tap") await page.mouse.click(...(await at(n[0], n[1])));
      else if (what === "touch") await page.touchscreen.tap(...(await at(n[0], n[1])));
      else if (what === "part") {
        const f = (await box.locator("iframe").first().boundingBox())!;
        const r = await page.evaluate((id) => (window as unknown as { __said: { parts?: Record<string, { x: number; y: number; w: number; h: number }> } }).__said.parts?.[id], String(a[0]));
        if (r) await page.mouse.click(f.x + r.x + r.w * (n[1] ?? 0.5), f.y + r.y + r.h * (n[2] ?? 0.5));
        else console.log(`no part ${a[0]} on the stage`);
      } else if (what === "set") await tell({ type: "set", values: { [String(a[0])]: a[1] } });
      else if (what === "call") await tell({ type: "call", action: String(a[0]) });
      else if (what === "said") console.log(await page.evaluate(() => { const s = (window as unknown as { __said: Record<string, unknown> }).__said; return JSON.stringify([s.state, s.mark]); }));
      else if (what === "hover") await page.mouse.move(...(await at(n[0], n[1])));
      else if (what === "wheel") await page.mouse.wheel(0, n[0]);
      else if (what === "press") await page.keyboard.press(String(a[0]));
      else if (what === "click") await frame.locator(String(a[0])).first().click({ timeout: 3000 }).catch((e: Error) => console.log(`click ${a[0]}: ${e.message.split("\n")[0]}`));
      else if (what === "slide") await frame.evaluate(`(() => { const i = document.querySelector(${JSON.stringify(a[0])}); i.value = ${JSON.stringify(a[1])}; i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
      else if (what === "eval") console.log(JSON.stringify(await frame.evaluate(String(a[0]))));
      else if (what === "drag") {
        await page.mouse.move(...(await at(n[0], n[1])));
        await page.mouse.down();
        for (let i = 1; i <= 8; i++) await page.mouse.move(...(await at(n[0] + ((n[2] - n[0]) * i) / 8, n[1] + ((n[3] - n[1]) * i) / 8)));
        await page.mouse.up();
      } else throw new Error(`look.ts has no step "${what}"`);
    }
    console.log(`  after: ${await box.locator("[data-widget-status]").first().getAttribute("data-widget-status")} | ${((await box.locator("[data-said]").first().textContent()) ?? "").slice(-300)}`);
    await page.context().close();
  }
} finally {
  await browser.close();
}
