// The words for somebody who writes that they, or somebody they know, may be in danger. In the box for a course nothing is planned
// then, and its page says where help is: because the brief says so (MapBrief.danger), or because the sentence says it clearly
// (../danger.ts). Where he answers and can't, they are his answer (../agents/help.ts).

// COPY: the number for right now comes first. `title` stands in the place of what they typed. A language that isn't here reads English.
const HELP: Record<string, { title: string; words: string }> = {
  en: { title: "How to get help", words: "That sounds hard, and it's good that you wrote it down. If you or somebody else is in danger right now, call the emergency number where you are. Otherwise talk to somebody you trust today, or to a doctor. On findahelpline.com you can find people in your country who listen, by phone or in writing." },
  de: { title: "Wie du Hilfe bekommst", words: "Das klingt schwer, und es ist gut, dass du es aufgeschrieben hast. Wenn gerade jemand in Gefahr ist, du oder jemand anders, ruf sofort den Notruf an. In Deutschland, Österreich und der Schweiz ist das die 112. Sonst sprich noch heute mit jemandem, dem du vertraust, oder mit einem Arzt. Auf findahelpline.com findest du Leute in deinem Land, die dir zuhören, am Telefon oder schriftlich." },
  es: { title: "Cómo conseguir ayuda", words: "Eso suena muy duro, y has hecho bien en escribirlo. Si alguien está en peligro ahora mismo, tú u otra persona, llama al número de emergencias del lugar donde estás. Si no, habla hoy con alguien de confianza o con un médico. En findahelpline.com puedes encontrar personas de tu país que te escuchan, por teléfono o por escrito." },
  fr: { title: "Comment trouver de l'aide", words: "Ça a l'air vraiment dur, et tu as bien fait de l'écrire. Si quelqu'un est en danger en ce moment, toi ou une autre personne, appelle tout de suite le numéro d'urgence du pays où tu es. Sinon, parles-en aujourd'hui à quelqu'un en qui tu as confiance ou à un médecin. Sur findahelpline.com, tu trouveras des gens de ton pays qui écoutent, par téléphone ou par écrit." },
  it: { title: "Come trovare aiuto", words: "Dev'essere dura, e hai fatto bene a scriverlo. Se qualcuno è in pericolo in questo momento, tu o un'altra persona, chiama subito il numero di emergenza del posto in cui sei. Altrimenti parlane oggi con una persona di cui ti fidi o con un medico. Su findahelpline.com trovi persone del tuo paese che ascoltano, al telefono o per iscritto." },
  pt: { title: "Como conseguir ajuda", words: "Isso parece muito difícil, e você fez bem em escrever. Se alguém está em perigo agora, você ou outra pessoa, ligue para o número de emergência do lugar onde você está. Se não, converse hoje com alguém em quem você confia ou com um médico. Em findahelpline.com você encontra pessoas do seu país que escutam, por telefone ou por escrito." },
  zh: { title: "怎么找人帮忙", words: "听起来你现在很难受，你愿意写出来，这很好。如果你或者别人现在就有危险，请马上打当地的急救或报警电话，在中国大陆是 120 和 110。如果没有，今天就找一个信得过的人说说，或者去看医生。在中国大陆还可以打心理援助热线 12356，别的地方可以在 findahelpline.com 上找到愿意听你说的人。" },
};
/** `language`: the brief's, such as "de" or "de-at". */
export const helpIn = (language: string) => {
  const code = language.trim().toLowerCase().split("-")[0];
  return Object.hasOwn(HELP, code) ? HELP[code] : HELP.en;
};
