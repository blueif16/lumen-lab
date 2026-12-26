"use client";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CropMarks } from "@/components/decor/CropMarks";
import "@/components/decor/decor.css";
import { PendingSheet } from "@/components/decor/Sheet";
import { endOf } from "@/components/guide/end";
import { Guide } from "@/components/guide/Guide";
import { Dots } from "@/components/guide/Listening";
import { MascotStyle } from "@/components/guide/Mascot";
import { Settings } from "@/components/guide/Settings";
import { TourInDeck } from "@/components/tour/TourInDeck";
import { showButtons } from "@/lib/tour/quick";
import { BranchEndBar } from "@/components/tree/BranchEndBar";
import { TreeDrawer } from "@/components/tree/TreeDrawer";
import { combine, createSessionStore, exchanges, isHelping, shownNodes, speaking, useStore, WHOLE_SLIDE, type News, type SessionStore } from "@/lib/client/session-store";
import { createSpeech, PAUSE_MS, readPlay, savePlay, SPEED, type PlayPrefs } from "@/lib/client/speech";
import { openLesson } from "@/lib/client/open-lesson";
import { createTalk } from "@/lib/client/talk";
import { branchExit, nextId, parentId, prevId, slideAfter, slideBefore } from "@/lib/client/tree";
import { copy } from "@/lib/copy";
import { isLeading, isTalking, tapMeans } from "@/lib/lesson/loop";
import type { BBox, FrameSelection, FrameTap, Selection } from "@/lib/types";
import { AnswerCard, tryAgain } from "./AnswerCard";
import { BoardStage } from "./BoardStage";
import { Answers } from "./Answers";
import { Banner } from "./Banner";
import { ChatPanel } from "./ChatPanel";
import "./deck.css";
import { canRepeat, commandFor, isPressed, isTyping, type Command } from "./keys";
import { Markers, MarkerVoice } from "./Markers";
import { NodeState } from "./NodeState";
import { useStartsAt } from "./opened";
import { Ink, Pen } from "./Pen";
import { fitCanvas, type Size } from "./place";
import { Rail } from "./Rail";
import { SlideStack } from "./SlideStack";
import { SpeedOverlay } from "./SpeedOverlay";
import { Toolbar } from "./Toolbar";
import { useNoted } from "./transcript";

export function Deck({ sessionId }: { sessionId: string }) {
  const startsAt = useStartsAt();
  const [store] = useState(() => createSessionStore(sessionId, startsAt));
  useEffect(() => store.start(), [store]);
  useEffect(() => openLesson(store), [store]);
  const status = useStore(store, (s) => s.status);
  const look = useStore(store, (s) => s.prefs.look);

  if (status === "ready") return <MascotStyle look={look}><Study store={store} /></MascotStyle>;
  const failed = status === "failed";
  // The canvas and a sheet that isn't there yet, the size the slide will have.
  return (
    <main className="decor-dots grid h-dvh place-items-center p-10" aria-busy={!failed}>
      <PendingSheet edge={failed ? "border-2 border-failed" : undefined}
        className="aspect-video w-[min(100%,calc((100dvh-80px)*16/9),1100px)]">
        <div className="grid size-full place-content-center justify-items-center gap-5 px-8 text-center">
          {failed ? (
            <>
              <p role="alert" className="text-lg">{copy.deck.loadFailed}</p>
              <div className="flex gap-3">
                <button type="button" onClick={() => void store.load()} className="key h-10 cursor-pointer rounded-[10px] bg-you px-4 font-semibold text-ink">
                  {copy.ask.retry}
                </button>
                <Link href="/courses" className="grid h-10 place-items-center rounded-[10px] px-4 text-ink-dim hover:bg-soft hover:text-ink">
                  {copy.deck.backToCourses}
                </Link>
              </div>
            </>
          ) : (
            <p role="status" className="if-slow rounded-full bg-card px-4 py-1.5 text-[15px] text-ink-dim">{copy.around.opening}<Dots /></p>
          )}
        </div>
      </PendingSheet>
    </main>
  );
}

const onFullscreenChange = (f: () => void) => {
  document.addEventListener("fullscreenchange", f);
  return () => document.removeEventListener("fullscreenchange", f);
};
const isFullscreen = () => document.fullscreenElement !== null;
const never = () => false;

function Study({ store }: { store: SessionStore }) {
  const { dispatch } = store;
  /* Play mode: his voice, and how they want it. Kept in this browser. */
  const sessionId = store.getState().info!.id;
  const [play, setPlay] = useState<PlayPrefs>(() => readPlay(sessionId));
  const [speech] = useState(() => createSpeech(store, sessionId, SPEED[play.speed], play.voice));
  useEffect(() => speech.start(), [speech]);
  // Remembered from before, Play waits for them to start it: a page that talks as it opens would be a surprise.
  useEffect(() => { store.teach({ type: "pace", play: play.play, gap: PAUSE_MS[play.pause] }); }, [store]); // eslint-disable-line react-hooks/exhaustive-deps
  const played = useRef(play);
  const changePlay = useCallback((changes: Partial<PlayPrefs>) => {
    const next = { ...played.current, ...changes };
    played.current = next;
    setPlay(next);
    savePlay(next, sessionId);
    speech.setSpeed(SPEED[next.speed]);
    speech.setVoice(next.voice);
    store.teach({ type: "pace", play: next.play, gap: PAUSE_MS[next.pause], start: true });
  }, [store, speech, sessionId]);
  /** The play button, with its key: Play begins, or he pauses and goes on. At the end there's nothing to play. */
  const playOrPause = useCallback(() => {
    const s = store.getState(), { loop } = s;
    if (loop.ended) return;
    if (!loop.play) return changePlay({ play: true });
    store.teach({ type: "hold", on: isTalking(loop, shownNodes(s)) });
  }, [store, changePlay]);
  const [talk] = useState(() => createTalk(store, undefined, () => speech.saying()));
  useEffect(() => () => talk.stop(), [talk]);
  /** A board he opened. The lesson waits under it, and the board has its own keys and its own listening. */
  const board = useStore(store, (s) => s.loop.board);
  useEffect(() => { if (board) talk.stop(); }, [board, talk]);
  // Under it nothing of the lesson can be reached. When it closes, the keyboard comes back from it.
  const isCovered = !!board;
  useEffect(() => {
    const slide = stageRef.current;
    if (isCovered) return () => slide?.focus({ preventScroll: true });
  }, [isCovered]);
  const info = useStore(store, (s) => s.info)!;
  const saved = useStore(store, (s) => s.nodes);
  const checking = useStore(store, (s) => s.checking);
  const asks = useStore(store, (s) => s.asks);
  const savedAsks = useStore(store, (s) => s.saved);
  const currentId = useStore(store, (s) => s.currentId);
  const popover = useStore(store, (s) => s.popover);
  const pen = useStore(store, (s) => s.pen);
  const reply = useStore(store, (s) => s.reply);
  const news = useStore(store, (s) => s.news);
  const promoting = useStore(store, (s) => s.promoting);
  const shown = useStore(store, (s) => s.shown);
  const prefs = useStore(store, (s) => s.prefs);
  const settingsOpen = useStore(store, (s) => s.settingsOpen);
  const treeOpen = useStore(store, (s) => s.treeOpen);
  const chatOpen = useStore(store, (s) => s.chatOpen);
  const answersOpen = useStore(store, (s) => s.answersOpen);
  const bannerClosed = useStore(store, (s) => s.bannerClosed);
  const refreshing = useStore(store, (s) => s.refreshing);
  const playing = useStore(store, (s) => isTalking(s.loop, shownNodes(s)));
  const ended = useStore(store, (s) => s.loop.ended);
  const helping = useStore(store, isHelping);
  const [speedOpen, setSpeedOpen] = useState(false);
  /** What the companion is being carried over. */
  const [over, setOver] = useState<BBox | null>(null);
  const fullscreen = useSyncExternalStore(onFullscreenChange, isFullscreen, never);

  const nodes = useMemo(() => shownNodes({ nodes: saved, checking }), [saved, checking]);
  const history = useMemo(() => exchanges({ nodes: saved, asks, saved: savedAsks, checking, promoting, shown, prefs }), [saved, asks, savedAsks, checking, promoting, shown, prefs]);
  const noted = useNoted(store);
  const current = nodes.find((n) => n.id === currentId) ?? null;
  const here = useMemo(() => history.filter((x) => x.nodeId === currentId), [history, currentId]);
  const answered = here.filter((x) => x.answer);
  const focused = here.find((x) => x.key === reply);
  const card = chatOpen ? undefined : focused;

  /* the stage */

  const stageRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Size | null>(null);
  useEffect(() => {
    const el = stageRef.current!;
    const observer = new ResizeObserver(() => setStage({ w: el.clientWidth, h: el.clientHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  /* moving and keys */

  /** Only to look: the lesson there waits for them. */
  const jump = useCallback((nodeId: string) => dispatch({ type: "goto", nodeId }), [dispatch]);
  /** A slide that was made for them. Its lesson begins at once. */
  const open = useCallback((nodeId: string) => dispatch({ type: "goto", nodeId, teach: true }), [dispatch]);
  // The slide that had the keyboard has just been hidden, so the keyboard comes back to the deck.
  useLayoutEffect(() => {
    if (document.activeElement instanceof HTMLIFrameElement) stageRef.current?.focus({ preventScroll: true });
  }, [currentId]);

  const run = useCallback((command: Command) => {
    const s = store.getState();
    if (!s.currentId) return;
    const isReady = () => shownNodes(s).find((n) => n.id === s.currentId)?.status === "ready";
    const go = (id: string | null) => { if (id) jump(id); };
    switch (command) {
      case "step": return store.teach({ type: "next" });
      case "stepBack": return store.teach({ type: "back" });
      case "previous": return go((s.loop.teaching ? slideBefore : prevId)(s.nodes, s.currentId));
      case "next": return go((s.loop.teaching ? slideAfter : nextId)(s.nodes, s.currentId));
      case "parent": return go(parentId(s.nodes, s.currentId));
      case "tree": return dispatch({ type: "panel", panel: "tree", open: !s.treeOpen });
      case "chat": return dispatch({ type: "panel", panel: "chat", open: !s.chatOpen });
      case "ask": {
        if (s.popover) return dispatch({ type: "closePopover" });
        if (isReady()) dispatch({ type: "select", selection: WHOLE_SLIDE });
        return;
      }
      case "draw":
        if (s.pen || isReady()) dispatch({ type: "pen", on: !s.pen });
        return;
      case "speed": return setSpeedOpen((open) => !open);
      case "fullscreen":
        // Refused when the browser doesn't allow it. There is nothing to undo then.
        void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
        return;
      case "talk": return talk.down();
      case "escape": return dispatch({ type: "escape" });
      case "play": return playOrPause();
    }
  }, [store, dispatch, jump, talk, playOrPause]);

  /** The buttons once more, on this slide. He talks, because the first thing they do is stop him. */
  const onButtons = useCallback(() => {
    dispatch({ type: "panel", panel: "settings", open: false });
    showButtons(info.id, info.courseId);
    store.teach({ type: "hold", on: false });
  }, [store, dispatch, info.id, info.courseId]);

  /** The one handler. Keys pressed inside a slide arrive here too, through SlideFrame. */
  const onKey = useCallback((key: string, repeat: boolean) => {
    const { loop } = store.getState();
    // A slide under the board may still have the keyboard: the board's keys are its own.
    if (loop.board) return false;
    const command = commandFor(key, isLeading(loop), loop.play);
    if (command && (!repeat || canRepeat(command))) run(command);
    return command !== null;
  }, [store, run]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (store.getState().loop.board) return;
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (isTyping(e.target) && e.key !== "Escape") return;
      if (e.key === " " && isPressed(e.target)) return;
      if (onKey(e.key, e.repeat)) e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent) => { if (e.key.toLowerCase() === "v" && !store.getState().loop.board) talk.up(); };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [store, onKey, talk]);

  /** A tap on the slide, while the companion teaches. */
  const onTap = useCallback(({ selection, n }: FrameTap) => {
    const s = store.getState();
    const node = s.nodes.find((x) => x.id === s.currentId);
    if (!node) return;
    // Something else lies over the slide. A tap beside it puts it away, and nothing more.
    if (s.settingsOpen) return dispatch({ type: "panel", panel: "settings", open: false });
    if (!s.popover && s.loop.boxed) return dispatch({ type: "escape" });
    switch (tapMeans(s.loop, node, !!s.popover, !!selection)) {
      case "next": return store.teach({ type: "next" });
      case "check": return store.teach({ type: "tap", n });
      case "ask": return dispatch(selection ? { type: "select", selection } : { type: "unselect" });
      case "close": return dispatch({ type: "unselect" });
    }
  }, [store, dispatch]);

  /* asking */

  /** The picture of the spot that is being asked about. It's made while the student types, so nobody waits for it. */
  const seen = useRef<{ selection: Selection; look: Promise<Partial<Selection>> } | null>(null);
  const spot = popover?.selection;
  useEffect(() => {
    const worthSeeing = spot && (spot.kind === "drawing" || (spot as FrameSelection).visual);
    const frame = worthSeeing && popover && store.frame(popover.nodeId);
    seen.current = frame ? { selection: spot, look: store.look(popover.nodeId, spot, frame) } : null;
  }, [store, spot, popover]);

  const ask = (selection: Selection, source: "popover" | "chat", preset: Parameters<typeof store.ask>[0]["preset"], question: string | null) => {
    if (currentId) {
      store.ask({ nodeId: currentId, selection, preset, question, source }, undefined,
        seen.current?.selection === selection ? seen.current.look : undefined);
    }
  };
  /** The button beside something the companion said. */
  const follow = (n: News) => {
    const x = history.find((t) => t.key === n.key);
    if (n.kind === "slides") return open(n.slides[0]);
    if (!x) return;
    if (n.kind === "shown") return open(x.nodeId);
    if (n.kind === "failed") return tryAgain(store, x);
    // Where it was asked is where it's read: in the chat, or beside the selection on its own slide.
    if (chatOpen || x.ask.source === "chat") dispatch({ type: "panel", panel: "chat", open: true });
    else jump(x.nodeId);
    dispatch({ type: "openReply", key: x.key });
  };

  if (!current) return null;
  // An answer he says on the slide himself isn't news.
  const isSaid = (n: News) => n.kind === "answer" && !!history.find((x) => x.key === n.key)?.shown;
  const lines = combine(speaking({ news, popover, answersOpen, chatOpen, reply, asks, saved: savedAsks, currentId }, helping).filter((n) => !isSaid(n)));
  const ready = current.status === "ready";
  const { teaching } = prefs;
  const exit = branchExit(nodes, current.id);
  // With more units to come it isn't the end of the course, and his card there says what it is.
  const { next } = endOf(info.units, nodes, {});
  const atEnd = current.kind === "trunk" && !nextId(nodes, current.id) && !next;
  const marked = spot ?? focused?.ask.selection;
  const highlight: BBox | null = over ?? (marked?.kind === "drawing" ? null : marked?.bbox ?? null);

  return (
    <div className="decor-dots flex h-dvh flex-col overflow-hidden" inert={isCovered}>
      <Rail course={info.courseTitle} courseId={info.courseId} nodes={nodes} currentId={current.id} onJump={jump} />
      <div className="relative flex min-h-0 flex-1">
        <TreeDrawer nodes={nodes} currentId={current.id} course={info.courseTitle} open={treeOpen}
          onClose={() => dispatch({ type: "panel", panel: "tree", open: false })}
          // Also when it's the one they're on.
          onJump={(id) => { jump(id); dispatch({ type: "panel", panel: "tree", open: false }); }} />

        <main className="flex min-w-0 flex-1 flex-col">
          {current.fallback && ready && (
            <div className="flex min-h-9 items-center justify-center gap-3 px-4 text-sm text-ink-dim">
              <p>{copy.deck.plainVersion}</p>
              <button type="button" onClick={() => store.retry(current.id)} className="cursor-pointer rounded font-medium text-ink underline underline-offset-2">
                {copy.deck.retry}
              </button>
            </div>
          )}
          {/* Room on every side for the sheet's crop marks and its shadow. */}
          <div ref={stageRef} tabIndex={-1} className="quiet-focus relative mx-5 my-3.5 min-h-0 flex-1"
            // In Play the pen stops him at once, like a touch on the slide.
            onPointerDownCapture={(e) => { if ((e.target as Element).closest("[data-pen]") && store.getState().loop.play) store.teach({ type: "touched", onSlide: false }); }}>
            {stage && <Sheet stage={stage} />}
            <SlideStack store={store} nodes={saved} checking={checking} currentId={current.id} show={ready} tokens={info.tokens}
              highlight={highlight} onKey={onKey} onTap={teaching ? onTap : null} />
            {stage && (
              <>
                {!ready && <NodeState node={current} stage={stage} onRetry={() => store.retry(current.id)} />}
                {ready && here.length > 0 && (
                  <Markers list={here} stage={stage} margin={info.tokens.spacing.margin} openKey={focused?.key ?? null}
                    onPick={(key) => dispatch(key === reply ? { type: "closeReply" } : { type: "openReply", key })} />
                )}
                {ready && pen && (
                  <Pen stage={stage} strokes={pen} onStroke={(stroke) => dispatch({ type: "stroke", stroke })} onPause={() => dispatch({ type: "drawn" })}
                    onUndo={() => dispatch({ type: "undoStroke" })} onDone={() => dispatch({ type: "pen", on: false })} />
                )}
                {!popover && focused?.ask.selection.strokes && <Ink strokes={focused.ask.selection.strokes} stage={stage} />}
                {(!pen || popover) && (
                  <Guide store={store} stage={stage} node={current} nodes={nodes} talk={history} voice={talk} speech={speech} onPlay={playOrPause} lines={lines}
                    covered={answersOpen || !!card} drawing={!!pen} home={stageRef} onNews={follow} onBox={() => run("ask")} onOver={setOver}
                    onAsk={(preset, question) => popover && ask(popover.selection, "popover", preset, question)} />
                )}
                {card && !popover && (
                  <AnswerCard key={card.key} store={store} stage={stage} x={card} onOpen={open}
                    onClose={() => dispatch({ type: "closeReply" })} />
                )}
                {answersOpen && <Answers list={answered} onPick={(key) => dispatch({ type: "openReply", key })} />}
              </>
            )}
            {/* At the end of a unit his card has the way to the new slides. */}
            {info.updateAvailable && !bannerClosed && !(ended && next?.status === "ready") && (
              <Banner busy={refreshing} onRefresh={store.refresh} onClose={() => dispatch({ type: "closeBanner" })} />
            )}
            {settingsOpen && <Settings prefs={prefs} onButtons={onButtons} onChange={store.setPrefs} play={play} onPlay={changePlay} onFresh={(fresh) => dispatch({ type: "prefs", prefs: fresh })} onClose={() => dispatch({ type: "panel", panel: "settings", open: false })} />}
            {speedOpen && <SpeedOverlay sessionId={info.id} onClose={() => setSpeedOpen(false)} />}
            <MarkerVoice news={news} />
            <TourInDeck store={store} home={stageRef} />
          </div>
        </main>

        {chatOpen && (
          <ChatPanel store={store} list={history} noted={noted} voice={talk} news={news} nodes={nodes} current={current} onOpen={open} onJump={jump} onNews={follow} home={stageRef}
            onSend={(question) => ask(WHOLE_SLIDE, "chat", null, question)} />
        )}
      </div>

      {board && (
        <BoardStage key={`${board.boardId} ${board.stepId}`} session={store} open={board} sessionId={info.id}
          node={nodes.find((n) => n.id === board.nodeId) ?? null} tokens={info.tokens} speed={SPEED[play.speed]} voice={play.voice} />
      )}

      <Toolbar run={run} teaching={teaching} playing={playing} canPlay={!ended} onPlay={playOrPause}
        canPrevious={!!(teaching ? slideBefore : prevId)(nodes, current.id)} canNext={!!(teaching ? slideAfter : nextId)(nodes, current.id)} canAsk={ready}
        middle={exit ? <BranchEndBar nodes={nodes} currentId={current.id} onJump={jump} />
          : atEnd && <p className="px-2 text-sm whitespace-nowrap text-ink-dim">{copy.deck.endOfCourse}</p>}
        answers={answered.length} open={{ tree: treeOpen, chat: chatOpen, ask: !!popover && !pen, pen: !!pen, answers: answersOpen, settings: settingsOpen }}
        onAnswers={() => dispatch({ type: "panel", panel: "answers", open: !answersOpen })} fullscreen={fullscreen}
        onSettings={() => dispatch({ type: "panel", panel: "settings", open: !settingsOpen })} unread={news.some((n) => n.state !== "read")} />
    </div>
  );
}

/** The teacher's slide, laid on the canvas: its edge, its shadow and its crop marks, behind it. */
function Sheet({ stage }: { stage: Size }) {
  const { x, y, w, h } = fitCanvas(stage);
  return (
    <div aria-hidden className="sheet pointer-events-none absolute rounded-[2px] bg-card" style={{ left: x, top: y, width: w, height: h }}>
      <CropMarks targets />
    </div>
  );
}
