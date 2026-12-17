"use client";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Mascot } from "@/components/guide/Mascot";
import { startVoice, type Voice } from "@/lib/client/voice";
import type { VoiceEvent } from "@/lib/types";

/** Held longer than this, the key is for holding. Shorter, it turns listening on until the next press. */
const HOLD_MS = 350;
const PROBLEM = { noMicrophone: "I can't use the microphone. Allow it for this page in the browser.", failed: "Listening didn't work. Press V to try again." } as const;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

interface Said { text: string; /** From the key coming up to the finished sentence. */ after: number | null }

export function VoiceTest({ course }: { course: { id: string; title: string } | null }) {
  /** The one that's listening now. One that was let go still brings its last words. */
  const voice = useRef<Voice | null>(null);
  const pressed = useRef(0);
  const letGo = useRef(() => {});
  const [on, setOn] = useState(false);
  const [level, setLevel] = useState(0);
  const [now, setNow] = useState<{ text: string; stage: Extract<VoiceEvent, { type: "words" }>["stage"] } | null>(null);
  const [said, setSaid] = useState<Said[]>([]);
  const [problem, setProblem] = useState<keyof typeof PROBLEM | null>(null);

  const start = () => {
    pressed.current = performance.now();
    let released = 0;
    letGo.current = () => { released = performance.now(); };
    setProblem(null);
    setOn(true);
    const mine = startVoice({
      courseId: course?.id ?? null,
      onLevel: setLevel,
      onWords: ({ text, stage }) => {
        if (stage !== "done") return setNow({ text, stage });
        const after = released ? performance.now() - released : null;
        setNow(null);
        setSaid((all) => [{ text, after }, ...all].slice(0, 12));
      },
      onEnd: (why) => {
        if (voice.current === mine) voice.current = null;
        if (!voice.current) {
          setOn(false);
          setLevel(0);
          setNow(null);
        }
        if (why !== "stopped") setProblem(why);
      },
    });
    voice.current = mine;
  };
  const stop = () => {
    letGo.current();
    setOn(false);
    voice.current?.stop();
    voice.current = null;
  };
  const down = () => (voice.current ? stop() : start());
  const up = () => { if (voice.current && performance.now() - pressed.current > HOLD_MS) stop(); };

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.key.toLowerCase() !== "v" || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.type === "keydown") down();
    else up();
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    addEventListener("keydown", listener);
    addEventListener("keyup", listener);
    return () => {
      removeEventListener("keydown", listener);
      removeEventListener("keyup", listener);
      voice.current?.stop();
    };
  }, []);

  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col px-6 py-12">
      <h1 className="text-3xl font-semibold tracking-tight">Talk to the companion</h1>
      <p className="mt-2 max-w-[60ch] text-ink-dim">Hold <Key /> while you speak, or press it once and talk for as long as you like.{course && ` It knows the terms from “${course.title}”.`}</p>

      <div className="mt-10 flex items-start gap-7">
        <button type="button" aria-label={on ? "Stop listening" : "Start listening"} aria-pressed={on} onPointerDown={down} onPointerUp={up}
          className="relative grid size-28 shrink-0 cursor-pointer touch-none place-items-center rounded-full">
          {on && [1, 0.5].map((part) => (
            <span key={part} aria-hidden className="absolute inset-4 rounded-full bg-companion" style={{ opacity: 0.2, scale: String(1 + level * 0.55 * part) }} />
          ))}
          <span className="relative"><Mascot face={now?.stage === "maybe" ? "thinking" : on ? "curious" : "attentive"} size={64} /></span>
        </button>
        <p role="status" className="min-h-28 flex-1 self-center pt-7 text-2xl leading-snug">
          {problem ? <span className="text-failed-ink">{PROBLEM[problem]}</span> : now ? now.text : <span className="text-ink-dim">{on ? "I'm listening." : said.length ? "" : "Press V and say something."}</span>}
        </p>
      </div>

      <ul className="mt-6 divide-y divide-line rounded-card bg-card empty:hidden">
        {said.map((s, i) => (
          <li key={said.length - i} className="flex items-baseline justify-between gap-6 px-5 py-3.5">
            <span className="text-lg leading-snug">{s.text}</span>
            {s.after !== null && <span className="shrink-0 text-sm text-ink-dim">ready {seconds(s.after)} after you let go</span>}
          </li>
        ))}
      </ul>
    </main>
  );
}

const Key = () => <kbd className="rounded-md border border-line bg-card px-2 py-0.5 font-sans text-sm font-semibold text-ink">V</kbd>;
