// The clips of the front page's interaction tabs (components/front/Moves.tsx). Each is one interaction in the real app,
// under about 12 s: the deck of /showcase (the heart course, recorded lessons and answers, no model) and the board of
// /dev/board?case=heart (the 3D heart lab as a widget, a scripted turn). Every run plays the same way.
//   node tools/front-clips/clips.mjs              all of them
//   node tools/front-clips/clips.mjs ask game     only these
import { BASE, record } from "./rec.mjs";

/** The slide's box on a 1440×900 page, and a point on the slide by its fractions. */
const SLIDE = { x: 52, y: 62, w: 1336.9, h: 752 };
const on = (fx, fy) => ({ x: SLIDE.x + SLIDE.w * fx, y: SLIDE.y + SLIDE.h * fy });

/** The showcase deck, settled, on slide n. */
async function deck({ page, wait, key }, n = 1) {
  await page.getByRole("button", { name: "Ask about this slide, or drag me onto something" }).waitFor({ timeout: 60_000 });
  await wait(2500);
  for (let i = 1; i < n; i++) { await key("ArrowDown"); await wait(500); }
  await wait(1500);
}

const CLIPS = {
  /** He teaches: → plays his next step, and his pointer marks what he's talking about. */
  async teach(r) {
    const { mark, wait, key } = r;
    await deck(r, 2);
    mark("start");
    await wait(1200);
    for (let i = 0; i < 3; i++) { await key("ArrowRight", "→"); await wait(3300); }
    mark("end");
  },
  /** Ask him: press /, type the question, and his answer comes up on the slide. */
  async ask(r) {
    const { mark, wait, key, type } = r;
    await deck(r, 2);
    mark("start");
    await wait(1000);
    await key("/");
    await wait(700);
    await type("Why is the left on the right?", 55);
    await wait(400);
    await key("Enter", "Enter ↵");
    await wait(6800);
    mark("end");
  },
  /** Point with him: pick him up, drop him on a part of the drawing, and he explains that part. */
  async point(r) {
    const { page, mark, wait, drag, place } = r;
    await deck(r, 2);
    const him = await page.getByRole("button", { name: "Ask about this slide, or drag me onto something" }).boundingBox();
    await place(1150, 700);
    mark("start");
    await wait(800);
    // The left atrium, where a drop was recorded: [0.296, 0.415, 0.414, 0.823] of the slide.
    const spot = on(0.355, 0.619);
    await drag({ x: him.x + him.width / 2, y: him.y + him.height / 2 }, { x: spot.x, y: spot.y - 60 }, 1300);
    await wait(7000);
    mark("end");
  },
  /** Draw on the slide: press D, circle a part, and ask about what you circled. */
  async draw(r) {
    const { mark, wait, key, type, press, release, move, place } = r;
    await deck(r, 2);
    await place(1000, 760);
    mark("start");
    await wait(800);
    await key("d", "D");
    await wait(700);
    // A ring round the line "Left and right are the patient's left and right."
    const c = on(0.764, 0.628), rx = 250, ry = 32;
    await move(c.x + rx, c.y, 700);
    await press();
    for (let i = 1; i <= 46; i++) { const a = (i / 46) * Math.PI * 2.08; await move(c.x + rx * Math.cos(a), c.y + ry * Math.sin(a), 22); }
    await release();
    await wait(900);
    await type("Why is the left on the right?", 50);
    await wait(300);
    await key("Enter", "Enter ↵");
    await wait(5200);
    mark("end");
  },
  /** A game from a slide: drag the cards into order. */
  async game(r) {
    const { page, mark, wait, drag, place, key } = r;
    await deck(r);
    await key("t");
    await wait(900);
    await page.getByText("One drop's trip in order").click();
    await wait(2500);
    await place(1150, 760);
    mark("start");
    await wait(1200);
    // The cards on the right, the slots on the left, in the order of the trip.
    const card = (y) => ({ x: 1060, y }), slot = (k) => ({ x: 300, y: 288 + 75.6 * k });
    await drag(card(439), slot(0), 900); // Right atrium
    await wait(500);
    await drag(card(515), slot(1), 900); // Right ventricle
    await wait(500);
    await drag(card(666), slot(2), 900); // Lungs
    await wait(500);
    await drag(card(590), slot(3), 900); // Left atrium
    await wait(1400);
    mark("end");
  },
  /** The board in 3D: tap a part, turn the heart, drag Cut open. */
  async board(r) {
    const { page, mark, wait, drag, click, place, move } = r;
    const lab = page.frameLocator("iframe").first();
    await lab.locator("canvas").first().waitFor({ timeout: 60_000 });
    await wait(9000); // his turn plays, and the lab loads its model
    const view = await lab.locator("canvas").first().boundingBox();
    const slider = await lab.locator("input[type=range]").first().boundingBox();
    const mid = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
    const readout = () => lab.locator("body").innerText().then((t) => t.replace(/\s+/g, " ").slice(-34));
    await place(view.x + view.width * 0.85, view.y + view.height * 0.85);
    mark("start");
    await wait(600);
    // A part is tapped where its label's pin sits, before the turn, while it faces us.
    const b = await lab.locator(".label3d", { hasText: "Right ventricle" }).first().boundingBox();
    await click(b.x + b.width / 2, b.y + b.height - 3, 800);
    await wait(1400);
    console.log("board: after the tap:", await readout());
    await drag({ x: mid.x - 80, y: mid.y + 40 }, { x: mid.x + 110, y: mid.y + 50 }, 1400);
    await wait(700);
    const thumb = { x: slider.x + 6, y: slider.y + slider.height / 2 };
    await drag(thumb, { x: slider.x + slider.width * 0.45, y: thumb.y }, 1500);
    await wait(1200);
    await move(mid.x + 230, mid.y + 150, 600);
    await wait(700);
    console.log("board: at the end:", await readout());
    mark("end");
  },
};

const BOARD = `${BASE}/dev/board?case=heart&play=1`;
const want = process.argv.slice(2);
for (const [name, run] of Object.entries(CLIPS)) {
  if (want.length && !want.includes(name)) continue;
  await record(name, name === "board" ? BOARD : `${BASE}/showcase`, run, name === "board" ? { hide: "aside { display: none !important; }" } : {});
}
