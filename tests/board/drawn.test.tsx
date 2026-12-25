// Drawings where the student meets them: on the board with Save beside "Open alone", in their library, alone; and he goes along
// with the line he draws.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Preview } from "@/app/library/Preview";
import { ThingAlone } from "@/components/board/ThingAlone";
import { ThingBox, type ThingHandlers } from "@/components/board/ThingBox";
import { words } from "@/components/board/words";
import type { BoardVoice } from "@/components/guide/board-voice";
import { BoardGuide, type Spot } from "@/components/guide/BoardGuide";
import type { BoardThing, Sketch } from "@/lib/board/types";
import type { BoardStore } from "@/lib/client/board-store";
import type { Talk } from "@/lib/client/talk";
import { savedOf } from "@/lib/widgets/saved";

const place = { where: "next", of: null, col: null, row: null, w: 7, h: null } as const;
const sketch: Sketch = { type: "sketch", kind: "sketch", id: "s1", place, units: [12, 7], strokes: [{ id: "ball", draw: "circle", at: [4, 3], r: 1, label: "ball", n: 0 }] };

describe("a drawing", () => {
  const box = (item: BoardThing["item"]) => renderToStaticMarkup(
    <ThingBox thing={{ id: "x1", item, rect: { col: 1, row: 1, w: 7, h: 4 }, status: "ready", error: null, turn: 1 }} rect={{ col: 1, row: 1, w: 7, h: 4 }} at={null} size="m" scale={1}
      widgetState="ready" arriving={false} selected part={null} picked={null} speaking={false} pointing={false} him={false} dragging={false} resizing={false} leaving={false}
      on={{ attach: () => {}, content: () => {} } as unknown as ThingHandlers} />);
  it("can be saved from the board, like a text or a formula", () => {
    for (const item of [sketch, { type: "write", id: "f1", kind: "formula", text: "E = mc^2", place } as const]) {
      expect(box(item)).toContain(`aria-label="${words.save}"`);
      expect(box(item)).toContain(`aria-label="${words.alone}"`);
    }
  });
  it("is drawn in the library's list, and when it's opened alone", () => {
    const saved = savedOf(sketch);
    if (saved.type === "widget") throw new Error("not a drawing");
    for (const html of [renderToStaticMarkup(<Preview thing={saved} />), renderToStaticMarkup(<ThingAlone thing={saved} id="w_1" onTry={() => {}} />)]) {
      expect(html).toContain('data-stroke="ball"');
      expect(html).toMatch(/data-label="ball"[^>]*>.*ball/);
    }
  });
});

describe("he, while he draws", () => {
  const still = <T,>(state: T) => ({ getState: () => state, subscribe: () => () => {} });
  const store = { ...still({ asked: null, writing: false, problem: null, said: [] }), player: still({ doing: "saying", line: { key: "l1", text: "This is the ball.", at: "s1", face: "attentive" } }) } as unknown as BoardStore;
  const guide = (pen: Spot | null) => renderToStaticMarkup(
    <BoardGuide store={store} voice={{ ...still({ speaking: false }), timings: () => [] } as unknown as BoardVoice} talk={{ ...still({ on: false, words: "" }) } as unknown as Talk}
      rects={{ s1: { left: 100, top: 100, width: 300, height: 200 } as DOMRect }} room={{ view: { x: 0, y: 60, w: 1280, h: 740 }, words: { s1: [] }, first: { x: 100, y: 100 } }} pen={{ get: () => pen, set: () => {}, subscribe: () => () => {} }} onTyping={() => {}} onDropped={() => {}} />);
  const where = (html: string) => { const [, left, top] = /left:([\d.]+)px;top:([\d.]+)px/.exec(html)!; return [Number(left), Number(top)]; };
  it("is at the tip of his pen, at every frame, and back at what he says when it's done", () => {
    const [x1, y1] = where(guide({ x: 500, y: 400 })), [x2, y2] = where(guide({ x: 530, y: 390 }));
    expect([x2 - x1, y2 - y1]).toEqual([30, -10]);
    expect(Math.hypot(500 - x1, 400 - y1)).toBeLessThan(60); // his tip, not his corner
    expect(guide({ x: 500, y: 400 })).not.toContain("transition-[left,top]");
    expect(guide(null)).toContain("transition-[left,top]");
    expect(where(guide(null))[0]).toBeLessThan(110);
  });
});
