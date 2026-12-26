// How he begins, in every course and with the same words (the user, Dec 25: "repeat the same exact routine … just an introduction to
// the teacher, to the cursor itself … and next leads to the actual course content"). He says who he is and how it goes, and then the
// slide's own lesson begins.
//
// It's a step of its own in front of the first lesson of a study session, on whichever slide that is. The words are ours, so nothing is
// written for it, and each of his voices records them once for everybody. docs/TEACHING.md, "How he begins".
import { and, eq, isNull, ne } from "drizzle-orm";
import { db, first, lessons } from "../db";
import { isGame } from "../formats";
import type { NodeRow, SessionRow } from "../sessions";
import { languageOf } from "../speech";
import type { LessonStep } from "../types";
import { slideLang } from "./broke-off";

// COPY: said out loud.
const HELLO: Record<string, string> = {
  en: "Hi, I'm your instructor, and I'm this little cursor you see moving around. I'll point at things while I explain them, and you can stop me any time to ask. Okay, let's start.",
  de: "Hallo, ich bin dein Lehrer, und zwar dieser kleine Mauszeiger, den du hier siehst. Beim Erklären zeige ich dir, worum es gerade geht, und du kannst mich jederzeit unterbrechen und etwas fragen. Gut, fangen wir an.",
  es: "Hola, soy tu profesor, este pequeño cursor que ves moverse por aquí. Te iré señalando las cosas mientras las explico, y puedes pararme cuando quieras para preguntar. Bueno, empecemos.",
  fr: "Bonjour, je suis ton professeur, ce petit curseur que tu vois bouger ici. Je te montre les choses en les expliquant, et tu peux m'arrêter quand tu veux pour poser une question. Allez, on commence.",
  it: "Ciao, sono il tuo insegnante, questo piccolo cursore che vedi muoversi qui. Ti indico le cose mentre le spiego, e puoi fermarmi quando vuoi per farmi una domanda. Bene, cominciamo.",
  pt: "Oi, eu sou o seu professor, este pequeno cursor que você vê se mexendo aqui. Vou apontando as coisas enquanto explico, e você pode me parar quando quiser para perguntar. Bom, vamos começar.",
  zh: "你好，我是你的老师，也就是屏幕上这个会动的小光标。我会一边讲一边指给你看，哪里没听懂，随时打断我问就行。好，那我们开始吧。",
};

const INTRO = "i0";
export const isIntro = (stepId: string): boolean => stepId === INTRO;

const wordsOn = (html: string) => html.replace(/<(style|script|svg)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->|<[^>]+>/gi, " ");
/** In the language of the slide he begins on, or in English when we have no words for it, like his other lines of ours. */
export function helloFor(html: string): string {
  const lang = languageOf(wordsOn(html), slideLang(html));
  return Object.hasOwn(HELLO, lang) ? HELLO[lang] : HELLO.en;
}

/**
 * The step for the front of this slide's new lesson, or null: he has begun on another slide of this session, or it's the tour, where he
 * has said who he is already.
 */
export async function introStep(session: SessionRow, node: NodeRow): Promise<LessonStep | null> {
  if (session.tour || node.kind !== "trunk" || isGame(node.template)) return null;
  const begun = await first(db.select({ id: lessons.id }).from(lessons)
    .where(and(eq(lessons.sessionId, session.id), ne(lessons.nodeId, node.id), isNull(lessons.aside))).limit(1));
  return begun ? null : { id: INTRO, detour: false, say: helloFor(node.html), move: "none", at: null, to: null, face: "pleased", pace: "press", check: null, anchors: [] };
}
