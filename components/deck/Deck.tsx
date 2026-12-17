"use client";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Guide } from "@/components/guide/Guide";
import { MascotStyle } from "@/components/guide/Mascot";
import { Settings } from "@/components/guide/Settings";
import { Breadcrumbs } from "@/components/tree/Breadcrumbs";
import { BranchEndBar } from "@/components/tree/BranchEndBar";
import { TreeDrawer } from "@/components/tree/TreeDrawer";
import { combine, createSessionStore, exchanges, outcome, shownNodes, speaking, useStore, WHOLE_SLIDE, type News, type SessionStore } from "@/lib/client/session-store";
import { createTalk } from "@/lib/client/talk";
import { branchExit, nextId, parentId, prevId, slideAfter, slideBefore } from "@/lib/client/tree";
import { copy } from "@/lib/copy";
import { tapMeans } from "@/lib/lesson/loop";
import type { BBox, FrameSelection, FrameTap, Selection } from "@/lib/types";
import { AnswerCard, tryAgain } from "./AnswerCard";
import { Answers } from "./Answers";
import { AskPopover } from "./AskPopover";
import { Banner } from "./Banner";
import { ChatPanel } from "./ChatPanel";
import "./deck.css";
import { canRepeat, commandFor, isPressed, isTyping, type Command } from "./keys";
import { Markers, MarkerVoice } from "./Markers";
import { NodeState } from "./NodeState";
import { Ink, Pen } from "./Pen";
import { Progress } from "./Progress";
import type { Size } from "./place";
import { SlideStack } from "./SlideStack";
import { SpeedOverlay } from "./SpeedOverlay";
import { Toolbar } from "./Toolbar";
import { cx } from "./ui";

export function Deck({ sessionId }: { sessionId: string }) {
  const [store] = useState(() => createSessionStore(sessionId));
  useEffect(() => store.start(), [store]);
  const status = useStore(store, (s) => s.status);
  const look = useStore(store, (s) => s.prefs.look);

  if (status === "ready") return <MascotStyle look={look}><Study store={store} /></MascotStyle>;
  return (
    <main className="grid h-dvh place-content-center justify-items-center gap-5 px-6 text-center" aria-busy={status === "loading"}>
      {status === "failed" && (
        <>
          <p className="text-lg">{copy.deck.loadFailed}</p>
          <div className="flex gap-3">
            <button type="button" onClick={() => void store.load()} className="h-10 cursor-pointer rounded-md bg-you px-4 font-semibold text-ink hover:bg-you/75">
              {copy.ask.retry}
            </button>
            <Link href="/" className="grid h-10 place-items-center rounded-md px-4 text-ink-dim hover:bg-soft hover:text-ink">
              {copy.deck.backToCourses}
            </Link>
          </div>
        </>
      )}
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
  const [talk] = useState(() => createTalk(store));
  useEffect(() => () => talk.stop(), [talk]);
  const info = useStore(store, (s) => s.info)!;
  const saved = useStore(store, (s) => s.nodes);
  const checking = useStore(store, (s) => s.checking);
  const asks = useStore(store, (s) => s.asks);
  const savedAsks = useStore(store, (s) => s.saved);
  const currentId = useStore(store, (s) => s.currentId);
  const popover = useStore(store, (s) => s.popover);
  const pen = useStore(store, (s) => s.pen);
  const draft = useStore(store, (s) => s.draft.popover);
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
  const [speedOpen, setSpeedOpen] = useState(false);
  const fullscreen = useSyncExternalStore(onFullscreenChange, isFullscreen, never);

  const nodes = useMemo(() => shownNodes({ nodes: saved, checking }), [saved, checking]);
  const history = useMemo(() => exchanges({ nodes: saved, asks, saved: savedAsks, checking, promoting, shown, prefs }), [saved, asks, savedAsks, checking, promoting, shown, prefs]);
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
    }
  }, [store, dispatch, jump, talk]);

  /** The one handler. Keys pressed inside a slide arrive here too, through SlideFrame. */
  const onKey = useCallback((key: string, repeat: boolean) => {
    const command = commandFor(key, store.getState().loop.teaching);
    if (command && (!repeat || canRepeat(command))) run(command);
    return command !== null;
  }, [store, run]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (isTyping(e.target) && e.key !== "Escape") return;
      if (e.key === " " && isPressed(e.target)) return;
      if (onKey(e.key, e.repeat)) e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent) => { if (e.key.toLowerCase() === "v") talk.up(); };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [onKey, talk]);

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
  const lines = combine(speaking({ news, popover, answersOpen, chatOpen, reply, asks, saved: savedAsks, currentId }));
  const working = history.some((x) => ["working", "building"].includes(outcome(x).state));
  const ready = current.status === "ready";
  const { teaching } = prefs;
  const exit = branchExit(nodes, current.id);
  const atEnd = current.kind === "trunk" && !nextId(nodes, current.id);
  const marked = spot ?? focused?.ask.selection;
  const highlight: BBox | null = marked?.kind === "drawing" ? null : marked?.bbox ?? null;

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <div className="relative flex min-h-0 flex-1">
        <TreeDrawer nodes={nodes} currentId={current.id} open={treeOpen}
          onClose={() => dispatch({ type: "panel", panel: "tree", open: false })}
          // The map lies over the left of the slide, so it makes way for the one just picked.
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
          <div ref={stageRef} tabIndex={-1} className={cx("quiet-focus relative min-h-0 flex-1", !fullscreen && "m-3")}>
            <SlideStack store={store} nodes={saved} checking={checking} currentId={current.id} show={ready} tokens={info.tokens}
              highlight={highlight} onKey={onKey} onTap={teaching ? onTap : null} />
            {stage && (
              <>
                {!ready && <NodeState node={current} stage={stage} onRetry={() => store.retry(current.id)} />}
                {ready && here.length > 0 && (
                  <Markers list={here} stage={stage} margin={info.tokens.spacing.margin} openKey={focused?.key ?? null}
                    onPick={(key) => dispatch(key === reply ? { type: "closeReply" } : { type: "openReply", key })} />
                )}
                {!pen && (
                  <Guide store={store} stage={stage} node={current} nodes={nodes} talk={history} voice={talk} lines={lines} working={working}
                    covered={!!popover || answersOpen || !!card} cardKey={card?.key ?? null} onNews={follow} onAsk={() => run("ask")} />
                )}
                {ready && pen && (
                  <Pen stage={stage} strokes={pen} onStroke={(stroke) => dispatch({ type: "stroke", stroke })} onPause={() => dispatch({ type: "drawn" })}
                    onUndo={() => dispatch({ type: "undoStroke" })} onDone={() => dispatch({ type: "pen", on: false })} />
                )}
                {!popover && focused?.ask.selection.strokes && <Ink strokes={focused.ask.selection.strokes} stage={stage} />}
                {popover && (
                  // While a drawing grows, the box stays the same one and keeps what's typed in it.
                  <AskPopover key={popover.selection.kind === "drawing" ? "drawing" : String(popover.selection.bbox)} stage={stage} selection={popover.selection} draft={draft} off={prefs.off} home={stageRef}
                    onDraft={(text) => dispatch({ type: "draft", where: "popover", text })}
                    onAsk={(preset, question) => ask(popover.selection, "popover", preset, question)} />
                )}
                {card && !popover && (
                  <AnswerCard key={card.key} store={store} stage={stage} x={card} onOpen={open}
                    onClose={() => dispatch({ type: "closeReply" })} />
                )}
                {answersOpen && <Answers list={answered} onPick={(key) => dispatch({ type: "openReply", key })} />}
              </>
            )}
            {info.updateAvailable && !bannerClosed && (
              <Banner busy={refreshing} onRefresh={store.refresh} onClose={() => dispatch({ type: "closeBanner" })} />
            )}
            {settingsOpen && <Settings prefs={prefs} onChange={store.setPrefs} onClose={() => dispatch({ type: "panel", panel: "settings", open: false })} />}
            {speedOpen && <SpeedOverlay sessionId={info.id} onClose={() => setSpeedOpen(false)} />}
            <MarkerVoice news={news} />
          </div>
        </main>

        {chatOpen && (
          <ChatPanel store={store} list={history} news={news} nodes={nodes} current={current} onOpen={open} onJump={jump} onNews={follow} home={stageRef}
            onSend={(question) => ask(WHOLE_SLIDE, "chat", null, question)} />
        )}
      </div>

      <Progress nodes={nodes} currentId={current.id} onJump={jump} />
      <Toolbar run={run} teaching={teaching}
        canPrevious={!!(teaching ? slideBefore : prevId)(nodes, current.id)} canNext={!!(teaching ? slideAfter : nextId)(nodes, current.id)} canAsk={ready}
        path={<Breadcrumbs nodes={nodes} currentId={current.id} onJump={jump} />}
        middle={exit ? <BranchEndBar nodes={nodes} currentId={current.id} onJump={jump} />
          : atEnd && <p className="px-2 text-sm text-ink-dim">{copy.deck.endOfCourse}</p>}
        answers={answered.length} open={{ tree: treeOpen, chat: chatOpen, ask: !!popover && !pen, pen: !!pen, answers: answersOpen, settings: settingsOpen }}
        onAnswers={() => dispatch({ type: "panel", panel: "answers", open: !answersOpen })} fullscreen={fullscreen}
        onSettings={() => dispatch({ type: "panel", panel: "settings", open: !settingsOpen })} unread={news.some((n) => n.state !== "read")} />
    </div>
  );
}
