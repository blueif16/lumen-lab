// How he begins, in every course and with the same words (the user, Dec 25: "repeat the same exact routine … just an introduction to
// the teacher, to the cursor itself … and next leads to the actual course content"). He says who he is and how it goes, and then the
// slide's own lesson begins.
//
// It's a step of its own in front of the first lesson of a study session, on whichever slide that is. The words are ours, so nothing is
// written for it, and each of his voices records them once for everybody. docs/TEACHING.md, "How he begins".
import { and, eq, isNull, ne } from "drizzle-orm";
import { db, first, lessons, sessions } from "../db";
import { isGame } from "../formats";
import type { NodeRow, SessionRow } from "../sessions";
import { languageOf } from "../speech";
import type { LessonStep, StepAct } from "../types";
import { slideLang } from "./broke-off";

// COPY: said out loud. `who` is the same for everybody. After it comes `start`, or for somebody who has never had a lesson `first`, with
// the two buttons under it.
interface Hello { who: string; start: string; first: string; buttons: string; lesson: string }
const HELLO: Record<string, Hello> = {
  en: {
    who: "Hi, I'm your instructor, and I'm this little cursor you see moving around. I'll point at things while I explain them, and you can stop me any time to ask.",
    start: " Okay, let's start.",
    first: " It's your first time here, so do you want me to show you the buttons first? It only takes half a minute.",
    buttons: "Show me the buttons", lesson: "Start the lesson",
  },
  de: {
    who: "Hallo, ich bin dein Lehrer, und zwar dieser kleine Mauszeiger, den du hier siehst. Beim Erklären zeige ich dir, worum es gerade geht, und du kannst mich jederzeit unterbrechen und etwas fragen.",
    start: " Gut, fangen wir an.",
    first: " Du bist zum ersten Mal hier. Soll ich dir vorher kurz die Knöpfe zeigen? Das dauert nur eine halbe Minute.",
    buttons: "Zeig mir die Knöpfe", lesson: "Fang mit der Stunde an",
  },
  es: {
    who: "Hola, soy tu profesor, este pequeño cursor que ves moverse por aquí. Te iré señalando las cosas mientras las explico, y puedes pararme cuando quieras para preguntar.",
    start: " Bueno, empecemos.",
    first: " Es tu primera vez aquí, así que ¿quieres que te enseñe antes los botones? Es solo medio minuto.",
    buttons: "Enséñame los botones", lesson: "Empieza la clase",
  },
  fr: {
    who: "Bonjour, je suis ton professeur, ce petit curseur que tu vois bouger ici. Je te montre les choses en les expliquant, et tu peux m'arrêter quand tu veux pour poser une question.",
    start: " Allez, on commence.",
    first: " C'est ta première fois ici, alors tu veux que je te montre d'abord les boutons ? Ça prend trente secondes.",
    buttons: "Montre-moi les boutons", lesson: "Commence la leçon",
  },
  it: {
    who: "Ciao, sono il tuo insegnante, questo piccolo cursore che vedi muoversi qui. Ti indico le cose mentre le spiego, e puoi fermarmi quando vuoi per farmi una domanda.",
    start: " Bene, cominciamo.",
    first: " È la tua prima volta qui, quindi vuoi che ti mostri prima i pulsanti? Ci vuole solo mezzo minuto.",
    buttons: "Mostrami i pulsanti", lesson: "Inizia la lezione",
  },
  pt: {
    who: "Oi, eu sou o seu professor, este pequeno cursor que você vê se mexendo aqui. Vou apontando as coisas enquanto explico, e você pode me parar quando quiser para perguntar.",
    start: " Bom, vamos começar.",
    first: " É a sua primeira vez aqui, então quer que eu mostre os botões antes? Leva só meio minuto.",
    buttons: "Mostre os botões", lesson: "Comece a aula",
  },
  zh: {
    who: "你好，我是你的老师，也就是屏幕上这个会动的小光标。我会一边讲一边指给你看，哪里没听懂，随时打断我问就行。",
    start: "好，那我们开始吧。",
    first: "你是第一次来，要不要我先带你认一下按钮？半分钟就好。",
    buttons: "先看看按钮", lesson: "直接开始上课",
  },
};

const INTRO = "i0";
export const isIntro = (stepId: string): boolean => stepId === INTRO;

const wordsOn = (html: string) => html.replace(/<(style|script|svg)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->|<[^>]+>/gi, " ");
/** In the language of the slide he begins on, or in English when we have no words for it, like his other lines of ours. */
function helloIn(html: string): Hello {
  const lang = languageOf(wordsOn(html), slideLang(html));
  return Object.hasOwn(HELLO, lang) ? HELLO[lang] : HELLO.en;
}
/** What he says before the lesson. `isNew`: to somebody who has never had one. */
export function helloFor(html: string, isNew = false): string {
  const { who, start, first } = helloIn(html);
  return who + (isNew ? first : start);
}
function offerFor(html: string): StepAct {
  const { buttons, lesson } = helloIn(html), option = { question: null, format: null };
  return { type: "offer", options: [{ ...option, label: buttons, leads: "buttons" }, { ...option, label: lesson, leads: "lesson" }] };
}

/**
 * Whether this is the first lesson they ever get here, the tour's too. Everybody has an id from their first visit, logged in or not
 * (lib/account), so a browser that was cleared is somebody new. A session of nobody's says nothing about who is there.
 */
async function isTheirFirst(session: SessionRow): Promise<boolean> {
  if (!session.ownerId) return false;
  return !(await first(db.select({ id: lessons.id }).from(lessons).innerJoin(sessions, eq(sessions.id, lessons.sessionId))
    .where(and(eq(sessions.ownerId, session.ownerId), ne(sessions.id, session.id))).limit(1)));
}

/**
 * The step for the front of this slide's new lesson, or null: he has begun on another slide of this session, or it's the tour, where he
 * has said who he is already. Somebody new picks: the buttons first (lib/tour/quick.ts), or the lesson.
 */
export async function introStep(session: SessionRow, node: NodeRow): Promise<LessonStep | null> {
  if (session.tour || node.kind !== "trunk" || isGame(node.template)) return null;
  const [begun, isNew] = await Promise.all([
    first(db.select({ id: lessons.id }).from(lessons).where(and(eq(lessons.sessionId, session.id), ne(lessons.nodeId, node.id), isNull(lessons.aside))).limit(1)),
    isTheirFirst(session),
  ]);
  if (begun) return null;
  return {
    id: INTRO, detour: false, say: helloFor(node.html, isNew), move: "none", at: null, to: null, face: "pleased", pace: "press", check: null, anchors: [],
    ...(isNew && { act: offerFor(node.html) }),
  };
}
