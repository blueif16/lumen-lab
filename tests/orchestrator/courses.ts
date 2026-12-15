// Three small made-up courses from different subjects (one in Chinese), for tests and live checks.
// Nothing in lib/ knows about them, and prompts must never mention what's in them.
import type { CourseSummary, Digest, Shape } from "../../lib/types";

export interface FakeSlide {
  title: string;
  shapes: Shape[];
  notes: string;
  digest: Digest;
}
export interface FakeCourse {
  title: string;
  slides: FakeSlide[];
  summary: CourseSummary;
}

type Box = [number, number, number, number];
let n = 0;
const shape = (kind: Shape["kind"], text: string, bbox: Box): Shape => ({ id: `sh${++n}`, kind, text, bbox });
const slide = (
  title: string, body: [Shape["kind"], string, Box][], digest: Omit<Digest, "title">, notes = "",
): FakeSlide => ({
  title, notes, digest: { title, ...digest },
  shapes: [shape("title", title, [0.05, 0.05, 0.95, 0.16]), ...body.map(([k, t, b]) => shape(k, t, b))],
});

const L: Box = [0.05, 0.22, 0.48, 0.85], R: Box = [0.52, 0.22, 0.95, 0.85];
const top: Box = [0.05, 0.22, 0.95, 0.42], mid: Box = [0.05, 0.45, 0.95, 0.65], low: Box = [0.05, 0.68, 0.95, 0.88];

export const biology: FakeCourse = {
  title: "Biology 101: Cells and how they move things",
  slides: [
    slide("What every cell has", [
      ["text", "Plasma membrane: a thin double layer of lipids around the cell. It decides what gets in and out.", top],
      ["text", "Cytoplasm: water, salts and proteins. Most reactions happen here.", mid],
      ["text", "DNA and ribosomes: instructions, and the machines that build proteins from them.", low],
    ], {
      keyPoints: ["Every cell has a membrane, cytoplasm, DNA and ribosomes", "The membrane controls what enters and leaves"],
      concepts: ["plasma membrane", "cytoplasm", "ribosome"], prerequisites: [], likelyConfusions: ["Thinking only animal cells have a membrane"],
      summary: "All cells share four parts: a membrane, cytoplasm, DNA and ribosomes. The membrane is the gatekeeper.",
    }),
    slide("Diffusion: from crowded to empty", [
      ["text", "Particles move at random. Where there are more of them, more leave than arrive, so overall they spread from high to low concentration.", top],
      ["text", "No energy needed. Small uncharged molecules such as O₂ and CO₂ pass straight through the membrane.", mid],
      ["text", "The rate goes up with a steeper gradient, a larger surface and a thinner membrane.", low],
    ], {
      keyPoints: ["Net movement goes from high to low concentration", "It needs no energy from the cell", "Gradient, surface area and thickness set the rate"],
      concepts: ["diffusion", "concentration gradient"], prerequisites: ["plasma membrane"],
      likelyConfusions: ["Thinking particles stop moving at equilibrium", "Thinking particles want to go to the empty side"],
      summary: "Diffusion is the net spread of particles from high to low concentration. It comes from random motion and costs the cell nothing.",
    }),
    slide("Osmosis: water follows the solute", [
      ["text", "Osmosis is the diffusion of water across a membrane that lets water through but not the solute. Water moves towards the side with more solute.", L],
      ["table", "Outside solution | Water moves | Animal cell\nHypotonic (less solute) | in | swells, may burst\nIsotonic (equal) | both ways equally | stays the same\nHypertonic (more solute) | out | shrinks", R],
    ], {
      keyPoints: ["Water moves towards the higher solute concentration", "Hypotonic: the cell swells. Hypertonic: the cell shrinks", "Isotonic: no net movement"],
      concepts: ["osmosis", "hypotonic", "isotonic", "hypertonic"], prerequisites: ["diffusion", "concentration gradient"],
      likelyConfusions: ["Mixing up hypotonic and hypertonic", "Thinking the solute moves", "Forgetting that the words describe the solution outside"],
      summary: "Osmosis moves water towards more solute. Whether a cell swells or shrinks depends on the solution around it.",
    }, "Remind them: hypo = less solute OUTSIDE. Red blood cells are about 0.9% salt."),
    slide("Active transport: pumping uphill", [
      ["text", "Some substances have to move from low to high concentration. A pump protein does it, and it spends ATP.", top],
      ["image", "", [0.05, 0.45, 0.45, 0.9]],
      ["text", "Sodium-potassium pump: each cycle moves 3 Na⁺ out and 2 K⁺ in, for 1 ATP.", [0.5, 0.45, 0.95, 0.65]],
      ["text", "A nerve cell spends up to two thirds of its energy on this pump.", [0.5, 0.68, 0.95, 0.88]],
    ], {
      keyPoints: ["Active transport moves substances against the gradient", "It costs ATP", "3 Na⁺ out, 2 K⁺ in per ATP"],
      concepts: ["active transport", "ATP", "sodium-potassium pump"], prerequisites: ["diffusion", "concentration gradient"],
      likelyConfusions: ["Thinking every membrane protein uses ATP", "Mixing up which ion goes out"],
      summary: "Pumps use ATP to move substances from low to high concentration. The sodium-potassium pump trades 3 Na⁺ for 2 K⁺.",
    }),
    slide("Surface area and volume: why cells are small", [
      ["text", "A cube-shaped cell with side s has surface 6s² and volume s³, so the ratio is $\\frac{6s^2}{s^3} = \\frac{6}{s}$.", top],
      ["text", "Supplies come in through the surface, but the volume uses them.", mid],
      ["text", "When the side doubles, the ratio halves. Past a certain size the middle of the cell starves.", low],
    ], {
      keyPoints: ["Surface to volume ratio is 6/s for a cube", "Bigger cells have less surface for each unit of volume"],
      concepts: ["surface area to volume ratio"], prerequisites: ["diffusion"],
      likelyConfusions: ["Thinking a bigger cell has less surface in total"],
      summary: "As a cell grows, its volume grows faster than its surface, so supply can't keep up. That keeps cells small.",
    }),
  ],
  summary: {
    goal: "Explain how substances get in and out of cells, and why that limits what a cell can be.",
    conceptMap: "Cell\n  Membrane\n    Passive: diffusion, osmosis\n    Active: pumps and ATP\n  Size limit\n    Surface to volume ratio",
    misconceptions: ["Particles stop at equilibrium", "Hypotonic describes the cell, not the solution"],
  },
};

export const history: FakeCourse = {
  title: "Europe 1914 to 1933",
  slides: [
    slide("Summer 1914: from one murder to a world war", [
      ["text", "28 June: Archduke Franz Ferdinand is shot in Sarajevo.\n28 July: Austria-Hungary declares war on Serbia.\n30 July: Russia mobilises.\n1 August: Germany declares war on Russia.\n3 August: Germany declares war on France.\n4 August: Germany enters Belgium, Britain declares war.", L],
      ["text", "Two alliance blocs: the Triple Alliance (Germany, Austria-Hungary, Italy) and the Triple Entente (France, Russia, Britain).", R],
    ], {
      keyPoints: ["Five weeks from the assassination to a European war", "Alliances and mobilisation plans widened a regional conflict"],
      concepts: ["alliance system", "mobilisation", "July Crisis"], prerequisites: [],
      likelyConfusions: ["Thinking the assassination alone caused the war", "Thinking Italy fought alongside Germany in 1914"],
      summary: "The murder in Sarajevo turned into a European war within weeks, because each mobilisation pulled in the next ally.",
    }),
    slide("The Treaty of Versailles, 1919", [
      ["text", "Territory: Germany loses about 13% of its land, including Alsace-Lorraine.", top],
      ["text", "Army: at most 100,000 men, no air force, no submarines. The Rhineland is demilitarised.", mid],
      ["text", "Article 231: Germany accepts responsibility for the losses. In 1921 reparations are set at 132 billion gold marks.", low],
    ], {
      keyPoints: ["Germany lost land, most of its army and its colonies", "Article 231 was the legal basis for reparations"],
      concepts: ["Treaty of Versailles", "Article 231", "reparations"], prerequisites: ["July Crisis"],
      likelyConfusions: ["Thinking the 132 billion was ever paid in full", "Thinking Article 231 used the word guilt"],
      summary: "The treaty took land and limited the army. Article 231 made Germany liable for the damage, and reparations followed.",
    }),
    slide("Hyperinflation, 1923", [
      ["text", "January 1923: Germany is behind on deliveries. French and Belgian troops occupy the Ruhr. The government pays striking workers with newly printed money.", L],
      ["table", "Price of a loaf of bread in Berlin\nJanuary 1923 | 250 marks\nJuly 1923 | 3,465 marks\nSeptember 1923 | 1,512,000 marks\nNovember 1923 | 201,000,000,000 marks", R],
    ], {
      keyPoints: ["The Ruhr occupation cut output while the state printed money", "Savings became worthless within months", "The Rentenmark ended it in November 1923"],
      concepts: ["hyperinflation", "Ruhr occupation", "Rentenmark"], prerequisites: ["reparations"],
      likelyConfusions: ["Thinking inflation hurt people with debts", "Mixing up 1923 with the Depression of 1929"],
      summary: "With the Ruhr occupied, the state printed money to pay workers who weren't producing. Prices exploded and savings were wiped out.",
    }, "Ask: who gains from hyperinflation? People with debts."),
    slide("The Depression and the vote, 1928 to 1932", [
      ["table", "Reichstag election | Unemployed | Nazi share of the vote\nMay 1928 | 1.3 million | 2.6%\nSeptember 1930 | 3.1 million | 18.3%\nJuly 1932 | 5.6 million | 37.3%\nNovember 1932 | 5.4 million | 33.1%", L],
      ["text", "After the crash of October 1929, American loans are called in. Banks fail, factories close.", R],
    ], {
      keyPoints: ["Unemployment and the Nazi vote rose together", "The Nazis never won a majority in a free election"],
      concepts: ["Great Depression", "Reichstag elections"], prerequisites: ["hyperinflation"],
      likelyConfusions: ["Thinking the Nazis won more than half the votes", "Treating the parallel rise as proof of a single cause"],
      summary: "As unemployment climbed from 1.3 to 5.6 million, the Nazi vote went from 2.6% to 37.3%. It fell in November 1932.",
    }),
    slide("January 1933: handed the chancellorship", [
      ["text", "30 January 1933: President Hindenburg appoints Hitler chancellor. Conservatives around Papen expect to control him.", top],
      ["text", "27 February: the Reichstag burns. The next day an emergency decree suspends basic rights under Article 48.", mid],
      ["text", "23 March: the Enabling Act lets the cabinet pass laws without parliament.", low],
    ], {
      keyPoints: ["Hitler was appointed, not elected, chancellor", "Article 48 and the Enabling Act ended the republic by legal steps"],
      concepts: ["Article 48", "Enabling Act", "Reichstag Fire Decree"], prerequisites: ["Reichstag elections"],
      likelyConfusions: ["Thinking Hitler seized power in a coup"],
      summary: "Hitler was appointed by the president. Within eight weeks a decree and the Enabling Act had removed the limits on his government.",
    }),
  ],
  summary: {
    goal: "Explain how the First World War and its aftermath weakened the Weimar Republic until it was replaced by a dictatorship.",
    conceptMap: "1914 to 1933\n  War: alliances, mobilisation\n  Peace: Versailles, Article 231, reparations\n  Crises: Ruhr, hyperinflation, Depression\n  End of the republic: Article 48, Enabling Act",
    misconceptions: ["The Nazis were elected by a majority", "Hyperinflation and the Depression were the same crisis"],
  },
};

export const statistics: FakeCourse = {
  title: "概率论入门",
  slides: [
    slide("条件概率", [
      ["text", "已知事件 B 发生，事件 A 发生的概率：$P(A\\mid B)=\\dfrac{P(A\\cap B)}{P(B)}$，其中 $P(B)>0$。", top],
      ["text", "可以理解为：把样本空间缩小到 B，再看 A 占多少。", mid],
      ["text", "注意：$P(A\\mid B)$ 和 $P(B\\mid A)$ 一般不相等。", low],
    ], {
      keyPoints: ["条件概率就是在 B 里面看 A 的比例", "两个方向的条件概率一般不同"],
      concepts: ["条件概率", "样本空间"], prerequisites: ["概率的基本定义"], likelyConfusions: ["把 P(A|B) 和 P(B|A) 当成一回事"],
      summary: "条件概率把样本空间缩小到已知发生的事件，再算另一个事件占的比例。",
    }),
    slide("贝叶斯公式", [
      ["text", "$P(A\\mid B)=\\dfrac{P(B\\mid A)\\,P(A)}{P(B)}$", top],
      ["text", "某种病的患病率是 1%。检测的灵敏度是 99%，假阳性率是 5%。", mid],
      ["text", "检测呈阳性的人，真正患病的概率大约是 16.7%。", low],
    ], {
      keyPoints: ["贝叶斯公式把条件反过来", "患病率低的时候，阳性里大多数是假阳性"],
      concepts: ["贝叶斯公式", "先验概率", "假阳性"], prerequisites: ["条件概率"], likelyConfusions: ["以为阳性就有 99% 的可能患病", "忽略患病率"],
      summary: "贝叶斯公式用先验概率把条件反过来。患病率只有 1% 时，阳性的人大约 16.7% 真的患病。",
    }),
  ],
  summary: {
    goal: "理解已知信息怎样改变概率。", conceptMap: "条件概率\n  缩小的样本空间\n  贝叶斯公式\n    先验概率\n    假阳性",
    misconceptions: ["混淆 P(A|B) 和 P(B|A)", "忽略先验概率"],
  },
};
