"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Breadcrumbs } from "@/components/tree/Breadcrumbs";
import { BranchEndBar } from "@/components/tree/BranchEndBar";
import { TreeDrawer } from "@/components/tree/TreeDrawer";
import { combine, createSessionStore, exchanges, outcome, shownNodes, speaking, useStore, type News, type SessionStore } from "@/lib/client/session-store";
import { branchExit, nextId, parentId, prevId } from "@/lib/client/tree";
import { copy } from "@/lib/copy";
import type { FrameHandle } from "@/components/frame/SlideFrame";
import type { BBox, FrameSelection, Selection } from "@/lib/types";
import { AnswerCard, tryAgain } from "./AnswerCard";
import { Answers } from "./Answers";
import { AskPopover } from "./AskPopover";
import { Banner } from "./Banner";
import { ChatPanel } from "./ChatPanel";
import { Companion } from "./Companion";
import "./deck.css";
import { commandFor, isTyping, type Command } from "./keys";
import { Markers, MarkerVoice } from "./Markers";
import { NodeState } from "./NodeState";
import { Ink, Pen } from "./Pen";
import { Progress } from "./Progress";
import type { Size } from "./place";
import { SlideStack } from "./SlideStack";
import { SpeedOverlay } from "./SpeedOverlay";
import { Toolbar } from "./Toolbar";
import { cx } from "./ui";

const WHOLE_SLIDE: Selection = { kind: "slide", bbox: null, text: "" };

export function Deck({ sessionId }: { sessionId: string }) {
  const [store] = useState(() => createSessionStore(sessionId));
  useEffect(() => store.start(), [store]);
  const status = useStore(store, (s) => s.status);

  if (status === "ready") return <Study store={store} />;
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
  const treeOpen = useStore(store, (s) => s.treeOpen);
  const chatOpen = useStore(store, (s) => s.chatOpen);
  const answersOpen = useStore(store, (s) => s.answersOpen);
  const bannerClosed = useStore(store, (s) => s.bannerClosed);
  const refreshing = useStore(store, (s) => s.refreshing);
  const [speedOpen, setSpeedOpen] = useState(false);
  const fullscreen = useSyncExternalStore(onFullscreenChange, isFullscreen, never);

  const nodes = useMemo(() => shownNodes({ nodes: saved, checking }), [saved, checking]);
  const talk = useMemo(() => exchanges({ nodes: saved, asks, saved: savedAsks, checking, promoting }), [saved, asks, savedAsks, checking, promoting]);
  const current = nodes.find((n) => n.id === currentId) ?? null;
  const here = useMemo(() => talk.filter((x) => x.nodeId === currentId), [talk, currentId]);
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

  const jump = useCallback((nodeId: string) => {
    dispatch({ type: "goto", nodeId });
    // The slide that had the keyboard is about to be hidden, so the keyboard comes back to the deck.
    if (document.activeElement instanceof HTMLIFrameElement) stageRef.current?.focus({ preventScroll: true });
  }, [dispatch]);

  const run = useCallback((command: Command) => {
    const s = store.getState();
    if (!s.currentId) return;
    const isReady = () => shownNodes(s).find((n) => n.id === s.currentId)?.status === "ready";
    const go = (id: string | null) => { if (id) jump(id); };
    switch (command) {
      case "previous": return go(prevId(s.nodes, s.currentId));
      case "next": return go(nextId(s.nodes, s.currentId));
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
      case "escape": return dispatch({ type: "escape" });
    }
  }, [store, dispatch, jump]);

  /** The one handler. Keys pressed inside a slide arrive here too, through SlideFrame. */
  const onKey = useCallback((key: string) => {
    const command = commandFor(key);
    if (command) run(command);
    return command !== null;
  }, [run]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (isTyping(e.target) && e.key !== "Escape") return;
      if (e.repeat && !e.key.startsWith("Arrow")) return;
      if (onKey(e.key)) e.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onKey]);

  /* asking */

  const frame = useRef<FrameHandle>(null);
  /** The picture of the spot that is being asked about. It's made while the student types, so nobody waits for it. */
  const seen = useRef<{ selection: Selection; look: Promise<Partial<Selection>> } | null>(null);
  const spot = popover?.selection;
  useEffect(() => {
    const worthSeeing = spot && (spot.kind === "drawing" || (spot as FrameSelection).visual);
    seen.current = worthSeeing && popover && frame.current
      ? { selection: spot, look: store.look(popover.nodeId, spot, frame.current) } : null;
  }, [store, spot, popover]);

  const ask = (selection: Selection, source: "popover" | "chat", preset: Parameters<typeof store.ask>[0]["preset"], question: string | null) => {
    if (currentId) {
      store.ask({ nodeId: currentId, selection, preset, question, source }, undefined,
        seen.current?.selection === selection ? seen.current.look : undefined);
    }
  };
  /** The button beside something the companion said. */
  const follow = (n: News) => {
    const x = talk.find((t) => t.key === n.key);
    if (n.kind === "slides") return jump(n.slides[0]);
    if (!x) return;
    if (n.kind === "failed") return tryAgain(store, x);
    // Where it was asked is where it's read: in the chat, or beside the selection on its own slide.
    if (chatOpen || x.ask.source === "chat") dispatch({ type: "panel", panel: "chat", open: true });
    else jump(x.nodeId);
    dispatch({ type: "openReply", key: x.key });
  };
  const quiet = useCallback(() => dispatch({ type: "hush" }), [dispatch]);

  if (!current) return null;
  const lines = combine(speaking({ news, popover, answersOpen, chatOpen, reply, asks, saved: savedAsks, currentId }));
  const working = talk.some((x) => ["working", "building"].includes(outcome(x).state));
  const ready = current.status === "ready";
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
              highlight={highlight} frame={frame} onKey={onKey} />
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
                {popover && (
                  // While a drawing grows, the box stays the same one and keeps what's typed in it.
                  <AskPopover key={popover.selection.kind === "drawing" ? "drawing" : String(popover.selection.bbox)} stage={stage} selection={popover.selection} draft={draft} home={stageRef}
                    onDraft={(text) => dispatch({ type: "draft", where: "popover", text })}
                    onAsk={(preset, question) => ask(popover.selection, "popover", preset, question)} />
                )}
                {card && !popover && (
                  <AnswerCard key={card.key} store={store} stage={stage} x={card} onOpen={jump}
                    onClose={() => dispatch({ type: "closeReply" })} />
                )}
                {answersOpen && <Answers list={answered} onPick={(key) => dispatch({ type: "openReply", key })} />}
              </>
            )}
            {info.updateAvailable && !bannerClosed && (
              <Banner busy={refreshing} onRefresh={store.refresh} onClose={() => dispatch({ type: "closeBanner" })} />
            )}
            {speedOpen && <SpeedOverlay sessionId={info.id} onClose={() => setSpeedOpen(false)} />}
            <MarkerVoice news={news} />
          </div>
        </main>

        {chatOpen && (
          <ChatPanel store={store} list={talk} news={news} nodes={nodes} current={current} onOpen={jump} onNews={follow} home={stageRef}
            onSend={(question) => ask(WHOLE_SLIDE, "chat", null, question)} />
        )}
      </div>

      <Progress nodes={nodes} currentId={current.id} onJump={jump} />
      <Toolbar run={run} canPrevious={!!prevId(nodes, current.id)} canNext={!!nextId(nodes, current.id)} canAsk={ready}
        path={<Breadcrumbs nodes={nodes} currentId={current.id} onJump={jump} />}
        middle={exit ? <BranchEndBar nodes={nodes} currentId={current.id} onJump={jump} />
          : atEnd && <p className="px-2 text-sm text-ink-dim">{copy.deck.endOfCourse}</p>}
        answers={answered.length} open={{ tree: treeOpen, chat: chatOpen, ask: !!popover && !pen, pen: !!pen, answers: answersOpen }}
        onAnswers={() => dispatch({ type: "panel", panel: "answers", open: !answersOpen })} fullscreen={fullscreen}
        companion={(
          <Companion lines={lines} working={working} unread={news.some((n) => n.state !== "read")} chatOpen={chatOpen} talk={talk} nodes={nodes}
            onChat={() => run("chat")} onAct={follow} onNotNow={() => dispatch({ type: "notNow" })} onQuiet={quiet} />
        )} />
    </div>
  );
}
