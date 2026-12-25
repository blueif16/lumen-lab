"use client";
// The companion on a board (docs/design/board.md). He stays on the board the whole time: at the tip of his pen while he draws, at
// the thing his line is about while he says it, and where he last was when he's done. A click on him (or /) opens what the student can do: go on or pause him,
// talk (V), type, or ask with one press. His words are a quiet caption at the bottom of the screen, word by word with his
// voice as in Play, and nothing else sits below the board (user, Dec 20: "remove the whole bottom thing", "the cursor always
// stays, and it gives us control").
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { isTyping } from "@/components/deck/keys";
import { usePhone } from "@/components/deck/phone";
import { cx, Icon } from "@/components/deck/ui";
import { withHelp } from "@/components/site/withHelp";
import { alongWith, buttonUnder, HIM, standBy, type BoardRoom, type Standing } from "@/lib/board/room";
import type { Box } from "@/lib/board/sketch";
import { useBoard, type BoardStore } from "@/lib/client/board-store";
import type { PlayerState } from "@/lib/client/board-player";
import type { Talk } from "@/lib/client/talk";
import { useTouch } from "@/lib/client/touch";
import { copy } from "@/lib/copy";
import type { Face } from "@/lib/types";
import { AskBox } from "./AskBox";
import type { BoardVoice } from "./board-voice";
import { Caption } from "./Caption";
import { Dots, useHeard, useProblem, useTalk, You } from "./Listening";
import { Mascot } from "./Mascot";
import { words } from "./words";

// COPY: on the board, what the student can say to him with one press: the button, and the words he gets.
const OPTIONS = [
  { label: "An example", says: "Can you show me an example?" },
  { label: "Simpler", says: "Can you say that more simply?" },
  { label: "Quiz me", says: "Can you quiz me on this?" },
];
const GO_ON = "Go on.";
// COPY: the box to type in on the board, and what he is called there: for somebody with keys, and for a finger, which has the microphone beside it.
const PLACEHOLDER = { keys: "Ask about the board, or press V to talk", touch: "Ask about the board" };

/** His options: how wide, how high they can get, and how far they keep from the screen's edges. */
const PANEL = 400, PANEL_HEIGHT = 230, EDGE = 12;
/** "Go on" under him with its words, and how far its sign alone hangs below him. */
const GO_ON_SIZE = { w: 92, h: 28 }, GO_ON_BELOW = 28;
const boxOf = (r: DOMRect): Box => ({ x: r.left, y: r.top, w: r.width, h: r.height });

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
  /** The room around them (BoardView, `onRects`). null: the board isn't there yet, and neither is he. */
  room: BoardRoom | null;
  /** He goes along with the line he draws. */
  pen: PenTip;
  /** The student starts typing: he stops talking. */
  onTyping: () => void;
  /** They typed something and put it away without sending it. */
  onDropped: () => void;
  /** What happened to a widget they or he saved: its words, and where it can be opened alone. */
  note?: { text: string; href?: string } | null;
  /** How much of the bottom of the screen his words lie over, in pixels, whenever that changes. */
  onCovered?: (height: number) => void;
}

// COPY: the link after a widget was saved to their library.
const OPEN_SAVED = "Open it";

export function BoardGuide({ store, voice, talk, rects, room, pen, onTyping, onDropped, note, onCovered }: Props) {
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
  const phone = usePhone();
  const placeholder = useTouch() ? PLACEHOLDER.touch : PLACEHOLDER.keys;
  // Where his words are. They get higher with his sentence, with a question over it, and with what he says when he can't.
  const [caption, setCaption] = useState<Box | null>(null);
  const captionRef = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const measure = () => { const r = el.getBoundingClientRect(); setCaption(boxOf(r)); onCovered?.(Math.max(0, Math.round(window.innerHeight - r.top))); };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => { ro.disconnect(); window.removeEventListener("resize", measure); setCaption(null); onCovered?.(0); };
  }, [onCovered]);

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
  const on = [about, stay, ...Object.keys(rects)].find((id) => id && rects[id]) ?? null;
  const nib = useSyncExternalStore(pen.subscribe, pen.get, pen.get);
  const drawing = open ? null : nib; // what they opened under him stays where it is
  const waits = doing === "held" && !open;
  let at: Standing | null = null;
  if (room && drawing) at = { ...alongWith(drawing), y: Math.max(room.view.y, alongWith(drawing).y) };
  else if (room) {
    // Everything but what he is at: also the drawing that a line he points at is part of.
    const others = Object.keys(rects).filter((id) => !id.includes(".") && id !== on && !on?.startsWith(`${id}.`)).map((id) => boxOf(rects[id]));
    const thing = on ? boxOf(rects[on]) : { ...room.first, w: 0, h: 2 * HIM }; // before anything is there, where the first thing will be
    at = standBy(thing, (on && room.words[on]) || [], room, others, caption, waits ? GO_ON_BELOW : 0);
  }
  const goOnAt = at && room && waits ? buttonUnder(at, GO_ON_SIZE, room) : null;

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

  // His options sit under him, or over him near the bottom of the screen, and never past its sides. On a phone they stand on its
  // bottom edge, or on the keyboard, in the place of his words: that covers the least of the board.
  const width = typeof window === "undefined" ? 1280 : window.innerWidth;
  const height = typeof window === "undefined" ? 800 : window.innerHeight;
  const panelWidth = Math.min(PANEL, width - 2 * EDGE);
  const under = at ? at.y + HIM + 10 : 0, isUnder = under + PANEL_HEIGHT < height, isOver = !isUnder && !!at && at.y - 10 - PANEL_HEIGHT > 0;
  const docked = phone || (!isUnder && !isOver);
  const panelAt = docked ? { left: (width - panelWidth) / 2, bottom: `calc(var(--keys, 0px) + ${EDGE}px)` }
    : { left: Math.max(EDGE, Math.min((at?.x ?? 0) - 8, width - panelWidth - EDGE)), ...(isUnder ? { top: under } : { bottom: height - (at?.y ?? 0) + 10 }) };
  const box = "rounded-card border-2 border-(--color-track) bg-card text-ink shadow-card";
  // What they say, and why he can't hear them: in his caption, or in the box they talk from where that stands in its place.
  const isTalking = listening || heard || !!onProblemRead;
  const yours = <You talk={talk} asked={asked} isThinking={thinking && !line} onProblemRead={onProblemRead} under={false} />;
  const inTheBox = open && docked;
  const hasCaption = (!!line || isTalking || !!asked || !!notice || !!note) && !inTheBox;

  return (
    <>
      {at && (
        <div data-drawing={drawing ? "" : undefined} className={cx("pointer-events-none fixed z-[70]", !drawing && "transition-[left,top] duration-500 ease-out")} style={{ left: at.x, top: at.y }}>
          <button ref={him} type="button" data-board-guide aria-expanded={open} aria-label={placeholder} title={placeholder}
            onMouseDown={(e) => e.preventDefault()} onClick={() => (open ? close() : setOpen(true))}
            className="pointer-events-auto relative block cursor-pointer rounded-full">
            <Mascot face={face} speaking={sounding} sentence={line?.key} heard={heardLevel} size={HIM} side={at.side} />
          </button>
          {thinking && (
            <span data-doing="thinking" title={words.doing.thinking}
              className="absolute left-1/2 top-[86%] grid h-5 min-w-7 -translate-x-1/2 place-items-center rounded-full bg-card px-1.5 shadow-card">
              <Dots className="" />
            </span>
          )}
          {waits && (
            // With its words where they cover nothing he has written, else only its sign.
            <button type="button" data-board-go-on onClick={goOn} aria-label={copy.play.goOn} title={`${copy.play.goOn} (Space)`} style={goOnAt ? { left: goOnAt.x - at.x, width: GO_ON_SIZE.w } : { left: (HIM - 32) / 2 }}
              className={cx("pointer-events-auto absolute top-10 flex cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full border-2 border-companion bg-card text-sm font-semibold shadow-card hover:bg-soft", goOnAt ? "h-7" : "size-8 after:absolute after:-inset-1.5")}>
              <Icon name="play" size={goOnAt ? 13 : 15} />{goOnAt && copy.play.goOn}
            </button>
          )}
        </div>
      )}

      {open && (
        <div ref={panel} role="group" aria-label={placeholder} data-board-options className={cx(box, "fixed z-[75] overflow-hidden")} style={{ width: panelWidth, ...panelAt }}>
          {inTheBox && isTalking && <div className="border-b border-line bg-you/15 text-[16px]">{yours}</div>}
          <AskBox selection={null} placeholder={placeholder} draft={draft} voice={talk} home={him}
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
          <div ref={captionRef} data-board-caption aria-live="polite"
            className="pointer-events-auto w-fit max-w-[46rem] space-y-1.5 rounded-2xl bg-card/80 px-5 py-2.5 text-[18px] leading-snug shadow-[0_6px_28px_rgb(0_0_0/0.10)] backdrop-blur-md">
            {(isTalking || asked) && <div className="rounded-md bg-you/15 text-[16px]">{yours}</div>}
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
