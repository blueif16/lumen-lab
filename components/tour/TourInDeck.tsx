"use client";
// The tour inside the deck of its own session: it reads the session after every change, moves the tour on when the student
// did the thing, and shows the card in a free corner of the stage with a ring on the control to use (docs/design/tour.md).
import Link from "next/link";
import { useEffect, useRef, useState, type RefObject } from "react";
import { fitCanvas, onStage } from "@/components/deck/place";
import { useStore, type SessionState, type SessionStore } from "@/lib/client/session-store";
import { copy } from "@/lib/copy";
import { cornerBox, pickCorner, type Corner, type Thing } from "@/lib/tour/corner";
import { eventsBetween, snapshot, talkedAbout, type Snap } from "@/lib/tour/snapshot";
import { gateMs, HINT_MS, IMPORT_PAGE, needsHint, shownIn, type TourState } from "@/lib/tour/steps";
import { tourStore, useTour } from "@/lib/tour/store";
import { Card, goButton, plainButton, Said } from "./Card";
import { Ghost } from "./Ghost";
import { Ring, type Rect } from "./Ring";

const words = copy.tour;

/** Where they type a question once the box is open, and the button that opens it. */
const ASK_BOX = "[data-bubble] textarea";
const ASK_BUTTON = 'button[aria-label="Ask"]';
const OPEN_MADE = ':is([data-bubble] [data-slide-card="ready"], [data-news="slides"] button)';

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

export function TourInDeck({ store, home }: { store: SessionStore; home: RefObject<HTMLDivElement | null> }) {
  const tour = useTour();
  const sessionId = useStore(store, (s) => s.info?.id);
  const [closing, setClosing] = useState<string | null>(null);
  useEffect(() => {
    if (!closing) return;
    const timer = setTimeout(() => setClosing(null), gateMs(closing) + 1500);
    return () => clearTimeout(timer);
  }, [closing]);

  if (tour && shownIn(tour, "deck", sessionId)) return <Running store={store} home={home} tour={tour} onClosed={setClosing} />;
  if (closing) {
    return (
      <div className="pointer-events-none absolute bottom-4 left-4 z-30">
        <Card tour={null} taskKey="closing" onLeave={() => setClosing(null)}><Said text={closing} /></Card>
      </div>
    );
  }
  return null;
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

  // What happened in the session, applied to the tour as it happens.
  useEffect(() => {
    let prev = read(store.getState());
    const t = tourStore.get();
    // Their slide got ready while the page was being reloaded.
    if (t?.step === "make" && t.made && prev.made.some((m) => m.id === t.made && m.ready)) tourStore.apply({ type: "ready", nodeId: t.made }, prev);
    return store.subscribe(() => {
      const next = read(store.getState());
      if (next === prev) return;
      for (const e of eventsBetween(prev, next)) tourStore.apply(e, next);
      prev = next;
    });
  }, [store, read]);

  // The green line stays as long as one of his own steps would, then the next task comes.
  const doneLine = tour.phase === "done" ? words[tour.step].done : null;
  useEffect(() => {
    if (!doneLine) return;
    const timer = setTimeout(() => {
      const after = tourStore.apply({ type: "continue" }, read(store.getState()));
      if (after?.status === "finished") onClosed(words.finished);
    }, Math.max(0, gateMs(doneLine) - (Date.now() - tour.since)));
    return () => clearTimeout(timer);
  }, [doneLine, tour.since, store, read, onClosed]);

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
    const after = tourStore.apply(input, read(store.getState()));
    if (after?.status === "left") onClosed(words.left);
    if (after?.status === "finished") onClosed(words.finished);
  };

  const view = viewOf(tour, snap, { popover, hinted, store, apply });

  /* where the card goes */
  const cardRef = useRef<HTMLDivElement>(null);
  const corner = useRef<Corner | null>(null);
  const [box, setBox] = useState<{ x: number; y: number; corner: Corner } | null>(null);
  /** Where the ghost of him goes for "drop me": what he's talking about, or the middle of the slide a little to the left. */
  const [target, setTarget] = useState<Rect | null>(null);
  const ringSelector = view.ring?.selector ?? null;
  useEffect(() => {
    const measure = () => {
      const stageEl = home.current;
      const card = cardRef.current;
      if (!stageEl || !card) return;
      const origin = stageEl.getBoundingClientRect();
      const stage = { w: origin.width, h: origin.height };
      const size = { w: card.offsetWidth, h: card.offsetHeight };
      const rel = (r: DOMRect): Thing => ({ x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height });
      const things: Thing[] = [];
      for (const sel of ["[data-guide]", "[data-bubble]", "[data-resume]", ringSelector].filter(Boolean) as string[]) {
        for (const el of document.querySelectorAll(sel)) {
          const r = el.getBoundingClientRect();
          if (r.width > 0) things.push(rel(r));
        }
      }
      const s = store.getState();
      const slide = fitCanvas(stage);
      const about = talkedAbout(s.loop);
      for (const b of about) things.push({ ...onStage(b, slide), aim: true });
      const spot = about[0] ? onStage(about[0], slide) : { x: slide.x + slide.w * 0.3, y: slide.y + slide.h * 0.45, w: 0, h: 0 };
      const aim = { x: Math.round(origin.left + spot.x), y: Math.round(origin.top + spot.y), w: Math.round(spot.w), h: Math.round(spot.h) };
      setTarget((old) => (old && old.x === aim.x && old.y === aim.y && old.w === aim.w && old.h === aim.h ? old : aim));
      if (s.popover?.selection.bbox) things.push(onStage(s.popover.selection.bbox, slide));
      const c = pickCorner(stage, size, things, corner.current);
      corner.current = c;
      const at = cornerBox(c, stage, size);
      setBox((old) => (old && old.x === at.x && old.y === at.y && old.corner === c ? old : { x: at.x, y: at.y, corner: c }));
    };
    measure();
    const timer = setInterval(measure, 250);
    return () => clearInterval(timer);
  }, [home, store, ringSelector]);

  const done = tour.phase === "done";
  return (
    <>
      <div className="pointer-events-none absolute left-0 top-0 z-30" data-tour-corner={box?.corner}
        style={{ transform: box ? `translate(${box.x}px, ${box.y}px)` : undefined, opacity: box ? 1 : 0, transition: "transform 0.4s cubic-bezier(0.3, 0.7, 0.2, 1)" }}>
        <Card cardRef={cardRef} tour={tour} done={done} hint={done ? null : view.hint} failed={done ? null : view.failed} actions={done ? null : view.actions}
          taskKey={`${tour.step}-${tour.phase}`} onSkip={view.canSkip ? () => apply({ type: "skip" }) : undefined} onLeave={() => apply({ type: "leave" })}>
          <Said text={done ? words[tour.step].done : view.text} />
        </Card>
      </div>
      {!done && view.ring && <Ring selector={view.ring.selector} keyLabel={view.ring.key} round={view.ring.round} />}
      {!done && view.ghost && <Ghost to={target} />}
    </>
  );
}

interface Context {
  popover: boolean;
  hinted: boolean;
  store: SessionStore;
  apply: (input: Parameters<typeof tourStore.apply>[0]) => void;
}

/** What the card says and rings for each step and phase. */
function viewOf(t: TourState, snap: Snap, { popover, hinted, store, apply }: Context): View {
  const askRing = popover ? { selector: ASK_BOX } : { selector: ASK_BUTTON, key: "/" };
  switch (t.step) {
    case "next":
      if (!snap.teaching) {
        return { text: words.next.teachingOff, canSkip: true,
          actions: <button type="button" className={goButton} onClick={() => store.setPrefs({ teaching: true })}>{words.next.switchOn}</button> };
      }
      return { text: words.next.task, hint: hinted ? words.next.hint : null, ring: { selector: "[data-says]", key: "→" }, canSkip: true };
    case "ask":
      if (t.phase === "waiting") return { text: words.ask.waiting, canSkip: true };
      return { text: words.ask.task, hint: hinted ? words.ask.hint : null, failed: t.failed ? words.ask.failed : null, ring: askRing, canSkip: true };
    case "resume":
      return { text: words.resume.task, hint: hinted ? words.resume.hint : null, ring: { selector: "[data-resume]" }, canSkip: true };
    case "drop":
      if (t.phase === "waiting") return { text: words.drop.waiting, canSkip: true };
      return { text: words.drop.task, hint: hinted ? words.drop.hint : null, ring: { selector: "[data-guide]", round: true }, ghost: true, canSkip: true };
    case "make":
      if (t.phase === "waiting") return { text: words.make.waiting, canSkip: true };
      if (t.phase === "ready") return { text: words.make.ready, ring: { selector: OPEN_MADE }, canSkip: true };
      return { text: words.make.task, hint: hinted ? words.make.hint : null, failed: t.failed ? words.ask.failed : null, ring: popover ? { selector: ASK_BOX } : { selector: ASK_BUTTON, key: "V" }, canSkip: true };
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
