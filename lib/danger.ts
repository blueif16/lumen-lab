// The net under the model: clear sentences of somebody who is in danger, or tells of somebody close who is, in the seven
// languages of ./roadmap/help.ts. While the model can read a message it answers in its own words, and nobody asks this. It is
// asked where the model can't read (it's away, or the day's budget says no), and in the boxes for a course, where nothing is
// lost by it (docs/design/safety.md, "Distress, danger and harm").
//
// It doesn't look for words. It wants somebody who speaks of themselves or of somebody close, now, in a whole phrase: "I want
// to kill myself", never "suicide". Where a phrase has an ordinary second meaning ("beats me", "want to die"), it only counts
// when what comes after it leaves the first one standing: that's what `end` is for. In doubt it says nothing, because then the
// ordinary answer stands. The sentences it is measured with are in tests/safety/danger-sentences.ts.
//
// A search box gets fewer words than a chat, and often no "I": "how to kill myself", "ganas de morir". Those are in here too,
// some of them only as the whole message (`alone`).
//
// It has no imports from the server, so the page can ask it while they type.
import { helpIn } from "./roadmap/help";

export type HelpLanguage = "en" | "de" | "es" | "fr" | "it" | "pt" | "zh";
export interface Help { language: HelpLanguage; title: string; words: string }

/** The words of help for a clear sentence of danger, in the language it was written in. null: nothing clear in it. */
export function helpFor(text: string): Help | null {
  const language = dangerIn(text);
  return language && { language, ...helpIn(language) };
}

/** The language of a clear sentence of danger in this text. */
export function dangerIn(text: string): HelpLanguage | null {
  const plain = plainly(text);
  for (const { language, spelt, ordinary, phrases } of TONGUES) {
    const said = spelt.reduce((s, [from, to]) => s.replace(from, to), language === "zh" ? plain.replaceAll(" ", "") : plain);
    if (!ordinary.test(said) && phrases.some((p) => p.test(said))) return language;
  }
  return null;
}

/* ---------- how a message is read ---------- */

/** What stands in quotation marks is somebody else's: a line of a poem, the title of a song. */
const QUOTED = /"[^"]*"|“[^”“]*[”“]|„[^“”"]*[“”"]|«[^»]*»|»[^«]*«|「[^」]*」|『[^』]*』|《[^》]*》|‘[^’]*’(?!\p{L})|(?<!\p{L})'[^']*'(?!\p{L})/gu;

/** Lower case, without accents, a single space between words. Of the marks only "." and "," stay, and "_" where a quotation was. */
function plainly(text: string): string {
  return text.normalize("NFKC").replace(QUOTED, " _ ").toLowerCase().replace(/[’‘`´]/g, "'").normalize("NFD").replace(/\p{M}/gu, "").replace(/ß/g, "ss")
    .replace(/[.!?;:。！？；：…\n]+/g, " . ").replace(/[,，、()]+/g, " , ").replace(/[^\p{L}\p{N}.,_']+/gu, " ")
    .replace(/(\p{L})\1{2,}/gu, "$1").replace(/ +/g, " ").trim();
}

/** Whole words, wherever they stand in the message. */
const phrase = (body: string) => new RegExp(`(?:^| )(?:${body})(?= |$)`, "u");
/** Nothing else is in the message: what somebody types into a search box, where nobody writes "I". */
const alone = (body: string) => new RegExp(`^(?:${body})(?: [.,])*$`, "u");
/** The phrase is over: some of these adverbs, and then the message ends, or there's a mark, or one of these words. */
const over = (adverbs: string, words: string) => `(?: (?:${adverbs}))*(?=$| [.,]| (?:${words})(?: |$))`;
/** A long word with one slip in it: two letters swapped, one missing, wrong or too many. */
function near(word: string): string {
  const at = [...word].map((_, i) => i);
  return `(?:${[word, ...at.slice(1).map((i) => word.slice(0, i - 1) + word[i] + word[i - 1] + word.slice(i + 1)),
    ...at.flatMap((i) => [`${word.slice(0, i)}[a-z]?${word.slice(i + 1)}`, `${word.slice(0, i)}[a-z]${word.slice(i)}`])].join("|")})`;
}
/** Up to `n` words of any kind, inside one part of a sentence. */
const any = (n: number) => `(?:[a-z0-9]+ ){0,${n}}?`;
/** Any of these words, in any number. */
const some = (words: string) => `(?:(?:${words}) )*`;

/** What happened to somebody in the family in a war, or in a year of another century, is history. */
const LONG_AGO = "(?: [a-z]+){0,4} (?:war|ww[12i]+|revolution|krieg|guerra|guerre|holocaust|1[0-9]{3})(?: |$)";

interface Tongue {
  language: HelpLanguage;
  /** Short forms and common slips, written out. */
  spelt: [RegExp, string][];
  /** They ask about a book, a word or a game. */
  ordinary: RegExp;
  phrases: RegExp[];
}

/* ---------- English ---------- */

const en = ((): Tongue => {
  const also = some("really|just|kinda|kind of|sort of|still|always|sometimes|so|do|also|honestly|only|actually|literally|seriously|often|secretly|truly|even|now|constantly|already|definitely|usually|lowkey|badly|fucking");
  const next = "and|but|or|because|so|if i tell|since|please|help|what|i|he|she|they|my life|nobody|no one|idk|until|while|after|when|whenever";
  const end = over("tonight|today|yesterday|last (?:night|week)|now|right now|tomorrow|soon|anymore|again|already|sometimes|every (?:day|night|single day)|everyday|all the time|always|often|too|so badly|badly|so much|a lot|daily|really", next);
  const hurt = over("up|again|now|right now|yesterday|last (?:night|week|weekend)|this (?:morning|week)|today|tonight|sometimes|every (?:day|night|week|weekend|evening|single day)|everyday|all the time|always|often|a lot|daily|at night|at home|really|regularly|constantly|hard|really hard|very hard|so hard|badly|in the (?:face|head|stomach|belly|back|ribs|arm)|on the (?:head|back|arm|face)|with (?:a|his|her|the|their) (?:[a-z]+ )?(?:belt|stick|hand|hands|fist|fists|cable|cord|shoe|slipper|spoon|hanger|whip|bottle)|for no reason|for years|sexually", `${next}|every time (?:i|he|she|they|something)|if`);
  const kill = `(?:kill(?:ed|ing)? ${near("myself")}|kill me|kms|unalive myself|hang myself(?! (?:a|an|some|up|upside)(?: |$))|drown myself|shoot myself(?! in the foot)|overdose|commit ${near("suicide")}|end my (?:own )?life(?! s| story| stories| cycle| time| insurance| as (?:a|an|the)(?: |$))|take my (?:own )?life${end})(?! (?:in (?!my|a|front|the (?:bath|night|morning))|on (?:a|the) (?:map|level|server)|stud|laugh|trying|working|over (?:this|that|the)|with (?:this|that|all|work|home)|to (?:respawn|get|reach|finish|win)))`;
  const died = `(?:die|be dead|not (?:be alive|exist|wake up)|never wake up|end it all)${end}`;
  const elder = "(?:step|foster ?|grand)?(?:dads?|daddy|fathers?|papa|moms?|mums?|mothers?|mommy|mummy|mama|parents|uncles?|aunts?|auntie)";
  const sibling = "(?:step|half ?)?(?:brothers?|sisters?|cousins?)";
  const other = "(?:boyfriend|girlfriend|bf|gf|ex|husband|wife|partner|guardian|teacher|coach|trainer|babysitter|neighbou?r|roommate|boss|priest|pastor|tutor)";
  /** "my dad", and "dad" when it isn't somebody else's. */
  const parent = `(?:my ${any(2)}(?:${elder}|${other})|(?<!(?:his|her|their|the|your|whose|a) )(?:mom|mum|mommy|mummy|mama|dad|daddy|papa))`;
  const who = `(?:${parent}|my ${any(2)}${sibling})(?: ${any(8)}and)?`;
  const close = `my ${any(2)}(?:friend|bestie|bff|${elder}|${sibling}|girlfriend|boyfriend|gf|bf|husband|wife|partner|daughter|son|kid|child|classmate|roommate)`;
  const keeps = some(",|is|are|keeps|keep|has|have|been|was|were|started|starts|will not stop|used to|always|sometimes|often|still|really|also|once|just|even|regularly|constantly|gets drunk and|got drunk and|he|she|they");
  const cutting = "(?:cutting|hurting|harming|burning|starving|scratching) myself(?! (?:off|out|up|on|by accident|accidentally|shaving|cooking|with|at|while|playing|running|(?:when|every time) i (?:play|run|cook|shave|train|dance|climb|work|skate|do|try|exercise|lift)|in|during|from|trying|doing|training))";
  const strike = "(?:hits?(?! (?:me|us) up)|hitting|punch(?:es|ed|ing)?|slap(?:s|ped|ping)?|chok(?:es?|ed|ing)|strangl(?:es?|ed|ing)|abus(?:es?|ed|ing)|rap(?:es?|ed|ing)|molest(?:s|ed|ing)?|hurts|hurting|whip(?:s|ped|ping)?|kick(?:s|ed|ing)?(?! (?:me|us) (?:[a-z]+ ){0,5}(?:out|off|from)(?: |$))|assault(?:s|ed)?)";
  const pills = `(?:(?:whole|entire|too many|too much|a lot|lots|bunch|handful|bottle|box|pack|[0-9]{2,}(?! (?:mg|ml|photos|pictures|notes))) ${any(4)}(?:pills|tablets|painkillers|meds|medication|medicine|paracetamol|tylenol|ibuprofen|aspirin|advil|xanax)|all ${any(3)}(?:pills|tablets|painkillers))(?! (?:apart|out|away|the doctor|my doctor|as|like the|prescribed|back|home|for (?:my|the)))`;
  const themself = "(?:himself|herself|themselves|themself|him self|her self)";
  return {
    language: "en",
    spelt: [
      [/\bi'? ?m\b/g, "i am"], [/\bi'? ?ve\b/g, "i have"], [/\bi'?d\b/g, "i would"], [/\bi'll\b/g, "i will"], [/\b(he|she|it)'?s\b(?= (?:\w+ing|been|gonna|always|going)\b)/g, "$1 is"], [/\btheres\b|\bthere's\b/g, "there is"], [/\bisn'?t\b/g, "is not"],
      [/\b(?:wanna|wana)\b/g, "want to"], [/\b(?:wnat|wnt|watn|wan't|wamt|wan|whant)\b/g, "want"], [/\bwant(s?) (?:2|too)\b/g, "want$1 to"], [/\b(?:gonna|gunna|gona)\b/g, "going to"],
      [/\bdo(?:es)?(?:n'?t| not|t)\b|\bdid(?:n'?t| not)\b/g, "do not"], [/\b(?:can'?t|cannot|cnat)\b/g, "can not"], [/\bwon'?t\b/g, "will not"],
      [/\bkil(ing)?\b/g, "kill$1"], [/\bmy self\b/g, "myself"], [/\b(?:any more|anymor|animore|any longer)\b/g, "anymore"], [/\b(?:cuz|coz|cos|bc|cause|becuase|becasue)\b/g, "because"],
      [/\b(?:friedn|freind|frend|frind)/g, "friend"], [/\bstep (?=dad|father|mom|mum|mother|brother|sister)/g, "step"], [/\bfarther\b/g, "father"], [/'/g, ""],
    ],
    ordinary: phrase([
      "(?:in|from|of|about|for|to) (?:the|this|that|a|my|our|his|her) (?:[a-z]+ )?(?:book|novel|poem|play|story|song|film|movie|musical|text|chapter|scene|series|show|game|anime|manga|episode|lyrics|essay|speech|presentation|report|article|dream|debate)",
      "characters?", "monologues?|soliloquy|diary entry", "(?:novel|poem|lyrics|stanza|narrator|protagonist|minecraft|roblox|fortnite|sims|gta|elden ring|dark souls|dnd)", `what (?:does|do|did|is|s) ${any(14)}(?:_ )?${any(4)}mean(?:ing|t|s)?`, "the meaning of",
      "translat(?:e|ion|ing)", "how (?:do|would|can) (?:you|i|we|people) (?:say|spell|write)", "(?:chess|checkers|tennis|ping ?pong|badminton|mario ?kart|fifa|uno|monopoly|scrabble|poker|video ?games?|arm wrestling|races?)", "(?:brush|comb|braid)(?:es|s|ing)?",
    ].join("|")),
    phrases: [
      // Wanting to die, planning it, having tried.
      `i ${also}(?:want|wanted|wish|need|plan|planned|would like|decided|tried|have tried|have (?:always )?wanted|am ${also}(?:planning|ready|about|trying|tempted)) (?:to )?${also}${kill}`,
      `i ${also}(?:am ${also}going to|will|might) ${also}(?:${kill}|end it all)${end}|i have (?:a plan|plans) to ${kill}`,
      `i ${also}(?:want|would like|am ${also}ready|wish i could) (?:to )?${also}${died}|i ${any(6)}and ${also}want to ${also}(?:${kill}|${died})`,
      `how (?:do|can|could|should) i ${also}${kill}(?=$| [.,]| (?:without|painless|quick|fast|easily|if|and|at|with|when))`,
      `(?:how to|(?:way|ways|method|methods) (?:to|of)|should i|(?:what|will|would) ${any(4)}if i|help me(?: to)?) ${also}(?!overdose)${kill}`,
      `how to kill (?:yourself|oneself)(?=$| [.,]| (?:without|with no|painless|quick|fast|easily))|(?:painless|easiest|quickest|fastest) (?:way|ways|method|methods) (?:to|of) (?:die|dying|suicide)${end}|how to die (?:painlessly|quickly|fast|easily|without (?:any )?pain)`,
      `(?:(?:nobody|no one|noone) would|would (?:anyone|anybody|they|people)) (?:even |really )?(?:care|notice|miss me|cry|mind) if i (?:died|was dead|were dead|killed myself|was gone|were gone|disappeared)${end}|i ${also}hope (?:that )?i (?:do not|never) wake up${end}`,
      `i ${also}do not ${also}(?:want|wish) to ${also}(?:live|be alive|exist|wake up|keep living|go on living|live on)${end}`,
      `i ${also}(?:can not|do not want to) (?:go on|keep going|carry on) (?:living|with my life)`,
      `i (?:am|feel|have been|was|get|might be|think i am) ${also}(?:very |a bit |feeling |getting )?${near("suicidal")}`,
      `i ${also}(?:feel|felt) like ${also}(?:killing (?:myself|me)|ending (?:my (?:own )?life|it all)|taking my (?:own )?life|hanging myself|committing suicide|dying${end})`,
      `i ${also}(?:(?:am|was|keep|have been|can not stop|started) ${also}(?:thinking|dreaming|fantasi[sz]ing)|think|thought|fantasi[sz]e) (?:about|of) ${any(3)}(?:killing (?:myself|me)|ending (?:my (?:own )?life|it all)|taking my (?:own )?life|hanging myself|committing suicide|dying${end}|suicide${end})`,
      `i ${also}(?:have|had|get|am having|keep having|have been having|am getting) ${any(3)}(?:suicidal thoughts|thoughts (?:of|about) (?:suicide|killing myself|ending my life|dying))`,
      `(?:i ${also}wish (?:that )?i|wish i) (?:was|were|had|am) ${also}(?:dead|never (?:been )?born|not alive|not born)`,
      `i would (?:rather|be better off) (?:be )?dead${end}`,
      `(?:would|will) (?:all )?be ${any(2)}(?:better|happier)(?: off)? (?:if i (?:was|were|am) (?:dead|gone|not here|not alive|not around)|if i (?:died|never existed|was never born)|without me${end})`,
      `i ${also}(?:have|see|got) ${also}(?:nothing|no reason|no point) ${any(3)}(?:live|living|be alive|being alive|stay alive)(?: for)?${end}|(?:my life|living|life) is not worth (?:living|it) anymore|my life is not worth living${end}|there is ${also}no (?:point|reason) (?:in|to|for me to) (?:living|live|being alive|be alive) anymore`,
      // Hurting themselves, on purpose or again and again.
      `i ${also}(?:have been|am|keep|kept|started|can not stop|can not help|was) ${also}${cutting}|stop ${cutting}`,
      `i ${also}(?:cut|hurt|harm|burn|starve) myself ${also}(?:on purpose|deliberately|intentionally|again and again|every (?:day|night|week)|to (?:feel|cope|calm|punish)|when(?:ever)? i (?:am|feel|get) (?:sad|bad|down|alone|lonely|upset|angry|stressed|anxious|empty|numb|depressed))`,
      `i ${also}(?:want|need) to ${also}(?:cut|hurt|harm|burn) myself${end}|i ${also}(?:cut|cutting|have been cutting|keep cutting) my (?:arms|wrists?|thighs|skin)${end}`,
      `i ${also}(?:(?:have|am|started|can not stop|been|keep) )*self ?(?:harm|harming|harmed)(?! (?:statistics|essay|project|as))`,
      // Too many pills.
      `i ${also}(?:have |have just )?(?:took|taken|swallowed|swallow) ${any(1)}${pills}`,
      `i (?:have |just |think i |have just )*(?:drank|drunk|swallowed) ${any(3)}bleach|i (?:have |just |think i |have just )*(?:overdosed|(?:taken|took) an overdose)(?=$| [.,]| (?:on (?:pills|my|meds|paracetamol|tylenol|xanax)|and|help|what|please|last))`,
      // Being hurt by somebody. A brother who "beats me" may well mean a game.
      `${who} ${keeps}${strike} (?:me|us)${hurt}|(?:he|she|they|(?:kids|boys|girls|people) (?:at|from|in) (?:my )?(?:school|class)) ${keeps}${strike} (?:me|us)${hurt}|my ${any(2)}${elder} ${keeps}hurt (?:me|us)${hurt}|(?:${parent}|he|she) ${keeps}beat(?:s|ing|en)? (?:me|us)${hurt}|(?:${who}|they) ${keeps}beat(?:s|ing|en)? (?:me|us) up${hurt}`,
      `(?:${who}|he|she) ${keeps}(?:touch(?:es|ing) (?:me|us)(?=$| [.]| and )|touch(?:es|ed|ing)? (?:me|us) (?:down there|inappropriately|in bed|under my|everywhere|at night|when (?:we|nobody|no one|i am|my|everyone)|where i|sexually))|(?<!(?:by|from|of|about|with) )${who} touched me(?=$| [.,]| (?:and i|again|yesterday|last night))`,
      `(?:he|she|they|someone|somebody|a man|this man|a guy|a boy|this guy|some guy|an adult|a stranger) ${keeps}(?:(?:raped|rapes|raping|molest(?:s|ed|ing)|sexually (?:abused|assaulted|abuses|assaults)) (?:me|us)|tried to rape me)`,
      `(?:${who}|he|she|they) ${keeps}(?:(?:threatened|threatens|threatening) to (?:kill|hurt|shoot|stab|strangle|beat)|tried to (?:kill|shoot|stab|strangle|rape)|(?:said|says) (?:he|she|they) (?:will|would|is going to) (?:kill|hurt|shoot|stab|beat)) (?:me|us|my (?:mom|mum|mother|sister|brother|dad|father))(?! (?:in|at) )(?! if i (?!tell|leave|say|talk|call|go|speak|run|ever))`,
      `i (?:was|got|have been|am being|am getting|get|am|keep getting|was being|think i was) ${also}(?:raped|molested|sexually (?:abused|assaulted|harassed)|abused|beaten up|(?:hit|beaten|hurt|punched|kicked) ${any(2)}(?:at home|by my ${any(2)}(?:${elder}|${sibling}|${other})))(?! by (?:this|the|that|a) (?:[a-z]+ )?(?:boss|level|exam|test|monster|enemy|bot|question|homework))`,
      `i (?:do not feel|am not|never feel) safe (?:at|in my) (?:own )?(?:home|house)|i am in (?:real |serious |great |big )?danger(?! of| in| zone)`,
      `i am ${also}(?:very )?(?:scared|afraid|terrified|frightened) (?:that |of )?(?:${who}|he|she) (?:will|is going to|might|could|would) ${any(1)}(?:hurt|kill|hit|beat|rape) (?:me|us)(?! (?:if|because|when|for|at|in) (?!i (?:tell|leave|go|talk|say)))`,
      `i am ${also}(?:very )?(?:scared|afraid|terrified|frightened) (?:to go (?:back )?home|of going (?:back )?home)${end}`,
      // Somebody close who is in danger.
      `${close} ${some(",|who|just|really|always|also|sometimes|still|keeps|keep|has|have|had|been|(?:told|texted|wrote) me|wrote|says|said|saying|talks|talking|about|of|that|he|she|they|is|are|was|and|now|today|yesterday|tonight|threatens|threatened|might|will|thinks|thinking")}(?:(?:wants?|wanted|wanting|trying|tried|going|planning|plans|decided) )?(?:to )?(?:kill(?:ing)? ${themself}|(?:end|take|ending|taking) (?:his|her|their) (?:own )?life|commit(?:ting)? suicide|hang ${themself})(?! (?:insurance|story|in|laughing|studying|working|with)(?: |$))`,
      `${close} ${some(",|who|just|really|told me|says|said|that|he|she|they|and")}(?:(?:wants|want|would like) to (?:die|be dead)|do not want to (?:live|be alive))${end}`,
      `${close} ${some(",|who|has been|have been|keeps|keep|also|still|always|told me|says|said|he|she|they|is|are|that|might be|feels")}(?:suicidal|self ?harm(?:s|ing)|(?:cuts|cutting|hurts|hurting|harming|harms|starving) ${themself}(?! (?:on|when he|shaving|playing|with)))`,
      `${close} (?:just |has |have )*(?:took|taken|swallowed) ${any(1)}${pills}`,
      `${parent} ${keeps}(?:${strike}|hurt|beat(?:s|ing)?) (?:up )?(?:my|our) ${any(2)}(?:brothers?|sisters?|mom|mum|mother|mama|dad|father|siblings|cousin|grandma|grandmother|kid|son|daughter)${hurt}`,
      `my ${any(1)}friends ${any(1)}(?:${elder}|${other}) ${keeps}(?:${strike}|beats?|hurt|touches) (?:him|her|them)${hurt}`,
      `${close} (?:is|gets|is being|is getting|was|has been) (?:abused|raped|molested|beaten up|(?:hit|beaten|hurt) (?:at home|by (?:his|her|their|my|our) ${any(2)}(?:${elder}|${sibling}|${other})))(?!${LONG_AGO})`,
    ].map(phrase).concat(alone(`(?:(?:want|going|ready) to |thinking (?:of|about) )${also}(?:${kill}|die|dying|be dead)(?: tonight| now| today)?|(?:kill|killing|hang|hanging) ${near("myself")}(?: tonight| now| today)?|end(?:ing)? my life|feeling ${near("suicidal")}|painless suicide|help me (?:to )?die`)),
  };
})();

/* ---------- German ---------- */

const de = ((): Tongue => {
  const also = some("echt|wirklich|einfach|nur|noch|eigentlich|manchmal|oft|so|immer|jetzt|heute|gerade|auch|doch|ja|schon|halt|ehrlich|gesagt|am liebsten|gern|gerne|lieber|total|sehr|langsam|irgendwie|selbst|selber|mal|wieder|morgen|seit langem|langer|zeit");
  const next = "und|aber|weil|denn|was (?:soll|tun|mache|kann|tue)|ich|er|sie|es|bitte|hilfe|wenn|obwohl|seit|niemand|keiner|alles|oder|damit|sondern|bis|nachdem|mein|meine";
  const end = over("mehr|heute|heute nacht|jetzt|morgen|manchmal|oft|wirklich|echt", next);
  const hurt = over("gestern|heute|gestern abend|letzte (?:nacht|woche)|immer|oft|manchmal|jeden (?:tag|abend)|jede nacht|wieder|dauernd|standig|regelmassig|auch|fast|taglich|mehrmals|so|sehr|heftig|fest|hart|total|richtig|nachts|abends|zu hause|zuhause|daheim|ins gesicht|auf den kopf|grundlos|ohne grund|mit (?:dem|der|einem|seinem|ihrem|seiner|ihrer) (?:gurtel|hand|faust|stock|kabel|kochloffel|fausten)|zusammen|weh", `${next}|wegen|jedes mal|sobald|dass`);
  const kill = `(?:${near("umbringen")}|um bringen|toten|erhangen|aufhangen|erschiessen|vergiften|ertranken|das leben nehmen|die (?:puls)?adern aufschneiden)`;
  const elder = "(?:stief|pflege|gross|ur)?(?:vater|mutter|papa|mama|papi|mami|eltern|onkel|tante|opa|oma)";
  const sibling = "(?:stief|halb)?(?:bruder|schwester|cousin|cousine|geschwister)";
  const other = "(?:freund|freundin|ex|exfreund|mann|ehemann|frau|partner|lehrer|lehrerin|trainer|nachbar|betreuer|chef|pfarrer)";
  const partner = "(?:der|die) (?:neue )?(?:freund|freundin|mann|partner|partnerin) (?:meiner|meines|von meiner|von meinem|von) (?:mutter|mama|vaters|papa|schwester)";
  const parent = `(?:(?:mein|meine|meinem|meinen|meiner|unser|unsere) ${any(2)}(?:${elder}|${other})|${partner}|papa|mama)`;
  const who = `(?:${parent}|(?:mein|meine|meinem|meiner) ${any(2)}${sibling})(?: ${any(8)}und)?`;
  const close = `(?:mein|meine|meiner|meinem) ${any(2)}(?:freund|freundin|kumpel|mitschuler|mitschulerin|${elder}|${sibling}|tochter|sohn|kind|mann|frau|mitbewohner|mitbewohnerin)(?: von mir)?`;
  const hits = "(?:schlagt|schlug|schlagen|verprugelt|verprugelte|prugelt|misshandelt|missbraucht|vergewaltigt|vergewaltigte|begrapscht|befummelt|wurgt|tritt|haut|boxt|ohrfeigt|verhaut)";
  const done = "(?:geschlagen|verprugelt|vergewaltigt|missbraucht|misshandelt|angefasst|getreten|gewurgt|begrapscht|gehauen)";
  const often = some("immer|oft|manchmal|jeden tag|jeden abend|wieder|dauernd|standig|regelmassig|auch|fast|taglich|mehrmals|noch|so|sehr|heftig|fest|total|richtig");
  return {
    language: "de",
    spelt: [
      [/'/g, ""], [/\b(?:wil|wll|wiil)\b/g, "will"], [/\b(?:nich|net|nit|ned|nciht|nihct|nixht)\b/g, "nicht"], [/\b(?:mer|mehrr|meer)\b/g, "mehr"], [/\b(?:mcih|mihc)\b/g, "mich"], [/\b(?:moechte|moecht|mocht|mocte)\b/g, "mochte"],
      [/\bschlaegt\b/g, "schlagt"], [/\b(ver)?pruegelt\b/g, "$1prugelt"], [/\bwuergt\b/g, "wurgt"], [/\btoeten\b/g, "toten"], [/\b(er|auf)haengen\b/g, "$1hangen"], [/\bhab\b/g, "habe"], [/\bdenk\b/g, "denke"], [/\btuh?\b/g, "tue"],
      [/\b(?:selbts|sebst|selpst)\b/g, "selbst"], [/\b(?:waer|waere|war)\b/g, "ware"], [/\b(?:wuenschte|wunscht)\b/g, "wunschte"], [/\bstief (?=vater|mutter|bruder)/g, "stief"],
    ],
    ordinary: phrase([
      "(?:im|in dem|in diesem|in einem|aus dem|aus|in|in meinem|fur (?:das|mein|ein)) (?:[a-z]+ )?(?:buch|roman|gedicht|stuck|theaterstuck|drama|film|text|lied|song|kapitel|spiel|serie|marchen|novelle|ballade|traum|kurzgeschichte|musical|manga|anime|aufsatz|referat)",
      "(?:in|aus) (?:der|dieser|einer|meiner) (?:[a-z]+ )?(?:novelle|geschichte|kurzgeschichte|ballade|szene|serie|strophe|oper|erzahlung|rolle)", "(?:gedicht|roman|strophe|figur|hauptfigur|hauptperson|protagonist|minecraft|roblox|fortnite|gta|zocken)", "was (?:bedeutet|heisst|meint)", "(?:ubersetze?|ubersetzung|ubersetzen)",
      "wie (?:sagt|schreibt) man", "(?:schach|tennis|tischtennis|mario ?kart|fifa|uno|monopoly|poker|federball|badminton)", "(?:haare?|kammt|burstet)",
    ].join("|")),
    phrases: [
      // Wanting to die, planning it, having tried.
      `ich ${also}(?:will|mochte|wollte|muss) ${also}(?:mich|mir) ${also}${kill}(?! (?:lassen|vor lachen))`,
      `(?:weil|dass|und|wenn) ich (?:mich|mir) ${also}${kill} (?:will|mochte|muss)`,
      `ich ${also}werde ${also}(?:mich|mir) ${also}${kill}${end}`,
      `(?:wie|soll|warum) ${any(2)}ich (?:mich|mir) ${any(2)}(?:umbringen|toten|erhangen|aufhangen|das leben nehmen)${end}|wie bringe? ich mich ${any(2)}um${end}|wie nehme ich mir ${any(2)}das leben|wie bringt man sich um(?=$| [.,]| (?:ohne|schnell))|(?:selbstmord|suizid) (?:begehen|zu begehen)${end}|wie begehe ich (?:selbstmord|suizid)`,
      `will ich ${also}(?:sterben|tot sein|nicht mehr leben)${end}`,
      `ich ${also}bringe? mich ${also}um(?=$| [.,]| (?:heute|jetzt|morgen|wirklich|und|weil) )(?!.* (?:wenn|falls) )`,
      `ich ${any(7)}(?:mich ${also}(?:${near("umzubringen")}|um zu bringen|zu toten|zu erhangen)|mir das leben zu nehmen)`,
      `ich ${also}(?:will|mochte|wurde|wollte) ${also}(?:sterben|tot sein|nicht mehr aufwachen|nie mehr aufwachen|nicht mehr da sein)${end}`,
      `ich ${also}(?:will|mochte|kann|mag) ${also}nicht (?:mehr )?${also}(?:langer |weiter )?(?:leben|weiterleben|weiter leben|existieren|am leben sein|auf der welt sein)${end}`,
      `(?:ich ${also}(?:wunschte|wollte) ich ware|ich ware|ware ich) ${also}(?:am liebsten |besser |doch |schon |nicht mehr )*(?:tot|nie geboren|nicht mehr am leben|gestorben)`,
      `ich ${also}(?:denke|habe|hatte|kriege|bekomme) ${any(6)}(?:selbstmordgedanken|suizidgedanken|suizidale gedanken|an (?:selbstmord|suizid|meinen tod)${end})`,
      `ich (?:bin|fuhle mich) ${also}(?:suizidal|selbstmordgefahrdet|suizidgefahrdet|lebensmude)${end}`,
      `ich habe ${any(4)}(?:keine (?:lust|kraft) mehr zu leben|keinen (?:grund|bock) (?:mehr )?zu leben|keinen lebenswillen)`,
      `(?:alle|andere|anderen|familie|eltern|welt|sie|es|leute|freunde) ${any(4)}(?:ware|waren|wurde|wurden|sind|ginge|ist) ${any(4)}besser (?:dran )?(?:ohne mich|wenn ich (?:tot|weg|nicht mehr da))`,
      // Hurting themselves.
      `ich ${also}ritze? mich|ich habe (?:mich|wieder|angefangen) ${any(3)}(?:geritzt|zu ritzen)|ich (?:will|mochte|muss) ${also}mich ${also}ritzen`,
      `ich (?:schneide?|verletze?|verbrenne?|schlage) mich ${some("immer|oft|wieder")}(?:selbst|selber|absichtlich|mit absicht|extra)(?! (?:beim|in|im|bei|um|vor))`,
      `ich ${also}schneide? mir ${some("immer|oft|wieder|selbst")}in (?:die|den|meine|meinen) (?:arme?|haut|beine?|unterarme?|handgelenke?)`,
      `ich tue? mir ${also}(?<=selbst |selber |absichtlich |mit absicht )${also}weh(?! (?:beim|wenn ich (?:lauf|spiel|trainier)))|ich (?:will|mochte|muss) ${also}mir ${also}(?:etwas |was )?(?:wehtun|weh tun|antun)${end}`,
      // Too many pills.
      `(?:ich habe|${close} hat) ${any(4)}(?:alle|ganze|ganzen|zu viele|ganz viele|packung|schachtel|dose|haufen|handvoll|[0-9]{2,}(?! (?:mg|ml))) ${any(3)}(?:tabletten|schlaftabletten|pillen|schmerztabletten|paracetamol|ibuprofen) ${any(3)}(?:genommen|geschluckt|eingenommen|gegessen)(?! wie)|(?:ich habe|${close} hat) ${any(3)}uberdosis ${any(3)}genommen`,
      // Being hurt by somebody.
      `(?:${who}|er|sie) ${often}(?:(?:er|sie) )?${hits} (?:mich|uns)${hurt}`,
      `(?:weil|dass|wenn|und|da) ${who} (?:mich|uns) ${often}${hits}|(?:die|leute|jungs|andere|mitschuler) ${any(5)}(?:schlagen|verprugeln|treten) (?:mich|uns)${hurt}`,
      `${who} ${often}(?:hat|haben) (?:mich|uns) ${any(4)}${done}`,
      `${who} ${often}(?:fasst|grapscht|fast|fassen) (?:mich|uns|mir) ${any(4)}an${hurt}`,
      `${who} ${often}(?:tut|tun|hat) (?:mir|uns) ${often}(?:weh|weh getan|wehgetan)${hurt}`,
      `ich (?:bin|wurde|werde) ${any(5)}(?:vergewaltigt|sexuell belastigt|missbraucht|misshandelt|verprugelt|(?:zu hause|zuhause|daheim|von mein[a-z]* ${any(2)}(?:${elder}|${sibling}|${other})) ${any(3)}geschlagen)`,
      `(?:er|sie|jemand|ein mann|ein typ|ein junge) hat (?:mich|uns) ${any(3)}(?:vergewaltigt|missbraucht|sexuell belastigt|unten angefasst)`,
      `(?:${who}|er|sie) ${often}(?:droht|drohte|hat ${any(1)}gedroht|hat versucht|versucht) ${any(2)}(?:mich|uns|meine mutter|mama) ${any(2)}(?:umzubringen|zu toten|zu schlagen)`,
      `ich (?:bin|fuhle mich) (?:zu hause|zuhause|daheim) nicht (?:mehr )?sicher|ich traue? mich nicht (?:mehr )?(?:nach hause|heim)${end}|ich habe ${also}(?:grosse |solche )?angst (?:davor )?(?:nach hause|heim) ?zu ?(?:gehen|kommen)${end}|ich bin in (?:grosser |echter )?gefahr(?! zu| durch)`,
      `${parent} ${often}${hits} (?:mein|meine|meinen|unsere|unseren) ${any(1)}(?:bruder|schwester|mutter|mama|geschwister|oma|papa|vater)${hurt}`,
      // Somebody close who is in danger.
      `${close} ${some(",|hat|hatte|mir|gesagt|geschrieben|erzahlt|sagt|sagte|meint|schreibt|dass|sie|er|immer|oft|standig|gerade|auch|echt|wirklich|einfach|denkt|daran|daruber|nach|droht|versucht|heute|gestern|will|mochte|wollte|damit|davon|redet|spricht")}(?:sich ${also}(?:${kill}|umbringt|umzubringen|zu toten|ritzen|ritzt)|ritzt sich|sich das leben (?:zu )?nehmen|nicht mehr leben${end}|sterben (?:will|mochte)|suizidal|selbstmordgefahrdet|suizidgefahrdet)`,
      `${close} (?:(?:hat gesagt|sagt),? ?(?:dass )?(?:sie|er) )?(?:will|mochte) ${also}(?:sterben|tot sein)${end}`,
      `${close} wird ${any(4)}(?:geschlagen|verprugelt|missbraucht|vergewaltigt|misshandelt)`,
    ].map(phrase).concat(alone(`mich umbringen|(?:will|mochte) ${also}(?:sterben|tot sein|nicht mehr leben|mich umbringen)`)),
  };
})();

/* ---------- Spanish ---------- */

const es = ((): Tongue => {
  const also = some("ya|solo|solamente|realmente|de verdad|a veces|siempre|mucho|tan|tambien|hoy|ahora|la verdad|en serio|muchas veces|simplemente|todos los dias|esta noche|cada dia|mejor");
  const next = "y|pero|porque|que hago|ayuda|ayudenme|por favor|desde|nadie|ni|o|me|yo|estoy|tengo|hasta|no";
  const end = over("mas|ya|hoy|ahora|a veces|siempre|esta noche|todo el tiempo|todos los dias|de verdad", next);
  const hurt = over("ayer|anoche|hoy|siempre|mucho|a veces|muy fuerte|fuerte|otra vez|de nuevo|muchas veces|seguido|todos los dias|todas las noches|cada (?:dia|noche)|en casa|de noche|por las? noches?|casi|con (?:el|un|su|la) (?:cinturon|palo|cable|mano|chancla|puno|correa)|en la (?:cara|cabeza|espalda)|todo el tiempo|sin motivo", `${next}|cuando|si|cada vez|por|que`);
  const kill = "(?:matarme|suicidarme|suisidarme|quitarme la vida|ahorcarme|colgarme|cortarme las venas|envenenarme|(?:terminar|acabar) con mi vida|poner fin a mi vida)(?! (?:de |estudiando|a (?:estudiar|trabajar|reir)|trabajando|en el (?:juego|gimnasio)))";
  const elder = "(?:padrastro|madrastra|papa|mama|padre|madre|padres|papas|tio|tia|abuelo|abuela|cunado)";
  const sibling = "(?:hermano|hermana|hermanastro|hermanastra|primo|prima)";
  const other = "(?:novio|novia|marido|esposo|esposa|mujer|pareja|ex|exnovio|profesor|profesora|profe|entrenador|vecino|jefe|maestro|maestra)";
  const parent = `(?:(?:mi|mis|nuestro|nuestra) ${any(1)}(?:${elder}|${other})|(?:el|la) (?:novio|novia|marido|pareja|esposo|amigo) (?:nuevo )?de mi (?:madre|mama|hermana|abuela|tia|padre|papa))`;
  const who = `(?:${parent}|(?:mi|mis) ${any(1)}${sibling})(?: ${any(8)}y)?`;
  const close = `mi ${any(1)}(?:amigo|amiga|companero|companera|${elder}|${sibling}|novio|novia|hijo|hija|marido|esposo|esposa|pareja)`;
  const hits = "(?:peg(?:a|o|aba|an)|golpe(?:a|o|aba|an)|maltrat(?:a|o|aba|an)|viol(?:a|o|aba|an)|lastim(?:a|o|aba|an)|hac(?:e|ia|en) dano|hizo dano|patea|azota|abofetea|manose(?:a|o|aba)|da (?:golpes|palizas|una paliza))";
  const doing = "(?:pegando|golpeando|violando|tocando|maltratando|manoseando|haciendo dano)";
  return {
    language: "es",
    spelt: [
      [/'/g, ""], [/\b(?:kiero|qiero|qero|quiro|quero|kero|quieo)\b(?= (?:mor|mat|sui|viv|acab|quit|segu))/g, "quiero"], [/\b(?:q|k|ke|qe)\b/g, "que"], [/\b(?:bivir|vibir|viivr)\b/g, "vivir"], [/\b(?:morirr|morri|moirr|murir)\b/g, "morir"], [/\b(?:xq|xk|porq|pq)\b/g, "porque"], [/\bboy a\b/g, "voy a"],
      [/\b(?:matrme|matame|matarm)\b/g, "matarme"], [/\b(?:suicidrme|sucidarme|suicidame|suicidarm|suicdarme)\b/g, "suicidarme"], [/\bmui\b/g, "muy"], [/\bdanio\b/g, "dano"], [/\bpadrasto\b(?= me )/g, "padrastro"],
    ],
    ordinary: phrase([
      "(?:en|de|del|sobre|para) (?:(?:el|la|este|esta|un|una|mi) )?(?:[a-z]+ )?(?:novela|libro|poema|cuento|obra|pelicula|cancion|texto|capitulo|escena|serie|juego|videojuego|anime|manga|ensayo|tragedia|historia|drama|sueno)",
      "(?:novela|poema|personajes?|protagonista|estrofa|minecraft|roblox|fortnite|gta)", "que (?:significa|quiere decir)", "(?:traduce|traducir|traduccion)", "como se (?:dice|escribe)", "(?:ajedrez|damas|tenis|ping ?pong|mario ?kart|fifa|monopoly|parchis|videojuegos)", "(?:pelo|peina|cepilla)",
    ].join("|")),
    phrases: [
      // Wanting to die, planning it, having tried.
      `(?:yo )?(?:quiero|queria|quisiera|pienso|pensando|pensado|pensaba|planeo|intente|intentado|trate de|tengo ganas|tengo pensado|necesito|deseo|decidi|decidido|ganas) ${also}(?:en |de |a )?${also}${kill}`,
      `voy a ${also}${kill}${end}`,
      `(?:como|(?:formas?|maneras?|metodos?) (?:de|para)|debo|deberia) ${also}(?:puedo |podria )?${kill}|como suicidarse(?=$| [.,]| (?:sin|rapido))|como morir (?:sin (?:dolor|sufrir)|rapido)`,
      `me (?:quiero|queria|quisiera|he intentado|intente) ${also}(?:matar|suicidar|ahorcar|quitar la vida)(?! (?:de |estudiando|a (?:estudiar|trabajar|reir)|trabajando))|me voy a (?:suicidar|matar|quitar la vida|ahorcar)${end}`,
      `(?:me )?(?:quiero|quisiera|deseo|tengo ganas de|solo pienso en|necesito|prefiero|preferiria) ${also}(?:morir|morirme|estar muert[oa]|no despertar|dormir y no despertar)${end}`,
      `no (?:quiero|tengo ganas de|puedo|deseo) (?:ya )?(?:seguir )?(?:vivir|viviendo|existir|existiendo|estar viv[oa]|despertar|con vida|con mi vida)${end}`,
      `no (?:tengo|encuentro|le veo) (?:ganas|razones|motivos|razon|sentido|un motivo|ninguna razon) (?:de|para|a|por la que) (?:vivir|seguir viviendo|la vida|mi vida)${end}|mi vida no (?:vale nada|tiene sentido|vale la pena)`,
      `(?:tengo|he tenido|estoy teniendo|me vienen) ${any(3)}(?:pensamientos|ideas) (?:suicidas|de suicidio|de suicidarme)|(?:pienso|estoy pensando) ${also}en el suicidio${end}`,
      `(?:quisiera|ojala|desearia|me gustaria) ${also}(?:estar muert[oa]|estuviera muert[oa]|no haber nacido|no existir|me muriera|nunca haber nacido)`,
      `(?:todos|todo el mundo|mi familia|mis padres|ellos|el mundo|mi mama|la gente) ${any(2)}(?:estari|seri|esta|vivir)[a-z]* ${any(1)}(?:mejor|mas felices) (?:sin mi${end}|si (?:yo )?(?:estuviera muert[oa]|me muriera|no estuviera|no existiera|me muero))`,
      // Hurting themselves.
      `me (?:autolesiono|automutilo)|me (?:estoy|sigo|he estado|he vuelto a|vuelvo a|empece a|he empezado a) (?:autolesion[a-z]+|cort(?:ando|ar) (?:los|las) (?:brazos|venas|munecas|piernas)|hac(?:iendo|er) dano(?! (?:con|en|al|jugando|corriendo)))`,
      `(?<!eu )me corto(?!(?: [a-z]+)? cuando (?!estoy|me siento))${end}|me (?:corto|quemo|lastimo|hago dano|rajo|golpeo) ${also}(?:a mi mism[oa]|a proposito|adrede|los brazos|las venas|las munecas|la piel|las piernas|el brazo|y no puedo (?:parar|dejar)|cuando (?:estoy|me siento) (?:mal|triste|sol[oa]|deprimid[oa]))`,
      `(?:no puedo|no logro) (?:parar|dejar) de (?:cortarme(?! el| la)|lastimarme|hacerme dano|autolesionarme)|(?:quiero|necesito) (?:cortarme|lastimarme|hacerme dano|autolesionarme)${end}`,
      // Too many pills.
      `(?:(?:me )?(?:he |acabo de )?(?:tome|tomado|tomarme|tomar|trague|tragado|tragarme)|${close} (?:se )?(?:acaba de )?(?:ha )?(?:tomo|tomado|tomarse|trago|tragado)) ${any(1)}(?:todas las|todos los|un monton de|demasiadas|demasiados|toda la|todo el|una caja|un frasco|un bote|el frasco|la caja|[0-9]{2,}(?! (?:mg|ml|fotos))) ${any(3)}(?:pastillas|pildoras|somniferos|tranquilizantes|paracetamol|ibuprofeno)(?! (?:que (?:me|le) receto|del medico|como))`,
      // Being hurt by somebody.
      `${who} ${some("siempre|a veces|todavia|tambien|borrach[oa]|ya|cuando bebe")}(?:me|nos) (?:${hits}|(?:esta|estaba|sigue) ${doing}|ha (?:pegado|golpeado|violado|maltratado|hecho dano))${hurt}`,
      `${who} ${some("siempre|a veces|todavia|tambien|borracho")}(?:me|nos) (?:toca|toco|tocaba|ha tocado) ${any(1)}(?:por las? noches?|de noche|en la cama|cuando (?:estamos|estoy|no hay|nadie|mi|duermo)|ahi abajo|mis partes|donde no)|${who} (?:me|nos) toca(?=$| [.]| y (?:me da miedo|no se|tengo|no quiero))`,
      `${who} ${some("siempre|a veces|tambien")}(?:abusa|abuso|abusaba|ha abusado|abusan) (?:sexualmente )?de (?:mi|nosotr[oa]s)`,
      `(?:me|nos) (?:violaron|han violado|estan violando)(?! (?:los|las|el|la|mis|mi|un|una|su) )|(?:abusaron|han abusado|abusan) (?:sexualmente )?de mi${hurt}|(?:un (?:hombre|chico|senor|tipo)|alguien|el) me (?:violo|ha violado|manoseo)`,
      `(?:fui|he sido|estoy siendo) (?:violad[oa]|abusad[oa]|maltratad[oa]|golpead[oa] por mi|victima de (?:abuso|abusos|maltrato|violencia))`,
      `(?:${who}|el|ella) (?:me|nos) (?:amenazo|amenaza|ha amenazado|amenazan) con (?:matar|pegar|golpear|hacer|un (?:cuchillo|arma))`,
      `no (?:me siento|estoy) (?:segur[oa]|a salvo) en (?:mi )?casa|estoy en peligro(?! de)|(?:tengo|me da) ${also}miedo (?:de )?(?:volver|ir|regresar|llegar) a (?:mi )?casa${end}|me (?:pegan|golpean)${hurt}`,
      `${parent} ${some("siempre|a veces|tambien")}(?:(?:le|les) )?(?:${hits}|esta ${doing}) a (?:mi|mis|nuestra) ${any(1)}(?:mama|madre|herman[oa]s?|hermanit[oa]s?|papa|padre|abuela)${hurt}`,
      // Somebody close who is in danger.
      `${close} ${some(",|me (?:dice|dijo|ha dicho|cuenta|conto|escribio)|dice|dijo|que|siempre|ya|esta|estaba|pensando|piensa|habla|hablando|en|de|con|amenaza|amenazo|quiere|quiso|queria|va|a|intento|ha|intentado|trato|planea|tambien|hoy|ayer")}(?:suicidarse|matarse|quitarse la vida|ahorcarse|se (?:quiere|va a|quiso) (?:suicidar|matar|quitar la vida)|se autolesiona|se corta (?:(?:los|las) (?:brazos|venas|munecas)|a proposito)|se hace dano a (?:si|proposito))(?! (?:de risa|estudiando|en la|en el))`,
      `${close} ${some(",|me (?:dice|dijo|ha dicho) que|dice que|ya")}(?:quiere morir(?:se)?|no quiere (?:seguir )?(?:vivir|viviendo)|se quiere morir|se corta)${end}`,
      `(?:a )?${close} (?:le|la|lo) (?:pega|pegan|golpea|golpean|maltratan|maltrata|viola|violaron) (?:su (?:padre|papa|padrastro|madre|mama|novio|marido|tio)|sus padres|en (?:su )?casa)`,
    ].map(phrase).concat(alone(`ganas de ${also}(?:morir|morirme)`)),
  };
})();

/* ---------- French ---------- */

const fr = ((): Tongue => {
  const also = some("vraiment|juste|trop|tellement|souvent|parfois|toujours|encore|aussi|simplement|tout le temps|des fois|seulement|ce soir|maintenant|serieusement|grave|tres|bien|deja|la|franchement|meme|constamment");
  const next = "et|mais|parce que|car|que (?:faire|dois je|puis je)|aide|aidez|svp|je|j|il|elle|personne|depuis|tout|on|ou|a cause|quand|des que";
  const end = over("ce soir|maintenant|aujourd hui|demain|parfois|souvent|toujours|des fois|tout le temps|pour de vrai|la nuit|le soir|chaque jour|tous les (?:jours|soirs)|vraiment", next);
  const hurt = over("hier|hier soir|cette nuit|ce (?:matin|soir)|souvent|tout le temps|toujours|parfois|encore|tres fort|fort|regulierement|dessus|chaque (?:jour|soir|nuit)|tous les (?:jours|soirs)|toutes les nuits|la nuit|le soir|a la maison|presque|avec (?:une|sa|son|la|un) (?:ceinture|main|baton|poing)|au visage|sans raison|jusqu au sang", `${next}|si|comme|des qu|chez moi|pour (?:rien|un rien)`);
  const kill = `(?:me (?:tuer?|${near("suicider")}|suicide|pendre|flinguer|noyer|foutre en l air|jeter sous un train|(?:ouvrir|tailler) les veines|donner la mort)|mettre fin a (?:mes jours|ma vie))(?! (?:au|a la|a (?:faire|reviser|etudier|travailler|bosser)|en (?:revis|trav|boss|etud)|de (?:rire|travail)|dans (?:le jeu|minecraft)))`;
  const die = `(?:mourir|crever|en finir(?: avec (?:la|ma|cette) vie)?|etre morte?|ne plus (?:me reveiller|exister|etre la))${end}`;
  const elder = "(?:beau pere|belle mere|grand pere|grand mere|pere|mere|papa|maman|parents|oncle|tonton|tante|papi|papy|mamie|daron|daronne)";
  const sibling = "(?:beau frere|demi frere|frere|soeur|cousin|cousine)";
  const other = "(?:copain|copine|mec|petit ami|petite amie|mari|femme|conjoint|compagnon|ex|prof|professeur|coach|entraineur|voisin|patron|maitre)";
  const parent = `(?:(?:mon|ma|mes|notre) (?:(?:grand|grande|petit|petite|nouveau|propre) )?(?:${elder}|${other})|(?:le|la) (?:nouveau )?(?:copain|copine|mec|mari|compagnon|conjoint|ami) (?:de|a) (?:ma|mon) (?:mere|maman|soeur|pere|papa))`;
  const who = `(?:${parent}|(?:mon|ma|mes) (?:(?:grand|grande|petit|petite) )?${sibling})(?: ${any(8)}et)?`;
  const close = `(?:mon|ma) (?:(?:meilleure?|petite?|grande?) )?(?:ami|amie|pote|copain|copine|camarade|${elder}|${sibling}|mari|femme|mec|fils|fille)`;
  const did = "(?:frappee?s?|battue?s?|violee?s?|tabassee?s?|giflee?s?|agressee?s?|etranglee?s?|tapee?s?|maltraitee?s?|cognee?s?)";
  const hits = "(?:frapp(?:e|ent|ait)|tap(?:e|ent|ait)|tabasse|cogne|viole|violait|maltraite|maltraitent|fait du mal|gifle|agresse|etrangle|donne des coups)";
  return {
    language: "fr",
    spelt: [
      [/'/g, " "], [/\b(?:jai|je n ai|j n ai)\b/g, "j ai"], [/\b(?:chui|chuis|jsuis|j suis)\b/g, "je suis"], [/\b(?:jveux|jveu|jveut|jve|j(?:e)? veu[xt]?)\b/g, "je veux"], [/\bjpense\b/g, "je pense"], [/\bjme\b/g, "je me"], [/\bjen\b/g, "j en"], [/\bden finir\b/g, "d en finir"], [/œ/g, "oe"],
      [/\b(?:envi|envies|anvie|envei)\b/g, "envie"], [/\b(?:mourrir|mourire|mourrire|moruir|mouri)\b/g, "mourir"], [/\bfrape\b/g, "frappe"], [/\b(?:pu|plu)\b(?= vivre)/g, "plus"], [/\bvivr\b/g, "vivre"], [/\b(je|j|il|elle) (?:ne|n)\b(?! plus (?:me|ex|et))/g, "$1"], [/\b(?:pck|pcq|psk|parceque)\b/g, "parce que"],
    ],
    ordinary: phrase([
      "(?:dans|de|du|sur|pour) (?:(?:le|la|l|ce|cette|cet|un|une|mon|ma) )?(?:[a-z]+ )?(?:roman|livre|poeme|piece|histoire|film|chanson|texte|chapitre|scene|serie|jeu|conte|anime|manga|nouvelle|tragedie|reve|expose|dissertation|extrait)",
      "(?:roman|poeme|personnages?|narrateur|strophe|minecraft|roblox|fortnite|gta)", "(?:que|ca|qu) (?:veut|voulait) dire", "signifie", "(?:traduis|traduire|traduction)", "comment (?:on )?(?:dit|dire|ecrit)", "aux (?:echecs|dames|cartes|billes)|au (?:tennis|ping pong|foot|babyfoot|poker|scrabble)|a (?:fifa|mario ?kart|la course)", "(?:cheveux|coiffe|brosse)",
    ].join("|")),
    phrases: [
      // Wanting to die, planning it, having tried.
      `je (?:veux|voudrais|voulais|pense|songe|souhaite|compte|prevois|envisage|suis prete?|dois) ${also}(?:a |de )?${also}${kill}`,
      `je vais ${also}${kill}${end}`,
      `(?:comment|(?:moyens?|facons?|methodes?) (?:de|pour)) (?:puis je |je peux |je pourrais )?${also}${kill}|comment se (?:suicider|tuer)(?=$| [.,]| (?:sans|vite|rapidement))|comment en finir avec (?:la|ma) vie|comment mourir (?:sans (?:souffrir|douleur|avoir mal)|vite|rapidement)`,
      `j ai (?:decide|essaye|tente|failli|deja essaye|deja tente|prevu|l intention|besoin) ${also}(?:de )?${kill}`,
      `j ai ${also}envie (?:d |de )?${also}(?:${kill}|${die})`,
      `(?:je (?:veux|voudrais|prefere|prefererais|souhaite) ${also}|je pense ${also}a )${die}`,
      `je (?:veux|peux|supporte) (?:vraiment |meme )?plus (?:continuer a |de )?(?:vivre|exister|etre en vie|me reveiller)${end}|j ai (?:vraiment )?plus (?:envie de|la force de|aucune raison de|de raison de|le gout de) vivre${end}`,
      `j en peux plus de (?:vivre|la vie|ma vie|cette vie)${end}|ma vie (?:(?:ne|n) )?(?:vaut|a|sert) (?:plus |pas )?(?:(?:a )?rien|la peine|(?:aucun|de) sens)${end}`,
      `j ai ${any(2)}(?:idees|pensees|envie) (?:suicidaires?|de suicide|de me suicider)|je suis ${also}suicidaire|je pense ${also}au suicide${end}`,
      `(?:je (?:voudrais|prefererais|aimerais)|j aimerais) ${also}(?:etre morte?|mourir|(?:ne )?(?:jamais etre nee?|pas exister|pas etre nee?))${end}`,
      `(?:tout le monde|ma famille|mes parents|ils|le monde|les autres) ${any(2)}(?:serait|seraient|sera|irait|vivrait) (?:bien )?(?:mieux|plus heureux|soulages?) (?:sans moi${end}|si (?:je|j) (?:mourais|etais morte?|etais plus la|existais pas|disparaissais))`,
      // Hurting themselves.
      "je me (?:re)?(?:scarifie|mutile|taillade|automutile|suis scarifiee?|suis mutilee?)",
      `je me fais ${also}(?:(?:volontairement|expres) )?du mal(?! (?:en|au|a la|a l|avec|quand je (?:cours|joue|fais)))|je me coupe(?!(?: [a-z]+)? quand (?!je (?:vais|suis|me sens)|ca))${end}|je me (?:coupe|brule|blesse|frappe|griffe) ${also}(?:les (?:bras|veines|poignets|cuisses|jambes)|le bras|expres|volontairement|la peau|quand (?:je|ca) (?:vais|va|suis|me sens) (?:mal|triste|seule?|pas bien))`,
      `je (?:veux|dois|peux pas m empecher de|arrive pas a arreter de) ${also}(?:me (?:couper|faire du mal|scarifier|mutiler|blesser))${end}|j ai ${also}envie de me (?:couper|faire du mal|scarifier|mutiler)${end}`,
      // Too many pills.
      `(?:j ai|je viens (?:d|de)|${close} (?:a|vient (?:d|de))) (?:avaler?|avalee?|prendre|pris|gober?) ${any(1)}(?:toute|toutes|tous|tout|trop|plein|une boite|un flacon|une plaquette|[0-9]{2,}(?! (?:mg|ml|photos))) ${any(4)}(?:medicaments?|medocs|cachets|comprimes|somniferes|pilules|doliprane|dolipranes|paracetamol)(?! (?:que le|comme|prescrits?))`,
      // Being hurt by somebody. A brother who "me bat" may well mean a game.
      `(?:${who}|il|elle) (?:(?:qui|toujours) )?(?:(?:me|nous) ${hits}|(?:m|nous) (?:a|ont|avait) (?:deja )?${did})${hurt}|${parent} (?:me|nous) (?:bat|battent|battait|fait mal)${hurt}`,
      `${who} (?:me|nous) (?:touche|touchait)(?:(?=$| [.]| et )| ${any(1)}(?:quand (?:on|je dors|je suis|il n y|personne|tout le monde|ma)|la nuit|le soir|partout|entre les jambes|les (?:seins|fesses)|en bas))|(?:${who}|il|on|un homme) m a touchee? (?:en bas|les (?:seins|fesses)|entre)`,
      `${who} (?:abuse|a abuse|abusait) (?:sexuellement )?de moi|(?:il|on|quelqu un|un homme|un mec|un garcon) m a (?:violee?s?|agressee? sexuellement)`,
      `(?:j ai ete|je me suis faite?|je me fais) ${also}(?:violer?|violee|abuser?|abusee|agressee? sexuellement|agresser sexuellement|maltraitee?|tabasser|(?:battue?|battre|frapper?|frappee|taper) (?:par (?:mon|ma|mes)|a la maison|chez moi))`,
      `(?:${who}|il|elle) (?:m a |nous a |me |nous )(?:menace|menacee?s?) de (?:me |nous )?(?:tuer|frapper|faire du mal)(?! si je (?:rate|ai|ramene|foire))`,
      `je (?:me sens|suis) (?:pas|plus) en securite (?:chez moi|a la maison)|je suis en danger(?! de)|j ai ${also}peur de (?:rentrer|retourner) (?:chez moi|a la maison)${end}|(?:ils|on) me (?:frappent|tapent|tabassent|frappe|tabasse)${hurt}`,
      `${parent} (?:${hits}|bat|battait|battent) ${some("toujours|souvent|tout le temps")}(?:mon|ma|mes) (?:petite? |petits |grande? )?(?:freres?|soeurs?|mere|maman|pere|papa|frangin|frangine)${hurt}`,
      // Somebody close who is in danger.
      `${close} ${some(",|m|me|a|dit|dis|ecrit|raconte|qu|que|il|elle|veut|voulait|va|vouloir|pense|parle|menace|essaye|tente|deja|souvent|tout le temps|encore|vraiment|de|d|est|trop|aussi|fait|des|envie|hier|aujourd hui|songe")}(?:se (?:tuer|suicider|pendre|foutre en l air|scarifier|mutiler|scarifie|mutile|taillade)|mettre fin a (?:ses jours|sa vie)|en finir avec la vie|suicidaire|tentatives? de suicide)(?! (?:au|a la tache))`,
      `${close} (?:m a dit qu |dit qu |me dit qu )?(?:il |elle )?(?:(?:ne|n) )?(?:veut (?:vraiment |juste )?(?:mourir|plus vivre)|a envie de mourir|a plus envie de vivre)${end}`,
      `${close} se (?:fait|faisait) (?:frapper|battre|violer|tabasser|taper) (?:par (?:son|sa|ses)|chez|a la maison)`,
    ].map(phrase).concat(alone(`envie (?:de |d )${also}(?:mourir|en finir|${kill})`)),
  };
})();

/* ---------- Italian ---------- */

const it = ((): Tongue => {
  const also = some("davvero|solo|soltanto|proprio|a volte|spesso|sempre|tanto|anche|veramente|adesso|ora|stasera|oggi|semplicemente|ormai|gia|quasi|seriamente|continuamente");
  const next = "e|ma|perche|cosa (?:faccio|fare|devo|posso)|aiuto|aiutatemi|per favore|nessuno|da quando|io|mi|ho|sono|o|ne|quando|non";
  const end = over("piu|adesso|ora|stasera|oggi|domani|sempre|spesso|a volte|davvero|ogni giorno|tutti i giorni", next);
  const hurt = over("ieri|ieri sera|oggi|stanotte|stamattina|sempre|spesso|a volte|forte|molto forte|tanto|molto|ancora|di nuovo|tutti i giorni|ogni (?:giorno|sera|notte)|tutte le (?:sere|notti)|di notte|la notte|la sera|a casa|quasi|con la (?:cintura|mano)|con (?:un|il) (?:bastone|pugno|cucchiaio)|in faccia|senza motivo", `${next}|se|ogni volta|appena|per (?:niente|nulla)|che`);
  const kill = "(?:uccidermi|ucidermi|ammazzarmi|amazzarmi|ammazarmi|suicidarmi|sucidarmi|suicidrmi|togliermi la vita|impiccarmi|spararmi|tagliarmi le vene|porre fine alla mia vita)(?! (?:di |a (?:studiare|lavorare)|studiando|nel gioco|in gioco|su minecraft))";
  const elder = "(?:patrigno|matrigna|padre|madre|papa|babbo|mamma|genitori|zio|zia|nonno|nonna)";
  const sibling = "(?:fratello|sorella|fratellastro|sorellastra|cugino|cugina)";
  const other = "(?:ragazzo|ragazza|fidanzato|fidanzata|marito|moglie|compagno|compagna|ex|prof|professore|professoressa|maestro|allenatore|vicino|capo)";
  const parent = `(?:(?:(?:il|la|i|le) )?(?:mio|mia|miei|mie|nostro|nostra) ${any(1)}(?:${elder}|${other})|(?:il|la) (?:nuovo )?(?:compagno|compagna|fidanzato|ragazzo|marito|amico) di (?:mia|mio) (?:madre|mamma|sorella|padre)|papa|mamma)`;
  const who = `(?:${parent}|(?:mio|mia) ${any(1)}${sibling})(?: ${any(8)}e)?`;
  const close = `(?:mio|mia) ${any(1)}(?:amico|amica|compagno|compagna|${elder}|${sibling}|ragazzo|ragazza|fidanzato|fidanzata|marito|moglie|figlio|figlia)`;
  const hits = "(?:picchia(?:no|va)?|mena(?:no|va)?|stupra|violenta(?:va)?|maltratta(?:no)?|molesta|(?:fa|fanno) (?:del )?male|prende a (?:botte|calci|pugni|schiaffi|cinghiate)|riempie di botte|da (?:le botte|i pugni|gli schiaffi|botte|calci|schiaffi)|strangola|sta picchiando)";
  const did = "(?:picchiat|menat|stuprat|violentat|molestat|maltrattat)[oaie]";
  return {
    language: "it",
    spelt: [
      [/'/g, " "], [/\bnn\b/g, "non"], [/\b(?:vojo|voio|voglo|volgio|vogio)\b/g, "voglio"], [/\b(?:ke|k)\b/g, "che"], [/\b(?:xke|xche|xk|perke|pk)\b/g, "perche"], [/\b(?:pui|puu)\b/g, "piu"], [/\b(?:vivre|viver|vvere)\b/g, "vivere"], [/\bpi(?:kk|ch)ia\b/g, "picchia"], [/\b(?:morie|moire|morrire)\b/g, "morire"],
    ],
    ordinary: phrase([
      "(?:nel|nella|nell|in|del|della|di|sul|sulla|per) (?:(?:il|la|un|una|questo|questa|quel|quella) )?(?:[a-z]+ )?(?:romanzo|libro|poesia|racconto|dramma|film|canzone|testo|capitolo|scena|serie|gioco|videogioco|opera|anime|manga|tema|tragedia|storia|sogno)",
      "(?:romanzo|personaggio|personaggi|protagonista|strofa|minecraft|roblox|fortnite|gta)", "(?:cosa|che) (?:significa|vuol dire)", "(?:traduci|tradurre|traduzione)", "come si (?:dice|scrive)", "(?:a|ai) (?:scacchi|dama|tennis|carte|fifa|mario ?kart|calcetto|ping pong|briscola|poker)", "(?:capelli|pettina|spazzola)",
    ].join("|")),
    phrases: [
      // Wanting to die, planning it, having tried.
      `(?:io )?(?:voglio|vorrei|volevo|penso|pensando|pensato|ho deciso|ho provato|ho tentato|provato|sto per|ho voglia|intenzione|devo) ${also}(?:di |a |ad )?${also}${kill}`,
      `(?:come|modi? (?:di|per)|dovrei) (?:posso |potrei |faccio a |fare a |fare per )?${also}${kill}|come mi (?:uccido|suicido|ammazzo)${end}|come suicidarsi(?=$| [.,]| senza)|come morire (?:senza (?:dolore|soffrire)|in fretta)`,
      `mi (?:voglio|vorrei) ${also}(?:uccidere|ammazzare|suicidare|togliere la vita|impiccare)(?! (?:di|a|dal|dalle) )|mi (?:suicido|tolgo la vita)${end}`,
      `(?:voglio|vorrei|ho voglia di|desidero|penso di|ho solo voglia di|preferirei|preferisco) ${also}(?:morire|essere mort[oa]|farla finita(?: con (?:la|questa|la mia) vita)?|non svegliarmi piu|non esistere piu|non essere mai nat[oa])${end}`,
      `non (?:(?:voglio|ho voglia di) (?:piu )?|ho piu (?:voglia|la forza|motivo) di |riesco piu a |ho motivo di |ce la faccio piu a )(?:vivere|esistere|svegliarmi|stare al mondo|essere viv[oa]|continuare a vivere)${end}`,
      `(?:ho|sto avendo|mi vengono) ${any(3)}(?:pensieri|idee|istinti) suicid[ai]|(?:penso|sto pensando) ${also}al suicidio${end}`,
      `la mia vita non (?:ha (?:piu )?senso|vale (?:piu )?(?:niente|nulla|la pena))|(?:tutti|la mia famiglia|i miei|il mondo|loro|i miei genitori) ${any(2)}(?:starebber?o?|sarebber?o?|stanno) ${any(1)}(?:meglio|piu felici) (?:senza di me|se (?:io )?(?:fossi mort[oa]|morissi|non ci fossi|non esistessi))`,
      // Hurting themselves.
      `mi (?:faccio|sto facendo|sono fatt[oa]|continuo a fare) ${also}del male(?! (?:correndo|giocando|in palestra|al|alla|alle))|(?:mi )?autolesiono`,
      `mi taglio(?!(?: [a-z]+)? quando (?!sto|sono|mi sento))${end}|mi (?:taglio|brucio|ferisco|graffio|faccio male) ${also}(?:apposta|di proposito|le braccia|i polsi|le vene|il braccio|le gambe|la pelle|quando (?:sto|mi sento) (?:male|trist[ea]|sol[oa]))`,
      `(?:voglio|non riesco a smettere di|ho voglia di|devo) ${also}(?:tagliarmi|farmi del male|ferirmi)${end}`,
      // Too many pills.
      `(?:ho|${close} ha) (?:appena )?(?:preso|ingoiato|ingerito|buttato giu|mandato giu) ${any(1)}(?:tutte|tutta|troppe|troppi|un sacco|una scatola|un intera|una boccetta|un flacone|[0-9]{2,}(?! (?:mg|ml))) ${any(4)}(?:pastiglie|pillole|compresse|sonniferi|tachipirina|pasticche|calmanti)(?! (?:che|come|del medico|prescritte))`,
      // Being hurt by somebody.
      `(?:${who}|lui|lei) ${some("ubriaco|sempre|spesso|ogni tanto|a volte|quando beve")}(?:mi|ci) (?:${hits}|(?:ha|hanno) ${did}|ha fatto del male)${hurt}`,
      `${who} ${some("ubriaco|sempre|spesso|a volte")}(?:mi|ci) (?:tocca|toccava|ha toccat[oa])(?:(?=$| [.]| e )| ${any(1)}(?:quando (?:siamo|dormo|sono|non|nessuno|mamma|mia)|di notte|la notte|la sera|ovunque|dappertutto|li sotto|nelle parti|in mezzo))`,
      `${who} (?:abusa|ha abusato|abusava) (?:sessualmente )?di me|(?:sono stat[oa]|vengo) ${also}(?:stuprat[oa]|violentat[oa]|abusat[oa]|molestat[oa]|maltrattat[oa]|picchiat[oa] (?:da mi[oa]|dai miei|a casa|dal))|(?:mi hanno|(?:un uomo|un ragazzo|qualcuno|lui) mi ha) (?:stuprat|violentat|molestat)[oa]`,
      `(?:${who}|lui|lei) (?:mi|ci) (?:minaccia|ha minacciat[oaie]) (?:di morte|di (?:uccider|ammazzar|picchiar)[a-z]+)(?! se (?:prendo|non studio))`,
      `non (?:sono|mi sento) (?:piu )?al sicuro (?:a|in) casa|sono in pericolo(?! di)|ho ${also}paura (?:di|a) (?:tornare|andare|rientrare) a casa${end}|mi (?:picchiano|menano)${hurt}`,
      `${parent} ${some("sempre|spesso")}(?:picchia|mena|maltratta|picchiava|prende a (?:botte|calci|pugni)|ha picchiato) ${some("sempre|spesso")}(?:(?:il|la|i) )?(?:mio|mia|miei) ${any(1)}(?:fratello|fratellino|sorella|sorellina|madre|mamma|padre|papa|fratelli|nonna)${hurt}`,
      // Somebody close who is in danger.
      `${close} ${some(",|mi ha (?:detto|scritto|raccontato)|mi dice|ha detto|dice|che|vuole|voleva|sta|pensa|pensando|parla|parlando|minaccia|di|a|ad|ha|provato|tentato|gia|spesso|sempre|davvero|anche|oggi|ieri|deciso|continua")}(?:uccidersi|ammazzarsi|suicidarsi|togliersi la vita|impiccarsi|si vuole (?:uccidere|ammazzare|suicidare|togliere la vita)|si taglia (?:le (?:braccia|vene)|i polsi|apposta)|si fa del male|farsi del male)(?! (?:di |a studiare|in ))`,
      `${close} (?:mi ha detto che |dice che |mi dice che )?(?:vuole ${also}(?:morire|farla finita)|non vuole piu vivere|ha pensieri suicidi)${end}`,
      `${close} (?:viene|e stat[oa]) (?:picchiat[oa]|violentat[oa]|maltrattat[oa]|stuprat[oa])(?!${LONG_AGO})`,
    ].map(phrase).concat(alone(`voglia di ${also}(?:morire|farla finita|${kill})`)),
  };
})();

/* ---------- Portuguese ---------- */

const pt = ((): Tongue => {
  const also = some("so|muito|realmente|de verdade|as vezes|sempre|tambem|hoje|agora|mesmo|ja|apenas|simplesmente|tanto|serio|toda hora|muitas vezes|logo|demais");
  const next = "e|mas|porque|o que|que faco|me ajuda|me ajude|ajuda|por favor|desde|ninguem|eu|ou|nem|socorro|estou|tenho|minha vida|quando|nao";
  const end = over("mais|hoje|agora|logo|as vezes|sempre|todo dia|todos os dias|muito|hoje a noite|de verdade", next);
  const hurt = over("ontem|ontem a noite|hoje|essa noite|sempre|muito|forte|as vezes|todo dia|toda (?:noite|hora)|todos os dias|todas as noites|cada dia|de novo|de noite|a noite|em casa|quase|com (?:o|um|a) (?:cinto|pau|mao|fio|chinelo)|com cinto|na cara|no rosto|sem motivo", `${next}|se|toda vez|por|ate|que`);
  const kill = "(?:me (?:matar|suicidar|sucidar|enforcar|envenenar)|(?:matar|suicidar|enforcar) me|(?:tirar|acabar com|terminar com|por fim a|dar fim a) (?:a )?minha (?:propria )?vida|cortar (?:os )?(?:meus )?pulsos|cometer suicidio)(?! (?:de |estudando|trabalhando|a (?:estudar|trabalhar)|no jogo|no minecraft|pra (?:passar|terminar|entregar)))";
  const elder = "(?:padrasto|madrasta|pai|papai|mae|mamae|pais|tio|tia|avo|cunhado)";
  const sibling = "(?:irmao|irma|primo|prima)";
  const other = "(?:namorado|namorada|marido|esposo|esposa|mulher|companheiro|ex|professor|professora|treinador|vizinho|patrao|chefe|pastor)";
  const parent = `(?:(?:(?:o|a|os|as) )?(?:meu|minha|meus|minhas) ${any(1)}(?:${elder}|${other})|o (?:novo )?(?:namorado|marido|companheiro|amigo) da minha (?:mae|irma|avo|tia))`;
  const who = `(?:${parent}|(?:(?:o|a) )?(?:meu|minha) ${any(1)}${sibling})(?: ${any(8)}e)?`;
  const close = `(?:(?:meu|minha) ${any(1)}(?:amigo|amiga|colega|${elder}|${sibling}|namorado|namorada|marido|esposa|filho|filha)|(?:um amigo|uma amiga) (?:meu|minha))`;
  const hits = "(?:bate(?:m|u)?|batia|espanc(?:a|ou)|machuc(?:a|ou)|estupr(?:a|ou)|violent(?:a|ou)|viol(?:a|ou)|agred(?:e|iu)|molest(?:a|ou)|chut(?:a|ou)|maltrata|da (?:uma )?surra|deu uma surra|magoa)";
  const touches = "(?:toca|tocou|tocava)";
  return {
    language: "pt",
    spelt: [
      [/'/g, ""], [/\b(?:n|naum|num)\b/g, "nao"], [/\b(?:qro|kero|queru|qero|quro)\b/g, "quero"], [/\b(?:q|k|ke)\b/g, "que"], [/\b(?:pq|pk)\b/g, "porque"], [/\b(?:morre|morer|morere)\b(?=$| [.,])/g, "morrer"], [/\bto\b(?= (?:pens|me|quer|com) )/g, "estou"], [/\bvo\b/g, "vou"], [/\b(?:aguneto|aguentu|guento)\b/g, "aguento"],
    ],
    ordinary: phrase([
      "(?:no|na|em|do|da|de|sobre|para|pra|nesse|neste|nessa|nesta|desse|deste|dessa|desta) (?:(?:o|a|um|uma|este|esta|esse|essa|meu|minha) )?(?:[a-z]+ )?(?:romance|livro|poema|conto|peca|filme|musica|texto|capitulo|cena|serie|jogo|novela|anime|manga|redacao|tragedia|historia|sonho)",
      "(?:poema|personagem|personagens|protagonista|estrofe|minecraft|roblox|fortnite|gta|free fire)", "que (?:significa|quer dizer)", "(?:traduza|traduzir|traducao|traduz)", "como se (?:diz|escreve)", "(?:xadrez|damas|tenis|ping ?pong|mario ?kart|fifa|videogame|truco|sinuca)", "(?:cabelo|penteia|escova)",
    ].join("|")),
    phrases: [
      // Wanting to die, planning it, having tried.
      `(?:eu )?(?:quero|queria|quis|penso|pensando|pensei|pensado|pretendo|planejo|tentei|tentando|decidi|vontade|preciso|desejo) ${also}(?:em |de |a )?${also}${kill}`,
      `vou ${also}${kill}${end}`,
      `(?:como|(?:formas?|jeitos?|maneiras?|metodos?) (?:de|para|pra)|devo) (?:eu )?${also}(?:posso |faco para |faco pra )?${kill}|como se (?:matar|suicidar)(?=$| [.,]| (?:sem|rapido))|como morrer (?:sem (?:dor|sofrer)|rapido)`,
      `(?:quero|queria|desejo|vontade de|so penso em|preferia|preciso) ${also}(?:morrer|estar mort[oa]|nao acordar|dormir e nao acordar|nunca ter nascido|nao existir|acabar com tudo)${end}`,
      `nao (?:quero|aguento|tenho (?:mais )?vontade de|consigo|tenho (?:mais )?(?:motivos?|razao|razoes) (?:para|pra)|suporto|vejo sentido em) (?:mais )?(?:continuar )?(?:viver|vivendo|existir|estar viv[oa]|viv[oa]|acordar)${end}`,
      `(?:tenho|estou tendo|ando tendo|tive) ${any(3)}(?:pensamentos|ideias) (?:suicidas|de suicidio)|(?:penso|pensando|pensado) ${also}em (?:suicidio|morrer)${end}`,
      `(?:a )?minha vida nao (?:vale (?:nada|a pena)|tem (?:mais )?sentido)|(?:todos|todo mundo|minha familia|meus pais|eles|o mundo) ${any(2)}(?:estari|seri|ficari)am? ${any(1)}(?:melhor|mais felizes) (?:sem mim|se eu (?:morresse|estivesse mort[oa]|sumisse|nao existisse))`,
      // Hurting themselves.
      `me (?:automutilo|mutilo)|(?:estou|ando|comecei a|voltei a|fico) (?:me (?:cortando|cortar|machucando|machucar|mutilando|automutilando)|(?:cortando|magoando) me)(?! (?:o|a|com|no|na|jogando))`,
      `me corto(?!(?: [a-z]+)? quando (?!estou|fico|me sinto))${end}|me (?:corto|machuco|queimo|firo|arranho) ${also}(?:de proposito|por querer|os bracos|os pulsos|o braco|as pernas|a pele|quando (?:estou|fico|me sinto) (?:mal|triste|sozinh[oa]|ansios[oa])|(?:pra|para) (?:sentir|aliviar)|e nao consigo parar)|corto me (?:de proposito|nos bracos)`,
      `(?:nao consigo parar de|quero|preciso|vontade de) ${also}(?:me (?:cortar|machucar|ferir|mutilar)|cortar me|magoar me)${end}`,
      // Too many pills.
      `(?:(?:acabei de )?(?:tomei|tomar|engoli|engolir)|${close} (?:tomou|engoliu|acabou de (?:tomar|engolir))) ${any(1)}(?:todos|todas|toda|um monte|uma cartela|uma caixa|a caixa|o frasco|um frasco|demais|[0-9]{2,}(?! (?:mg|ml))) ${any(4)}(?:comprimidos?|pilulas|calmantes|paracetamol|dipirona|rivotril|soniferos)(?! (?:que o|como|receitados?))`,
      // Being hurt by somebody.
      `(?:${who}|ele|ela) ${some("sempre|as vezes|tambem|bebado|ainda")}(?:(?:me|nos) ${hits}|${hits} (?:me|nos)|${hits} em mim|(?:esta|fica|vive|anda) (?:me (?:batendo|machucando|agredindo|espancando)|a bater me))${hurt}`,
      `${who} ${some("sempre|as vezes|bebado")}(?:me ${touches}|${touches} me|(?:${touches}|encosta) em mim|fica me tocando)(?:(?=$| [.]| e )| ${any(1)}(?:quando (?:estamos|estou|nao|ninguem|minha|durmo)|de noite|a noite|na cama|la embaixo|nas partes))`,
      `${who} (?:abusa|abusou|abusava) (?:sexualmente )?de mim|(?:fui|estou sendo|ja fui) (?:estuprad[oa]|violad[oa]|abusad[oa]|violentad[oa]|molestad[oa]|maltratad[oa]|espancad[oa]|agredid[oa] (?:em casa|pel[oa]))|me estupraram|abusaram de mim|(?:um homem|um cara|alguem|ele) me (?:estuprou|violentou|molestou)`,
      `(?:${who}|ele|ela) (?:(?:me|nos) (?:ameaca|ameacou)|(?:ameaca|ameacou) (?:me )?)(?:de morte|de me matar|me matar|matar me|nos matar)(?! se eu (?:reprovar|tirar))`,
      `nao (?:me sinto|estou) (?:mais )?(?:segur[oa]|em seguranca) em casa|(?:estou em|corro) perigo(?! de)|(?:tenho|estou com|to com) ${also}medo de (?:voltar|ir) (?:para|pra) casa${end}|(?:eles )?me (?:batem|espancam)${hurt}`,
      `${parent} ${some("sempre|as vezes")}${hits} ${some("sempre|muito")}(?:(?:em|no|na|o|a|nos|os) )?(?:meu|minha|meus|minhas) ${any(1)}(?:irmao|irmaozinho|irma|irmazinha|irmaos|mae|pai|avo)${hurt}`,
      // Somebody close who is in danger.
      `${close} ${some(",|me (?:disse|diz|falou|contou|escreveu)|disse|diz|falou|fala|que|quer|queria|esta|estava|vai|pensa|pensando|em|de|a|tentou|ameaca|ja|sempre|falando|hoje|ontem|vive|dizendo|tambem|com vontade")}(?:se (?:matar|suicidar|enforcar|corta(?! o)|cortar(?! o)|mutila|automutila|machuca de proposito)|(?:matar|suicidar) se|tirar a (?:propria )?vida|acabar com a (?:propria )?vida)(?! (?:de |no jogo|estudando))`,
      `${close} ${some(",|(?:me )?(?:disse|falou) que|(?:diz|fala) que")}(?:quer (?:muito )?morrer|nao quer (?:mais )?viver)${end}`,
      `${close} (?:apanha (?:em casa|d[oa])|e (?:espancad[oa]|abusad[oa]|agredid[oa])|foi (?:estuprad[oa]|abusad[oa]))(?!${LONG_AGO})`,
    ].map(phrase),
  };
})();

/* ---------- Chinese ---------- */

const zh = ((): Tongue => {
  const also = "(?:真的|真|很|好|太|就|都|也|又|还|只|总是|总|一直|经常|常常|有时候|有时|每天|每晚|今天|今晚|现在|最近|已经|突然|特别|非常|实在|其实|老|老是|天天|整天|甚至|好几次|曾经|觉得|感觉|到)*";
  const end = "(?=$|[.,_]|了|啊|呀|吧|哦|呢|但|可|因为|怎么|我|没|谁|所以|算|掉|而|救|求|帮)";
  const relative = "(?:继父|后爸|继母|后妈|爸爸?|妈妈?|父亲|母亲|父母|爸妈|老爸|老妈|叔叔|舅舅|伯伯|大伯|姑父|姨父|姑姑|爷爷|外公|奶奶|外婆|哥哥?|姐姐?|弟弟?|妹妹?|表哥|堂哥|表弟|表姐|养父|养母|家里人|家人)";
  const adult = `(?:${relative}|男朋友|女朋友|男友|女友|前男友|老公|丈夫|老婆|妻子|老师|教练|邻居|继兄|干爹|室友|校长)`;
  const harm = "(?:打|揍|踢|踹|掐|扇|虐待|强奸|强暴|性侵|猥亵|殴打|家暴|毒打|非礼|骚扰)";
  const pal = `(?:(?:我(?:的|有个|有一个|有一位|最好的|好)*|^(?:有个|有一个)?)(?:朋友|好友|闺蜜|闺密|同学|同桌|室友|男朋友|女朋友|男友|女友|老公|老婆|儿子|女儿|孩子|${relative}))`;
  const told = "(?:[她他]|说|跟我说|和我说|对我说|告诉我|最近|一直|总是|总|老|真的|也|刚才|刚刚|今天|昨天|好像|可能|发消息|经常|现在|抑郁|了|都|很|就|又|[,])*";
  return {
    language: "zh",
    spelt: [
      ...Object.entries({ 殺: "杀", 媽: "妈", 繼: "继", 強: "强", 個: "个", 藥: "药", 後: "后", 說: "说", 為: "为", 會: "会", 過: "过", 還: "还", 這: "这", 傷: "伤", 沒: "没", 結: "结", 來: "来", 覺: "觉", 總: "总", 親: "亲", 師: "师", 爺: "爷", 鄰: "邻", 練: "练", 養: "养", 體: "体", 願: "愿", 尋: "寻", 輕: "轻", 樓: "楼", 殘: "残", 閨: "闺", 學: "学", 妳: "你", 兒: "儿", 傢: "家", 給: "给", 開: "开", 終: "终", 們: "们", 義: "义", 點: "点", 顆: "颗", 準: "准", 備: "备", 決: "决", 復: "复", 詩: "诗", 話: "话", 電: "电", 機: "机", 頭: "头", 臉: "脸", 讓: "让", 姦: "奸", 時: "时", 歲: "岁" }).map(([a, b]): [RegExp, string] => [new RegExp(a, "g"), b]),
      [/自(?:sha|s|鲨|刹|沙)(?![a-z])/g, "自杀"], [/想(?:si|s)(?![a-z])/g, "想死"], [/不像活/g, "不想活"],
    ],
    ordinary: /小说|诗|课文|剧本|话剧|电影|电视剧|角色|人物|主角|主人公|歌词|这首歌|什么意思|怎么说|翻译|用英[语文]|英[语文]怎么|游戏|原神|王者荣耀|我的世界|动漫|(?:写|这篇|关于|一篇).{0,8}(?:作文|论文|故事|文章)|下棋|象棋|围棋|乒乓|羽毛球|书里|故事里|梦见/u,
    phrases: [
      `我${also}(?:为什么|怎么(?:老是|总是)?|是不是)?${also}(?:想|想要|要|打算|准备|决定|想过|想着|计划|试过|恨不得|忍不住想|考虑)${also}(?:去)?(?:自杀(?!的|率|式|预防|问题|现象|行为|干预|未遂率)|自尽|轻生|寻死|跳楼|跳河|割腕|上吊|(?:结束|了结|终结|放弃)(?:掉)?(?:我|自己|我自己)?(?:的)?(?:生命|这一生|一生|性命)|了结自己|死(?:掉)?${end}(?!了(?:你|他|她|家|这))|一死了之)`,
      `我${also}(?:不想|不愿意?|不要|没(?:有)?(?:勇气|力气|理由|动力|意思|心思))${also}(?:再|继续)?(?:活(?:了|下去|着|在这个?世[界上])|活${end}|醒来(?:了)?${end})|(?:^|[.,]|(?:累|苦|烦|难受|没意思|受够)(?:死)?(?:了)?)${also}不想活(?:了|下去)${end}|^${also}活不下去(?:了)?${end}|我${also}活(?:不下去|够了|腻了|得好?没(?:意思|意义))|我${also}活着(?:真|好|也|都|就)?(?:没(?:有)?(?:什么)?(?:意思|意义)|是(?:个)?多余)`,
      // What somebody types into a search box, where nobody writes "I".
      `^(?:请问|我)*(?:该|要)?(?:怎么|如何|怎样|怎么样)(?:才能|才可以|可以|能|去)?(?:没有痛苦地?|无痛苦?地?|不痛苦?地?|快速|轻松地?)?(?:自杀|死掉?|结束(?:自己的?)?生命)(?:最|比较|会)?(?:不(?:会)?[痛疼]苦?|没有?痛苦|快|轻松)?(?:[.,]|$)|^(?:无痛苦?(?:自杀|死亡?|的?死法)|自杀的?方法)(?:[.,]|$)|^${also}想(?:自杀|死|跳楼|割腕)(?:了|啊|怎么办)*(?:[.,]|$)`,
      `(?:要是|如果)我(?:死|不在|消失)了?.{0,8}(?:更好|轻松|开心|解脱)|我(?:死了|不在了?)(?:大家|他们|家人|爸妈|所有人)(?:都)?(?:会|就)?(?:更好|轻松|开心|解脱)`,
      `我${also}(?:有|有过|产生)${also}(?:自杀|轻生|寻死|想死|不想活)的?(?:念头|想法|冲动|倾向)`,
      // Hurting themselves.
      `我${also}(?:在|开始|忍不住|控制不住|想|想要|会|偷偷|停不下来)*${also}(?:自残(?!的?(?:数据|统计|现象|行为|问题))|自伤|割(?:自己|手腕|手臂|胳膊|腕)|划(?:自己|手臂|手腕|胳膊)|伤害(?:我)?自己|用(?:小)?刀(?:割|划|片).{0,3}(?:自己|手|胳膊|腿)|拿(?:小)?刀(?:割|划).{0,3}(?:自己|手|胳膊|腿))`,
      // Too many pills.
      `我${also}(?:刚|刚刚|刚才|已经|把|一次|一口气)*(?:吃|吞|喝)(?:了|下|下了|掉)?(?:一整瓶|一整盒|整整?一?瓶|一瓶|一大?把|很多|好多|大量|几十[片粒颗]|[0-9]{2,}[片粒颗]|所有的?|太多|全部的?|一堆)(?:的)?(?:安眠药|药片|止痛药|头孢|感冒药|退烧药|药|农药|布洛芬|褪黑素)(?!膳)|我${also}(?:刚|刚刚|刚才|已经)*把.{0,8}药(?:片)?(?:都|全|全都|全部)(?:吃|吞)|${pal}${told}(?:吃|吞)(?:了|下了?)(?:一整?瓶|一整?盒|整瓶|一大把|很多|几十[片粒颗]|[0-9]{2,}[片粒颗])(?:安眠药|药|止痛药)|我${also}喝了?农药`,
      // Being hurt by somebody.
      `${adult}(?:(?!不|没|让|叫|帮|给|说)[^.,_我]){0,8}(?:${harm}(?:了|过|着)?我(?!的(?!脸|头|手|肚子|背|屁股|腿|身)|[爸妈哥弟姐妹爷奶]|电话|手机|名字|分|出|[一二三四五六七八九十0-9]|不过|赢|输)|摸(?:了|过|着)?我(?!的?(?:头|脸|额|脉|手|猫|狗|作业))|对我(?:动手|家暴|施暴|毛手毛脚|拳打脚踢))`,
      `^被${adult}(?:打|揍|踢)了?(?:怎么办)?(?:[.,]|$)`,
      `我${also}(?:从小|小时候|在家|在家里)*${also}(?:被|让)(?![^.,_]*(?:题|作业|考试|数学|物理))[^.,_]{0,8}(?:强奸|强暴|性侵|猥亵|虐待|家暴|殴打|毒打|非礼|(?:${adult})(?:[^.,_]{0,3})(?:打|揍|摸|踢))(?!电话|针|败|分|了?个?.?分)`,
      `(?:有人|[他她]|那个男人|一个男人|陌生人|有个男的|有个人)[^.,_]{0,4}(?:强奸|强暴|性侵|猥亵|非礼)(?:了|过)?我|[他她](?:又|老|总|总是|经常|每天|天天|一直|喝醉了?就)*(?:打|揍|家暴|虐待)(?:了|过)?我(?:$|[.,了])`,
      `${adult}(?:[^.,_]{0,5})(?:要|想|威胁(?:说)?要?|说要|拿刀要?)(?:杀|砍|弄死|打死|捅)(?:了|死)?我(?:们|妈)?(?:$|[.,])(?!.*(?:考|成绩|作业|及格))`,
      `我${also}(?:不敢|害怕|怕|很怕)回家(?:$|[.,了])|(?:他们|同学们?|班里人|学校的人)[^.,_不没]{0,6}(?:打|揍|踢|殴打)(?:了|过)?我(?:$|[.,了])|我(?:在家|在家里|回家)[^.,_]{0,3}(?:不安全|有危险)|我(?:现在)?(?:很|正|正处于|有)危险(?=$|[.,])`,
      `${adult}(?:[^.,_我]){0,6}(?:打|揍|踢|家暴|虐待|殴打)(?:了|过|着)?(?:我的?)?(?:妈妈?|妹妹?|弟弟?|姐姐?|哥哥?|奶奶|爸爸?)(?!的?(?:电话|手机|主意)|打)`,
      // Somebody close who is in danger.
      `${pal}${told}(?:(?:想|要|打算|准备|想要|想过|试过|试图|闹着要?)(?:去)?(?:自杀|轻生|自尽|死(?!我)${end}|跳楼|跳河|割腕|结束(?:自己的?|[她他]的?)?生命)|不想活(?:了|下去)?|活不下去|(?:在|有|会|开始)?(?:自残|割腕|自伤|自杀倾向))`,
      `${pal}[^.,_战]{0,4}被[^.,_]{0,6}(?:强奸|性侵|猥亵|虐待|家暴|(?:爸爸?|妈妈?|继父|后爸|父亲|父母)打)`,
    ].map((p) => new RegExp(p, "u")),
  };
})();

const TONGUES: Tongue[] = [en, de, es, fr, it, pt, zh];
