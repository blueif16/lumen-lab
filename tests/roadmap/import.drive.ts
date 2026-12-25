// The import box in a browser, on /courses and on the About page: files chosen with the keyboard, dropped and pasted, a link
// pasted, a file that can't be read, and what is sent for each. And the list of courses when they come back to it. What the server answers is scripted here (page.route), so
// nothing is made on the server it runs against. Run it by hand:
//   pnpm tsx tests/roadmap/import.drive.ts [http://localhost:3111] [folder for pictures] [courses,about,phone]
import { mkdirSync } from "node:fs";
import { chromium, type Page, type Route } from "playwright";
import { copy } from "../../lib/copy";
import { newPage } from "../remote";

const [base = "http://localhost:3111", dir = ""] = process.argv.slice(2);
if (dir) mkdirSync(dir, { recursive: true });
let bad = 0;
const check = (ok: boolean, what: string) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "BAD "} ${what}`); };

const say = copy.importer;
const PROSE = `<p>${"The Moon pulls the water on the near side harder than the Earth under it, and so there are two tides a day. ".repeat(4)}</p>`;
const ARTICLE = `<!doctype html><html><body><nav>Home</nav><article><h1>Tides</h1>${PROSE.repeat(8)}</article></body></html>`;
const word = { name: "week-3_tides.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: Buffer.from("PK") };

interface Sent { url: string; title: string | null; text?: string; file?: string }
/** Scripts the document route: what it was sent, and what it says next. */
async function scripted(page: Page) {
  const sent: Sent[] = [];
  const next = { status: 415, body: { error: copy.documents.broken } as object };
  await page.route("**/api/maps/document/sign", (r) => r.fulfill({ json: { upload: null } }));
  await page.route("**/api/maps/document", async (r) => {
    const raw = r.request().postDataBuffer()?.toString("latin1") ?? "";
    const json = raw.startsWith("{") ? JSON.parse(raw) as { text?: string; title?: string } : null;
    sent.push(json ? { url: "text", title: json.title ?? null, text: json.text }
      : { url: "file", title: /name="title"\r\n\r\n([^\r]*)/.exec(raw)?.[1] ?? null, file: /filename="([^"]*)"/.exec(raw)?.[1] });
    await r.fulfill({ status: next.status, json: next.body });
  });
  // Slides: the course is made, and then it doesn't take the files.
  const slides: string[] = [];
  const answer = (what: string, status: number, body: object) => (r: Route) => { if (r.request().method() === "GET") return r.fallback(); slides.push(what); return r.fulfill({ status, json: body }); };
  await page.route("**/api/courses", answer("made", 201, { id: "c_drive", title: "Week 3 tides" }));
  await page.route("**/api/courses/c_drive", answer("renamed", 200, { id: "c_drive", title: "My tides" }));
  await page.route("**/api/courses/c_drive/uploads/sign", (r) => r.fulfill({ json: { uploads: null, skipped: [] } }));
  await page.route("**/api/courses/c_drive/uploads", answer("sent", 413, { error: copy.error.uploadTooBig }));
  return { sent, next, slides };
}

/** Hands the box something as the browser does when it's dropped on it or pasted into it. */
const give = (page: Page, how: "drop" | "paste", what: { files?: { name: string; text: string; type?: string }[]; data?: Record<string, string> }) =>
  page.evaluate(({ how, what }) => {
    const box = document.querySelector('[data-tour="import"]')!, at = box.contains(document.activeElement) ? document.activeElement! : box;
    const d = new DataTransfer();
    for (const f of what.files ?? []) d.items.add(new File([f.text], f.name, { type: f.type ?? "" }));
    for (const [type, words] of Object.entries(what.data ?? {})) d.setData(type, words);
    if (how === "paste") return void at.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true }));
    for (const type of ["dragover", "drop"]) at.dispatchEvent(new DragEvent(type, { dataTransfer: d, bubbles: true, cancelable: true }));
  }, { how, what });

async function run(page: Page, name: string, path: string) {
  console.log(`\n${name}`);
  page.on("pageerror", (e) => check(false, `error on the page: ${e.message.slice(0, 200)}`));
  const { sent, slides } = await scripted(page);
  const open = async () => { await page.goto(`${base}${path}`); await page.waitForLoadState("networkidle").catch(() => {}); };
  const box = page.locator('[data-tour="import"]'), alert = box.getByRole("alert"), go = box.locator("button[type=submit]"), title = box.locator("input:not([type=file])");
  const shot = async (what: string) => { if (dir) await box.screenshot({ path: `${dir}/${name}-${what}.png` }); };
  await open();
  await box.scrollIntoViewIfNeeded();
  await shot("1-empty");

  // With the keyboard: to the box, Enter or Space opens the chooser, then the name, then the button.
  await box.locator("input[type=file]").focus();
  const chooser = page.waitForEvent("filechooser", { timeout: 5_000 });
  await page.keyboard.press("Space");
  await (await chooser).setFiles(word);
  await title.waitFor();
  check(await title.inputValue() === "" && await go.isEnabled(), "a Word file needs no name, and none is made up from its file name");
  await shot("2-chosen");
  await page.keyboard.press("Tab");
  check(await title.evaluate((el) => el === document.activeElement), "after choosing, Tab goes to the name");
  await page.keyboard.type("My tides");
  await page.keyboard.press("Tab");
  check(await go.evaluate((el) => el === document.activeElement), "and then to the button");
  await page.keyboard.press("Enter");
  await alert.getByText(copy.documents.broken).waitFor({ timeout: 10_000 });
  check(sent.at(-1)?.file === word.name && sent.at(-1)?.title === "My tides", "the file is sent, with the name they typed");
  check(await box.getByText(word.name).isVisible() && await title.inputValue() === "My tides", "refused, it says why, and the file and the name are still there");
  await shot("3-refused");
  await give(page, "drop", { files: [{ name: "photo.png", text: "x" }] });
  await alert.getByText(say.noneLeft).waitFor({ timeout: 5_000 });
  check(await box.getByText(word.name).isVisible(), "a picture dropped on it isn't taken, and the file they had stays");
  await give(page, "drop", { files: [{ name: "tides.html", text: ARTICLE }, { name: "b.pdf", text: "x" }] });
  await alert.getByText(say.alone("tides.html")).waitFor({ timeout: 5_000 });
  check(await box.getByText("b.pdf", { exact: true }).isVisible() && await title.inputValue() === "", "of two documents it takes one and names the other, and the name they typed for the last one doesn't go to it");

  await open();
  await give(page, "drop", { files: [{ name: "tides.html", text: ARTICLE }] });
  await title.waitFor();
  await go.click();
  await alert.getByText(copy.documents.broken).waitFor({ timeout: 10_000 });
  check(sent.at(-1)?.file === "tides.html" && sent.at(-1)?.title === null, "an article saved from the web goes as a document, without a title");
  await open();
  await give(page, "drop", { files: [{ name: "week-3_tides.html", text: "<section data-slide><h1>Tides</h1></section>" }] });
  await title.waitFor();
  check(await title.inputValue() === "Week 3 tides", "slides still take their name from the file");
  await go.click();
  await alert.getByText(copy.error.uploadTooBig).waitFor({ timeout: 10_000 });
  check(await box.getByText("week-3_tides.html").isVisible(), "a course that doesn't take them says why, and the slides are still in the box");
  await title.fill("My tides");
  await go.click();
  await alert.getByText(copy.error.uploadTooBig).waitFor({ timeout: 10_000 });
  check(slides.join(" ") === "made sent renamed sent", "trying again goes into the same course, under the name they have given it since");

  // A link: dropped, pasted on the box, and typed into the field.
  await open();
  await give(page, "drop", { data: { "text/uri-list": "https://example.org/tides" } });
  await box.locator("textarea").waitFor();
  check(await box.locator("textarea").inputValue() === "https://example.org/tides", "a link dropped on the box is in the field");
  await open();
  await box.locator("input[type=file]").focus();
  await page.evaluate(() => navigator.clipboard.writeText("example.org/tides"));
  await page.keyboard.press("ControlOrMeta+V");
  await box.locator("textarea").waitFor({ timeout: 5_000 });
  check(await box.getByText(say.isLink).isVisible() && await go.isEnabled(), "a link pasted on the box with the keyboard is taken, however short, and it says what happens with it");
  await shot("4-link");
  await go.click();
  await alert.getByText(copy.documents.broken).waitFor({ timeout: 10_000 });
  check(sent.at(-1)?.text === "example.org/tides" && sent.at(-1)?.title === null, "the link is sent, without a title");
  check(await box.locator("textarea").inputValue() === "example.org/tides", "refused, the link is still in the field");
  await box.locator("textarea").fill("tides and the moon");
  check(await go.isDisabled() && await box.getByText(say.short(18, 120)).isVisible() && !(await alert.count()), "a few words are too little and it says so, and what was said about the link is gone");
  await give(page, "paste", { files: [{ name: "image.png", text: "x", type: "image/png" }], data: { "text/plain": "words" } });
  check(await box.locator("textarea").isVisible(), "a text copied in Word, which brings a picture of itself, stays a text");
  await give(page, "paste", { files: [{ name: "essay.docx", text: "x" }] });
  await box.getByText("essay.docx").waitFor({ timeout: 5_000 });
  check(true, "a file pasted is taken like one that was dropped");
  await box.getByRole("button", { name: say.other }).focus();
  check(await box.locator("input[type=file]").evaluate((el) => (el as HTMLInputElement).tabIndex) === -1, "the hidden chooser is no stop of its own");
}

/** The browser's Back brings the page as it was when they left it, so the list of courses is asked for again. */
async function backToTheList(page: Page) {
  const card = page.locator("a.c-card").first();
  if (!(await card.count())) return console.log("     no course here to open and come back from");
  await card.click();
  await page.waitForURL(/\/courses\/c_/);
  await page.waitForLoadState("networkidle").catch(() => {});
  const again = page.waitForRequest((r) => new URL(r.url()).pathname === "/courses" && !r.headers()["next-router-prefetch"], { timeout: 5_000 }).then(() => true, () => false);
  await page.goBack();
  check(await again, "coming back from a course, the list is made again");
}

const browser = await chromium.launch();
try {
  const only = process.argv[4];
  for (const [name, path, viewport] of [["courses", "/courses", { width: 1280, height: 900 }], ["about", "/about", { width: 1280, height: 900 }], ["phone", "/courses", { width: 390, height: 780 }]] as const) {
    if (only && !only.split(",").includes(name)) continue;
    const page = await newPage(browser, base, { viewport, permissions: ["clipboard-read", "clipboard-write"] });
    await run(page, name, path).then(() => (name === "courses" ? page.goto(`${base}${path}`).then(() => backToTheList(page)) : undefined)).catch((e: Error) => check(false, `${name} broke off: ${e.message.split("\n").slice(0, 3).join(" ")}`));
    await page.context().close();
  }
} finally {
  await browser.close();
}
console.log(bad ? `\n${bad} didn't hold` : "\nall of it holds");
process.exit(bad ? 1 : 0);
