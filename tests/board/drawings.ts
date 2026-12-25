// Drawings on ten boards from different subjects, written by hand from his instructions (lib/prompts/board.md, "Drawing by
// hand") in the shape he writes them. They stand for what the format has to hold: tests/board/drawings.test.ts lays each of
// them out, and tests/board/look-draw.ts takes a picture of each. They are not his own: tests/board/try-draw.ts gets those.
import type { WrittenItem } from "@/lib/board/types";

const at = (w: number, of: string | null = null, where: "next" | "below" | "right" = of ? "below" : "next") => ({ where, of, col: null, row: null, w, h: null });
const heading = (text: string): WrittenItem => ({ type: "write", id: "h1", kind: "heading", text, place: at(12) });

export const BOARDS: { topic: string; items: WrittenItem[] }[] = [
  {
    topic: "Why does a ladder leaning against a smooth wall slide away?",
    items: [
      heading("A leaning ladder"),
      { type: "sketch", id: "s1", place: at(6, "h1"), units: [12, 10], strokes: [
        { id: "ground", draw: "line", points: [[1, 9], [11, 9]] }, { id: "earth", draw: "hatch", of: "ground" },
        { id: "wall", draw: "line", points: [[9, 9], [9, 1]] }, { id: "ladder", draw: "line", points: ["ground.20%", "wall.85%"] },
      ] },
      { type: "draw", id: "s1", strokes: [{ id: "weight", draw: "arrow", points: ["ladder.mid", { of: "ladder.mid", dx: 0, dy: 3 }], label: "weight", color: "coral" }] },
      { type: "draw", id: "s1", strokes: [
        { id: "push", draw: "arrow", points: ["ladder.end", { of: "ladder.end", dx: -3, dy: 0 }], label: "wall pushes" },
        { id: "friction", draw: "arrow", points: ["ladder.start", { of: "ladder.start", dx: 2.6, dy: 0 }], label: "friction", color: "blue", side: "below" },
        { id: "up", draw: "arrow", points: ["ladder.start", { of: "ladder.start", dx: 0, dy: -3 }], label: "ground holds" },
      ] },
      { type: "write", id: "t1", kind: "text", text: "Only **friction** at the foot stops it sliding.", place: at(5, "s1", "right") },
      { type: "mark", id: "t1", how: "arrow", words: "friction", to: "s1.friction", color: "blue" },
    ],
  },
  {
    topic: "What does the derivative at a point mean?",
    items: [
      heading("The slope at one point"),
      { type: "sketch", id: "s1", place: at(7, "h1"), units: [14, 9], strokes: [
        { id: "ax", draw: "axes", points: [[1, 8], [13, 1]], across: { label: "$x$", from: 0, to: 4, marks: [1, 2, 3] }, up: { label: "$f(x)$", from: 0, to: 8, marks: [2, 4, 6] } },
        { id: "f", draw: "curve", on: "ax", fn: "x^2 / 2", label: "$f(x) = \\frac{x^2}{2}$" },
        { id: "p", draw: "dot", at: "f.x=2", label: "$P$" },
      ] },
      { type: "draw", id: "s1", strokes: [{ id: "tangent", draw: "curve", on: "ax", fn: "2x - 2", label: "tangent", color: "blue" }] },
      { type: "draw", id: "s1", strokes: [
        { id: "run", draw: "line", on: "ax", points: [[2, 2], [3, 2]], label: "1", dash: true }, { id: "rise", draw: "line", on: "ax", points: [[3, 2], [3, 4]], label: "2", dash: true, side: "right" },
      ] },
      { type: "write", id: "f1", kind: "formula", text: "f'(2) = \\frac{\\text{rise}}{\\text{run}} = \\frac{2}{1} = 2", place: at(5, "s1", "right") },
      { type: "mark", id: "f1", how: "ring", words: "\\frac{2}{1}", to: null, color: "blue" },
    ],
  },
  {
    topic: "How does a signal get from one nerve cell to the next?",
    items: [
      heading("Across the gap"),
      { type: "sketch", id: "s1", place: at(8, "h1"), units: [16, 10], strokes: [
        { id: "axon", draw: "curve", points: [[1, 3.2], [5, 3], [7, 1.6], [9, 2.4], [9.2, 5], [9, 7.6], [7, 8.4], [5, 7], [1, 6.8]], label: "sending cell" },
        { id: "next", draw: "curve", points: [[13, 1], [11.6, 3], [11.4, 5], [11.6, 7], [13, 9]], label: "receiving cell", side: "right" },
      ] },
      { type: "draw", id: "s1", strokes: [
        { id: "bubble1", draw: "circle", at: [7, 3.6], r: 0.8 }, { id: "bubble2", draw: "circle", at: [6.4, 6], r: 0.8, label: "bubbles" }, { id: "bubble3", draw: "circle", at: [8.2, 5.4], r: 0.7 },
        { id: "m1", draw: "dot", at: "bubble3.center", color: "coral" },
      ] },
      { type: "draw", id: "s1", strokes: [
        { id: "out", draw: "arrow", points: ["bubble3", { of: "next.center", dx: -0.3, dy: 0 }], color: "coral", label: "messenger", side: "above" },
        { id: "gap", draw: "bracket", points: [[9.2, 9], [11.5, 9]], side: "below", label: "gap" },
      ] },
    ],
  },
  {
    topic: "What happens in a market when the state sets a maximum price for rent?",
    items: [
      heading("A maximum rent"),
      { type: "sketch", id: "s1", place: at(7, "h1"), units: [14, 10], strokes: [
        { id: "ax", draw: "axes", points: [[1.5, 9], [13, 1]], across: { label: "flats", from: 0, to: 100, marks: [40, 60, 80] }, up: { label: "rent", from: 0, to: 1000, marks: [400, 600] } },
        { id: "supply", draw: "line", on: "ax", points: [[10, 100], [95, 950]], label: "supply" }, { id: "demand", draw: "line", on: "ax", points: [[20, 1000], [100, 200]], label: "demand", color: "blue" },
        { id: "balance", draw: "dot", on: "ax", at: [60, 600] },
      ] },
      { type: "draw", id: "s1", strokes: [{ id: "cap", draw: "line", on: "ax", points: [[0, 400], [98, 400]], label: "maximum", color: "coral" }] },
      { type: "draw", id: "s1", strokes: [{ id: "short", draw: "brace", on: "ax", points: [[40, 400], [80, 400]], side: "below", label: "40 flats missing", color: "coral" }] },
    ],
  },
  {
    topic: "What does a catalyst change about a reaction?",
    items: [
      heading("Over a lower hill"),
      { type: "sketch", id: "s1", place: at(7, "h1"), units: [14, 9], strokes: [
        { id: "ax", draw: "axes", points: [[1, 8], [13, 1]], across: { label: "course of the reaction", from: 0, to: 10 }, up: { label: "energy", from: 0, to: 100 } },
        { id: "without", draw: "curve", on: "ax", points: [[0, 40], [2, 41], [5, 90], [8, 16], [10, 15]], label: "without" },
      ] },
      { type: "draw", id: "s1", strokes: [{ id: "with", draw: "curve", on: "ax", points: [[0, 40], [2, 41], [5, 62], [8, 16], [10, 15]], label: "with catalyst", color: "green" }] },
      { type: "draw", id: "s1", strokes: [
        { id: "level", draw: "line", on: "ax", points: [[0, 40], [9.5, 40]], dash: true, color: "soft" },
        { id: "gives", draw: "arrow", on: "ax", points: [[9, 40], [9, 15]], label: "given off", color: "coral" },
      ] },
      { type: "mark", id: "s1.with", how: "highlight", words: null, to: null },
      { type: "rub", id: "s1", strokes: null },
    ],
  },
  {
    topic: "How do you put a new node into the middle of a linked list?",
    items: [
      heading("Into the chain"),
      { type: "sketch", id: "s1", place: at(8, "h1"), units: [16, 7], strokes: [
        { id: "a", draw: "box", points: [[1, 1], [4, 2.6]], label: "Ada" }, { id: "b", draw: "box", points: [[12, 1], [15, 2.6]], label: "Bob" }, { id: "ab", draw: "arrow", points: ["a", "b"], label: "next" },
      ] },
      { type: "draw", id: "s1", strokes: [{ id: "n", draw: "box", points: [[6.5, 4.6], [9.5, 6.2]], label: "new", color: "blue" }] },
      { type: "draw", id: "s1", strokes: [{ id: "nb", draw: "arrow", points: ["n", "b"], label: "first", color: "blue" }] },
      { type: "draw", id: "s1", strokes: [{ id: "an", draw: "arrow", points: ["a", "n"], label: "second", color: "blue" }] },
      { type: "rub", id: "s1", strokes: ["ab"] },
    ],
  },
  {
    topic: "How does a convex lens make an image that is upside down?",
    items: [
      heading("Three rays, one point"),
      { type: "sketch", id: "s1", place: at(10, "h1"), units: [20, 9], strokes: [
        { id: "axis", draw: "line", points: [[0.5, 4.5], [19.5, 4.5]], color: "soft" }, { id: "lens", draw: "circle", at: [9, 4.5], r: 0.5, ry: 3.6, label: "lens", side: "above" },
        { id: "f1", draw: "dot", at: [6, 4.5], label: "$F$", side: "below" }, { id: "f2", draw: "dot", at: [12, 4.5], label: "$F'$", side: "below" },
        { id: "object", draw: "arrow", points: [[2, 4.5], [2, 2.5]], label: "tree" },
      ] },
      { type: "draw", id: "s1", strokes: [{ id: "flat", draw: "line", points: ["object.end", [9, 2.5], [17, 7.83]], color: "coral" }, { id: "middle", draw: "line", points: ["object.end", "lens.center", [17, 6.79]], color: "blue" }] },
      { type: "draw", id: "s1", strokes: [{ id: "image", draw: "arrow", points: [[14.25, 4.5], [14.25, 6]], label: "image", side: "right" }] },
    ],
  },
  {
    topic: "Wie funktioniert ein Flaschenzug?",
    items: [
      heading("Zwei Seile tragen"),
      { type: "sketch", id: "s1", place: at(6, "h1"), units: [12, 11], strokes: [
        { id: "decke", draw: "line", points: [[1, 1], [11, 1]], label: "Decke" }, { id: "fest", draw: "hatch", of: "decke", side: "above" },
        { id: "oben", draw: "circle", at: [7, 3], r: 0.9, label: "feste Rolle", side: "right" }, { id: "haken", draw: "line", points: ["decke.60%", "oben.top"] },
        { id: "unten", draw: "circle", at: [5.2, 7], r: 0.9 },
      ] },
      { type: "draw", id: "s1", strokes: [
        { id: "seil1", draw: "line", points: ["decke.33%", "unten.left"] }, { id: "seil2", draw: "line", points: ["unten.right", "oben.left"] },
        { id: "zug", draw: "arrow", points: ["oben.right", { of: "oben.right", dx: 1.6, dy: 4.6 }], label: "Zugkraft 50 N", color: "blue" },
        { id: "last", draw: "box", points: [[4, 9], [6.4, 10.6]], label: "100 N", color: "coral" }, { id: "stange", draw: "line", points: ["unten.bottom", "last.top"] },
      ] },
      { type: "write", id: "t1", kind: "text", text: "Jedes der **zwei Seilstücke** trägt die Hälfte der Gewichtskraft, deshalb genügt die halbe Zugkraft.", place: at(5, "s1", "right") },
      { type: "mark", id: "t1", how: "underline", words: "zwei Seilstücke", to: null },
    ],
  },
  {
    topic: "月亮为什么有圆缺？",
    items: [
      heading("月相从哪里来"),
      { type: "sketch", id: "s1", place: at(8, "h1"), units: [16, 10], strokes: [
        { id: "sun", draw: "circle", at: [1.8, 5], r: 1.2, label: "太阳", color: "coral" }, { id: "earth", draw: "circle", at: [10, 5], r: 1, label: "地球", color: "blue" }, { id: "orbit", draw: "circle", at: "earth.center", r: 3.9, dash: true, color: "soft" },
      ] },
      { type: "draw", id: "s1", strokes: [
        { id: "light", draw: "arrow", points: ["sun", { of: "sun.right", dx: 2.3, dy: 0 }], label: "阳光", color: "coral" },
        { id: "new", draw: "circle", at: "orbit.180deg", r: 0.5, label: "新月：亮面背对我们" }, { id: "full", draw: "circle", at: "orbit.0deg", r: 0.5, label: "满月" }, { id: "half", draw: "circle", at: "orbit.90deg", r: 0.5, label: "半月" },
      ] },
      { type: "write", id: "t1", kind: "text", text: "月亮自己不发光，我们看到的是**被太阳照亮的那一半**。", place: at(4, "s1", "right") },
      { type: "mark", id: "t1", how: "highlight", words: "被太阳照亮的那一半", to: null },
    ],
  },
  {
    topic: "How did a medieval castle keep attackers out?",
    items: [
      heading("Layer after layer"),
      { type: "sketch", id: "s1", place: at(9, "h1"), units: [18, 9], strokes: [
        { id: "ground", draw: "line", points: [[0.5, 7], [4, 7], [4.6, 8.3], [7, 8.3], [7.6, 7], [17.5, 7]] },
        { id: "water", draw: "line", points: [[4.2, 7.4], [7.4, 7.4]], label: "moat", color: "blue", side: "below" },
      ] },
      { type: "draw", id: "s1", strokes: [{ id: "wall", draw: "box", rests: "ground", at: [8.6, 7], w: 1, h: 3.4, label: "outer wall", side: "above" }, { id: "inner", draw: "box", points: [[11.5, 2.6], [12.5, 7]], label: "inner wall" }, { id: "keep", draw: "box", points: [[14, 1.4], [17, 7]], label: "keep" }] },
      { type: "draw", id: "s1", strokes: [{ id: "arrows", draw: "arrow", points: ["wall.top", [4, 2.6], [2, 6.6]], label: "archers", color: "coral" }] },
    ],
  },
];
