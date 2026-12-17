// Typed questions, and the format we'd expect for each. Set "a" is for working on the prompt. Set "b" is only counted, to see
// whether "a" got better for a reason: don't read its misses and then change the prompt, or it stops telling anything.
import type { Format } from "../lib/types";
import type { CourseName } from "./live-courses";

export interface FormatQuestion {
  course: CourseName;
  slide: number;
  /** Words they had selected. Nothing means the whole slide. */
  about?: string;
  /** What the companion had just said. */
  said?: string;
  question: string;
  /** What we'd expect. After it, what would also be a good choice. */
  want: [Format | "offer", ...(Format | "offer")[]];
}

const a: FormatQuestion[] = [
  { course: "vla", slide: 4, question: "where does the noise go in and where does it come out?", want: ["show", "answer"] },
  { course: "vla", slide: 4, about: "KV", question: "what does KV mean", want: ["answer"] },
  { course: "vla", slide: 2, question: "can you walk me through this figure? I don't know where to start", want: ["show"] },
  { course: "vla", slide: 5, question: "what's the difference between pre-training and post-training here", want: ["comparison", "show"] },
  { course: "vla", slide: 4, question: "make me a game where I put the steps of one forward pass in order", want: ["order"] },
  { course: "vla", slide: 3, question: "help me memorize which model did what", want: ["match"] },
  { course: "vla", slide: 6, question: "who made DreamZero", want: ["answer"] },
  { course: "vla", slide: 7, question: "quiz me on the whole deck", want: ["pop_quiz"] },
  { course: "biology", slide: 3, question: "I'd like to see a picture of what happens to the cell in each solution", want: ["drawing"] },
  { course: "biology", slide: 5, question: "can you do this with real numbers, like a cell of 2 and a cell of 4", want: ["worked_example"] },
  { course: "biology", slide: 4, question: "let me practice telling passive and active transport apart", want: ["sort"] },
  { course: "biology", slide: 2, question: "do the particles stop moving at equilibrium", want: ["answer"] },
  { course: "biology", slide: 3, question: "how do I read this table", want: ["show"] },
  { course: "biology", slide: 1, question: "check if I understood what the membrane does", want: ["question", "pop_quiz"] },
  { course: "biology", slide: 1, question: "I want to practise naming the parts of a cell on a drawing", want: ["label"] },
  { course: "biology", slide: 2, question: "I don't get this slide at all", want: ["offer", "show"] },
  { course: "biology", slide: 1, question: "is a virus a cell", want: ["answer"] },
  { course: "history", slide: 1, question: "I need to drill the order of events in summer 1914", want: ["order"] },
  { course: "history", slide: 3, question: "why did they keep printing if it made everything worse?", want: ["answer"] },
  { course: "history", slide: 2, question: "compare Versailles with what Germany made Russia sign in 1918", want: ["comparison"] },
  { course: "history", slide: 5, question: "make me some fill in the blank sentences about how the republic ended", want: ["gap"] },
  { course: "history", slide: 5, question: "what were all the reasons the conservatives agreed to this?", want: ["points", "answer"] },
  { course: "history", slide: 1, question: "draw how the alliances pulled one country after another in", want: ["drawing"] },
  { course: "history", slide: 3, said: "More money chasing the same few goods pushes prices up.", question: "slower please, that was too much at once", want: ["show"] },
  { course: "history", slide: 4, said: "So the two numbers moved together, but they were not locked together.", question: "which numbers?", want: ["show", "answer"] },
  { course: "statistics", slide: 2, question: "用1000个人一步一步算给我看", want: ["worked_example"] },
  { course: "statistics", slide: 1, question: "P(A|B) 和 P(B|A) 有什么区别", want: ["comparison", "answer"] },
  { course: "statistics", slide: 2, question: "考考我这两页的内容", want: ["pop_quiz"] },
  { course: "statistics", slide: 1, question: "中间那条竖线是什么意思", want: ["answer"] },
  { course: "statistics", slide: 2, question: "这个公式里每一部分分别是什么？", want: ["show"] },
];

const b: FormatQuestion[] = [
  { course: "vla", slide: 1, question: "which part of this picture is the pretrained one?", want: ["show", "answer"] },
  { course: "vla", slide: 2, about: "DCT + round", question: "whats a DCT", want: ["answer"] },
  { course: "vla", slide: 4, question: "take me through the drawing from left to right", want: ["show"] },
  { course: "vla", slide: 2, question: "bins vs FAST vs flow, what are the pros and cons", want: ["comparison"] },
  { course: "vla", slide: 3, question: "can I play something to learn the timeline?", want: ["order"] },
  { course: "vla", slide: 5, question: "I keep forgetting what MM, ME, CE, HL and WD stand for, let me train that", want: ["match"] },
  { course: "vla", slide: 7, question: "is gpt-4 a VLA?", want: ["answer"] },
  { course: "vla", slide: 5, question: "exam is tomorrow, ask me some questions about the training", want: ["pop_quiz"] },
  { course: "biology", slide: 4, question: "sketch the pump for me so I can see which way things go", want: ["drawing"] },
  { course: "biology", slide: 5, question: "how much worse does it get if the side goes from 1 to 10? work it out with me", want: ["worked_example"] },
  { course: "biology", slide: 3, question: "give me some solutions and let me put them under hypotonic or hypertonic", want: ["sort"] },
  { course: "biology", slide: 4, question: "does the pump work without ATP?", want: ["answer"] },
  { course: "biology", slide: 3, question: "I'm lost in the table, what belongs to what?", want: ["show"] },
  { course: "biology", slide: 2, question: "ask me one thing to see whether I really get diffusion", want: ["question"] },
  { course: "biology", slide: 4, question: "can I get a diagram of the pump where I fill in the names myself?", want: ["label"] },
  { course: "biology", slide: 5, question: "I'm stuck, this makes no sense to me", want: ["offer", "show"] },
  { course: "biology", slide: 3, about: "Isotonic", question: "so nothing moves at all then?", want: ["answer"] },
  { course: "history", slide: 5, question: "let me try to get January to March 1933 in the right sequence", want: ["order"] },
  { course: "history", slide: 1, question: "why didn't Italy fight?", want: ["answer"] },
  { course: "history", slide: 3, question: "how is this different from the crisis of 1929?", want: ["comparison"] },
  { course: "history", slide: 2, question: "I have to know the terms of the treaty word for word, give me sentences with holes in them", want: ["gap"] },
  { course: "history", slide: 4, question: "give me the main causes of the crash in short", want: ["points", "answer"] },
  { course: "history", slide: 4, question: "can you plot unemployment against the vote?", want: ["drawing"] },
  { course: "history", slide: 2, said: "This clause says Germany accepts responsibility for the losses.", question: "I know all that already, can we skip to the money part", want: ["show"] },
  { course: "history", slide: 3, said: "The numbers climb from hundreds to billions in ten months.", question: "where do you see that?", want: ["show", "answer"] },
  { course: "statistics", slide: 2, question: "如果患病率是10%呢？帮我算一遍", want: ["worked_example"] },
  { course: "statistics", slide: 2, question: "灵敏度和假阳性率对比一下", want: ["comparison", "answer"] },
  { course: "statistics", slide: 1, question: "出几道题让我练练", want: ["pop_quiz"] },
  { course: "statistics", slide: 1, question: "为什么 P(B) 要大于 0", want: ["answer"] },
  { course: "statistics", slide: 1, question: "带我看一遍这个公式", want: ["show"] },
];

export const SETS = { a, b };
