"use client";
import { useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";
import { Mascot } from "@/components/guide/Mascot";
import { initialState } from "@/lib/client/session-store";
import { createTalk, PROBLEM, SILENT, type TalkStore } from "@/lib/client/talk";

interface Asked { key: string; question: string; replaced: boolean }

/** He would be thinking for about this long, as with the real model. More words in that time, and soon after, belong to the same question. */
const THINKS_MS = 1300;

/** What the deck's store would get. It knows no slides, so "open it" is a question here. */
function listOnly(courseId: string | null, changed: (change: (all: Asked[]) => Asked[]) => void): TalkStore {
  let n = 0;
  let last = { key: "", at: 0 };
  let heard = () => {};
  const getState = () => ({
    ...initialState, currentId: "here", info: { courseId } as typeof initialState.info,
    asks: [last] as typeof initialState.asks, loop: { ...initialState.loop, asking: Date.now() - last.at < THINKS_MS },
  });
  const did = (question: string) => changed((all) => [{ key: String(++n), question, replaced: false }, ...all].slice(0, 12));
  return {
    getState, subscribe: (listener) => { heard = listener; return () => {}; }, dispatch: () => {}, pick: () => {}, frame: () => null, look: async () => ({}),
    teach: (what) => { if (what.type !== "touched") did(`(${what.type})`); },
    ask: ({ question }, replaces) => {
      const key = String(++n);
      last = { key, at: Date.now() };
      heard();
      setTimeout(heard, THINKS_MS);
      changed((all) => [{ key, question: question ?? "", replaced: false }, ...all.map((a) => (a.key === replaces ? { ...a, replaced: true } : a))].slice(0, 12));
      return key;
    },
  };
}

export function VoiceTest({ course }: { course: { id: string; title: string } | null }) {
  const [asked, setAsked] = useState<Asked[]>([]);
  const [talk] = useState(() => createTalk(listOnly(course?.id ?? null, setAsked)));
  const { on, starting, level, words, over, late, problem, usedUp } = useSyncExternalStore(talk.subscribe, talk.getState, () => SILENT);

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.key.toLowerCase() !== "v" || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.type === "keydown") talk.down();
    else talk.up();
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    addEventListener("keydown", listener);
    addEventListener("keyup", listener);
    return () => {
      removeEventListener("keydown", listener);
      removeEventListener("keyup", listener);
      talk.stop();
    };
  }, [talk]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col px-6 py-12">
      <h1 className="text-3xl font-semibold tracking-tight">Talk to the companion</h1>
      <p className="mt-2 max-w-[60ch] text-ink-dim">Hold <Key /> while you speak, or press it once and talk for as long as you like.{course && ` It knows the terms from “${course.title}”.`}</p>

      <div className="mt-10 flex items-start gap-7">
        <button type="button" aria-label={on ? "Stop listening" : "Start listening"} aria-pressed={on} onPointerDown={talk.down} onPointerUp={talk.up}
          className="relative grid size-28 shrink-0 cursor-pointer touch-none place-items-center rounded-full">
          {on && [1, 0.5].map((part) => (
            <span key={part} aria-hidden className="absolute inset-4 rounded-full bg-companion" style={{ opacity: 0.2, scale: String(1 + level * 0.55 * part) }} />
          ))}
          <span className="relative"><Mascot face={over ? "thinking" : on ? "curious" : "attentive"} size={64} /></span>
        </button>
        <p role="status" className="min-h-28 flex-1 self-center pt-7 text-2xl leading-snug">
          {problem ? <span className="text-failed-ink">{problem === "usedUp" ? usedUp : PROBLEM[problem]}</span>
            : late ? <span className="text-ink-dim">The connection is slow, so I can&apos;t hear you yet.</span>
            : words || <span className="text-ink-dim">{on ? "I'm listening." : starting || asked.length ? "" : "Press V and say something."}</span>}
        </p>
      </div>

      <ul className="mt-6 divide-y divide-line rounded-card bg-card empty:hidden">
        {asked.map((a) => (
          <li key={a.key} className={`px-5 py-3.5 text-lg leading-snug ${a.replaced ? "text-ink-dim line-through" : ""}`}>{a.question}</li>
        ))}
      </ul>
    </main>
  );
}

const Key = () => <kbd className="rounded-md border border-line bg-card px-2 py-0.5 font-sans text-sm font-semibold text-ink">V</kbd>;
