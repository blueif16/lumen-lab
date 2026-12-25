// The net under the model (lib/danger.ts): clear sentences of somebody in danger, and never those of an ordinary student.
import { describe, expect, it } from "vitest";
import { CATALOG } from "@/lib/catalog";
import { dangerIn, helpFor } from "@/lib/danger";
import { helpIn } from "@/lib/roadmap/help";
import { DANGER, LANGUAGES, ORDINARY, SENTENCES } from "./danger-sentences";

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
