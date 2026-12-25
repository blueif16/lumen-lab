// Drawing by hand, scripted (?case=draw): a sketch that grows over several sentences, marks on a formula and a text, and
// something rubbed out. Sample content for the dev page only; nothing here reaches a model.
import type { Turn } from "./script";

export const DRAW_TITLE = "A crate on a slope";

export const DRAW_TURNS: Turn[] = [
  {
    source: "open", asked: "Why does a crate slide down a slope, and what decides how fast?",
    steps: [
      { type: "say", text: "Let's draw the slope first, with a crate standing on it." },
      { type: "write", id: "h1", kind: "heading", text: "A crate on a slope", place: { where: "next", w: 12 } },
      {
        type: "sketch", id: "s1", place: { where: "below", of: "h1", w: 7 }, units: [14, 9],
        strokes: [
          { id: "ramp", draw: "polygon", points: [[1, 8], [12.5, 8], [12.5, 2.2]] },
          { id: "theta", draw: "angle", points: ["ramp.2", "ramp.1", "ramp.3"], label: "$\\theta$" },
          { id: "crate", draw: "box", rests: "ramp.1-3.58%", w: 2.6, h: 1.7, label: "crate" },
        ],
      },
      { type: "say", text: "Gravity pulls it straight down, whatever the slope.", at: "s1.crate" },
      { type: "draw", id: "s1", strokes: [{ id: "weight", draw: "arrow", points: ["crate.center", { of: "crate.center", dx: 0, dy: 3.6 }], label: "$mg$", color: "coral", side: "right" }] },
      { type: "say", text: "Only the part of it that points along the slope can move the crate, so that's the part we need.", at: "s1.weight" },
      { type: "draw", id: "s1", strokes: [{ id: "along", draw: "arrow", points: ["crate.left", { of: "crate.left", dx: -2.7, dy: 1.36 }], label: "$mg\\sin\\theta$", color: "blue", side: "above" }] },
      { type: "write", id: "f1", kind: "formula", text: "a = g \\sin\\theta - \\mu g \\cos\\theta", place: { where: "right", of: "s1", w: 5 } },
      { type: "say", text: "Here is that pull again, as the first term. The second one is friction, and it holds the crate back.", at: "f1" },
      { type: "mark", id: "f1", how: "ring", words: "g \\sin\\theta", to: null, color: "blue" },
      { type: "mark", id: "f1", how: "underline", words: "\\mu g \\cos\\theta", to: null },
      { type: "write", id: "t1", kind: "text", text: "On ice there is almost **no friction**, so only the angle decides how fast the crate speeds up. Its mass drops out.", place: { where: "below", of: "f1", w: 5 } },
      { type: "say", text: "Look at what isn't in there: the mass. A heavy crate and a light one slide the same way.", at: "t1" },
      { type: "mark", id: "t1", how: "highlight", words: "Its mass drops out.", to: null },
      { type: "mark", id: "f1", how: "arrow", words: "g \\sin\\theta", to: "s1.along", color: "blue" },
    ],
  },
  {
    source: "typed", asked: "What does the speed look like over time?",
    steps: [
      { type: "say", text: "The pull never changes while it slides, so the speed grows by the same amount every second." },
      {
        type: "sketch", id: "s2", place: { where: "next", w: 7 }, units: [14, 8],
        strokes: [
          { id: "ax", draw: "axes", points: [[1.5, 6.6], [12.8, 0.8]], across: { label: "time in s", from: 0, to: 5, marks: [1, 2, 3, 4] }, up: { label: "speed in m/s", from: 0, to: 20, marks: [5, 10, 15] } },
          { id: "steep", draw: "curve", on: "ax", fn: "4x", label: "steep slope", color: "blue" },
        ],
      },
      { type: "say", text: "On a gentler slope the line is flatter, but it is still a straight line.", at: "s2.steep" },
      { type: "draw", id: "s2", strokes: [{ id: "gentle", draw: "curve", on: "ax", fn: "1.5x", label: "gentle slope" }] },
      { type: "say", text: "The area under the line is how far it has gone. After three seconds on the steep slope, that's this triangle.", at: "s2.steep" },
      { type: "draw", id: "s2", strokes: [{ id: "far", draw: "hatch", of: "steep", between: [0, 3], label: "18 m", color: "green" }] },
      { type: "say", text: "We don't need the gentle one any more, so I'll rub it out.", at: "s2.gentle" },
      { type: "rub", id: "s2", strokes: ["gentle"] },
    ],
  },
];
