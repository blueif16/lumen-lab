"use client";
// The companion on a board (docs/design/board.md). He stays on the board the whole time: at the tip of his pen while he draws, at
// the thing his line is about while he says it, and where he last was when he's done. A click on him (or /) opens what the student can do: go on or pause him,
// talk (V), type, or ask with one press. His words are a quiet caption at the bottom of the screen, word by word with his
// voice as in Play, and nothing else sits below the board (user, Dec 20: "remove the whole bottom thing", "the cursor always
// stays, and it gives us control").
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { isTyping } from "@/components/deck/keys";
import { cx, Icon } from "@/components/deck/ui";
import { withHelp } from "@/components/site/withHelp";
import { useBoard, type BoardStore } from "@/lib/client/board-store";
import type { PlayerState } from "@/lib/client/board-player";
import type { Talk } from "@/lib/client/talk";
import { copy } from "@/lib/copy";
import type { Face } from "@/lib/types";
import { AskBox } from "./AskBox";
import type { BoardVoice } from "./board-voice";
import { Caption } from "./Caption";
import { Dots, useHeard, useProblem, useTalk, You } from "./Listening";
import { Mascot, tipOf } from "./Mascot";
import { words } from "./words";

// COPY: on the board, what the student can say to him with one press: the button, and the words he gets.
const OPTIONS = [
  { label: "An example", says: "Can you show me an example?" },
  { label: "Simpler", says: "Can you say that more simply?" },
  { label: "Quiz me", says: "Can you quiz me on this?" },
];
const GO_ON = "Go on.";
// COPY: the box to type in on the board, and what he is called there.
const PLACEHOLDER = "Ask about the board, or press V to talk";

const SIZE = 44;
/** His options' width, and how far they keep from the screen's edges. */
const PANEL = 400, EDGE = 12;
/** Where he waits before anything is on the board. */
const START = { left: 56, top: 96 };

export function usePlayer<T>(store: BoardStore, read: (s: PlayerState) => T): T {
  const { player } = store;
  return useSyncExternalStore(player.subscribe, () => read(player.getState()), () => read(player.getState()));
}

export interface Spot { x: number; y: number }
/** The tip of his pen on the screen, while he draws. */
export interface PenTip { get: () => Spot | null; set: (at: Spot | null) => void; subscribe: (f: () => void) => () => void }

interface Props {
  store: BoardStore;
  voice: BoardVoice;
  talk: Talk;
  /** Where each thing on the board is on the screen now. */
  rects: Record<string, DOMRect>;
  /** He goes along with the line he draws. */
  pen: PenTip;
  /** The student starts typing: he stops talking. */
  onTyping: () => void;
  /** They typed something and put it away without sending it. */
  onDropped: () => void;
  /** What happened to a widget they or he saved: its words, and where it can be opened alone. */
  note?: { text: string; href?: string } | null;
}

// COPY: the link after a widget was saved to their library.
const OPEN_SAVED = "Open it";

export function BoardGuide({ store, voice, talk, rects, pen, onTyping, onDropped, note }: Props) {
  const doing = usePlayer(store, (s) => s.doing);
  const line = usePlayer(store, (s) => s.line);
  const asked = useBoard(store, (s) => s.asked);
  const writing = useBoard(store, (s) => s.writing);
  const notice = useBoard(store, (s) => s.notice);
  const sounding = useSyncExternalStore(voice.subscribe, () => voice.getState().speaking, () => false);
  const listening = useTalk(talk, (s) => s.on);
  const heard = useTalk(talk, (s) => s.words !== "");
  const heardLevel = useHeard(talk);
  const onProblemRead = useProblem(talk);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  /** They've begun to type since the last thing they sent. */
  const typing = useRef(false);
  const him = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  // While he says that he can't, he isn't thinking about it either.
  const thinking = !notice && (doing === "waiting" || (writing && doing === "idle"));
  /** Where his line would be, once he isn't in the middle of one. */
  const instead = doing === "saying" || doing === "held" ? null : notice;
  const face: Face = thinking ? "thinking" : listening ? "curious" : doing === "saying" && line ? line.face : "attentive";
  const isIdle = doing === "idle" && !writing;

  // He goes to the thing his line is about, and stays there when the line is over.
  const about = doing === "saying" && line?.at ? line.at : null;
  const [stay, setStay] = useState<string | null>(null);
  if (about && about !== stay) setStay(about);
  const rect = (about && rects[about]) || (stay && rects[stay]) || Object.values(rects)[0];
  // His body is on the left of his tip, so he never covers the words he points at.
  const tip = tipOf("left");
  const nib = useSyncExternalStore(pen.subscribe, pen.get, pen.get);
  const drawing = open ? null : nib; // what they opened under him stays where it is
  const at = drawing ? { left: drawing.x - SIZE * tip.x, top: drawing.y - SIZE * tip.y } : rect
    ? { left: Math.max(EDGE, rect.left - SIZE * tip.x - 4), top: Math.max(EDGE, rect.top + Math.min(rect.height / 2, 24) - SIZE * tip.y) }
    : START;

  const close = () => {
    setOpen(false);
    // Emptied and put away: he goes on, as when the question box on a slide is closed without asking.
    if (typing.current && !draft.trim()) {
      typing.current = false;
      onDropped();
    }
  };
  const send = (text: string) => {
    setDraft("");
    typing.current = false;
    setOpen(false);
    store.send({ source: text === GO_ON ? "option" : "typed", text });
  };
  const goOn = () => {
    setOpen(false);
    if (doing === "held") store.player.goOn();
    else send(GO_ON);
  };

  // "/" opens his options, as Ask does on a slide; Escape or a click anywhere else puts them away.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "/" && !open && !isTyping(e.target)) {
        e.preventDefault();
        setOpen(true);
      } else if (e.key === "Escape" && open) close();
    };
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (open && !panel.current?.contains(t) && !him.current?.contains(t)) close();
    };
    window.addEventListener("keydown", key);
    window.addEventListener("pointerdown", away);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("pointerdown", away);
    };
  });

  // His options sit under him, or over him near the bottom of the screen, and never past its sides.
  const width = typeof window === "undefined" ? 1280 : window.innerWidth;
  const height = typeof window === "undefined" ? 800 : window.innerHeight;
  const left = Math.min(Math.max(EDGE, at.left - 8), width - PANEL - EDGE);
  const below = at.top + SIZE + 10 + 220 < height;
  const box = "rounded-card border-2 border-(--color-track) bg-card text-ink shadow-card";
  const hasCaption = !!line || listening || heard || !!asked || !!onProblemRead || !!notice || !!note;

  return (
    <>
      <div data-drawing={drawing ? "" : undefined} className={cx("pointer-events-none fixed z-[70]", !drawing && "transition-[left,top] duration-500 ease-out")} style={{ left: at.left, top: at.top }}>
        <button ref={him} type="button" data-board-guide aria-expanded={open} aria-label={PLACEHOLDER} title={PLACEHOLDER}
          onMouseDown={(e) => e.preventDefault()} onClick={() => (open ? close() : setOpen(true))}
          className="pointer-events-auto relative block cursor-pointer rounded-full">
          <Mascot face={face} speaking={sounding} sentence={line?.key} heard={heardLevel} size={SIZE} side="left" />
        </button>
        {thinking && (
          <span data-doing="thinking" title={words.doing.thinking}
            className="absolute left-1/2 top-[86%] grid h-5 min-w-7 -translate-x-1/2 place-items-center rounded-full bg-card px-1.5 shadow-card">
            <Dots className="" />
          </span>
        )}
        {doing === "held" && !open && (
          <button type="button" data-board-go-on onClick={goOn} title={`${copy.play.goOn} (Space)`}
            className="pointer-events-auto absolute left-1/2 top-[92%] flex h-7 -translate-x-1/2 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border-2 border-companion bg-card px-2.5 text-sm font-semibold shadow-card hover:bg-soft">
            <Icon name="play" size={13} />{copy.play.goOn}
          </button>
        )}
      </div>

      {open && (
        <div ref={panel} role="group" aria-label={PLACEHOLDER} data-board-options className={cx(box, "fixed z-[75] overflow-hidden")}
          style={{ left, width: Math.min(PANEL, width - 2 * EDGE), ...(below ? { top: at.top + SIZE + 10 } : { bottom: height - at.top + 10 }) }}>
          <AskBox selection={null} placeholder={PLACEHOLDER} draft={draft} voice={talk} home={him}
            onDraft={(text) => {
              if (text && !typing.current) {
                typing.current = true;
                onTyping();
              }
              setDraft(text);
            }}
            onAsk={(_, question) => { if (question) send(question); }} />
          <div className="flex flex-wrap gap-1.5 border-t border-line p-2.5">
            {doing === "saying" ? (
              <button type="button" onClick={() => { store.player.hold(); setOpen(false); }} className={chip("bg-soft hover:bg-line")}>
                <Icon name="pause" size={15} />{copy.play.pause}
              </button>
            ) : (
              <button type="button" data-board-option onClick={goOn} disabled={thinking} className={chip("bg-soft hover:bg-line")}>
                <Icon name="play" size={15} />{copy.play.goOn}
              </button>
            )}
            {isIdle && OPTIONS.map((o) => (
              <button key={o.label} type="button" data-board-option onClick={() => { setOpen(false); store.send({ source: "option", text: o.says }); }}
                className={chip("bg-you/30 hover:bg-you/60")}>
                {o.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {hasCaption && (
        // His words, quietly at the bottom of the screen, like subtitles: never a panel, never over what he points at.
        <div className="pointer-events-none fixed inset-x-0 bottom-5 z-[65] flex justify-center px-6">
          <div data-board-caption aria-live="polite"
            className="pointer-events-auto w-fit max-w-[46rem] space-y-1.5 rounded-2xl bg-card/80 px-5 py-2.5 text-[18px] leading-snug shadow-[0_6px_28px_rgb(0_0_0/0.10)] backdrop-blur-md">
            {(listening || heard || asked || onProblemRead) && (
              <div className="rounded-md bg-you/15 text-[16px]">
                <You talk={talk} asked={asked} isThinking={thinking && !line} onProblemRead={onProblemRead} under={false} />
              </div>
            )}
            {line && !instead && <div className="[&_.md]:text-[18px] [&_.md]:leading-snug"><Caption text={line.text} offset={0} line={line.key} voiced={undefined} speech={voice} /></div>}
            {instead && <p data-board-notice role={instead.failed ? "alert" : undefined} className={cx(instead.failed && "text-failed-ink")}>{withHelp(instead.text)}</p>}
            {note && (
              <p role="status" data-board-note className="text-sm text-ink-dim">
                {note.text}
                {note.href && <> <a href={note.href} target="_blank" rel="noreferrer" className="underline underline-offset-2">{OPEN_SAVED}</a></>}
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}

const chip = (look: string) => cx("flex h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 text-sm font-medium disabled:cursor-default disabled:opacity-50", look);
