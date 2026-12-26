// How soon his voice begins, as a visitor of a shared course gets it: two new visitors, one after the other, open the same slides
// and ask for the same lines. Also says whether both got the same lesson and the same recordings, byte for byte.
//   npx tsx scripts/check-voice.ts <base> [heart|vlas] [lines a slide, 9]
// The times are this computer's, so the way to the server is in them; `pnpm timings prod --since=10m --only=speech` has the server's
// own. A line nobody has heard is recorded (it costs a little, once). It leaves two guests (marked, tests/remote.ts).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { request } from "playwright";
import type { Lesson, SpeechStreamEvent } from "../lib/types";
import { letIn } from "../tests/remote";

/** As lib/speech.ts asks for it. */
const MP3_BYTES_A_SECOND = 6_000;

const [baseArg, course = "heart", lines = "9"] = process.argv.slice(2);
if (!baseArg) throw new Error("npx tsx scripts/check-voice.ts <base> [heart|vlas] [lines a slide]");
const base = baseArg.replace(/\/+$/, "");
const decks = JSON.parse(readFileSync(path.join(import.meta.dirname, "../tests/fixtures/deck-targets.json"), "utf8")) as Record<string, { targets: unknown[] }[]>;
if (!decks[course]) throw new Error(`No slides noted for "${course}"; there are ${Object.keys(decks).join(", ")}`);
const slides = decks[course].slice(0, 2).map((s) => s.targets);

/** Each event of an answer as it comes in, with the ms since it was asked for. */
async function* eventsOf(res: Response, t0 = 0): AsyncGenerator<{ ms: number; event: Record<string, unknown> & { type: string } }> {
  let rest = "";
  const text = new TextDecoder();
  for await (const piece of res.body as unknown as AsyncIterable<Uint8Array>) {
    const parts = (rest + text.decode(piece, { stream: true })).split("\n");
    rest = parts.pop()!;
    for (const l of parts) if (l.startsWith("data: ")) yield { ms: performance.now() - t0, event: JSON.parse(l.slice(6)) };
  }
}

/** `off`: by how many seconds the length his words were timed on differs from that of the sound, at the worst sentence. Two recordings of one line that got mixed show here. */
interface Line { say: string; first: number; whole: number; sound: string; off: number }
async function visit(): Promise<{ steps: string; lines: Line[] }> {
  const api = await request.newContext();
  await letIn(api, base);
  const cookie = (await api.storageState()).cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  await api.dispose();
  const ask = async (url: string, body?: unknown) => {
    const res = await fetch(base + url, { method: body ? "POST" : "GET", headers: { cookie, origin: base, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`${url} answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return res;
  };
  const { id: courseId } = (await (await ask(`/api/catalog/${course}`, {})).json()) as { id: string };
  const made = (await (await ask("/api/sessions", { courseId })).json()) as { id?: string; session?: { id: string } };
  const sid = made.id ?? made.session!.id;
  const { nodes } = (await (await ask(`/api/sessions/${sid}/tree`)).json()) as { nodes: { id: string; label: string }[] };
  const out: Line[] = [], steps: unknown[] = [];
  for (const [i, targets] of slides.entries()) {
    const node = nodes.find((n) => n.label === String(i + 1));
    if (!node) throw new Error(`No slide ${i + 1} in this session`);
    let lesson: Lesson | undefined;
    for await (const { event } of eventsOf(await ask(`/api/sessions/${sid}/lessons`, { nodeId: node.id, targets, reason: "open" }))) if (event.type === "lesson.ready") lesson = event.lesson as Lesson;
    if (!lesson) throw new Error(`No lesson came for slide ${i + 1}`);
    steps.push(lesson.steps.map(({ say, act }) => ({ say, act })));
    for (const step of lesson.steps.slice(0, Number(lines))) {
      const t0 = performance.now(), sound = createHash("sha1"), clips: string[] = [];
      const lasts: number[] = [];
      let first = 0;
      for await (const { ms, event } of eventsOf(await ask(`/api/sessions/${sid}/speech`, { lessonId: lesson.id, stepId: step.id, part: "say" }), t0)) {
        const e = event as unknown as SpeechStreamEvent;
        if (e.type === "failed") throw new Error(`No sound for "${step.say}"`);
        if (e.type === "times") lasts[e.clip] = e.duration;
        if (e.type !== "sound") continue;
        first ||= ms;
        clips[e.clip] = (clips[e.clip] ?? "") + Buffer.from(e.audio, "base64").toString("latin1");
      }
      sound.update(clips.join(""), "latin1");
      const off = Math.max(0, ...clips.map((c, i) => Math.abs(c.length / MP3_BYTES_A_SECOND - (lasts[i] ?? 0))));
      out.push({ say: step.say, first, whole: performance.now() - t0, sound: sound.digest("hex"), off });
    }
  }
  return { steps: JSON.stringify(steps), lines: out };
}

const seconds = (ls: Line[], of: "first" | "whole") => `${(ls.reduce((n, l) => n + l[of], 0) / ls.length / 1000).toFixed(2)} s`;
const visits = [await visit(), await visit()];
visits.forEach((v, i) => console.log(`visitor ${i + 1}: ${v.lines.length} lines, sound after ${seconds(v.lines, "first")}, all there after ${seconds(v.lines, "whole")}`));
const [a, b] = visits;
const other = a.lines.filter((l, i) => l.sound !== b.lines[i]?.sound);
console.log(`the lesson: ${a.steps === b.steps ? "the same" : "DIFFERENT"}; the recordings: ${other.length ? `${other.length} DIFFERENT, the first is "${other[0].say}"` : "the same"}`);
const mixed = b.lines.filter((l) => l.off > 0.15);
console.log(`the sound and the times of its words: ${mixed.length ? `${mixed.length} DON'T FIT, by up to ${Math.max(...mixed.map((l) => l.off)).toFixed(2)} s, the first is "${mixed[0].say}"` : "fit"}`);
if (a.steps !== b.steps || other.length || mixed.length) process.exitCode = 1;
