// Drives the two-way widget in the real app with the real model, the way a student meets it: open a board from a slide, ask
// for a lab with a mark, then
//   mark: move its slider over the threshold: a turn of its own starts (source "mark") and he answers it;
//   now:  ask "what's happening in it now?": the turn carries the lab's state, and his answer uses the real value;
//   set:  ask him to show another angle: his `set` moves the slider in the frame to what he set;
//   call: ask him to throw: his `call` presses the button (its press count goes up).
//
//   pnpm tsx tests/interface/drive.ts http://localhost:3128 [courseId] [screenshot folder]   (ROUNDS=3)
//
// The dev server needs the sample course in its data folder. The board's log is read from that folder's database
// (LEARNEASE_DATA_DIR), read-only, to see what he wrote.
import { strict as assert } from "node:assert";
import { mkdirSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { chromium, type Frame, type Page } from "playwright";

const [base = "http://localhost:3128", course = "c_c78ejs2amrtx", out = "/tmp/claude-1000/s/701177536258/scratchpad/iface-drive"] = process.argv.slice(2);
const ROUNDS = Number(process.env.ROUNDS ?? 3);
const DATA = process.env.LEARNEASE_DATA_DIR ?? "/home/ran/learnEASE-wt/data-board-interface";
mkdirSync(out, { recursive: true });
const db = new Database(path.join(DATA, "learnease.db"), { readonly: true, fileMustExist: true });

interface Spec { kind: string; title: string; data: { controls?: { type: string; id: string; min?: number; max?: number }[] }; marks?: { id: string; when: { state: string; op: string; value: unknown } | null; note: string }[] }
interface W {
  __boardCheck?: {
    marks: { what: string; turn: number | null; at: number }[];
    voice: () => { key: string; asked: number; came: number | null; started: number | null; silent: boolean }[];
    doing: () => string;
    widget?: (id: string) => { offers: unknown; values: Record<string, number | boolean | string>; parts: Record<string, unknown> } | null;
  };
}
interface Sent { at: number; url: string; body: { input: { source: string; text: string | null }; state?: Record<string, Record<string, unknown>>; events: { type: string }[] } }

const NUMBER_WORDS: Record<number, string> = {
  0: "zero", 10: "ten", 15: "fifteen", 20: "twenty", 25: "twenty-five", 30: "thirty", 35: "thirty-five", 40: "forty", 45: "forty-five", 50: "fifty",
  55: "fifty-five", 60: "sixty", 65: "sixty-five", 70: "seventy", 75: "seventy-five", 80: "eighty", 85: "eighty-five", 90: "ninety", 100: "a hundred",
};
const mentions = (text: string, n: number) => new RegExp(`\\b${n}\\b`).test(text) || (NUMBER_WORDS[n] ? new RegExp(NUMBER_WORDS[n].replace("-", "[- ]"), "i").test(text) : false);
const ms = (x: number | null | undefined, from: number) => (x == null ? "-" : `${Math.round(x - from)}`);

async function round(n: number): Promise<string> {
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--site-per-process"], env: { ...process.env, PULSE_SERVER: "unix:/nonexistent" } });
  const page: Page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const tag = `round-${n}`;
  const errors: string[] = [];
  const sent: Sent[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (!r.url().endsWith("/turn")) return;
    void page.evaluate(() => performance.now()).then((at) => sent.push({ at, url: r.url(), body: JSON.parse(r.postData() ?? "{}") })).catch(() => {});
  });
  const now = () => page.evaluate(() => performance.now());
  const marks = () => page.evaluate(() => (window as unknown as W).__boardCheck?.marks ?? []);
  const voice = () => page.evaluate(() => (window as unknown as W).__boardCheck?.voice() ?? []);
  const widget = (id: string) => page.evaluate((x) => (window as unknown as W).__boardCheck?.widget?.(x) ?? null, id);
  const doing = async () => JSON.parse(await page.evaluate(() => (window as unknown as W).__boardCheck?.doing() ?? "{}")) as { doing?: string };
  const waitIdle = async (timeout = 90_000) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if ((await doing()).doing === "idle") {
        await page.waitForTimeout(700);
        if ((await doing()).doing === "idle") return;
      }
      await page.waitForTimeout(250);
    }
    throw new Error("he never finished his turn");
  };
  const ask = async (text: string) => {
    await page.click("[data-board-guide]");
    await page.waitForSelector("[data-board-options] textarea");
    await page.keyboard.insertText(text);
    const at = await now();
    await page.keyboard.press("Enter");
    return at;
  };
  const boardId = () => sent[0]?.url.match(/\/api\/boards\/([^/]+)\/turn/)?.[1] ?? "";
  const log = () => (db.prepare("select log from boards where id = ?").get(boardId()) as { log: string } | undefined)?.log ?? "";
  const said = (turn: number) => (db.prepare("select text from board_said where board_id = ? and turn = ? order by say_id").all(boardId(), turn) as { text: string }[]).map((r) => r.text);
  const turnOf = (s: Sent) => sent.indexOf(s) + 1;
  /** When his voice started its first line of the turn sent at `from`. */
  const firstSound = async (from: number, timeout = 40_000) => {
    await page.waitForFunction((t) => (window as unknown as W).__boardCheck?.voice().some((v) => v.key.startsWith("board ") && (v.started ?? 0) > t), from, { timeout });
    return Math.min(...(await voice()).filter((v) => v.key.startsWith("board ") && (v.started ?? 0) > from).map((v) => v.started!));
  };
  const carried = (what: string, after: number, timeout = 60_000) =>
    page.waitForFunction(([w, t]) => (window as unknown as W).__boardCheck?.marks.some((m) => m.what.startsWith(w as string) && m.at > (t as number)), [what, after] as const, { timeout })
      .then(() => marks()).then((m) => m.find((x) => x.what.startsWith(what) && x.at > after)!);

  try {
    const session = await (await page.request.post(`${base}/api/sessions`, { data: { courseId: course } })).json() as { id: string };
    await page.goto(`${base}/learn/${session.id}`);
    await page.waitForSelector("[data-says]", { timeout: 120_000 });
    await page.keyboard.press("/");
    await page.waitForSelector("textarea", { timeout: 5000 });
    await page.keyboard.insertText("Teach me this on a board, step by step.");
    await page.keyboard.press("Enter");
    await page.waitForSelector("[data-board-stage]", { timeout: 30_000 });
    await page.waitForFunction(() => (window as unknown as W).__boardCheck?.voice().some((v) => v.started), null, { timeout: 30_000 });

    /* a lab with a mark */
    const labAt = await ask("Put up a small lab: one slider for the launch angle from 0 to 90 degrees, starting at 20, and a button that throws the ball. Tell me when the angle goes past 45 degrees.");
    // The lab is the widget of the turn this message started, not one the opening turn was still putting up.
    await page.waitForFunction((t) => (window as unknown as W).__boardCheck?.marks.some((m) => m.what === "accepted" && m.at > t), labAt, { timeout: 30_000 });
    const labTurn = (await marks()).find((m) => m.what === "accepted" && m.at > labAt)!.turn;
    // He writes the lab himself (a widget item) or hands it to a job (a job item); either way it is on the board once ready.
    const isLab = /^carried (widget|job) /;
    await page.waitForFunction(([n, re]) => (window as unknown as W).__boardCheck?.marks.some((m) => new RegExp(re).test(m.what) && m.turn === n), [labTurn, isLab.source] as const, { timeout: 90_000 });
    const labId = (await marks()).find((m) => isLab.test(m.what) && m.turn === labTurn)!.what.split(" ")[2];
    const ready = await carried(`widget ready ${labId}`, labAt, 60_000);
    const view = await (await page.request.get(`${base}/api/boards/${boardId()}`)).json() as { things: { id: string; item: { widget?: Spec } }[] };
    const spec = view.things.find((t) => t.id === labId)?.item.widget;
    assert(spec?.kind === "lab", `${labId} isn't a lab: ${spec?.kind}`);
    const mark = spec.marks?.find((m) => m.when && typeof m.when.value === "number");
    assert(mark?.when, `the lab has no mark on a number: ${JSON.stringify(spec.marks)}`);
    const sliders = (spec.data.controls ?? []).filter((c) => c.type === "slider");
    const slider = sliders.find((c) => c.id === mark.when!.state) ?? sliders[0];
    assert(slider, "the lab has no slider");
    const button = (spec.data.controls ?? []).find((c) => c.type === "button");
    await waitIdle();
    await page.screenshot({ path: `${out}/${tag}-lab.png` });
    const frameEl = await page.locator(`[data-thing="${labId}"] iframe`).first().elementHandle();
    const frame = (await frameEl?.contentFrame()) as Frame;
    assert(frame, "no frame for the lab");
    const sliderIndex = sliders.indexOf(slider);
    const range = frame.locator('input[type="range"]').nth(sliderIndex);
    const valueNow = async () => Number(await range.inputValue());
    const startValue = await valueNow();

    /* mark: the student moves the slider over the threshold */
    const threshold = mark.when!.value as number;
    const down = mark.when!.op === "below" || (mark.when!.op === "cross" && startValue > threshold);
    const movedAt = await now();
    // As a student does it: a press on the slider (which tells the page they took hold of it, and holds his voice), then
    // all the way to the end.
    await range.click();
    await page.keyboard.press(down ? "Home" : "End");
    const moved = await valueNow();
    await page.waitForFunction((t) => (window as unknown as W).__boardCheck?.marks.some((m) => m.what === "sent mark" && m.at > t), movedAt, { timeout: 20_000 });
    const markSent = (await marks()).find((m) => m.what === "sent mark" && m.at > movedAt)!.at;
    const markSound = await firstSound(markSent);
    const markTurn = sent.find((s) => s.body.input.source === "mark");
    assert(markTurn?.body.input.text?.includes(labId), `the mark turn doesn't say which widget: ${markTurn?.body.input.text}`);
    await waitIdle();
    const markWords = said(turnOf(markTurn!)).join(" ");

    /* now: what's happening in it? */
    const nowAt = await ask("What's happening in the lab right now?");
    const nowSound = await firstSound(nowAt);
    await waitIdle();
    const nowTurn = sent.find((s) => s.at >= nowAt - 50 && s.body.input.source === "typed");
    const carriedState = nowTurn?.body.state?.[labId];
    assert(carriedState && carriedState[slider.id] === moved, `the turn didn't carry the slider's value ${moved}: ${JSON.stringify(nowTurn?.body.state)}`);
    const nowWords = said(turnOf(nowTurn!)).join(" ");
    assert(mentions(nowWords, moved), `his answer doesn't use the real value ${moved}: "${nowWords}"`);

    /* set: he moves the slider to show something */
    const setAt = await ask("Show me what happens at 30 degrees.");
    const setCarried = await carried(`carried set ${labId}`, setAt);
    await page.waitForTimeout(300);
    const setLine = [...log().matchAll(new RegExp(`- You set ${labId}: ([^\\n]+)\\.\\n`, "g"))].at(-1)?.[1] ?? "";
    const setValue = Number(setLine.match(new RegExp(`${slider.id} = (-?[\\d.]+)`))?.[1]);
    const afterSet = await valueNow();
    assert(Number.isFinite(setValue), `he didn't set ${slider.id}: "${setLine}"`);
    assert.equal(afterSet, setValue, `the slider is at ${afterSet}, and he set ${setValue}`);
    const hubAfterSet = (await widget(labId))?.values[slider.id];
    assert.equal(hubAfterSet, setValue, "the page's state doesn't have his set");
    await waitIdle();

    /* call: he presses the button */
    let callNote = "no button";
    if (button) {
      const before = Number((await widget(labId))?.values[button.id] ?? 0);
      const callAt = await ask("Throw it for me, I want to watch.");
      const callCarried = await carried(`carried call ${labId}`, callAt);
      await page.waitForTimeout(300);
      const after = Number((await widget(labId))?.values[button.id] ?? 0);
      assert.equal(after, before + 1, `the button ${button.id} was pressed ${after - before} times by his call`);
      callNote = `call carried ${ms(callCarried.at, callAt)} ms after asking, ${button.id} ${before} → ${after}`;
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${out}/${tag}-thrown.png` });
    }
    assert.equal(errors.length, 0, `page errors: ${errors.join(" | ")}`);
    return [
      `ok  ${tag}: lab ${labId} ready ${ms(ready.at, labAt)} ms after asking, mark ${mark.id} (${mark.when!.op} ${threshold} on ${mark.when!.state})`,
      `    mark: slider ${startValue} → ${moved}; mark turn sent ${ms(markSent, movedAt)} ms after the move, his voice ${ms(markSound, markSent)} ms after sending: "${markWords}"`,
      `    now:  state carried ${JSON.stringify(carriedState)}; his voice ${ms(nowSound, nowAt)} ms after asking: "${nowWords}"`,
      `    set:  carried ${ms(setCarried.at, setAt)} ms after asking (${setLine}); the slider is at ${afterSet}`,
      `    call: ${callNote}`,
    ].join("\n");
  } catch (e) {
    await page.screenshot({ path: `${out}/${tag}-failed.png` }).catch(() => {});
    return `FAIL ${tag}: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}\n    board ${boardId()}; turns sent: ${sent.map((s) => `${s.body.input.source}`).join(", ")}`;
  } finally {
    await browser.close();
  }
}

let failed = 0;
for (let n = 1; n <= ROUNDS; n++) {
  const line = await round(n);
  console.log(line);
  if (line.startsWith("FAIL")) failed++;
}
console.log(failed ? `${failed} of ${ROUNDS} rounds failed` : `all ${ROUNDS} rounds passed`);
process.exit(failed ? 1 : 0);
