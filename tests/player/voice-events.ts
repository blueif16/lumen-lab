// His voice as the server sends it (SpeechStreamEvent), for tests with a pretend server: all at once, or piece by piece.
import type { SpeechStreamEvent, SpokenClip } from "../../lib/types";

const bytes = (e: SpeechStreamEvent) => new TextEncoder().encode(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
const answer = (body: ReadableStream<Uint8Array>) => new Response(body, { headers: { "Content-Type": "text/event-stream" } });

export const sound = (clip: number, size: number): SpeechStreamEvent => ({ type: "sound", clip, audio: Buffer.alloc(size, 1).toString("base64") });

/** A whole line that was kept from before. */
export function keptVoice(clips: SpokenClip[]): Response {
  const events: SpeechStreamEvent[] = [
    { type: "voice", lang: "en", voice: "aura-2-hermes-en", clips },
    ...clips.flatMap(({ words, duration }, clip): SpeechStreamEvent[] => [sound(clip, 3), { type: "whole", clip }, { type: "times", clip, words, duration }]),
    { type: "done" },
  ];
  return answer(new ReadableStream({ start(c) { for (const e of events) c.enqueue(bytes(e)); c.close(); } }));
}

/** A line the test sends itself, event by event. */
export function liveVoice(): { response: Response; send: (...events: SpeechStreamEvent[]) => void; close: () => void } {
  let c!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start(controller) { c = controller; } });
  return { response: answer(body), send: (...events) => { for (const e of events) c.enqueue(bytes(e)); }, close: () => c.close() };
}

export async function eventsOf(res: Response): Promise<SpeechStreamEvent[]> {
  return (await res.text()).split("\n\n").filter(Boolean).map((m) => JSON.parse(m.slice(m.indexOf("data: ") + 6)) as SpeechStreamEvent);
}
