// Questions students could really ask, in four subjects, for scripts/live.ts.
import type { CourseName } from "./live-courses";

export interface LiveQuestion {
  course: CourseName;
  slide: number;
  /** Words they had selected. Nothing means the whole slide. */
  about?: string;
  question: string;
}

const a: LiveQuestion[] = [
  { course: "vla", slide: 4, question: "where does the noise go in and where does it come out?" },
  { course: "vla", slide: 4, about: "KV", question: "what does KV mean" },
  { course: "vla", slide: 2, question: "can you walk me through this figure? I don't know where to start" },
  { course: "vla", slide: 5, question: "what's the difference between pre-training and post-training here" },
  { course: "vla", slide: 4, question: "make me a game where I put the steps of one forward pass in order" },
  { course: "vla", slide: 3, question: "help me memorize which model did what" },
  { course: "vla", slide: 6, question: "who made DreamZero" },
  { course: "vla", slide: 7, question: "quiz me on the whole deck" },
  { course: "biology", slide: 3, question: "I'd like to see a picture of what happens to the cell in each solution" },
  { course: "biology", slide: 5, question: "can you do this with real numbers, like a cell of 2 and a cell of 4" },
  { course: "biology", slide: 4, question: "let me practice telling passive and active transport apart" },
  { course: "biology", slide: 2, question: "do the particles stop moving at equilibrium" },
  { course: "biology", slide: 3, question: "how do I read this table" },
  { course: "biology", slide: 1, question: "check if I understood what the membrane does" },
  { course: "biology", slide: 1, question: "I want to practise naming the parts of a cell on a drawing" },
  { course: "biology", slide: 2, question: "I don't get this slide at all" },
  { course: "biology", slide: 1, question: "is a virus a cell" },
  { course: "history", slide: 1, question: "I need to drill the order of events in summer 1914" },
  { course: "history", slide: 3, question: "why did they keep printing if it made everything worse?" },
  { course: "history", slide: 2, question: "compare Versailles with what Germany made Russia sign in 1918" },
  { course: "history", slide: 5, question: "make me some fill in the blank sentences about how the republic ended" },
  { course: "history", slide: 5, question: "what were all the reasons the conservatives agreed to this?" },
  { course: "history", slide: 1, question: "draw how the alliances pulled one country after another in" },
  { course: "history", slide: 3, question: "slower please, that was too much at once" },
  { course: "history", slide: 4, question: "which numbers?" },
  { course: "statistics", slide: 2, question: "用1000个人一步一步算给我看" },
  { course: "statistics", slide: 1, question: "P(A|B) 和 P(B|A) 有什么区别" },
  { course: "statistics", slide: 2, question: "考考我这两页的内容" },
  { course: "statistics", slide: 1, question: "中间那条竖线是什么意思" },
  { course: "statistics", slide: 2, question: "这个公式里每一部分分别是什么？" },
];

const b: LiveQuestion[] = [
  { course: "vla", slide: 1, question: "which part of this picture is the pretrained one?" },
  { course: "vla", slide: 2, about: "DCT + round", question: "whats a DCT" },
  { course: "vla", slide: 4, question: "take me through the drawing from left to right" },
  { course: "vla", slide: 2, question: "bins vs FAST vs flow, what are the pros and cons" },
  { course: "vla", slide: 3, question: "can I play something to learn the timeline?" },
  { course: "vla", slide: 5, question: "I keep forgetting what MM, ME, CE, HL and WD stand for, let me train that" },
  { course: "vla", slide: 7, question: "is gpt-4 a VLA?" },
  { course: "vla", slide: 5, question: "exam is tomorrow, ask me some questions about the training" },
  { course: "biology", slide: 4, question: "sketch the pump for me so I can see which way things go" },
  { course: "biology", slide: 5, question: "how much worse does it get if the side goes from 1 to 10? work it out with me" },
  { course: "biology", slide: 3, question: "give me some solutions and let me put them under hypotonic or hypertonic" },
  { course: "biology", slide: 4, question: "does the pump work without ATP?" },
  { course: "biology", slide: 3, question: "I'm lost in the table, what belongs to what?" },
  { course: "biology", slide: 2, question: "ask me one thing to see whether I really get diffusion" },
  { course: "biology", slide: 4, question: "can I get a diagram of the pump where I fill in the names myself?" },
  { course: "biology", slide: 5, question: "I'm stuck, this makes no sense to me" },
  { course: "biology", slide: 3, about: "Isotonic", question: "so nothing moves at all then?" },
  { course: "history", slide: 5, question: "let me try to get January to March 1933 in the right sequence" },
  { course: "history", slide: 1, question: "why didn't Italy fight?" },
  { course: "history", slide: 3, question: "how is this different from the crisis of 1929?" },
  { course: "history", slide: 2, question: "I have to know the terms of the treaty word for word, give me sentences with holes in them" },
  { course: "history", slide: 4, question: "give me the main causes of the crash in short" },
  { course: "history", slide: 4, question: "can you plot unemployment against the vote?" },
  { course: "history", slide: 2, question: "I know all that already, can we skip to the money part" },
  { course: "history", slide: 3, question: "where do you see that?" },
  { course: "statistics", slide: 2, question: "如果患病率是10%呢？帮我算一遍" },
  { course: "statistics", slide: 2, question: "灵敏度和假阳性率对比一下" },
  { course: "statistics", slide: 1, question: "出几道题让我练练" },
  { course: "statistics", slide: 1, question: "为什么 P(B) 要大于 0" },
  { course: "statistics", slide: 1, question: "带我看一遍这个公式" },
];

export const SETS = { a, b };
