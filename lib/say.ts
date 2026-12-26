// A line of his in his voice, for one student, and what of it counts towards their day (lib/budget.ts). A sentence is recorded once
// for everybody, so only whoever hears it first is counted for it. The line is counted before, so that nothing waits for the
// look whether it is there, and what turned out to be kept is given back.
import { waitUntil } from "@vercel/functions";
import { giveBack, notNow, pay, type Payer } from "./budget";
import { eventStream } from "./sessions";
import { isRecorded, languageOf, speak, type VoiceId } from "./speech";
import type { SpeechStreamEvent } from "./types";

/** `slide`: the HTML of the slide he says it on, which may tell the language; "" for none. */
export async function sayFor(payer: Payer, text: string, slide: Promise<string>, voice?: VoiceId): Promise<Response> {
  const now = Date.now(), times = text.length / 100;
  const [html, no] = await Promise.all([slide, pay(payer, "voice", times, now)]);
  const lang = languageOf(text, html.match(/<section\b[^>]*\slang=["']?([\w-]+)/i)?.[1] ?? null);
  // Past the limit they still hear what is kept. Anything else stays in words, at reading pace.
  if (no && !(await isRecorded(text, lang, voice))) return notNow(no);
  return eventStream<SpeechStreamEvent>((send) => {
    const all = speak(text, lang, send, voice).then((made) => (no || made === 1 ? undefined : giveBack(payer, "voice", times * (1 - made), now)));
    waitUntil(all); // also when they have left
    return all;
  });
}
