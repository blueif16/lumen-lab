// The benchmark's 20 questions about samples/vla-deck.html. They never change, so runs from different days can be compared.
// Five sessions of four, because later questions carry the earlier ones along in their prompt.
import type { BBox, Preset, Stroke } from "../lib/types";

export interface BenchAsk {
  slide: number;
  /** Words on the slide that were selected. Nothing means the whole slide. */
  text?: string;
  /** A box dragged around part of the slide, or something drawn on it. Both send a picture along. */
  box?: BBox;
  drawn?: Stroke[];
  preset?: Preset;
  question?: string;
  chat?: true;
}

/** A loop around a spot, the way someone circles something. */
const circle = ([x0, y0, x1, y1]: BBox): Stroke[] => [Array.from({ length: 25 }, (_, i) => {
  const a = (i / 24) * 2 * Math.PI;
  return [(x0 + x1) / 2 + ((x1 - x0) / 2) * Math.cos(a), (y0 + y1) / 2 + ((y1 - y0) / 2) * Math.sin(a)] as Stroke[number];
})];

export const SESSIONS: BenchAsk[][] = [
  [
    { slide: 1, text: "decodes a chunk of future joint targets", question: "what is a chunk?" },
    { slide: 2, text: "DCT + round", preset: "simpler" },
    { slide: 2, question: "why did people stop using bins for the actions?" },
    { slide: 2, text: "velocity field", preset: "visual" },
  ],
  [
    { slide: 4, text: "action expert", question: "what does this part do that Gemma can't?" },
    { slide: 4, text: "action expert", preset: "visual" },
    { slide: 4, box: [0.72, 0.38, 0.95, 0.7], question: "why do these lines cross?" },
    { slide: 4, text: "step 10 / 10", question: "what would change with 5 steps instead of 10? show me both" },
  ],
  [
    { slide: 5, text: "97.6% other robots + web", preset: "why" },
    { slide: 5, text: "α = 10", question: "what does alpha do in the loss?" },
    { slide: 5, question: "walk me through the two training stages one after the other" },
    { slide: 5, text: "CE dropped", preset: "example" },
  ],
  [
    { slide: 4, drawn: circle([0.54, 0.59, 0.66, 0.69]), question: "what is this counting?" },
    { slide: 4, text: "PD control · 50 Hz", preset: "steps" },
    { slide: 6, text: "RL on its own rollouts plus human corrections", preset: "visual" },
    { slide: 6, question: "how is a world model different from a VLA?", chat: true },
  ],
  [
    { slide: 7, text: "pays", preset: "simpler" },
    { slide: 7, question: "when should I not use a VLA?", chat: true },
    { slide: 7, text: "chunking", question: "how does chunking hide the latency?" },
    { slide: 7, preset: "quiz" },
  ],
];
