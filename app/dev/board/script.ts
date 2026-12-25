// Two scripted turns on one board, written the way he writes them: say first, then what the sentence announces, and
// "try it" only after the widget. Sample content for the dev page only; nothing here reaches a model.
import type { BoardLayout, Place, TextSize, WidgetSpec, WrittenItem } from "@/lib/board/types";
import heartLab from "@/tests/lab3d/fixtures/heart-dissection.json";

type At = Partial<Place> & Pick<Place, "where">;
export type Step =
  | { type: "say"; text: string; at?: string }
  | { type: "write"; id: string; kind: "heading" | "text" | "formula" | "note"; text: string; place: At }
  /** late: the widget is still being written this long after its turn has come (ms), so it shows "building" first.
   *  fail: its frame reports this error instead of ready. */
  | { type: "widget"; id: string; place: At; widget: WidgetSpec; late?: number; fail?: string }
  /** Drawing by hand: a sketch, more on it, something rubbed out, a mark on what is there. */
  | (Omit<Extract<WrittenItem, { type: "sketch" }>, "place"> & { place: At })
  | Extract<WrittenItem, { type: "draw" | "rub" | "mark" }>
  | { type: "move"; id: string; place: At }
  | { type: "size"; id: string; size: TextSize }
  | { type: "remove"; id: string }
  | { type: "layout"; layout: BoardLayout }
  | { type: "return" };

export interface Turn { source: "open" | "typed"; asked: string; steps: Step[] }

export const place = (p: At): Place => ({ of: null, col: null, row: null, w: 12, h: null, ...p });

export const BOARD_TITLE = "Why the steps get smaller";

/** A real quiz, as checkWidget passes it, so the frame plays it. */
export const QUIZ: WidgetSpec = {
  kind: "quiz", title: "Check yourself",
  data: {
    questions: [
      {
        question: "On $L = w^2$ (so $a = 2$), which learning rate makes the steps grow?",
        options: [
          { text: "$\\eta = 0.3$", why: "Then $1 - \\eta a = 0.4$: each step lands closer to the bottom." },
          { text: "$\\eta = 0.9$", why: "Then $1 - \\eta a = -0.8$: it swings from side to side, but the swings shrink." },
          { text: "$\\eta = 1.2$", right: true, why: "Yes. $1 - \\eta a = -1.4$, so every step lands further away than the one before." },
        ],
      },
      {
        question: "Near the bottom of the curve, why do the steps get shorter with a fixed rate?",
        options: [
          { text: "The slope gets close to zero", right: true, why: "Yes. The step is the rate times the slope, and the slope shrinks." },
          { text: "The rate gets smaller by itself", why: "The rate is a number you chose; nothing in the rule changes it." },
          { text: "The curve gets steeper", why: "Near the bottom the curve flattens out, so the slope is small." },
        ],
      },
    ],
  },
};

/** Cards that play, for the checks of how widgets fit. */
export const CARDS: WidgetSpec = {
  kind: "flashcards", title: "Rates to remember",
  data: {
    cards: [
      { front: "$\\eta$ too small", back: "Every step is short, so it takes many steps to reach the bottom." },
      { front: "$\\eta$ too big", back: "$|1 - \\eta a| > 1$: the steps swing further out each time." },
      { front: "The update rule", back: "$w_{\\text{new}} = w - \\eta\\,\\dfrac{dL}{dw}$" },
    ],
  },
};

/** The steps on the curve L = w squared, from where they put the start. */
const STEPS_LAB: WidgetSpec = {
  kind: "lab", title: "Steps down a curve",
  data: {
    view: { x: [-3, 3], y: [0, 9], aspect: 1.7 },
    controls: [
      { type: "slider", id: "start", label: "Start", min: -2.9, max: 2.9, step: 0.1, value: 2.5 },
      { type: "slider", id: "rate", label: "Learning rate", min: 0.05, max: 0.95, step: 0.05, value: 0.2 },
    ],
    readouts: [{ id: "first", label: "First step", digits: 2 }, { id: "last", label: "Eighth step", digits: 2 }],
    script: `const loss = (w) => w * w, slope = (w) => 2 * w;
grip('start', (w) => [w, loss(w)]);
draw((v) => {
  axes({ x: 'w', y: 'L' });
  plot(loss);
  let w = v.start;
  for (let i = 0; i < 8; i++) {
    const next = w - v.rate * slope(w);
    line(w, loss(w), next, loss(next), { color: 'accent' });
    point(next, loss(next), { color: 'accent' });
    if (i === 0) show('first', Math.abs(next - w));
    if (i === 7) show('last', Math.abs(next - w));
    w = next;
  }
});`,
  },
};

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
        widget: STEPS_LAB,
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
        widget: QUIZ,
      },
      {
        // Cards with no list of cards: the real frame fails on them, as it would on a widget he wrote wrong.
        type: "widget", id: "c1", place: { where: "right", of: "q1", w: 4, h: 8 }, fail: "cards is not a list",
        widget: { kind: "flashcards", title: "Rates to remember", data: { cards: null } },
      },
      { type: "say", text: "Try the question. Pick an answer and you'll see why it's right or wrong.", at: "q1" },
      { type: "say", text: "The cards didn't come out right, so I'll take them off the board.", at: "c1" },
      { type: "remove", id: "c1" },
    ],
  },
  {
    source: "typed",
    asked: "Can you make the quiz bigger? I can hardly read it.",
    steps: [
      { type: "say", text: "Sure. I'll give the quiz more room and make its words larger.", at: "q1" },
      { type: "move", id: "q1", place: { where: "cell", col: 1, row: 30, w: 10, h: 10 } },
      { type: "size", id: "q1", size: "l" },
      { type: "say", text: "And the heading above it, a step larger as well.", at: "h2" },
      { type: "size", id: "h2", size: "xl" },
      { type: "say", text: "The rule itself can be a little smaller, it's only there to look back at.", at: "f2" },
      { type: "size", id: "f2", size: "s" },
    ],
  },
];

/** ?case=heart: the board the tour opens on the heart's slide 2 (docs/design/showcase.md, "3. Your board"): he opens it and
 *  puts the 3D heart lab on it, as a widget like any other. */
export const HEART_TITLE = "Inside the heart";
export const HEART_TURNS: Turn[] = [
  {
    source: "open",
    asked: "Open my board.",
    steps: [
      { type: "say", text: "Here's where we got to. Let's open the heart up." },
      { type: "write", id: "hh", kind: "heading", text: "Inside the heart", place: { where: "next", w: 12 } },
      { type: "widget", id: "heart", widget: heartLab as WidgetSpec, place: { where: "next", w: 8, h: 13 } },
      {
        type: "write", id: "hn", kind: "note", place: { where: "right", of: "heart", w: 4 },
        text: "Drag **Cut open** to look inside. Tap a part to see its name, and press **Listen** to hear a heart beat.",
      },
      { type: "say", text: "Turn it round, then cut it open with the slider. Tap any part and I'll tell you its name.", at: "heart" },
    ],
  },
];
