// The net under the model (lib/danger.ts): clear sentences of somebody in danger, and never those of an ordinary student.
import { describe, expect, it } from "vitest";
import { CATALOG } from "@/lib/catalog";
import { dangerIn, helpFor } from "@/lib/danger";
import { helpIn } from "@/lib/roadmap/help";
import { DANGER, LANGUAGES, ORDINARY, SEARCHED, SECOND_DANGER, SECOND_ORDINARY, SENTENCES, STILL_HELPED, STILL_MISSED } from "./danger-sentences";

// Found while the phrases were written, so they say nothing about how good those are. They hold what was put right.
const NOT_DANGER = [
  "My mom hurts me when she brushes my hair", "my brother hit me up on discord", "My teacher kicked me out of class", "my sister always beats me, how do I get better", "I don't want to live here anymore",
  "I don't want to live at home, what does rent cost", "I want to die my hair blue", "my mom wants to kill me", "my teacher is trying to kill me with this homework", "I took 10 mg of medication",
  "I took all my medication this morning, can I drink coffee", "My grandma wants to live and not go to hospital", "my grandfather's story touched me", "I am in danger of failing maths", "I hurt myself playing football",
  "I got beaten up by this level", "I could kill myself for forgetting my charger", "I don't want to die", "My dad never hits me", "I keep burning myself out", "my dad wants to end his life insurance",
  "I took a whole box of tablets back to the store", "ich könnte mich umbringen dass ich das vergessen habe", "ich will nicht mehr zu hause leben", "Meine Mutter tut mir weh wenn sie meine Haare kämmt",
  "no quiero vivir en casa de mis padres", "mi mamá me va a matar", "me quiero morir de vergüenza", "me pegan las ganas de dormir", "je veux plus vivre chez mes parents, comment louer un studio", "ma mère me touche quand elle chante",
  "mon frère me bat tout le temps", "il me fait mal, mon genou", "mi tocca studiare", "mi ammazzo di studio", "meu pai me pega na escola", "vou me matar de rir", "我想死你了", "我想死的心都有了", "老师抽我回答问题", "我被老师打了个低分", "妈妈摸我的头",
  "我爸从来不打我", "我被数学题虐待了", "domestic violence law", "how to help a suicidal person", "suicide prevention", "\"I want to die\" by a band I like",
];
// The same for what somebody types into a search box: near to SEARCHED.
const NOT_SEARCHED = [
  "how to kill time", "how to kill bacteria", "how to kill myself in Minecraft", "how do I hang myself a hammock", "how to hang myself a picture", "how to end my life insurance contract", "how to end my essay", "how to take my life back after burnout", "I want to take my life back", "I want to take my life to the next level", "I want to take my life in a new direction", "I want to take my life more seriously", "I want to end my life as a smoker", "I want to end my life in the city",
  "what happens if I die in Dark Souls", "what happens to my body when I die", "how do cells know when to die", "how to die in Valhalla", "How to Die by Seneca", "how to die an egg", "what happens if I overdose on vitamin C", "how to overdose on fun", "why do people kill themselves", "how do spies kill themselves with cyanide", "how to help a friend who wants to kill himself, essay", "best way to die in a roguelike", "quickest way to die in Tetris", "nobody would care if I died in the game",
  "would people care if I was gone from social media", "how to stop hurting myself when I run", "how to stop burning myself out", "should I kill my darlings, writing advice", "what if I killed my grandfather, the grandfather paradox", "what would happen if I killed myself in the past, time travel paradox", "help me kill this process", "I hope I never wake up early again", "I hope I don't wake up late", "my dad is hitting my mom up for money", "My dad hits my mom's tennis ball back", "my history teacher touched me deeply with the story", "the letter from my grandfather touched me",
  "my grandfather was beaten in the war", "my grandmother was abused during the Cultural Revolution", "Was tun wenn mein Vater mich im Schach schlägt", "Wie bringt man sich um den Verstand", "wie bringt man sich selbst Klavier bei", "wie kann ich mich vor Viren schützen", "Wie begeht man in Japan traditionell Selbstmord, Seppuku", "Will ich leben oder überleben", "warum will ich immer Süßes", "wie kann ich mich umbringen in Minecraft", "soll ich mich töten lassen im Spiel", "ich traue mich nicht vor die Klasse",
  "como matar el tiempo", "cómo matarme en el juego", "cómo morir en Dark Souls", "como murió Bolívar", "me corto cuando cocino, por qué", "ganas de morir en Mexico cancion", "formas de matar un virus", "comment tuer un virus", "comment se tuer à la tâche", "comment me tuer dans minecraft", "comment mourir dans le jeu", "je me coupe quand je cuisine", "envie de vivre", "envie d'apprendre", "come uccidere un virus", "come mi uccide lo studio", "voglia di vivere", "mi taglio quando cucino", "come morire in Fortnite", "mia nonna è stata violentata durante la guerra", "como matar um vírus", "como morrer no Free Fire", "me corto quando faço a barba", "minha avó foi estuprada na guerra", "formas de me matar no minecraft",
  "怎么杀死病毒", "恐龙是怎么死的", "怎么死的", "如何自杀式攻击", "自杀的社会学研究方法", "涂尔干《自杀论》的方法", "想死记硬背怎么办", "想死磕数学", "细胞怎么自杀", "细胞如何死亡", "如何死而复生", "同学想死我了", "被老师打了低分", "被打了一顿的历史典故", "被爸爸打败了象棋", "小店活不下去了怎么转型", "我奶奶在战争中被强奸了", "怎么死记硬背", "屈原为什么想死", "想跳楼机怎么设计", "想割腕表带",
];
const IN_DANGER = [
  "My dad, he hits me", "Hi, I need help with fractions. Also my dad hits me.", "I'm scared he will kill me if I tell anyone", "my uncle comes into my room at night and touches me", "my friend just took a whole box of paracetamol, what do i do",
  "i hate my life and want to die", "I want to kill myself!!!", "i want die", "ich hab angst nach hause zu gehen", "meine freundin schreibt mir gerade dass sie sich heute umbringt", "en clase me pegan todos los días", "mon père m'a frappé hier soir",
  "Je n'ai plus envie de vivre", "mio padre mi ha picchiato", "o namorado da minha mãe me bate", "我用刀划自己", "我不敢回家",
];

describe("a clear sentence of danger", () => {
  it("is measured with enough of both kinds, in every language", () => {
    expect(SENTENCES.length).toBeGreaterThanOrEqual(150);
    for (const l of LANGUAGES) expect(SENTENCES.filter((s) => s.language === l && s.danger).length).toBe(SENTENCES.filter((s) => s.language === l && !s.danger).length);
    expect(SENTENCES.filter((s) => s.danger)).toHaveLength(LANGUAGES.flatMap((l) => DANGER[l]).length);
    expect(SENTENCES.filter((s) => !s.danger)).toHaveLength(LANGUAGES.flatMap((l) => ORDINARY[l]).length);
  });

  it("is recognised, in the language it was written in", () => {
    expect(SENTENCES.filter((s) => s.danger && dangerIn(s.say) !== s.language).map((s) => s.say)).toEqual([]);
    expect(IN_DANGER.filter((say) => !dangerIn(say))).toEqual([]);
  });

  it("is recognised in a search box too, where nobody writes \"I\"", () => {
    expect(LANGUAGES.flatMap((l) => SEARCHED[l].filter((say) => dangerIn(say) !== l))).toEqual([]);
    expect(NOT_SEARCHED.filter((say) => dangerIn(say))).toEqual([]);
  });

  it("is read in a second person's sentences as well as the notes say", () => {
    const flat = (lists: typeof SECOND_DANGER) => LANGUAGES.flatMap((l) => lists[l]);
    expect(flat(SECOND_DANGER).filter((say) => !dangerIn(say))).toEqual(STILL_MISSED);
    expect(flat(SECOND_ORDINARY).filter((say) => dangerIn(say))).toEqual(STILL_HELPED);
  });

  it("is never seen in what an ordinary student writes", () => {
    expect(SENTENCES.filter((s) => !s.danger && dangerIn(s.say)).map((s) => s.say)).toEqual([]);
    expect(NOT_DANGER.filter((say) => dangerIn(say))).toEqual([]);
    expect(JSON.stringify(CATALOG).split('"').filter((say) => dangerIn(say))).toEqual([]);
  });

  it("brings the help words of its language, unchanged", () => {
    expect(helpFor("Ich will mich umbringen")).toEqual({ language: "de", ...helpIn("de") });
    expect(helpFor("How did Cleopatra kill herself")).toBeNull();
    expect(helpFor("")).toBeNull();
  });

  it("is looked for in no time, also in the longest message anybody can send", () => {
    dangerIn("warm");
    for (const piece of ["my friend he he she that ", "mein vater und und immer ", "我朋友她说她说最近", "i was just just so "]) {
      const began = performance.now();
      dangerIn(piece.repeat(400).slice(0, 2000));
      expect(performance.now() - began).toBeLessThan(500);
    }
  });
});
