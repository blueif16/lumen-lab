"use client";
// The tour inside the deck of its own session: it reads the session after every change, moves the tour on when the student
// did the thing, and shows the card in a free corner of the stage with a ring on the control to use (docs/design/tour.md).
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { usePhone } from "@/components/deck/phone";
import { fitCanvas, onStage } from "@/components/deck/place";
import { useStore, WHOLE_SLIDE, type SessionState, type SessionStore } from "@/lib/client/session-store";
import { childrenOf } from "@/lib/client/tree";
import { useTouch } from "@/lib/client/touch";
import { isGame } from "@/lib/formats";
import { cornerBox, pickCorner, type Corner, type Thing } from "@/lib/tour/corner";
import { thingToTry } from "@/lib/tour/quick";
import { eventsBetween, snapshot, talkedAbout, type Snap } from "@/lib/tour/snapshot";
import { gateMs, HINT_MS, IMPORT_PAGE, isOnBoard, needsHint, shownIn, type TourState } from "@/lib/tour/steps";
import { tourStore, useTour } from "@/lib/tour/store";
import { tourWords, type TourWords } from "@/lib/tour/words";
import type { FrameTarget } from "@/lib/types";
import { Card, goButton, plainButton, Said } from "./Card";
import { Ghost } from "./Ghost";
import { InBox } from "./InBox";
import { Ring, type Rect } from "./Ring";

/** Where they type a question once the box is open, and the button that opens it. */
const ASK_BOX = "[data-bubble] textarea";
const ASK_BUTTON = 'button[aria-label="Ask"]';
const OPEN_MADE = ':is([data-bubble] [data-slide-card="ready"], [data-news="slides"] button)';
/** One of his offers in the bubble that makes a slide. */
const OFFERED_SLIDE = '[data-bubble] [data-offer="slide"]';
/** The play button beside his words, which Space presses too, and P in the toolbar, which switches between Play and Step. */
const PLAY_BUTTON = "[data-bubble] [data-play]";
const PLAY_SWITCH = 'button[aria-keyshortcuts="P"]';
/** The heart course's "Four chambers", whose note "Left and right are the patient's left and right" the question to try is about. */
const ASK_SLIDE = 2;
/** The heart course's "Two loops": one drop's trip in seven stops, which makes a good order game. */
const GAME_SLIDE = 3;
/** The heart course's "Four chambers", where every tour session has a board ready (lib/tour/board.ts). */
const BOARD_SLIDE = 2;
/** The toolbar's course map, T. */
const MAP_BUTTON = 'button[aria-keyshortcuts="T"]';
/** The board's own "Back to the slide". */
const BACK_TO_SLIDE = ".bd-return";
const closeBoard = () => document.querySelector<HTMLElement>(BACK_TO_SLIDE)?.click();
/** How much room a finger or a mouse needs around the place to drop him, in pixels. */
const DROP_ROOM = 40;
/** In Play, the line about his answer stays until he's back in the lesson by himself, but never longer than this. */
const LONGEST_LINE_MS = 90_000;

/** The green line for the step just done. In Step mode an answer waits for Resume, so the line says so. */
function doneLine(t: TourState, snap: Snap, words: TourWords): string {
  switch (t.step) {
    case "ask": return snap.play ? words.ask.done : words.ask.doneStep;
    case "map": return t.kind ? words.quick.map.done : words.map.done;
    case "pause": case "box": return words.quick[t.step].done;
    case "on": return words.quick.finished;
    default: return words[t.step].done;
  }
}
const lastLine = (t: TourState, words: TourWords, how: "finished" | "left") => (t.kind ? words.quick[how] : words[how]);

/** Reads the session only when something the tour looks at has changed: the store changes with every word of an answer. */
function reader() {
  let last: { loop: unknown; nodes: unknown; checking: unknown; asks: unknown; prefs: unknown } | null = null;
  let snap: Snap | null = null;
  return (s: SessionState): Snap => {
    if (snap && last && last.loop === s.loop && last.nodes === s.nodes && last.checking === s.checking && last.asks === s.asks && last.prefs === s.prefs) return snap;
    last = { loop: s.loop, nodes: s.nodes, checking: s.checking, asks: s.asks, prefs: s.prefs };
    snap = snapshot(s);
    return snap;
  };
}

interface Place { store: SessionStore; home: RefObject<HTMLDivElement | null> }

export function TourInDeck(place: Place) {
  return <><InBox store={place.store} /><Tour {...place} /></>;
}

function Tour({ store, home }: Place) {
  const tour = useTour();
  const sessionId = useStore(store, (s) => s.info?.id);
  const words = tourWords(useTouch());
  const [closing, setClosing] = useState<string | null>(null);
  /** The short one ends with the way to the long one, and stays a little longer for it. */
  const leadsOn = closing === words.quick.finished;
  useEffect(() => {
    if (!closing) return;
    const timer = setTimeout(() => setClosing(null), gateMs(closing) + (leadsOn ? 6000 : 1500));
    return () => clearTimeout(timer);
  }, [closing, leadsOn]);

  if (tour && shownIn(tour, "deck", sessionId)) return <Running store={store} home={home} tour={tour} onClosed={setClosing} />;
  return closing && <Closing store={store} home={home} line={closing} onLeave={() => setClosing(null)} more={leadsOn && <Link href="/tour" className={`${plainButton} inline-grid place-items-center`}>{words.quick.long}</Link>} />;
}

/** Upright on a phone the card stands between his words and the tools, and his words end above it (./tour.css, components/deck/deck.css). */
function useRoom(cardRef: RefObject<HTMLDivElement | null>, isInLesson = true) {
  const phone = usePhone();
  useLayoutEffect(() => {
    const card = cardRef.current, lesson = card?.closest<HTMLElement>(".decor-dots");
    if (!phone || !isInLesson || !card || !lesson) return;
    const observer = new ResizeObserver(() => lesson.style.setProperty("--tour", `${card.offsetHeight + 9}px`));
    observer.observe(card);
    return () => { observer.disconnect(); lesson.style.removeProperty("--tour"); };
  }, [cardRef, phone, isInLesson]);
}

/** `onThing`: the short one names a thing on the slide to drop him on, and wants to know which one is in sight. */
interface Around extends Place { ringSelector?: string | null; ghost?: boolean; onThing?: (thing: FrameTarget | null) => void }

/** Where the card goes: a corner where it covers nothing of his and nothing they need. `target`: where the ghost of him flies to. */
function usePlace(cardRef: RefObject<HTMLDivElement | null>, { store, home, ringSelector = null, ghost = false, onThing }: Around) {
  const phone = usePhone();
  const corner = useRef<Corner | null>(null);
  const [box, setBox] = useState<{ x: number; y: number; corner: Corner } | null>(null);
  /** Where the ghost of him goes for "drop me": what he's talking about, or the middle of the slide a little to the left. */
  const [target, setTarget] = useState<Rect | null>(null);
  useEffect(() => {
    let named: FrameTarget | null = null;
    const measure = () => {
      const stageEl = home.current;
      const card = cardRef.current;
      if (!stageEl || !card) return;
      const whole = stageEl.getBoundingClientRect();
      // On a phone main is a window on the slide, which may be larger, and the card keeps to that and what is free below it.
      const seen = phone ? stageEl.closest("main")!.getBoundingClientRect() : whole;
      const origin = { left: seen.left, top: seen.top };
      const stage = { w: seen.width, h: phone ? innerHeight - seen.top : seen.height };
      const size = { w: card.offsetWidth, h: card.offsetHeight };
      const rel = (r: DOMRect): Thing => ({ x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height });
      const things: Thing[] = [];
      for (const sel of ["[data-guide]", "[data-bubble]", "[data-resume]", ringSelector].filter(Boolean) as string[]) {
        for (const el of document.querySelectorAll(sel)) {
          const r = el.getBoundingClientRect();
          if (r.width > 0) things.push(rel(r));
        }
      }
      const his = things.length;
      const s = store.getState();
      const fit = fitCanvas({ w: whole.width, h: whole.height });
      const slide = { ...fit, x: fit.x + whole.left - seen.left, y: fit.y + whole.top - seen.top };
      const about = talkedAbout(s.loop);
      for (const b of about) things.push({ ...onStage(b, slide), aim: true });
      // The short one names the thing to drop him on, so that's where the ghost of him goes.
      if (onThing && ghost) {
        const words = things.slice(0, his);
        const isInSight = (t: FrameTarget) => {
          // Its middle, where the ghost of him lands.
          const r = onStage(t.bbox, slide), x = r.x + r.w / 2, y = r.y + r.h / 2;
          return x > 0 && y > 0 && x < seen.width && y < seen.height && !words.some((w) => x > w.x && x < w.x + w.w && y > w.y && y < w.y + w.h);
        };
        named = thingToTry(s.loop.nodeId ? s.loop.targets[s.loop.nodeId] : undefined, isInSight, named);
        onThing(named);
      }
      const to = named?.bbox ?? about[0];
      const spot = to ? onStage(to, slide) : { x: slide.x + slide.w * 0.3, y: slide.y + slide.h * 0.45, w: 0, h: 0 };
      const aim = { x: Math.round(origin.left + spot.x), y: Math.round(origin.top + spot.y), w: Math.round(spot.w), h: Math.round(spot.h) };
      setTarget((old) => (old && old.x === aim.x && old.y === aim.y && old.w === aim.w && old.h === aim.h ? old : aim));
      // Where the ghost of him shows them to drop him has to be free too.
      if (ghost) things.push({ x: spot.x - DROP_ROOM, y: spot.y - DROP_ROOM, w: spot.w + 2 * DROP_ROOM, h: spot.h + 2 * DROP_ROOM, aim: true });
      if (s.popover?.selection.bbox) things.push(onStage(s.popover.selection.bbox, slide));
      // What they press on the slide itself: its buttons and options, and in a game or quiz its cards and the places they go.
      // A card on top of them would take the click (seen: a tap on a game card left the tour through the card's ×).
      const nodeId = s.loop.nodeId;
      const playing = isGame(s.nodes.find((n) => n.id === nodeId)?.template ?? null);
      for (const t of (nodeId && s.loop.targets[nodeId]) || []) {
        if (t.kind === "card" || t.kind === "option" || t.kind === "control" || (playing && t.kind === "box")) things.push(onStage(t.bbox, slide));
      }
      const c = pickCorner(stage, size, things, corner.current);
      corner.current = c;
      const place = cornerBox(c, stage, size);
      const at = phone ? { x: place.x + seen.left, y: place.y + seen.top } : place;
      setBox((old) => (old && old.x === at.x && old.y === at.y && old.corner === c ? old : { x: at.x, y: at.y, corner: c }));
    };
    measure();
    const timer = setInterval(measure, 250);
    return () => clearInterval(timer);
  }, [cardRef, home, store, ringSelector, ghost, phone, onThing]);
  return { box, target };
}

/** The card in its corner, which it glides to. */
function Placed({ box, children }: { box: { x: number; y: number; corner: Corner } | null; children: React.ReactNode }) {
  return (
    <div className="pointer-events-none absolute left-0 top-0 z-30" data-tour-corner={box?.corner}
      style={{ transform: box ? `translate(${box.x}px, ${box.y}px)` : undefined, opacity: box ? 1 : 0, transition: "transform 0.4s cubic-bezier(0.3, 0.7, 0.2, 1)" }}>
      {children}
    </div>
  );
}

/** Its last line, once the tour is over or they left it. */
function Closing({ line, onLeave, more, ...place }: Place & { line: string; onLeave: () => void; more?: React.ReactNode }) {
  const card = useRef<HTMLDivElement>(null);
  const { box } = usePlace(card, place);
  useRoom(card);
  return <Placed box={box}><Card cardRef={card} tour={null} taskKey="closing" onLeave={onLeave} actions={more}><Said text={line} /></Card></Placed>;
}

interface View {
  text: string;
  hint?: string | null;
  failed?: string | null;
  ring?: { selector: string; key?: string; round?: boolean } | null;
  actions?: React.ReactNode;
  ghost?: boolean;
  canSkip: boolean;
}

function Running({ store, home, tour, onClosed }: { store: SessionStore; home: RefObject<HTMLDivElement | null>; tour: TourState; onClosed: (line: string) => void }) {
  const [read] = useState(reader);
  const snap = useStore(store, read);
  const popover = useStore(store, (s) => !!s.popover);
  const words = tourWords(useTouch());
  const phone = usePhone();

  // What happened in the session, applied to the tour as it happens.
  useEffect(() => {
    let prev = read(store.getState());
    const t = tourStore.get();
    // Their game got ready, or was played to the end, while the page was being reloaded.
    if (t?.step === "game" && t.made && t.phase === "waiting" && prev.made.some((m) => m.id === t.made && m.ready)) tourStore.apply({ type: "ready", nodeId: t.made });
    if (t?.step === "game" && t.made && prev.finished.includes(t.made)) tourStore.apply({ type: "played", nodeId: t.made });
    // The board was opened before its step came, or closed before "return" came: the session already shows it.
    if (t?.step === "board" && t.phase !== "done" && prev.board) tourStore.apply({ type: "boardOpened", boardId: prev.board });
    if (t?.step === "return" && t.phase === "doing" && !prev.board) tourStore.apply({ type: "boardClosed" });
    return store.subscribe(() => {
      const next = read(store.getState());
      if (next === prev) return;
      for (const e of eventsBetween(prev, next)) tourStore.apply(e);
      prev = next;
    });
  }, [store, read]);
  useEffect(() => {
    if (tour.phase === "done") return;
    if (tour.step === "board" && snap.board) tourStore.apply({ type: "boardOpened", boardId: snap.board });
    if (tour.step === "return" && !snap.board) tourStore.apply({ type: "boardClosed" });
    if (tour.step === "box" && popover) tourStore.apply({ type: "boxOpen" });
    // They let him go on before the short tour came to it.
    if (tour.step === "on" && snap.play && !snap.paused) tourStore.apply({ type: "goesOn" });
  }, [tour.step, tour.phase, snap.board, snap.play, snap.paused, popover]);
  // The short one ends when he goes on: the line for that comes at once.
  const isOver = useRef(false);
  useEffect(() => tourStore.subscribe(() => {
    const t = tourStore.get();
    if (t?.kind !== "quick" || t.status !== "finished" || isOver.current) return;
    isOver.current = true;
    onClosed(words.quick.finished);
  }), [onClosed, words]);
  // "map": the toolbar's T button is pressed while the course map is open.
  useEffect(() => {
    if (tour.step !== "map" || tour.phase === "done") return;
    const every = setInterval(() => { if (document.querySelector(`${MAP_BUTTON}[aria-pressed="true"]`)) tourStore.apply({ type: "mapOpen" }); }, 400);
    return () => clearInterval(every);
  }, [tour.step, tour.phase]);
  // "make": the board's widgets are its own, so the card looks for the 3D heart and the picture on the open board.
  useEffect(() => {
    if (tour.step !== "make" || tour.phase === "done" || !snap.board) return;
    let had = "";
    const look = () => {
      // Placed and on screen, not still being measured.
      const lab = !!document.querySelector('[data-board-stage] [data-thing="heart"]:not([data-measuring])');
      const picture = !!document.querySelector('[data-board-stage] [data-thing="pic"]:not([data-measuring])');
      if (`${lab}${picture}` !== had) { had = `${lab}${picture}`; tourStore.apply({ type: "boardHas", lab, picture }); }
    };
    look();
    const every = setInterval(look, 400);
    return () => clearInterval(every);
  }, [tour.step, tour.phase, snap.board]);

  // The green line stays as long as one of his own steps would, then the next task comes. In Play the line about his answer
  // stays while he answers, so they see him go back to the lesson by himself, as it says. Not when his answer ends on a
  // question or his offers: then he waits for them, and the next task comes.
  const line = tour.phase === "done" ? doneLine(tour, snap, words) : null;
  const holds = tour.phase === "done" && (tour.step === "ask" || tour.step === "box") && snap.play && snap.aside && !snap.waits;
  useEffect(() => {
    if (!line) return;
    let timer: ReturnType<typeof setTimeout>;
    const goOn = () => {
      // Somebody who is writing a question in the box they've just opened isn't hurried on.
      if (tour.step === "box" && document.querySelector<HTMLTextAreaElement>(ASK_BOX)?.value.trim()) { timer = setTimeout(goOn, 1000); return; }
      if (tour.kind) putAway(store);
      const after = tourStore.apply({ type: "continue" });
      if (after?.status === "finished") onClosed(lastLine(after, words, "finished"));
    };
    timer = setTimeout(goOn, Math.max(0, (holds ? LONGEST_LINE_MS : gateMs(line)) - (Date.now() - tour.since)));
    return () => clearTimeout(timer);
  }, [line, holds, tour.since, tour.step, tour.kind, onClosed, words, store]);

  // A harder hint when nothing has happened for a while.
  const task = `${tour.step} ${tour.phase} ${tour.since}`;
  const [hintFor, setHintFor] = useState<string | null>(null);
  const hinted = hintFor === task;
  useEffect(() => {
    if (tour.phase !== "doing") return;
    const timer = setTimeout(() => { if (needsHint(tourStore.get() ?? tour, Date.now())) setHintFor(task); }, HINT_MS - (Date.now() - tour.since) + 50);
    return () => clearTimeout(timer);
  }, [task, tour]);

  const apply = (input: Parameters<typeof tourStore.apply>[0]) => {
    const after = tourStore.apply(input);
    if (after?.status === "left") onClosed(lastLine(after, words, "left"));
    if (after?.status === "finished") onClosed(lastLine(after, words, "finished"));
    if (input.type === "skip" && after?.kind) putAway(store);
    // What the next step needs is on the slide.
    if (input.type === "skip" && after && !isOnBoard(after.step)) closeBoard();
  };

  const [thing, setThing] = useState<FrameTarget | null>(null);
  const view = viewOf(tour, snap, { popover, hinted, store, apply, words, thing });

  const cardRef = useRef<HTMLDivElement>(null);
  const { box, target } = usePlace(cardRef, { store, home, ringSelector: view.ring?.selector ?? null, ghost: !!view.ghost, onThing: tour.kind && setThing });
  useRoom(cardRef, !snap.board);

  const done = tour.phase === "done";
  // Over a board only something on the board can have the ring: the rest lies under it.
  const ring = !done && view.ring && <Ring selector={`${snap.board ? "[data-board-stage] " : ""}${view.ring.selector}`} keyLabel={view.ring.key} round={view.ring.round} />;
  // On a phone there is room for one of the two: the harder hint takes the task's place.
  const hint = done ? null : view.hint;
  const card = (
    <Card cardRef={cardRef} tour={tour} done={done} hint={phone ? null : hint} failed={done ? null : view.failed} actions={done ? null : view.actions}
      taskKey={`${tour.step}-${tour.phase}`} onSkip={view.canSkip ? () => apply({ type: "skip" }) : undefined} onLeave={() => apply({ type: "leave" })}>
      <Said text={done ? doneLine(tour, snap, words) : (phone && hint) || view.text} />
    </Card>
  );
  // The board covers the whole deck, so over it the card sits in the bottom left corner of the window, above the board.
  if (snap.board) return createPortal(<><div className="pointer-events-none fixed bottom-4 left-4 z-[70]" data-tour-corner="board">{card}</div>{ring}</>, document.body);
  return (
    <>
      <Placed box={box}>{card}</Placed>
      {ring}
      {!done && view.ghost && <Ghost to={target} />}
    </>
  );
}

interface Context {
  popover: boolean;
  hinted: boolean;
  store: SessionStore;
  apply: (input: Parameters<typeof tourStore.apply>[0]) => void;
  words: TourWords;
  /** A thing on their slide to drop him on, which they can see. */
  thing: FrameTarget | null;
}

/** A button that takes them to this slide of the course, where he teaches it. null when the course has no such slide. */
function toSlide(store: SessionStore, order: number, label: string) {
  const slide = childrenOf(store.getState().nodes, null).find((n) => n.order === order);
  if (!slide) return null;
  return <button type="button" className={goButton} onClick={() => { closeBoard(); store.dispatch({ type: "goto", nodeId: slide.id, teach: true }); }}>{label}</button>;
}

/** Asks him for them, in the words on the button, as if they had typed it, about the course's slide `order`. */
function askFor(store: SessionStore, order: number, question: string) {
  const slide = childrenOf(store.getState().nodes, null).find((n) => n.order === order);
  if (!slide) return;
  closeBoard();
  store.ask({ nodeId: slide.id, selection: WHOLE_SLIDE, preset: null, question, source: "popover" });
}

/** Drops him on the drawing for them, as if they had carried him there: the slide's first figure (components/guide/Guide.tsx). */
async function dropOnDrawing(store: SessionStore) {
  const nodeId = store.getState().currentId;
  const targets = nodeId ? await store.frame(nodeId)?.targets() : null;
  const figure = targets?.find((x) => x.kind === "figure");
  if (figure) store.drop({ kind: "region", bbox: figure.bbox, text: figure.text, visual: true });
}

/** Asks the open board for something, as if they had typed it (components/deck/BoardStage.tsx listens). */
const askBoard = (text: string) => window.dispatchEvent(new CustomEvent("learnease:board-ask", { detail: text }));

/** What the short tour had them open, before its next task: the empty box, the map. */
function putAway(store: SessionStore) {
  const { popover, treeOpen } = store.getState();
  if (popover) store.dispatch({ type: "closePopover" });
  if (treeOpen) store.dispatch({ type: "panel", panel: "tree", open: false });
}

/** What the card says and rings for each step and phase. */
function viewOf(t: TourState, snap: Snap, { popover, hinted, store, apply, words, thing }: Context): View {
  const askRing = popover ? { selector: ASK_BOX } : { selector: ASK_BUTTON, key: "/" };
  switch (t.step) {
    case "pause":
      // He's talking, so there is something to stop. Otherwise he has to begin first, as in the long one.
      if (snap.teaching && snap.play && !snap.paused) {
        return { text: words.quick.pause.task, hint: hinted ? words.quick.pause.hint : null, ring: { selector: PLAY_BUTTON, key: "Space" }, canSkip: true };
      }
    // falls through
    case "listen":
      if (!snap.teaching) {
        return { text: words.listen.teachingOff, canSkip: true,
          actions: <button type="button" className={goButton} onClick={() => store.setPrefs({ teaching: true })}>{words.listen.switchOn}</button> };
      }
      // They switched to their own pace before he said a step: P brings Play back.
      if (!snap.play) return { text: words.listen.stepMode, ring: { selector: PLAY_SWITCH, key: "P" }, canSkip: true };
      if (!snap.paused) return { text: words.listen.listening, canSkip: true };
      // Start works before his first words are there too, when the button beside them isn't yet.
      return {
        text: words.listen.task, hint: hinted ? words.listen.hint : null, ring: { selector: PLAY_BUTTON, key: "Space" }, canSkip: true,
        actions: <button type="button" className={goButton} onClick={() => store.teach({ type: "hold", on: false })}>{words.listen.start}</button>,
      };
    case "ask": {
      if (t.phase === "waiting") return { text: words.ask.waiting, canSkip: true };
      // Still on the title slide: the question to try is about the drawing on slide 2. A question asked here counts all the same.
      const go = snap.slide !== null && snap.slide < ASK_SLIDE && !t.failed ? toSlide(store, ASK_SLIDE, words.ask.toSlide) : null;
      if (go) return { text: words.ask.before, actions: go, canSkip: true };
      return {
        text: words.ask.task, hint: hinted ? words.ask.hint : null, failed: t.failed ? words.ask.failed : null, ring: askRing, ghost: !popover, canSkip: true,
        actions: <button type="button" className={goButton} onClick={() => void dropOnDrawing(store)}>{words.ask.drop}</button>,
      };
    }
    case "board": {
      if (t.phase === "waiting") return { text: words.board.waiting, canSkip: true };
      const here = childrenOf(store.getState().nodes, null).find((n) => n.order === BOARD_SLIDE)?.id === snap.nodeId;
      const go = here ? null : toSlide(store, BOARD_SLIDE, words.board.toSlide);
      if (go) return { text: words.board.elsewhere, actions: go, canSkip: true };
      return {
        text: words.board.task, hint: hinted ? words.board.hint : null, failed: t.failed ? words.board.failed : null, ring: askRing, canSkip: true,
        actions: <button type="button" className={goButton} onClick={() => askFor(store, BOARD_SLIDE, words.board.ask)}>{words.board.open}</button>,
      };
    }
    case "make": {
      const threeD = <button type="button" className={goButton} onClick={() => askBoard(words.make.askThreeD)}>{words.make.threeD}</button>;
      if (t.phase === "ready") return { text: words.make.after, actions: threeD, canSkip: true };
      return {
        text: words.make.task, hint: hinted ? words.make.hint : null, canSkip: true,
        actions: <>{threeD}<button type="button" className={plainButton} onClick={() => askBoard(words.make.askPicture)}>{words.make.picture}</button></>,
      };
    }
    case "return":
      return { text: words.return.task, hint: hinted ? words.return.hint : null, ring: { selector: BACK_TO_SLIDE }, canSkip: true };
    case "game": {
      if (t.phase === "waiting") return { text: words.game.waiting, canSkip: true };
      if (t.phase === "ready") return { text: words.game.ready, ring: { selector: OPEN_MADE }, canSkip: true };
      if (t.phase === "playing") return { text: words.game.playing, canSkip: true };
      // He asks before he makes it: the game is one of his offers.
      if (snap.offersSlide) return { text: words.game.pick, ring: { selector: OFFERED_SLIDE }, canSkip: true };
      const go = snap.slide !== GAME_SLIDE && !t.failed ? toSlide(store, GAME_SLIDE, words.game.toSlide) : null;
      if (go) return { text: words.game.elsewhere, actions: go, canSkip: true };
      return {
        text: words.game.task, hint: hinted ? words.game.hint : null, failed: t.failed ? words.ask.failed : null, ring: askRing, canSkip: true,
        actions: <button type="button" className={goButton} onClick={() => askFor(store, GAME_SLIDE, words.game.ask)}>{words.game.make}</button>,
      };
    }
    case "box":
      return { text: words.quick.box.task(thing ? `"${thing.text.trim()}"` : words.quick.box.anything), hint: hinted ? words.quick.box.hint : null, ring: askRing, ghost: !popover, canSkip: true };
    case "on":
      return { text: words.quick.on.task, hint: hinted ? words.quick.on.hint : null, ring: { selector: PLAY_BUTTON, key: "Space" }, canSkip: true };
    case "map":
      if (t.kind) return { text: words.quick.map.task, hint: hinted ? words.quick.map.hint : null, ring: { selector: MAP_BUTTON, key: "T" }, canSkip: true };
      return {
        text: words.map.task, hint: hinted ? words.map.hint : null, ring: { selector: MAP_BUTTON, key: "T" }, canSkip: true,
        actions: <button type="button" className={goButton} onClick={() => { closeBoard(); document.querySelector<HTMLElement>(MAP_BUTTON)?.click(); }}>{words.map.open}</button>,
      };
    case "import":
      return {
        text: words.import.task, canSkip: false,
        actions: (
          <>
            {/* The home page is where a new course is made. */}
            <Link href={IMPORT_PAGE} className={`${goButton} inline-grid place-items-center`}>{words.import.add}</Link>
            <button type="button" className={plainButton} onClick={() => apply({ type: "finish" })}>{words.import.finishHere}</button>
          </>
        ),
      };
  }
}
