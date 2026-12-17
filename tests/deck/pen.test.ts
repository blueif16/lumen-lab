// Drawing on the slide: the rules for the pen, the shape of what is sent, and a question that waits for its picture.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionStore, initialState, reduce, type Action, type SessionState } from "../../lib/client/session-store";
import { drawingOf, inkPath, tidyStroke } from "../../lib/ink";
import { MAX_STROKES, selectionSchema, type Selection, type Stroke } from "../../lib/types";
import { askOn, node, view } from "./fixtures";

const ring: Stroke = Array.from({ length: 30 }, (_, i) => [0.5 + 0.1 * Math.cos(i / 4.6), 0.4 + 0.1 * Math.sin(i / 4.6)]);
const line: Stroke = [[0.2, 0.7], [0.4, 0.7]];
const run = (s: SessionState, ...actions: Action[]) => actions.reduce(reduce, s);
const start = () => run(initialState, { type: "loaded", now: 0, at: "n4", view: view([node("n4", "4"), node("n5", "5")]) });
const stroke = (s: Stroke): Action => ({ type: "stroke", stroke: s });

describe("the pen", () => {
  const drawn = () => run(start(), { type: "pen", on: true }, stroke(ring), { type: "drawn" });

  it("opens the question after a pause, not with the first line", () => {
    const s = run(start(), { type: "pen", on: true }, stroke(ring));
    expect(s.popover).toBeNull();
    const asked = run(s, stroke(line), { type: "drawn" });
    expect(asked.popover).toMatchObject({ nodeId: "n4", selection: { kind: "drawing", strokes: [ring, line] } });
  });

  it("lets more be drawn while the question is open, and keeps what was typed", () => {
    const s = run(drawn(), { type: "draft", where: "popover", text: "why" }, stroke(line), { type: "drawn" });
    expect(s.popover?.selection.strokes).toEqual([ring, line]);
    expect(s.draft.popover).toBe("why");
  });

  it("takes back one line at a time, and the question with the last one", () => {
    let s = run(drawn(), stroke(line), { type: "drawn" }, { type: "undoStroke" });
    expect(s.popover?.selection.strokes).toEqual([ring]);
    s = run(s, { type: "undoStroke" });
    expect([s.popover, s.pen]).toEqual([null, []]);
    expect(run(s, { type: "undoStroke" })).toBe(s);
  });

  it("is put down one step at a time with Escape", () => {
    const closed = run(drawn(), { type: "escape" });
    expect([closed.popover, closed.pen]).toEqual([null, []]);
    expect(run(closed, { type: "escape" }).pen).toBeNull();
  });

  it("is put down by moving on, asking and opening an answer", () => {
    for (const a of [
      { type: "goto", nodeId: "n5" }, { type: "openReply", key: "k" }, { type: "pen", on: false },
      { type: "asked", key: "k", event: askOn("n4"), at: 0 }, { type: "select", selection: { kind: "slide", bbox: null, text: "" } },
    ] satisfies Action[]) expect(run(drawn(), a).pen, a.type).toBeNull();
  });

  it("goes on from an old drawing when the student asks about it again", () => {
    const s = run(start(), { type: "select", selection: drawingOf([ring]) }, stroke(line), { type: "drawn" });
    expect(s.popover?.selection.strokes).toEqual([ring, line]);
  });

  it("does nothing without a pen in hand, and stops at what the server takes", () => {
    expect(run(start(), stroke(ring), { type: "drawn" }).popover).toBeNull();
    const full = run(start(), { type: "pen", on: true }, ...Array.from({ length: MAX_STROKES + 5 }, () => stroke(line)), { type: "drawn" });
    expect(selectionSchema.safeParse(full.popover!.selection).success).toBe(true);
  });
});

describe("a stroke", () => {
  it("is thinned out without losing its ends or leaving the slide", () => {
    const wild: Stroke = Array.from({ length: 5000 }, (_, i) => [-0.2 + (1.4 * i) / 4999, 0.5 + 0.6 * Math.sin(i / 50)]);
    const tidy = tidyStroke(wild);
    expect(tidy.length).toBeLessThanOrEqual(400);
    expect(tidy.flat().every((n) => n >= 0 && n <= 1)).toBe(true);
    expect([tidy[0][0], tidy.at(-1)![0]]).toEqual([0, 1]);
  });

  it("gives a straight line and a dot a box with a size, and stays on the slide", () => {
    for (const s of [line, [[0.5, 0.5]] as Stroke, [[0, 0], [1, 0]] as Stroke]) {
      const { bbox } = drawingOf([s]);
      const [x0, y0, x1, y1] = bbox!;
      expect(x1 > x0 && y1 > y0 && x0 >= 0 && y0 >= 0 && x1 <= 1 && y1 <= 1).toBe(true);
    }
  });

  it("draws a dot, a line and a curve without a hole in the path", () => {
    for (const s of [[[0.5, 0.5]] as Stroke, line, ring]) expect(inkPath([s])).toMatch(/^M[\d., QL]+$/);
  });
});

describe("a question that needs a picture", () => {
  let sent: { path: string; body: Record<string, unknown> }[];
  let pictures: () => Response;
  beforeEach(() => {
    sent = [];
    pictures = () => Response.json({ id: "pic_abcdefgh" });
    vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
      if (init?.body) sent.push({ path, body: JSON.parse(String(init.body)) });
      return path.endsWith("/pictures") ? pictures() : path.endsWith("/tree") ? Response.json(view([node("n4", "4")])) : new Response(new ReadableStream());
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  const frame = (reply: { html: string; text: string } | null) => ({ snapshot: async () => reply, targets: async () => [] });
  const event = { ...askOn("n4"), selection: drawingOf([ring]) };

  it("shows at once, and is sent when the picture has its id", async () => {
    const store = createSessionStore("s");
    await store.load();
    let done!: (s: Partial<Selection>) => void;
    store.ask(event, undefined, new Promise((r) => { done = r; }));
    expect(store.getState().asks).toHaveLength(1);
    await Promise.resolve();
    expect(sent).toEqual([]);
    done({ text: "Gemma 2B", picture: "pic_abcdefgh" });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body.selection).toMatchObject({ kind: "drawing", strokes: [ring], text: "Gemma 2B", picture: "pic_abcdefgh" });
    // A second try of the same question has to find it too.
    expect(store.getState().asks[0].event.selection.picture).toBe("pic_abcdefgh");
  });

  it("sends the slide as it stands, and takes the words around a drawing from it", async () => {
    const store = createSessionStore("s");
    expect(await store.look("n4", event.selection, frame({ html: "<p>now</p>", text: "Gemma 2B" }))).toEqual({ text: "Gemma 2B", picture: "pic_abcdefgh" });
    expect(sent[0]).toMatchObject({ path: "/api/sessions/s/pictures", body: { nodeId: "n4", html: "<p>now</p>", strokes: [ring] } });
  });

  it("goes ahead with words when the slide or the server doesn't give one", async () => {
    const store = createSessionStore("s");
    expect(await store.look("n4", event.selection, frame(null))).toEqual({});
    pictures = () => new Response("no", { status: 500 });
    expect(await store.look("n4", event.selection, frame({ html: "<p>now</p>", text: "Gemma 2B" }))).toEqual({ text: "Gemma 2B" });
  });
});
