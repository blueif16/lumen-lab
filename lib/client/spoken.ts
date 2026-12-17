// Spoken sentences that need no model, in the languages that lib/voice.ts hears. Only when it's all they say: "go back" is
// one, "go back to what you said about tokens" is a question. English, Spanish, French, German, Hindi, Russian, Portuguese,
// Japanese, Italian and Dutch, one line each and in this order.

/** stop: he is to stay where he is, and goes on listening. open: the slide that was made for them. */
export type SpokenCommand = "next" | "back" | "resume" | "stop" | "open";

const SAID: Record<SpokenCommand, string[]> = {
  next: [
    "next, next step, go on, go ahead, keep going, carry on, move on, continue",
    "siguiente, sigue, seguir, sigamos, continúa, continuar, adelante",
    "suivant, la suite, continue, continuez, on continue, vas-y, étape suivante",
    "weiter, mach weiter, geh weiter, weitermachen, nächster Schritt",
    "आगे, अगला, आगे बढ़ो, आगे बढ़ें, आगे बढ़िए, आगे चलो, जारी रखो, जारी रखें",
    "дальше, далее, следующий, следующий шаг, продолжай, продолжайте, продолжить",
    "próximo, próxima, seguinte, continua, continue, continuar, segue, avançar, próximo passo",
    "次, 次へ, 次へ進んで, 次に進んで, 進んで, 続けて, 続けてください, 次お願いします",
    "avanti, vai avanti, andiamo avanti, continua, prosegui, prossimo, prossimo passo",
    "volgende, verder, ga verder, ga door, volgende stap",
  ],
  back: [
    "back, go back, step back, go back a step, one step back, previous, previous step",
    "atrás, vuelve, vuelve atrás, volver, regresa, anterior, paso anterior",
    "retour, reviens, reviens en arrière, en arrière, précédent, étape précédente",
    "zurück, geh zurück, einen Schritt zurück, vorheriger Schritt",
    "पीछे, पीछे जाओ, पीछे जाएं, पीछे जाइए, पीछे चलो, वापस, वापस जाओ, पिछला",
    "назад, вернись, вернись назад, вернуться, шаг назад, предыдущий, предыдущий шаг",
    "voltar, volta, volte, para trás, volta atrás, anterior, passo anterior",
    "戻って, 戻る, 戻ってください, 前へ, 前に戻って, 一つ前",
    "indietro, torna indietro, vai indietro, precedente, passo precedente",
    "terug, ga terug, vorige, vorige stap, stap terug",
  ],
  resume: [
    "resume, resume the lesson, back to the lesson, go back to the lesson, let's go back to the lesson, continue the lesson",
    "vuelve a la lección, volver a la lección, volvamos a la lección, de vuelta a la lección, reanudar",
    "reprends, reprends la leçon, retour à la leçon, reviens à la leçon, revenons à la leçon",
    "zurück zur Lektion, geh zurück zur Lektion, zurück zum Unterricht, weiter mit der Lektion",
    "पाठ पर वापस, पाठ पर वापस जाओ, पाठ पर वापस चलो, पाठ पर लौटो, पाठ जारी रखो",
    "вернись к уроку, вернёмся к уроку, назад к уроку, обратно к уроку, продолжи урок",
    "voltar à lição, volta à lição, volte à lição, voltar para a lição, voltar à aula, retomar",
    "レッスンに戻って, レッスンに戻る, レッスンに戻ってください, 授業に戻って, 再開, 再開して",
    "torna alla lezione, torniamo alla lezione, riprendi, riprendi la lezione",
    "terug naar de les, ga terug naar de les, hervat, hervat de les",
  ],
  stop: [
    "stop, stop it, wait, wait a moment, wait a second, pause, hold on, hang on, one moment, one second",
    "para, detente, espera, espera un momento, un momento, pausa, alto, basta",
    "arrête, arrêtez, attends, attendez, pause, un instant, une seconde",
    "stopp, halt, warte, warte mal, moment, moment mal, einen Moment",
    "रुको, रुकिए, रुक जाओ, ठहरो, एक मिनट, बस, स्टॉप",
    "стоп, стой, остановись, подожди, подождите, погоди, пауза, минутку",
    "pare, parar, espera, espere, um momento, pausa",
    "止まって, 止まってください, 止めて, ストップ, 待って, ちょっと待って, 待ってください",
    "fermati, ferma, fermo, aspetta, un momento, un attimo, basta, pausa",
    "wacht, wacht even, hou op, pauze, een moment",
  ],
  open: [
    "open it, open that, open the slide, show it to me",
    "ábrelo, ábrela, abre la diapositiva",
    "ouvre, ouvre-la, ouvre-le, ouvre la diapositive",
    "öffnen, öffne sie, öffne es, öffne die Folie, mach sie auf",
    "खोलो, इसे खोलो, इसे खोलें, खोल दो",
    "открой, открой его, открой слайд",
    "abre, abra, abre o slide, abre isso",
    "開いて, それを開いて, 開いてください",
    "apri, aprila, aprilo, apri la slide",
    "open het, open hem, maak open, open de dia",
  ],
};
/** Said before or after a command, these change nothing. */
const ASIDE = "please, ok, okay, now, no, yes, so, and, um, uh, por favor, vale, s'il te plaît, s'il vous plaît, d'accord, bitte, gut, कृपया, प्लीज़, пожалуйста, ладно, お願いします, per favore, va bene, alsjeblieft, oké";

/** Only the words, so that two ways of writing down the same sentence are the same. */
export const plain = (text: string) =>
  text.normalize("NFKC").toLowerCase().replaceAll("ё", "е").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

const list = (phrases: string) => phrases.split(",").map(plain);
const MEANS = new Map((Object.keys(SAID) as SpokenCommand[]).flatMap((c) => SAID[c].flatMap((line) => list(line).map((phrase) => [phrase, c] as const))));
const aside = list(ASIDE).join("|");
const AROUND = new RegExp(`^(?:(?:${aside})(?: |$))+|(?: (?:${aside}))+$`, "g");

/** The command that a whole sentence is, or null. Of several ("wait, go back") the last one counts. */
export function commandIn(sentence: string): SpokenCommand | null {
  const parts = sentence.split(/[.,;:!?…।。、！？]/).map((part) => plain(part).replace(AROUND, "").replace(/^(.+?)(?: \1)+$/, "$1")).filter(Boolean);
  const commands = parts.map((part) => MEANS.get(part) ?? null);
  return commands.includes(null) ? null : commands.at(-1) ?? null;
}
