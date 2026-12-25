// How close a phone goes to what he points at, where the slide stands then, and what counts as an on-screen keyboard.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { around, closeness, himAt, keyboardHeight, letterSize, pointedAt, windowOn } from "../../components/deck/near";
import { mascotSize, placeGuide } from "../../components/guide/place";
import type { FrameTarget } from "../../lib/types";

const phone = { w: 390, h: 219 }, side = { w: 545, h: 307 };
const t = (n: number, kind: FrameTarget["kind"], bbox: FrameTarget["bbox"], text = "") => ({ n, kind, bbox, text }) as FrameTarget;
const rect = ({ bbox: [x, y, x1, y1] }: FrameTarget) => ({ x, y, w: x1 - x, h: y1 - y });
// A real slide's: a title, a paragraph of three lines, two small labels in a row, and a drawing.
const title = t(1, "title", [0.08, 0.3, 0.52, 0.58], "The heart and circulation");
const text = t(2, "text", [0.08, 0.62, 0.53, 0.76], "Your heart is two pumps side by side. Together they send your blood all the way round your body about once a minute.");
const label = t(3, "label", [0.1, 0.79, 0.26, 0.83], "Red: blood rich in oxygen");
const drawing = t(4, "figure", [0.55, 0.08, 0.9, 0.95]);
const all = [title, text, label, drawing];

describe("how close", () => {
  it("goes as far as the letters need, and nowhere for a title", () => {
    for (const x of [text, label]) {
      const close = closeness(rect(x), x, phone);
      expect(letterSize(x, phone) * close).toBeGreaterThan(10);
      expect(close).toBeLessThanOrEqual(2.6);
    }
    expect(closeness(rect(title), title, phone)).toBe(1);
  });
  it("needs less where the slide is larger", () => expect(closeness(rect(text), text, side)).toBeLessThan(closeness(rect(text), text, phone)));
  it("shows a drawing as a whole", () => {
    const close = closeness(rect(drawing), drawing, phone);
    expect(close * 0.87).toBeLessThanOrEqual(1);
  });
  it("takes in everything he has marked, and stays with the whole slide when that is all over it", () => {
    expect(closeness(around([rect(title), rect(drawing)])!, null, phone)).toBe(1);
    expect(closeness(around([rect(text), rect(label)])!, null, phone)).toBeGreaterThan(1.5);
  });
});

describe("the window on the slide", () => {
  it.each(all.map((x) => [x.kind, x] as const))("has the whole %s in it, and nothing beside the slide", (_, x) => {
    const close = closeness(rect(x), x, phone), at = windowOn(rect(x), close), r = rect(x);
    expect(at.x).toBeGreaterThanOrEqual(0);
    expect(at.x + 1 / close).toBeLessThanOrEqual(1.0001);
    expect(at.x).toBeLessThanOrEqual(r.x + 0.0001);
    if (r.w <= 1 / close) expect(at.x + 1 / close).toBeGreaterThanOrEqual(r.x + r.w - 0.0001);
    if (r.h <= 1 / close) expect(at.y + 1 / close).toBeGreaterThanOrEqual(r.y + r.h - 0.0001);
  });
  it("begins where the words begin when they're wider than it", () => {
    const at = windowOn({ x: 0.1, y: 0.4, w: 0.8, h: 0.1 }, 2.4);
    expect(at.x).toBeLessThan(0.1);
    expect(at.x).toBeGreaterThan(0.05);
  });
});

describe("he himself", () => {
  // Things all over a slide, small and large, in the middle and at each edge but the lowest one, where he has no room under them.
  const things = [title, text, label, drawing, t(5, "text", [0.02, 0.1, 0.2, 0.2], "A few words here"), t(6, "label", [0.7, 0.4, 0.97, 0.45], "Pulmonary veins"), t(7, "figure", [0.35, 0.3, 0.65, 0.7])];
  it.each([["upright", phone], ["on its side", side], ["small", { w: 320, h: 180 }]] as const)("is in the window with what he points at, %s", (_, view) => {
    for (const x of things) {
      const close = closeness(rect(x), x, view), stage = { w: view.w * close, h: view.h * close }, size = mascotSize(stage);
      const { body } = placeGuide({ stage, move: "point", at: x, to: null, targets: things, bubble: [{ w: 340, h: 209 }] });
      const tip = [1 / 16, 15 / 16].map((s) => ({ x: body.x + size * s, y: body.y + size / 16 }))
        .sort((a, b) => Math.abs(a.x - (rect(x).x + rect(x).w / 2) * stage.w) - Math.abs(b.x - (rect(x).x + rect(x).w / 2) * stage.w))[0];
      const at = windowOn(rect(x), close, himAt({ ...body, w: size, h: size }, tip, stage, close, view));
      // What of him sticks out of the window, in pixels. His outline is a little smaller than his box.
      const out = [at.x * stage.w - body.x, body.x + size - at.x * stage.w - view.w, at.y * stage.h - body.y, body.y + size - at.y * stage.h - view.h];
      if (rect(x).w * close <= 1 - size / view.w) expect(Math.max(...out), `${x.kind} ${x.n} at ${close.toFixed(2)}`).toBeLessThan(6);
    }
  });
  it("keeps his size and stays at the thing when the slide is brought close", () => {
    const him = himAt({ x: 100, y: 80, w: 38, h: 38 }, { x: 102, y: 82 }, phone, 2, phone);
    // His tip is on the same place of the slide, and he covers half as much of it.
    expect(him.x + 2 / (phone.w * 2)).toBeCloseTo(102 / phone.w);
    expect(him.y + 2 / (phone.h * 2)).toBeCloseTo(82 / phone.h);
    expect(him.w).toBeCloseTo(19 / phone.w);
  });
  it("doesn't push out what he points at when both don't fit", () => {
    const wide = { x: 0.1, y: 0.4, w: 0.8, h: 0.1 };
    expect(windowOn(wide, 2.4, { x: 0.9, y: 0.5, w: 0.05, h: 0.08 }).x).toBe(windowOn(wide, 2.4).x);
  });
});

describe("what he points at, from where he stands", () => {
  // The places are the real ones (components/guide/place.ts), at the size of the whole slide and close to it.
  it.each([1, 1.7, 2.6].flatMap((close) => all.map((x) => [close, x.kind, x] as const)))("%s times as large: the %s", (close, _, x) => {
    const stage = { w: phone.w * close, h: phone.h * close };
    const { body } = placeGuide({ stage, move: "point", at: x, to: null, targets: all, bubble: [{ w: 340, h: 209 }] });
    const size = mascotSize(stage);
    expect(pointedAt([1 / 16, 15 / 16].map((s) => ({ x: body.x + size * s, y: body.y + size / 16 })), all, stage)?.n).toBe(x.n);
  });
  it("is nothing when he stands in an empty place", () => expect(pointedAt([{ x: 120, y: 10 }], all, phone)).toBeNull());
});

it("a keyboard is one, and the browser's own bar or a pinch isn't", () => {
  expect(keyboardHeight(664, { height: 374, offsetTop: 0, scale: 1 })).toBe(290);
  expect(keyboardHeight(664, { height: 374, offsetTop: 100, scale: 1 })).toBe(190);
  expect(keyboardHeight(664, { height: 608, offsetTop: 0, scale: 1 })).toBe(0);
  expect(keyboardHeight(664, { height: 332, offsetTop: 0, scale: 2 })).toBe(0);
});

it("nothing about the phone reaches a computer: every rule for it asks for a finger", () => {
  const css = readFileSync("components/deck/deck.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const outside: string[] = [];
  // Whatever is left when the blocks for a finger are taken out, and those that ask for a window wider than any phone.
  for (let i = 0; i < css.length;) {
    const media = css.slice(i).search(/@media \((?:pointer: coarse|min-width: 1024px)\)/) + i;
    outside.push(css.slice(i, media < i ? undefined : media));
    if (media < i) break;
    let depth = 0, end = css.indexOf("{", media);
    do { if (css[end] === "{") depth++; else if (css[end] === "}") depth--; end++; } while (depth);
    i = end;
  }
  expect(outside.length).toBeGreaterThan(1);
  expect(outside.join("")).not.toMatch(/data-rail|\.dock|--close|--foot|phone/);
});
