"use client";
// The companion on a board (docs/design/board.md): his captions, word by word with his voice as in Play, and where the student
// talks back: V, typing, or a few things to say with one press. It sits below the board, so it never covers what he writes;
// the cursor itself goes to the thing he's talking about (`at`) and comes back when he's done.
import { useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { cx, Icon } from "@/components/deck/ui";
import { useBoard, type BoardStore } from "@/lib/client/board-store";
import type { PlayerState } from "@/lib/client/board-player";
import type { Talk } from "@/lib/client/talk";
import { copy } from "@/lib/copy";
import type { Face } from "@/lib/types";
import type { BoardVoice } from "./board-voice";
import { Caption } from "./Caption";
import { Dots, pressTalk, useHeard, useTalk, You } from "./Listening";
import { Mascot, tipOf } from "./Mascot";
import { words } from "./words";

// COPY: on the board, what the student can say to him with one press: the button, and the words he gets.
const OPTIONS = [
  { label: "Go on", says: "Go on." },
  { label: "An example", says: "Can you show me an example?" },
  { label: "Simpler", says: "Can you say that more simply?" },
  { label: "Quiz me", says: "Can you quiz me on this?" },
];
// COPY: the box to type in on the board.
const PLACEHOLDER = "Ask about the board, or press V to talk";

const SIZE = 44;

export function usePlayer<T>(store: BoardStore, read: (s: PlayerState) => T): T {
  const { player } = store;
  return useSyncExternalStore(player.subscribe, () => read(player.getState()), () => read(player.getState()));
}

interface Props {
  store: BoardStore;
  voice: BoardVoice;
  talk: Talk;
  /** Where each thing on the board is on the screen now. */
  rects: Record<string, DOMRect>;
  /** The student starts typing: he stops talking. */
  onTyping: () => void;
  /** They typed something and put it away without sending it. */
  onDropped: () => void;
  /** What happened to a widget they or he saved: its words, and where it can be opened alone. */
  note?: { text: string; href?: string } | null;
}

// COPY: the link after a widget was saved to their library.
const OPEN_SAVED = "Open it";

export function BoardGuide({ store, voice, talk, rects, onTyping, onDropped, note }: Props) {
  const doing = usePlayer(store, (s) => s.doing);
  const line = usePlayer(store, (s) => s.line);
  const asked = useBoard(store, (s) => s.asked);
  const writing = useBoard(store, (s) => s.writing);
  const problem = useBoard(store, (s) => s.problem);
  const sounding = useSyncExternalStore(voice.subscribe, () => voice.getState().speaking, () => false);
  const listening = useTalk(talk, (s) => s.on);
  const heard = useTalk(talk, (s) => s.words !== "");
  const heardLevel = useHeard(talk);
  const [text, setText] = useState("");
  /** They've begun to type since the last thing they sent. */
  const typing = useRef(false);

  const thinking = doing === "waiting" || (writing && doing === "idle" && !line);
  const face: Face = thinking ? "thinking" : listening ? "curious" : doing === "saying" && line ? line.face : "attentive";
  // He points at the thing his line is about while he says it.
  const target = doing === "saying" && line?.at ? rects[line.at] : undefined;
  // His body is on the left of his tip, so he never covers the words he points at.
  const tip = tipOf("left");
  const isIdle = doing === "idle" && !writing;

  const send = (e?: FormEvent) => {
    e?.preventDefault();
    const words = text.trim();
    if (!words) return;
    setText("");
    typing.current = false;
    store.send({ source: "typed", text: words });
  };

  return (
    <>
      {target && (
        <div aria-hidden className="pointer-events-none fixed z-[70] transition-[left,top] duration-500 ease-out"
          style={{ left: target.left - SIZE * tip.x - 4, top: target.top + Math.min(target.height / 2, 24) - SIZE * tip.y }}>
          <Mascot face={face} speaking={sounding} sentence={line?.key} heard={heardLevel} size={SIZE} side="left" />
        </div>
      )}
      <div data-board-guide className="flex min-h-[112px] shrink-0 items-start gap-4 border-t border-line bg-card px-6 py-3.5">
        <div className="relative mt-1 shrink-0" style={{ width: SIZE, height: SIZE }}>
          {!target && <Mascot face={face} speaking={sounding} sentence={line?.key} heard={heardLevel} size={SIZE} />}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          {(listening || heard || asked) && (
            <div className="rounded-md bg-you/15">
              <You talk={talk} asked={asked} isThinking={thinking && !line} onClose={() => {}} under={false} />
            </div>
          )}
          <div data-board-caption aria-live="polite" className="min-h-[2.9em] text-[17px] leading-snug">
            {line ? (
              <Caption text={line.text} offset={0} line={line.key} voiced={undefined} speech={voice} />
            ) : thinking ? (
              <p className="text-ink-dim">{words.doing.thinking}<Dots /></p>
            ) : null}
            {problem && <p role="alert" className="pt-1 text-sm text-failed-ink">{problem}</p>}
            {note && (
              <p role="status" data-board-note className="pt-1 text-sm text-ink-dim">
                {note.text}
                {note.href && <> <a href={note.href} target="_blank" rel="noreferrer" className="underline underline-offset-2">{OPEN_SAVED}</a></>}
              </p>
            )}
          </div>
          <form onSubmit={send} className="flex flex-wrap items-center gap-2">
            <input value={text} placeholder={PLACEHOLDER} aria-label={PLACEHOLDER} data-board-input
              onChange={(e) => {
                if (e.target.value && !typing.current) {
                  typing.current = true;
                  onTyping();
                }
                setText(e.target.value);
              }}
              // Emptied and left: he goes on, as when the question box on a slide is closed without asking.
              onBlur={() => {
                if (!typing.current || text.trim()) return;
                typing.current = false;
                onDropped();
              }}
              className="h-9 min-w-[16rem] flex-1 rounded-md border border-line bg-ground px-3 text-[15px] outline-none focus:border-ink" />
            <button type="submit" disabled={!text.trim()} className="h-9 cursor-pointer rounded-md bg-you px-3.5 text-sm font-semibold text-ink disabled:cursor-default disabled:bg-soft disabled:text-ink-dim">
              {copy.chat.send}
            </button>
            <button type="button" onClick={() => pressTalk(talk)} aria-pressed={listening} title={listening ? words.stopTalking : words.talk}
              className={cx("flex h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 text-sm font-medium", listening ? "bg-you" : "bg-soft hover:bg-line")}>
              <Icon name="mic" size={16} />{listening ? words.stopTalking : words.talk}
            </button>
            {doing === "held" ? (
              <button type="button" onClick={() => store.player.goOn()} className="flex h-9 cursor-pointer items-center gap-1.5 rounded-md bg-soft px-3 text-sm font-medium hover:bg-line">
                <Icon name="play" size={16} />{copy.play.goOn}
              </button>
            ) : doing === "saying" ? (
              <button type="button" onClick={() => store.player.hold()} className="flex h-9 cursor-pointer items-center gap-1.5 rounded-md bg-soft px-3 text-sm font-medium hover:bg-line">
                <Icon name="pause" size={16} />{copy.play.pause}
              </button>
            ) : null}
            {isIdle && OPTIONS.map((o) => (
              <button key={o.label} type="button" data-board-option onClick={() => store.send({ source: "option", text: o.says })}
                className="h-9 cursor-pointer rounded-md bg-you/30 px-3 text-sm font-medium hover:bg-you/60">
                {o.label}
              </button>
            ))}
          </form>
        </div>
      </div>
    </>
  );
}
