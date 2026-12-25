"use client";
// A board on the page (docs/design/board.md, "Opening and closing"): opened by a step with the act `board`, over the whole
// lesson or beside the slide it came from. The first time it sends the topic at once, says the step's sentence while that turn
// is being written, and plays his turns with his voice. When they come back to it, it's there as they left it. Return, his or
// the button, closes it, and the lesson goes on where it stopped (lib/lesson/loop.ts, "boardClosed").
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BoardView } from "@/components/board/BoardView";
import { SlideFrame } from "@/components/frame/SlideFrame";
import { words } from "@/components/board/words";
import { BoardGuide, type PenTip, type Spot } from "@/components/guide/BoardGuide";
import { createBoardVoice, type BoardVoice } from "@/components/guide/board-voice";
import { MascotStyle } from "@/components/guide/Mascot";
import { WidgetFrame } from "@/components/widget/WidgetFrame";
import { createBoardStore, useBoard, type BoardStore } from "@/lib/client/board-store";
import type { Line } from "@/lib/client/board-player";
import { useStore, type SessionStore } from "@/lib/client/session-store";
import { createTalk, type Talk, type TalkStore } from "@/lib/client/talk";
import { copy } from "@/lib/copy";
import { savedOf, saveThing } from "@/lib/widgets/saved";
import type { BoardRoom } from "@/lib/board/room";
import { initialLoop, type OpenBoard } from "@/lib/lesson/loop";
import type { Board, BoardEvent, BoardLayout } from "@/lib/board/types";
import type { StyleTokens, TreeNode } from "@/lib/types";
import type { VoiceId } from "@/lib/voices";
import { isPressed, isTyping } from "./keys";
import { onlyOnce } from "./once";
import { IconButton } from "./ui";

/**
 * What the checks in the browser read: when each part of a turn came, in performance.now() of the page, and what's on the
 * board. fail: a widget's frame says it failed, as a broken one would, to check that its job rewrites it.
 */
interface Check {
  marks: { what: string; turn: number | null; at: number }[]; voice: () => ReturnType<BoardVoice["timings"]>; sound: () => ReturnType<BoardVoice["sound"]>; doing: () => string;
  things: () => { id: string; kind: string; status: string; job: string | null }[]; said: () => { sayId: string; text: string }[];
  fail: (id: string, error: string) => void;
  /** What's happening inside a widget, as the page keeps it (tests/interface/drive.ts). */
  widget?: (id: string) => ReturnType<BoardStore["widgets"]["get"]>;
}
declare global { interface Window { __boardCheck?: Check } }

interface Props {
  session: SessionStore;
  open: OpenBoard;
  sessionId: string;
  /** The slide it was opened from, beside the board in the half layout. */
  node: TreeNode | null;
  tokens: StyleTokens;
  /** How fast he talks, and in whose voice, as in Play. */
  speed: number;
  voice: VoiceId;
}

/** Where the tip of his pen is while he draws. Only he moves with it (BoardGuide), at every frame, and the board isn't drawn again. */
function createPen(): PenTip {
  let at: Spot | null = null;
  const all = new Set<() => void>();
  return {
    get: () => at,
    set: (next) => { at = next; for (const f of all) f(); },
    subscribe: (f) => { all.add(f); return () => all.delete(f); },
  };
}

interface Live { store: BoardStore; voice: BoardVoice; talk: Talk }
type Note = { text: string; href?: string };

const NOTE_MS = 6000;

/**
 * Talking on the board is play mode's talking (lib/client/talk.ts), with every sentence going to the board instead of to the
 * slide. What it would do to the lesson does nothing here: the lesson waits under the board.
 */
function boardTalk(session: SessionStore, store: BoardStore, voice: BoardVoice): Talk {
  const talkStore: TalkStore = {
    getState: () => ({ ...session.getState(), loop: { ...initialLoop, teaching: true }, popover: null, pen: null, asks: [], news: [] }),
    subscribe: session.subscribe,
    dispatch: () => {},
    // Their first word stops him. "Next" and "go on" let him go on.
    teach: (what) => {
      if (what.type === "touched") store.player.hold(true);
      else if (what.type === "next" || (what.type === "hold" && !what.on)) store.player.goOn();
    },
    ask: (event) => {
      store.send({ source: "voice", text: event.question });
      return `board-${Date.now()}`;
    },
    pick: () => {},
    frame: () => null,
    look: async () => ({}),
  };
  return createTalk(talkStore, undefined, () => voice.saying());
}

export function BoardStage({ session, open, sessionId, node, tokens, speed, voice: speaker }: Props) {
  const [live, setLive] = useState<Live | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const speedRef = useRef(speed);
  useEffect(() => { speedRef.current = speed; live?.voice.setSpeed(speed); }, [speed, live]);
  const speakerRef = useRef(speaker);
  useEffect(() => { speakerRef.current = speaker; live?.voice.setVoice(speaker); }, [speaker, live]);

  useEffect(() => {
    const check: Check = { marks: [], voice: () => [], sound: () => null, doing: () => "", things: () => [], said: () => [], fail: () => {} };
    const mark = (what: string, turn: number | null) => check.marks.push({ what, turn, at: Math.round(performance.now()) });
    const voice = createBoardVoice(speedRef.current, speakerRef.current);
    // Saving a thing, his `save` or their button: once for each as it is, and again only once it has changed.
    const saved = new Map<string, { as: string; libraryId: string }>();
    let noteTimer: ReturnType<typeof setTimeout> | undefined;
    const tell = (next: Note) => {
      clearTimeout(noteTimer);
      setNote(next);
      noteTimer = setTimeout(() => setNote(null), NOTE_MS);
    };
    const save = async (id: string) => {
      const thing = store.getState().things.find((t) => t.id === id);
      if (!thing) return;
      const as = JSON.stringify(savedOf(thing.item)), had = saved.get(id);
      const libraryId = had?.as === as ? had.libraryId : await saveThing(thing.item, { boardId: open.boardId, thingId: id }).catch(() => null);
      if (!libraryId) return tell({ text: words.notSaved });
      saved.set(id, { as, libraryId });
      tell({ text: words.saved, href: `/library/${libraryId}` });
    };
    const store = createBoardStore(open.boardId, { voice, onTiming: mark, onSave: (id) => void save(id) });
    const talk = boardTalk(session, store, voice);
    // The tour card's buttons ask the open board for something, as if they had typed it (components/tour/TourInDeck.tsx).
    const askBoard = (e: Event) => { const text = (e as CustomEvent<string>).detail; if (text) store.send({ source: "typed", text }); };
    window.addEventListener("learnease:board-ask", askBoard);
    check.voice = () => voice.timings();
    check.sound = () => voice.sound();
    check.doing = () => JSON.stringify(store.player.getState());
    check.things = () => store.getState().things.map((t) => ({
      id: t.id, kind: t.item.type === "widget" ? t.item.widget.kind : t.item.kind, status: t.status, job: t.job?.state ?? null,
    }));
    check.said = () => store.getState().said.map(({ sayId, text }) => ({ sayId, text }));
    check.fail = (id, error) => store.event({ type: "widget", id, state: "failed", error });
    check.widget = (id) => store.widgets.get(id);
    window.__boardCheck = check;
    setLive({ store, voice, talk });
    const intro: Line = {
      key: `step ${open.lessonId} ${open.stepId}`, sayId: null, text: open.say, at: null, face: "attentive",
      source: { session: sessionId, lessonId: open.lessonId, stepId: open.stepId },
    };
    // After a moment, so a mount that React undoes at once (Strict Mode) sends nothing.
    const start = setTimeout(() => {
      mark("opened", null);
      store.open(open.topic, intro, open.again);
    }, 0);
    const closed = store.subscribe(() => { if (store.getState().closed) session.teach({ type: "boardClosed" }); });
    return () => {
      clearTimeout(start);
      clearTimeout(noteTimer);
      closed();
      talk.stop();
      window.removeEventListener("learnease:board-ask", askBoard);
      store.dispose();
      voice.dispose();
    };
  }, [session, open.boardId, open.stepId, open.lessonId, open.topic, open.say, open.again, sessionId]);

  const look = useStore(session, (s) => s.prefs.look);
  if (!live) return null;
  // Beside the lesson and not in it: nothing of the lesson can be reached while a board is open.
  return createPortal(
    <MascotStyle look={look}><Board live={live} open={open} node={node} tokens={tokens} note={note} /></MascotStyle>,
    document.body,
  );
}

function Board({ live, open, node, tokens, note }: { live: Live; open: OpenBoard; node: TreeNode | null; tokens: StyleTokens; note: Note | null }) {
  const { store, voice, talk } = live;
  const [pen] = useState(createPen);
  /** Where everything on the board is on the screen, for him to stand at, and how much of its bottom his words lie over. */
  const [seen, setSeen] = useState<{ rects: Record<string, DOMRect>; room: BoardRoom | null }>({ rects: {}, room: null });
  const [covered, setCovered] = useState(0);
  const loaded = useBoard(store, (s) => s.board);
  const things = useBoard(store, (s) => s.things);
  const layout = useBoard(store, (s) => s.layout);
  const focus = useBoard(store, (s) => s.focus);
  const early = useBoard(store, (s) => s.early);
  const making = useBoard(store, (s) => s.making);
  const line = useSyncPlayerLine(store);
  // Until the board has come from the server, it is what the step said it would be.
  const board: Board = useMemo(() => loaded ?? {
    id: open.boardId, sessionId: "", nodeId: open.nodeId, title: open.topic, layout: open.layout, turns: 0, createdAt: 0, updatedAt: 0,
  }, [loaded, open]);
  const focused = focus ? things.find((t) => t.id === focus && t.item.type === "widget") : undefined;

  /* keys: V to talk and Space to pause, as in Play. The lesson's own keys wait under the board. */
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (isTyping(e.target)) return;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (key === "v") {
        e.preventDefault();
        if (!e.repeat) {
          if (!talk.getState().on) store.player.hold(true);
          talk.down();
        }
      } else if (key === " " && !isPressed(e.target)) {
        e.preventDefault();
        const { doing } = store.player.getState();
        if (doing === "held") store.player.goOn();
        else store.player.hold();
      } else if (key === "Escape" && store.getState().focus) {
        store.setFocus(null);
        store.event({ type: "pressed", button: "focus", id: null });
      }
    };
    const up = (e: KeyboardEvent) => { if (e.key.toLowerCase() === "v") talk.up(); };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [store, talk]);

  // V let go with nothing said: he goes on, as in Play.
  useEffect(() => {
    let was = talk.getState();
    let sent = store.getState().asked;
    return talk.subscribe(() => {
      const now = talk.getState();
      const asked = store.getState().asked;
      if (was.on && !now.on && !now.words && asked === sent) store.player.goOn();
      if (now.on && !was.on) sent = asked;
      was = now;
    });
  }, [store, talk]);

  const onEvent = (e: BoardEvent) => {
    if (e.type === "widget") window.__boardCheck?.marks.push({ what: `widget ${e.state} ${e.id}`, turn: null, at: Math.round(performance.now()) });
    store.event(e);
  };
  const at = line.speaking ? line.at : null;
  // The keyboard comes to the board as it opens, so the first Tab goes to the first thing of its own.
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => stage.current?.focus({ preventScroll: true }), []);

  return (
    <div ref={stage} tabIndex={-1} data-board-stage className="quiet-focus fixed inset-0 z-[60] flex flex-col bg-ground">
      <div className="min-h-0 flex-1">
        <BoardView board={board} things={things} layout={layout} speaking={at} pointing={at} early={early} arriving={making}
          slide={node && <SlideFrame html={node.html} source={node.kind === "trunk" ? "upload" : "generated"} tokens={tokens} title={node.title} interactive={false} />}
          onEvent={onEvent} onRects={(rects, room) => setSeen({ rects, room })} covered={covered} onPen={pen.set} widgets={store.widgets}
          onReturn={() => { onlyOnce(); store.close(); }}
          onLayout={(l: BoardLayout) => store.setLayout(l)}
          onTouch={(id) => store.touched(id)} />
      </div>
      <BoardGuide store={store} voice={voice} talk={talk} {...seen} onCovered={setCovered} pen={pen} onTyping={() => store.player.hold(true)} onDropped={() => store.player.goOn()} note={note} />
      {focused?.item.type === "widget" && (
        <div data-board-focus className="bd-focus" onPointerDown={(e) => { if (e.target === e.currentTarget) store.setFocus(null); }}>
          <div className="bd-focus-card" data-kind="widget">
            <IconButton icon="close" label={copy.answer.dismiss} className="absolute right-2 top-2 z-10"
              onClick={() => { store.setFocus(null); store.event({ type: "pressed", button: "focus", id: null }); }} />
            <WidgetFrame spec={focused.item.widget} id={focused.id} interactive chrome={false}
              onEvent={(e) => { if (e.type === "answer") store.event({ type: "answered", id: focused.id, at: Date.now(), answer: e.answer }); }}
              onSave={() => store.event({ type: "pressed", button: "save", id: focused.id })} />
          </div>
        </div>
      )}
    </div>
  );
}

/** The thing the line he's saying is about, while he's saying it. */
function useSyncPlayerLine(store: BoardStore): { at: string | null; speaking: boolean } {
  const [state, setState] = useState(() => store.player.getState());
  useEffect(() => store.player.subscribe(() => setState(store.player.getState())), [store]);
  return { at: state.line?.at ?? null, speaking: state.doing === "saying" };
}
