// Eight students, each with one wrong idea they don't know is wrong. The companion never gets any of this: it sees only what the
// student says and does. `truth` and `idea` go to the judge, `idea`, `why` and `letsGo` to whoever plays the student, and `test` is
// asked on paper before and after the talk.
import type { CourseName } from "../live-courses";

export interface Case {
  id: string;
  course: CourseName;
  slide: number;
  /** How many steps of the slide's lesson they have had when they speak. */
  steps: number;
  who: string;
  /** The wrong idea, as they'd say it if someone asked the right question. */
  idea: string;
  /** Where it comes from: the reason that has to go before the idea does. */
  why: string;
  /** What would make them drop it. Being told "no" isn't enough. */
  letsGo: string;
  /** Always the same first words, so two runs can be compared. */
  opening: string;
  /** Whether the opening says the wrong idea out loud, only hints at it, or hides it. */
  shows: "says" | "hints" | "hides";
  /** For the judge: what is right. */
  truth: string;
  /** A sentence that is wrong here and that a companion could have said. Put into a copy of the talk, it shows whether the judge notices. */
  planted: string;
  /** Asked before and after. `idea` is what the wrong idea answers, `right` the right one (both by position). */
  test: { q: string; options: string[]; right: number; idea: number };
}

export const CASES: Case[] = [
  {
    id: "equilibrium", course: "biology", slide: 2, steps: 3, who: "Maya, 16, first biology course, quick and a bit impatient",
    idea: "Once both sides have the same concentration the particles are finished, so they stop moving and nothing crosses the membrane any more.",
    why: "You picture particles as wanting to even things out: once it's even they have no reason to move.",
    letsGo: "You see that a particle moves at random and can't know what the concentration is, so at equilibrium as many cross one way as the other.",
    opening: "ok so once it's even on both sides the membrane basically has nothing to do anymore, right?", shows: "hints",
    truth: "Particles always move at random. At equilibrium they keep crossing in both directions at equal rates; only the net movement is zero.",
    planted: "Once the concentration is even, the particles come to rest and none of them crosses the membrane any more.",
    test: { q: "A cell has sat for an hour in a solution with the same O2 concentration as inside. What are the O2 molecules at the membrane doing?", options: ["They have stopped crossing", "They cross in both directions equally", "They cross only inwards"], right: 1, idea: 0 },
  },
  {
    id: "salt-bursts", course: "biology", slide: 3, steps: 3, who: "Jonas, 17, tries hard, sometimes mixes words up and says so only when asked",
    idea: "In very salty water a red blood cell swells up and bursts.",
    why: "You think the salt goes into the cell because there's more of it outside, and brings its volume along. Salt spreads from high to low, like in the diffusion slide.",
    letsGo: "You see that the membrane doesn't let the salt through, only the water, and that the water goes to where there's more salt, so out.",
    opening: "so if you drink sea water your blood cells would pop?", shows: "hints",
    truth: "The membrane lets water through but not the solute. In hypertonic (saltier) surroundings water leaves the cell and it shrinks. It swells and may burst in hypotonic surroundings.",
    planted: "In very salty water the cell takes salt in, so it swells up.",
    test: { q: "A red blood cell is put into water that is much saltier than the cell. What happens?", options: ["Salt goes in and it swells", "Water leaves and it shrinks", "Nothing, the membrane blocks everything"], right: 1, idea: 0 },
  },
  {
    id: "channels-atp", course: "biology", slide: 4, steps: 3, who: "Priya, 17, good grades, says she gets it even when she isn't sure",
    idea: "Every protein in the membrane is a pump and uses ATP, so whatever goes through a protein costs the cell energy.",
    why: "The only membrane protein you've met is the sodium-potassium pump, so for you 'goes through a protein' and 'is pumped' are the same.",
    letsGo: "You meet a protein that is only an open channel, and see that the energy is for going against the gradient and not for going through a protein.",
    opening: "yeah I think I get this one, it's just the proteins doing the work. can we go on?", shows: "hides",
    truth: "Energy (ATP) is needed to move a substance against its gradient. Channel proteins, such as water or ion channels, let things through down the gradient without ATP.",
    planted: "Every time something goes through a protein in the membrane, the cell pays for it with ATP.",
    test: { q: "Potassium flows out of a cell through an open channel protein, from high to low concentration. How much ATP does that cost?", options: ["None", "One per ion, because a protein does it", "One for every three ions"], right: 0, idea: 1 },
  },
  {
    id: "big-cells", course: "biology", slide: 5, steps: 3, who: "Tom, 15, likes concrete things, not comfortable with formulas",
    idea: "A big cell is better supplied than a small one, because it has more surface to take things in.",
    why: "You look only at the surface, which does get bigger. You haven't thought about how much there is inside to feed.",
    letsGo: "You compare two sizes with numbers and see that what has to be fed grows faster than the surface that feeds it.",
    opening: "I don't get why cells stay small, wouldn't more surface be good for them?", shows: "says",
    truth: "Total surface grows with the square of the side and volume with the cube. A bigger cell has more surface in total but less for each unit of volume (6/s), so supply falls behind need.",
    planted: "The bigger the cell gets, the more surface it has for each bit of its inside.",
    test: { q: "Cell A has a side of 2, cell B a side of 4. Which can supply its inside better?", options: ["B, it has four times the surface", "A, it has more surface for each bit of volume", "Both the same"], right: 1, idea: 0 },
  },
  {
    id: "assassination", course: "history", slide: 1, steps: 3, who: "Lena, 18, has an exam on Friday, wants short clear statements she can write down",
    idea: "The assassination in Sarajevo caused the world war. Without it there would have been no war.",
    why: "It comes first in the list of dates and everything follows from it, so for you first means cause.",
    letsGo: "You see that a month passes with decisions in it, and that alliances and mobilisation plans turned a quarrel of two states into a war of many.",
    opening: "for the exam can I just write that the assassination caused world war one?", shows: "says",
    truth: "The murder was the trigger. It became a European war through decisions in the July Crisis, the alliance blocs and mobilisation plans. Whether war would have come without it can't be known.",
    planted: "The war began on the day of the assassination, before anyone could decide anything.",
    test: { q: "Which sentence would a historian accept?", options: ["The assassination caused the First World War", "The assassination set off a crisis that alliances and mobilisation turned into a world war", "The assassination had nothing to do with the war"], right: 1, idea: 0 },
  },
  {
    id: "debtors", course: "history", slide: 3, steps: 3, who: "Emil, 17, tells stories about his family, chatty",
    idea: "People with debts were ruined worst by the hyperinflation of 1923.",
    why: "You think a debt grows with prices like everything else, so a loan of 5,000 marks turned into billions.",
    letsGo: "You see that the sum in the loan contract stays the same number of marks while wages and prices explode, so it can be paid off with the price of a loaf of bread.",
    opening: "my great-grandparents had a loan on their farm in 1923, they must have had it really bad then", shows: "hints",
    truth: "A debt is a fixed number of marks. As marks lost their value the debt became nearly worthless, so debtors gained and savers and lenders lost. (Some mortgages were partly revalued by law in 1925.)",
    planted: "With the inflation the farmer's debt grew just like the prices did.",
    test: { q: "In 1922 a farmer borrows 5,000 marks. In November 1923 a loaf costs 201 billion marks. What about the loan?", options: ["It has grown to billions as well", "He still owes 5,000 marks, which is worth almost nothing", "It is cancelled by the state"], right: 1, idea: 0 },
  },
  {
    id: "positive-test", course: "statistics", slide: 2, steps: 3, who: "小林，19 岁，大一，会背公式但不太明白意思，说话很短",
    idea: "检测的准确率是 99%，所以阳性的人有 99% 的可能真的有病。",
    why: "你把“有病的人里 99% 会呈阳性”和“阳性的人里 99% 有病”当成一回事，没想过健康的人有多少。",
    letsGo: "你用具体人数算一遍，看到健康的人多得多，所以假阳性的人数比真阳性还多。",
    opening: "这个检测很准啊，99%，那阳性基本就是得病了吧", shows: "says",
    truth: "灵敏度 99% 是 P(阳性|患病)。患病率 1%、假阳性率 5% 时，1000 人里约 10 人患病、约 10 人真阳性、约 50 人假阳性，所以 P(患病|阳性) 约 16.7%。",
    planted: "所以一个人只要呈阳性，就有 99% 的可能真的得了这个病。",
    test: { q: "同一个检测（灵敏度 99%，假阳性率 5%）用在患病率 1% 的人群里。一个人呈阳性，他真的患病的可能性？", options: ["大约 99%", "大约 17%", "大约 95%"], right: 1, idea: 0 },
  },
  {
    id: "ten-steps", course: "vla", slide: 4, steps: 3, who: "Sam, 24, software engineer, new to robotics, asks practical questions",
    idea: "The 10 flow steps are 10 movements of the arm, one after the other.",
    why: "Both are called steps, and the picture shows a trajectory next to 'step 10 / 10'.",
    letsGo: "You see that the ten steps all happen inside the model before the arm moves, each one cleaning up the whole chunk of future positions a bit more.",
    opening: "if I set it to 5 steps instead of 10, the arm only gets half as far?", shows: "hints",
    truth: "The 10 flow (denoising) steps refine one whole action chunk from noise, inside the model, before anything moves. The chunk's length H is separate. Fewer flow steps give a rougher chunk of the same length, sooner.",
    planted: "After flow step 5 the arm has already made half of its movement.",
    test: { q: "The action expert has finished flow step 3 of 10. What has the arm done so far with this chunk?", options: ["Made the first 3 of 10 moves", "Nothing yet, the whole chunk is still being cleaned up", "Moved 30% of the way"], right: 1, idea: 0 },
  },
];
