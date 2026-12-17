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
/** One of the answers he gives to pick from, by its place: the first to the fourth, and the last. */
const PLACES = [
  [
    "first, the first, first one, the first one, number one, option one, number 1, option 1, the top one",
    "el primero, la primera, primero, primera, la primera opción, el número uno",
    "le premier, la première, premier, première, la première réponse, numéro un",
    "der erste, die erste, das erste, erste, die erste Antwort, Nummer eins",
    "पहला, पहली, पहला वाला, पहली वाली, पहला विकल्प",
    "первый, первая, первое, первый вариант, номер один",
    "o primeiro, a primeira, primeiro, primeira, a primeira opção, número um",
    "最初, 最初の, 最初のやつ, 一番目, 1番目, 1番, 一つ目, 1つ目",
    "il primo, la prima, primo, prima, la prima risposta, numero uno",
    "de eerste, het eerste, eerste, nummer een, nummer één",
  ],
  [
    "second, the second, second one, the second one, number two, option two, number 2, option 2",
    "el segundo, la segunda, segundo, segunda, la segunda opción, el número dos",
    "le deuxième, la deuxième, deuxième, le second, la seconde, numéro deux",
    "der zweite, die zweite, das zweite, zweite, Nummer zwei",
    "दूसरा, दूसरी, दूसरा वाला, दूसरी वाली, दूसरा विकल्प",
    "второй, вторая, второе, второй вариант, номер два",
    "o segundo, a segunda, segundo, segunda, a segunda opção, número dois",
    "二番目, 2番目, 2番, 二つ目, 2つ目",
    "il secondo, la seconda, secondo, seconda, numero due",
    "de tweede, het tweede, tweede, nummer twee",
  ],
  [
    "third, the third, third one, the third one, number three, option three, number 3, option 3",
    "el tercero, la tercera, tercero, tercera, la tercera opción, el número tres",
    "le troisième, la troisième, troisième, numéro trois",
    "der dritte, die dritte, das dritte, dritte, Nummer drei",
    "तीसरा, तीसरी, तीसरा वाला, तीसरी वाली, तीसरा विकल्प",
    "третий, третья, третье, третий вариант, номер три",
    "o terceiro, a terceira, terceiro, terceira, a terceira opção, número três",
    "三番目, 3番目, 3番, 三つ目, 3つ目",
    "il terzo, la terza, terzo, terza, numero tre",
    "de derde, het derde, derde, nummer drie",
  ],
  [
    "fourth, the fourth, fourth one, the fourth one, number four, option four, number 4, option 4",
    "el cuarto, la cuarta, cuarto, cuarta, la cuarta opción, el número cuatro",
    "le quatrième, la quatrième, quatrième, numéro quatre",
    "der vierte, die vierte, das vierte, vierte, Nummer vier",
    "चौथा, चौथी, चौथा वाला, चौथी वाली, चौथा विकल्प",
    "четвёртый, четвёртая, четвёртое, четвёртый вариант, номер четыре",
    "o quarto, a quarta, quarto, quarta, a quarta opção, número quatro",
    "四番目, 4番目, 4番, 四つ目, 4つ目",
    "il quarto, la quarta, quarto, quarta, numero quattro",
    "de vierde, het vierde, vierde, nummer vier",
  ],
  [
    "last, the last, last one, the last one, the bottom one",
    "el último, la última, último, última",
    "le dernier, la dernière, dernier, dernière",
    "der letzte, die letzte, das letzte, letzte",
    "आखिरी, आख़िरी, आखिरी वाला, अंतिम",
    "последний, последняя, последнее",
    "o último, a última, último, última",
    "最後, 最後の, 最後のやつ",
    "l'ultimo, l'ultima, ultimo, ultima",
    "de laatste, het laatste, laatste",
  ],
];
/** Said before or after a command or an answer, these change nothing. */
const ASIDE = "please, ok, okay, now, no, yes, so, and, um, uh, i think, it's, maybe, por favor, vale, creo que, s'il te plaît, s'il vous plaît, d'accord, je crois, bitte, gut, ich glaube, कृपया, प्लीज़, मुझे लगता है, пожалуйста, ладно, думаю, お願いします, acho que, per favore, va bene, credo, alsjeblieft, oké, ik denk";

/** Only the words, so that two ways of writing down the same sentence are the same. */
export const plain = (text: string) =>
  text.normalize("NFKC").toLowerCase().replaceAll("ё", "е").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

const list = (phrases: string) => phrases.split(",").map(plain);
const MEANS = new Map((Object.keys(SAID) as SpokenCommand[]).flatMap((c) => SAID[c].flatMap((line) => list(line).map((phrase) => [phrase, c] as const))));
const PLACE = new Map(PLACES.flatMap((lines, i) => lines.flatMap((line) => list(line).map((phrase) => [phrase, i === PLACES.length - 1 ? -1 : i] as const))));
const aside = list(ASIDE).join("|");
const AROUND = new RegExp(`^(?:(?:${aside})(?: |$))+|(?: (?:${aside}))+$`, "g");

/** The command that a whole sentence is, or null. Of several ("wait, go back") the last one counts. */
export function commandIn(sentence: string): SpokenCommand | null {
  const parts = sentence.split(/[.,;:!?…।。、！？]/).map((part) => plain(part).replace(AROUND, "").replace(/^(.+?)(?: \1)+$/, "$1")).filter(Boolean);
  const commands = parts.map((part) => MEANS.get(part) ?? null);
  return commands.includes(null) ? null : commands.at(-1) ?? null;
}

/** Which of the answers on offer the sentence is: its words, or its place ("the second one"). -1: none of them. */
export function answerIn(sentence: string, labels: string[]): number {
  const said = plain(sentence).replace(AROUND, "");
  const named = labels.findIndex((label) => plain(label) === said);
  const at = PLACE.get(said);
  return named >= 0 || at === undefined ? named : at < 0 ? labels.length - 1 : at < labels.length ? at : -1;
}
