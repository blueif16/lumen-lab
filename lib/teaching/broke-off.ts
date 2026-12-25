// The last step of a lesson whose call broke off after he had explained something. The steps that came stay, and this one
// says that there is more and offers it. Picking the offer asks him for the rest, like any question he offers: he sees what
// he has said so far, and when the model is away the question is kept until it's back (docs/design/outage.md).
import type { NewStep } from "../agents/lesson";
import { languageOf } from "../speech";

// COPY: `ask` is sent as the student's question and stands in the chat.
const WORDS: Record<string, { say: string; go: string; ask: string }> = {
  en: { say: "I got cut off here, so I haven't told you everything about this slide yet. Shall I go on?", go: "Yes, go on", ask: "Go on explaining this slide from where you stopped." },
  de: { say: "Hier wurde ich unterbrochen, deshalb habe ich dir noch nicht alles zu dieser Folie erzählt. Soll ich weitermachen?", go: "Ja, mach weiter", ask: "Erklär diese Folie bitte da weiter, wo du aufgehört hast." },
  es: { say: "Aquí me he quedado a medias, así que todavía no te he contado todo sobre esta diapositiva. ¿Sigo?", go: "Sí, sigue", ask: "Sigue explicando esta diapositiva desde donde te quedaste." },
  fr: { say: "J'ai été coupé ici, donc je ne t'ai pas encore tout dit sur cette diapositive. Je continue ?", go: "Oui, continue", ask: "Continue à expliquer cette diapositive à partir de là où tu t'es arrêté." },
  it: { say: "Qui mi sono interrotto, quindi non ti ho ancora detto tutto su questa diapositiva. Vado avanti?", go: "Sì, vai avanti", ask: "Continua a spiegare questa diapositiva da dove ti sei fermato." },
  pt: { say: "Fui interrompido aqui, então ainda não te contei tudo sobre este slide. Posso continuar?", go: "Sim, continue", ask: "Continue explicando este slide a partir de onde você parou." },
  zh: { say: "我刚才讲到这里断了，这一页还没讲完。要我接着讲吗？", go: "接着讲", ask: "请从你刚才停下的地方接着讲这一页。" },
};

/** What the language of the slide is, when it says so: the teacher's own slides don't. */
export const slideLang = (html: string): string | null => html.match(/<section\b[^>]*\slang=["']?([\w-]+)/i)?.[1] ?? null;

/** In the language he has been speaking on this slide, or in English when we have no words for it, like his other lines of ours. */
export function brokeOffStep(said: string[], html: string): NewStep {
  const lang = languageOf(said.join(" "), slideLang(html));
  const { say, go, ask } = Object.hasOwn(WORDS, lang) ? WORDS[lang] : WORDS.en;
  return { say, move: "none", at: null, to: null, face: "attentive", pace: "press", check: null, anchors: [], act: { type: "offer", options: [{ label: go, question: ask, format: null }] } };
}
