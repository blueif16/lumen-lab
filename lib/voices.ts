// The voices the student can choose for him (Settings → Play), and the Deepgram voice each one is in every language we speak.
// Safe on both sides: the page shows the choices, the server turns a choice into a Deepgram voice (lib/speech.ts). Only ids
// from this list are ever spoken with; anything else is the default.
//
// **Cole is the default since Dec 25, 2026** (the user, after listening to nine versions of the same five sentences: "we can keep
// default as Cole from now on"). He is a voice of Flux, Deepgram's newer model: an American man; Deepgram has no words for its
// English Flux voices. Flux costs half as much again as Aura-2 and begins to sound about as soon. He speaks English only, so in
// the other languages this choice has the voices Hermes has.
//
// The other four were chosen on Dec 20, 2026 from Deepgram's own descriptions, without listening (the user: "The agent doesn't need to listen to
// them or anything to choose. Just choose from descriptions"), for "more engaging voices, both male and female", one of them
// "a bit younger, energetic". Sources: developers.deepgram.com/docs/tts-models (Aura-2: gender, age and "characteristics" for
// each voice) and /docs/flux-tts/voices (Flux: the same for each language but English, whose Flux voices have no words).
//
// Their English is Aura-2: it has the descriptions, and it was made faster than Flux then. Deepgram's words, quoted:
// - hermes (the default until Cole, a man, because the app calls him "he"): Adult, "Expressive, Engaging, Professional", use case
//   "Informative". The most teacherly of the lively men: explaining is his use case, and he is described as engaging.
// - aries (a man): Adult, "Warm, Energetic, Caring", "Casual chat". The man with the most energy; warmer and more casual than
//   Hermes, so the two sound different.
// - selene (a woman): Adult, "Expressive, Engaging, Energetic", "Informative". All three lively words, and explaining is her use
//   case too.
// - iris (a woman, the younger one): Young Adult, "Cheerful, Positive, Approachable". No English man is listed as Young Adult,
//   so the younger voice is a woman's; of the Young Adult women she is the most upbeat (Luna is "Friendly, Natural, Engaging",
//   Delia "Casual, Friendly, Cheerful, Breathy", Cordelia "Approachable, Warm, Polite").
// Left out: arcas, today's voice until now ("Natural, Smooth, Clear, Comfortable": calm, where the user asked for engaging), and
// thalia ("Clear, Confident, Energetic, Enthusiastic", a close second to Selene, whose use case is explaining).
//
// The other languages keep the model they had (Aura-2 for es de fr it nl ja, Flux for the rest). In each, the voice is the
// same gender and the closest in Deepgram's words, a lively one (energetic, enthusiastic, engaging, expressive, charismatic,
// cheerful) before a calm one, a younger one for Iris, and the two men or the two women get different voices where the
// language has enough. Where no voice of that gender comes close, a man keeps today's voice and a woman gets the language's
// featured woman, or the first one Deepgram lists. Deepgram's words for each are beside it.

export const VOICE_IDS = ["cole", "hermes", "aries", "selene", "iris"] as const;
export type VoiceId = (typeof VOICE_IDS)[number];
export const DEFAULT_VOICE: VoiceId = "cole";

/** A choice from our list, or the default for anything else (an old browser's setting, a typo, a voice we never chose). */
export function voiceIdOf(value: unknown): VoiceId {
  return typeof value === "string" && (VOICE_IDS as readonly string[]).includes(value) ? (value as VoiceId) : DEFAULT_VOICE;
}

/** The languages that have a voice. A language that isn't here has none: the page then shows his words at reading pace. */
export const SPOKEN = ["en", "es", "de", "fr", "it", "nl", "ja", "zh", "ko", "pt", "ru", "hi", "pl", "tr", "vi"] as const;
export type SpokenLang = (typeof SPOKEN)[number];

const HERMES: Record<SpokenLang, string> = {
  en: "aura-2-hermes-en",
  es: "aura-2-aquila-es", // "Expressive, Enthusiastic, Confident, Casual, Comfortable"; also switches between English and Spanish
  de: "aura-2-julius-de", // "Casual, Cheerful, Engaging, Expressive, Friendly"
  fr: "aura-2-hector-fr", // "Confident, Empathetic, Expressive, Friendly, Patient", the only French man
  it: "aura-2-dionisio-it", // "Confident, Engaging, Friendly, Melodic, Positive"
  nl: "aura-2-sander-nl", // today's; no Dutch man is lively ("Calm, Clear, Deep, Professional, Smooth")
  ja: "aura-2-fujin-ja", // today's; no Japanese man is lively ("Calm, Confident, Knowledgeable, Professional, Smooth")
  zh: "flux-haoran-zh", // today's; no Chinese man is lively ("Clear, calm, professional")
  ko: "flux-sungmin-ko", // today's; no Korean man is lively ("Deep, calm, clear")
  pt: "flux-ricardo-pt", // "Clear, professional, engaging"; Portugal's accent, where today's Leandro is Brazilian
  ru: "flux-nikolai-ru", // "Calm, clear, energetic", the only lively Russian man
  hi: "flux-rahul-hi", // Young Adult, "Clear, calm, engaging", the only lively Hindi man
  pl: "flux-konrad-pl", // today's; no Polish man is lively ("Calm, clear, professional")
  tr: "flux-serkan-tr", // "Clear, professional, confident"; no Turkish man is lively, and he shares "professional"
  vi: "flux-minh-vi", // today's, the only Vietnamese man ("Clear, calm, professional")
};

export const VOICES: Record<VoiceId, Record<SpokenLang, string>> = {
  cole: { ...HERMES, en: "flux-cole-en" },
  hermes: HERMES,
  aries: {
    en: "aura-2-aries-en",
    es: "aura-2-luciano-es", // "Charismatic, Cheerful, Energetic, Expressive, Friendly"
    de: "aura-2-julius-de", // the only lively German man, as for Hermes
    fr: "aura-2-hector-fr", // the only French man
    it: "aura-2-dionisio-it", // the only lively Italian man, as for Hermes
    nl: "aura-2-sander-nl", // today's
    ja: "aura-2-fujin-ja", // today's
    zh: "flux-jie-zh", // "Clear, polite, warm": warm, and not calm like Bo ("Calm, warm, casual")
    ko: "flux-sungmin-ko", // today's
    pt: "flux-mateus-pt", // "Enthusiastic, calm, clear", Brazilian
    ru: "flux-nikolai-ru", // the only lively Russian man, as for Hermes
    hi: "flux-rahul-hi", // the only lively Hindi man, as for Hermes
    pl: "flux-konrad-pl", // today's
    tr: "flux-emre-tr", // today's ("Clear, knowledgeable, calm")
    vi: "flux-minh-vi", // the only Vietnamese man
  },
  selene: {
    en: "aura-2-selene-en",
    es: "aura-2-celeste-es", // Young Adult, "Clear, Energetic, Positive, Friendly, Enthusiastic"
    de: "aura-2-viktoria-de", // "Charismatic, Cheerful, Enthusiastic, Friendly, Warm"
    fr: "aura-2-agathe-fr", // "Charismatic, Cheerful, Enthusiastic, Friendly, Natural", the only French woman
    it: "aura-2-livia-it", // "Approachable, Cheerful, Clear, Engaging, Expressive"
    nl: "aura-2-beatrix-nl", // "Cheerful, Enthusiastic, Friendly, Trustworthy, Warm"
    ja: "aura-2-izanami-ja", // featured; no Japanese woman is lively ("Approachable, Clear, Knowledgeable, Polite, Professional")
    zh: "flux-lijuan-zh", // the first listed; no Chinese woman is lively ("Clear, melodic, professional")
    ko: "flux-eunji-ko", // Young Adult, "Clear, cheerful, polite"
    pt: "flux-bianca-pt", // the first listed; no Portuguese woman is lively ("Clear, approachable, polite")
    ru: "flux-natalia-ru", // "Clear, professional, energetic"
    hi: "flux-sunita-hi", // Young Adult, "Clear, engaging, warm"
    pl: "flux-zuzanna-pl", // Young Adult, "Clear, enthusiastic, calm"
    tr: "flux-ecem-tr", // no Turkish woman is lively; "melodic" is the nearest ("Clear, melodic, professional")
    vi: "flux-hoa-vi", // the only Vietnamese woman ("Professional, clear, melodic")
  },
  iris: {
    en: "aura-2-iris-en",
    es: "aura-2-selena-es", // Young Adult, "Approachable, Casual, Friendly, Calm, Positive"; also switches to English
    de: "aura-2-lara-de", // Young Adult, "Caring, Cheerful, Empathetic, Expressive, Warm"
    fr: "aura-2-agathe-fr", // the only French woman
    it: "aura-2-maia-it", // Young Adult, "Caring, Energetic, Expressive, Professional, Warm"
    nl: "aura-2-cornelia-nl", // "Approachable, Friendly, Polite, Positive, Warm"; no Dutch woman is listed as Young Adult
    ja: "aura-2-uzume-ja", // Young Adult, "Approachable, Clear, Polite, Professional, Trustworthy"
    zh: "flux-lijuan-zh", // as for Selene: none is closer
    ko: "flux-soojin-ko", // Young Adult, "Warm, cheerful, polite"
    pt: "flux-bianca-pt", // Young Adult, "Clear, approachable, polite"
    ru: "flux-polina-ru", // Young Adult, "Clear, energetic, polite"
    hi: "flux-prachi-hi", // Young Adult, "Cheerful, polite, clear"
    pl: "flux-ewa-pl", // "Clear, cheerful, natural"
    tr: "flux-ecem-tr", // as for Selene: none is closer
    vi: "flux-hoa-vi", // the only Vietnamese woman
  },
};

/** The Deepgram voice for a language and a choice. A choice we don't know is the default; a language without a voice, null. */
export function voiceFor(lang: string, choice?: unknown): string | null {
  return (SPOKEN as readonly string[]).includes(lang) ? VOICES[voiceIdOf(choice)][lang as SpokenLang] : null;
}
