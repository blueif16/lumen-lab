// Two scripted turns on one board, written the way he writes them: say first, then what the sentence announces, and
// "try it" only after the widget. Sample content for the dev page only; nothing here reaches a model.
import type { BoardLayout, Place, WidgetSpec } from "@/lib/board/types";

type At = Partial<Place> & Pick<Place, "where">;
export type Step =
  | { type: "say"; text: string; at?: string }
  | { type: "write"; id: string; kind: "heading" | "text" | "formula" | "note"; text: string; place: At }
  /** late: the widget is still being written this long after its turn has come (ms), so it shows "building" first.
   *  fail: its frame reports this error instead of ready. */
  | { type: "widget"; id: string; place: At; widget: WidgetSpec; late?: number; fail?: string }
  | { type: "move"; id: string; place: At }
  | { type: "remove"; id: string }
  | { type: "layout"; layout: BoardLayout }
  | { type: "return" };

export interface Turn { source: "open" | "typed"; asked: string; steps: Step[] }

export const place = (p: At): Place => ({ of: null, col: null, row: null, w: 12, h: null, ...p });

export const BOARD_TITLE = "Why the steps get smaller";

export const TURNS: Turn[] = [
  {
    source: "open",
    asked: "Why do the steps get smaller near the bottom?",
    steps: [
      { type: "say", text: "Let's write the update rule down first, and then look at what each part of it does." },
      { type: "write", id: "h1", kind: "heading", text: "One step of gradient descent", place: { where: "next", w: 12 } },
      { type: "write", id: "f1", kind: "formula", text: "w_{\\text{new}} = w - \\eta\\,\\frac{dL}{dw}", place: { where: "next", w: 7 } },
      { type: "write", id: "n1", kind: "note", text: "$\\eta$ is the learning rate: a fixed number you choose, such as $0.1$.", place: { where: "right", of: "f1", w: 5 } },
      { type: "say", text: "Each step moves by the learning rate times the slope. Nothing in the rule makes the step smaller on purpose.", at: "f1" },
      {
        type: "write", id: "t1", kind: "text", place: { where: "below", of: "f1", w: 8 },
        text: "The step is **$\\eta$ times the slope**. Where the curve is steep the slope is large, so the step is long. Near the bottom the slope gets close to $0$, so the step shrinks by itself.",
      },
      { type: "say", text: "Here's a curve you can try it on. I'm setting it up now.", at: "t1" },
      {
        type: "widget", id: "lab1", place: { where: "below", of: "t1", w: 8, h: 9 }, late: 3500,
        widget: { kind: "lab", title: "Steps down a curve", data: { curve: "x^2", start: 2.5, rate: 0.3, steps: 8 } },
      },
      { type: "say", text: "Drag the starting point up the slope, and watch the steps get shorter as they reach the bottom.", at: "lab1" },
    ],
  },
  {
    source: "typed",
    asked: "So why not just use a big learning rate?",
    steps: [
      { type: "say", text: "A bigger rate makes every step longer, and that includes the steps near the bottom." },
      { type: "write", id: "h2", kind: "heading", text: "When the rate is too big", place: { where: "next", w: 12 } },
      { type: "write", id: "f2", kind: "formula", text: "w_{t+1} - w^{*} = (1 - \\eta a)\\,(w_t - w^{*})", place: { where: "next", w: 7 } },
      { type: "say", text: "On a bowl-shaped curve, each step multiplies your distance from the bottom by one minus eta times a.", at: "f2" },
      {
        type: "write", id: "t2", kind: "text", place: { where: "below", of: "f2", w: 8 },
        text: "If $|1 - \\eta a| > 1$, each step lands **further** from the bottom than the one before. The steps swing from side to side, and they grow.",
      },
      { type: "say", text: "This is the same learning rate as before, so I'll bring that note over here.", at: "n1" },
      { type: "move", id: "n1", place: { where: "right", of: "f2", w: 5 } },
      { type: "say", text: "I'll put your slide next to the board while you check this.", at: "n1" },
      { type: "layout", layout: "half" },
      {
        type: "widget", id: "q1", place: { where: "below", of: "t2", w: 8, h: 8 },
        widget: { kind: "quiz", title: "Check yourself", data: { questions: [{ q: "With a = 2, which rate makes the steps grow?", options: ["0.3", "0.9", "1.2"] }] } },
      },
      {
        type: "widget", id: "c1", place: { where: "right", of: "q1", w: 4, h: 8 }, fail: "cards[1].back is empty",
        widget: { kind: "flashcards", title: "Rates to remember", data: { cards: [{ front: "η too small", back: "slow" }, { front: "η too big", back: "" }] } },
      },
      { type: "say", text: "Try the question. Pick an answer and you'll see why it's right or wrong.", at: "q1" },
      { type: "say", text: "The cards didn't come out right, so I'll take them off the board.", at: "c1" },
      { type: "remove", id: "c1" },
    ],
  },
];
