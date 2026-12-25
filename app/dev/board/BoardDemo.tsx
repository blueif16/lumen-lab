"use client";
// Drives the real <BoardView> from a scripted turn, the way the player will (docs/design/board.md, "The board follows his
// voice"): the items arrive fast, as from the stream, but are carried out in order, each one when the voice reaches it.
// The voice is pretend: a say takes its reading time and shows as a caption. Every BoardEvent goes into the log on the right,
// and into window.__board for the browser checks (tests/board/drive.ts).
import { useCallback, useEffect, useRef, useState } from "react";
import { BoardView, type BoardViewHandle } from "@/components/board/BoardView";
import { words } from "@/components/board/words";
import { afterPen } from "@/lib/board/ink";
import { HURRY, putUpSeconds } from "@/lib/board/pace";
import { changedBy, newSketch, splitPart } from "@/lib/board/sketch";
import type { Board, BoardEvent, BoardLayout, BoardThing, Place, StreamItem, Thing, WidgetSpec, WrittenItem } from "@/lib/board/types";
import { DEFAULT_TOKENS } from "@/lib/types";
import { saveThing } from "@/lib/widgets/saved";
import { DRAW_TITLE, DRAW_TURNS } from "./draw";
import { BOARD_TITLE, CARDS, HEART_TITLE, HEART_TURNS, place, QUIZ, TURNS as GRADIENT_TURNS, type Step } from "./script";
import labWave from "@/tests/widgets/fixtures/lab-wave.json";

/** Our calls start writing after about 1.1 s, then write 1,000 to 2,000 tokens a second (about 3.5 characters each). */
const FIRST_MS = 1100;
const CHARS_PER_MS = 1500 * 3.5 / 1000;
/** About 160 words a minute, and a short breath after each line. */
const WORD_MS = 375;
const BREATH_MS = 250;
/** The stub WidgetFrame never says ready, so this page says it for it, this long after the widget arrived. When the real
 *  frame says ready first, this does nothing. */
const STUB_READY_MS = 1200;

interface Logged { at: number; source: "board" | "voice" | "page"; text: string }
interface Caption { text: string; spoken: number }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean);
/** What he draws, with its place filled in as for the rest. */
const drawn = (step: Extract<Step, { type: "sketch" | "draw" | "rub" | "mark" }>): Extract<WrittenItem, { type: "sketch" | "draw" | "rub" | "mark" }> =>
  (step.type === "sketch" ? { ...step, place: place(step.place) } : step);
const item = (step: Extract<Step, { type: "write" | "widget" }>): Thing =>
  step.type === "write"
    ? { type: "write", id: step.id, kind: step.kind, text: step.text, place: place(step.place) }
    : { type: "widget", id: step.id, place: place(step.place), widget: step.widget };

/** The checks of how widgets fit: a quiz and cards in a 6×6 and in a 12×8 box. */
const FITS: { id: string; widget: WidgetSpec; col: number; row: number; w: number; h: number }[] = [
  { id: "quiz6", widget: QUIZ, col: 1, row: 1, w: 6, h: 6 },
  { id: "cards6", widget: CARDS, col: 7, row: 1, w: 6, h: 6 },
  { id: "quiz12", widget: QUIZ, col: 1, row: 7, w: 12, h: 8 },
  { id: "cards12", widget: CARDS, col: 1, row: 15, w: 12, h: 8 },
];

/** One thing of each kind down the left half, for the checks of the outside they share; the right half is left free. */
const cell = (col: number, row: number, w: number, h: number | null): Place => ({ where: "cell", of: null, col, row, w, h });
const KINDS: Thing[] = [
  { type: "write", id: "hk", kind: "heading", text: "One step, two ways", place: cell(1, 1, 6, null) },
  { type: "write", id: "fk", kind: "formula", text: "w_{\\text{new}} = w - \\eta\\,\\frac{dL}{dw}", place: cell(1, 4, 6, null) },
  { type: "write", id: "nk", kind: "note", text: "$\\eta$ is the learning rate, a number you choose.", place: cell(1, 7, 5, null) },
  {
    type: "write", id: "tk", kind: "text", place: cell(1, 10, 6, null),
    text: "The step is **$\\eta$ times the slope**. Where the curve is steep the step is long; near the bottom it shrinks by itself.",
  },
  { type: "widget", id: "qk", widget: QUIZ, place: cell(1, 16, 6, 8) },
  { type: "widget", id: "ck", widget: CARDS, place: cell(1, 25, 6, 8) },
  { type: "widget", id: "lk", widget: labWave as WidgetSpec, place: cell(1, 34, 6, 8) },
];

/** One item of a board that a model wrote, on the board. Sayings and buttons leave nothing on it. */
function putItem(things: BoardThing[], it: WrittenItem, pace?: number): BoardThing[] {
  switch (it.type) {
    case "write": case "widget": {
      const next: BoardThing = { id: it.id, item: it, rect: null, status: it.type === "write" ? "ready" : "building", error: null, turn: 1, pace: pace ?? 0 };
      return things.some((t) => t.id === it.id) ? things.map((t) => (t.id === it.id ? next : t)) : [...things, next];
    }
    case "sketch": case "draw": case "rub": case "mark": return carryOut(things, it, pace ?? 0, 1);
    case "move": return things.map((t) => (t.id === it.id ? { ...t, item: { ...t.item, place: it.place }, rect: null } : t));
    case "size": return things.map((t) => (t.id === it.id ? { ...t, item: { ...t.item, size: it.size } } : t));
    case "remove": return things.filter((t) => t.id !== it.id);
    default: return things;
  }
}

/** Carries out what he draws or marks: the same as the page's store does with it. */
function carryOut(things: BoardThing[], step: Extract<WrittenItem, { type: "sketch" | "draw" | "rub" | "mark" }>, pace: number, turn: number): BoardThing[] {
  if (step.type === "sketch") {
    const next: BoardThing = { id: step.id, item: newSketch(step), rect: null, status: "ready", error: null, turn, pace };
    return things.some((t) => t.id === step.id) ? things.map((t) => (t.id === step.id ? next : t)) : [...things, next];
  }
  const { id } = splitPart(step.id);
  return things.map((t) => (t.id === id ? { ...t, item: changedBy(t.item, step), pace } : t));
}

declare global { interface Window { __board?: { events: BoardEvent[]; log: Logged[]; things: BoardThing[]; turnDone: number; saved: string[]; put?: (items: WrittenItem[], pace?: number) => void } } }

export function BoardDemo({ pace: initialPace, autoplay, scene }: { pace: number; autoplay: boolean; scene: "turns" | "fit" | "kinds" | "heart" | "draw" }) {
  // ?case=heart plays the heart's board with the 3D lab on it; every other scene keeps the gradient descent turns.
  // ?case=draw is drawing by hand: sketches, marks, rubbing out.
  const TURNS = scene === "heart" ? HEART_TURNS : scene === "draw" ? DRAW_TURNS : GRADIENT_TURNS;
  const [things, setThings] = useState<BoardThing[]>([]);
  const [arriving, setArriving] = useState<string[]>([]);
  const [layout, setLayout] = useState<BoardLayout>("full");
  const [open, setOpen] = useState(true);
  const [caption, setCaption] = useState<Caption | null>(null);
  const [speaking, setSpeaking] = useState<string | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  /** The tip of his pen, while he draws: he goes along with it. */
  const [drawing, setDrawing] = useState<{ x: number; y: number } | null>(null);
  const [log, setLog] = useState<Logged[]>([]);
  const [pace, setPace] = useState(initialPace);
  const [played, setPlayed] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);
  const [told, setTold] = useState<{ text: string; href?: string } | null>(null);
  const board = useRef<BoardViewHandle>(null);
  const run = useRef(0);
  /** The run whose voice was stopped: its items still land, in order and at once, but its lines aren't spoken. */
  const cut = useRef(0);
  const t0 = useRef(0);
  const live = useRef({ pace, speaking: null as string | null, rects: {} as Record<string, DOMRect> });
  const playingRef = useRef(false);
  useEffect(() => { live.current.pace = pace; live.current.speaking = speaking; playingRef.current = playing; });

  const note = useCallback((source: Logged["source"], text: string) => {
    const entry = { at: (performance.now() - t0.current) / 1000, source, text };
    window.__board!.log.push(entry);
    setLog((l) => [...l, entry]);
  }, []);
  useEffect(() => {
    t0.current = performance.now();
    window.__board = {
      events: [], log: [], things: [], turnDone: 0, saved: [],
      // Boards from tests/board/try-draw.ts: the items a real model wrote, put up at once or at a pace (tests/board/look-draw.ts).
      put: (items, seconds) => { for (const it of items) setThings((ts) => putItem(ts, it, seconds)); },
    };
  }, []);
  const thingsNow = useRef(things);
  useEffect(() => { thingsNow.current = things; if (window.__board) window.__board.things = things; }, [things]);

  const update = useCallback((id: string, change: (t: BoardThing) => BoardThing) =>
    setThings((ts) => ts.map((t) => (t.id === id ? change(t) : t))), []);

  // Saving, as the page does: the thing as it is now, into the library (no board: this one isn't in the database).
  const save = useCallback(async (id: string) => {
    const thing = thingsNow.current.find((t) => t.id === id);
    if (!thing || thing.item.type === "sketch") return;
    try {
      const saved = await saveThing(thing.item, { boardId: null, thingId: null });
      window.__board?.saved.push(saved);
      note("page", `${id} saved as ${saved}`);
      setTold({ text: words.saved, href: `/library/${saved}` });
    } catch (e) {
      note("page", `${id} not saved: ${e instanceof Error ? e.message : String(e)}`);
      setTold({ text: words.notSaved });
    }
  }, [note]);

  // What the store does with the board's events: the rects it reports, the student's text sizes, what widgets' frames say,
  // and the buttons the page carries out (save, open alone).
  const onEvent = useCallback((e: BoardEvent) => {
    window.__board?.events.push(e);
    note("board", JSON.stringify(e));
    if (e.type === "placed" || e.type === "moved") update(e.id, (t) => ({ ...t, rect: e.rect }));
    if (e.type === "sized") update(e.id, (t) => ({ ...t, item: { ...t.item, size: e.size } }));
    if (e.type === "drew" || e.type === "rubbed") setThings((ts) => afterPen(ts, e, 1));
    if (e.type === "widget") update(e.id, (t) => ({ ...t, status: e.state, error: e.error }));
    if (e.type === "pressed" && e.button === "focus") setFocus(e.id);
    if (e.type === "pressed" && e.button === "save" && e.id) void save(e.id);
  }, [note, update, save]);

  const pointAt = useCallback(() => {
    const r = live.current.speaking ? live.current.rects[live.current.speaking] : undefined;
    setCursor(r ? { x: r.left - 6, y: r.top + Math.min(r.height / 2, 28) } : null);
  }, []);
  const onRects = useCallback((rects: Record<string, DOMRect>) => { live.current.rects = rects; pointAt(); }, [pointAt]);
  useEffect(() => { pointAt(); }, [speaking, pointAt]);

  const play = useCallback(async (index: number) => {
    const turn = TURNS[index];
    if (!turn) return;
    const my = ++run.current;
    const gone = () => run.current !== my;
    const wait = (ms: number) => sleep(ms / live.current.pace);
    setPlaying(true);
    note("page", `turn ${index + 1} (${turn.source}): "${turn.asked}"`);
    const start = performance.now();
    // When each item has been written by the stream, from the start of the turn.
    let chars = 0;
    const due = turn.steps.map((s) => FIRST_MS + (chars += JSON.stringify(s).length) / CHARS_PER_MS);
    let say = 0;
    /** What he put up while saying the line before it. */
    const ahead = new Set<number>();
    /** Puts up a thing, in the seconds given: 0 when his voice was stopped. */
    const carry = (step: Extract<Step, { type: "write" | "sketch" | "draw" | "rub" | "mark" }>, seconds: number) => {
      if (step.type !== "write") return setThings((ts) => carryOut(ts, drawn(step), seconds, index + 1));
      setThings((ts) => {
        const next: BoardThing = { id: step.id, item: item(step), rect: null, status: "ready", error: null, turn: index + 1, pace: seconds };
        return ts.some((t) => t.id === step.id) ? ts.map((t) => (t.id === step.id ? next : t)) : [...ts, next];
      });
    };
    const byHand = (step: Step): step is Parameters<typeof carry>[0] => ["write", "sketch", "draw", "rub", "mark"].includes(step.type);
    for (const [i, step] of turn.steps.entries()) {
      if (ahead.has(i)) continue;
      let arrives = start + due[i] / live.current.pace;
      if (step.type === "widget" && step.late) arrives = Math.max(arrives, performance.now() + step.late / live.current.pace);
      if (performance.now() < arrives) {
        // Its turn has come before it has been written: its card shows where it will go.
        if (step.type === "widget") {
          note("page", `${step.id}: its turn came before it arrived`);
          setArriving((a) => [...a, step.id]);
          setThings((ts) => [...ts.filter((t) => t.id !== step.id), { id: step.id, item: item(step), rect: null, status: "building", error: null, turn: index + 1 }]);
        }
        await sleep(arrives - performance.now());
        if (gone()) return;
      }
      switch (step.type) {
        case "say": {
          const sayId = `t${index + 1}.${++say}`;
          const words = wordsOf(step.text);
          let heard = 0;
          if (cut.current !== my) {
            setSpeaking(step.at ?? null);
            // What he writes and draws after this line goes up while he says it, as in the player (lib/client/board-player.ts).
            const todo: { at: number; step: Parameters<typeof carry>[0]; takes: number }[] = [];
            for (let k = i + 1; k < turn.steps.length; k++) { const s = turn.steps[k]; if (!byHand(s)) break; todo.push({ at: k, step: s, takes: putUpSeconds((s.type === "write" ? item(s) : drawn(s)) as StreamItem) }); }
            for (; heard <= words.length && cut.current !== my; heard++) {
              let need = todo.reduce((n, t) => n + t.takes, 0);
              const left = ((words.length - heard) * WORD_MS) / 1000;
              while (todo.length && left <= need) {
                const next = todo.shift()!;
                ahead.add(next.at);
                carry(next.step, (next.takes * Math.min(1, Math.max(HURRY, left / need))) / live.current.pace);
                need -= next.takes;
              }
              setCaption({ text: step.text, spoken: heard });
              await wait(WORD_MS);
              if (gone()) return;
            }
            if (cut.current !== my) await wait(BREATH_MS);
            if (gone()) return;
          }
          const all = heard > words.length;
          note("voice", JSON.stringify({ type: "heard", sayId, words: all ? "all" : Math.max(0, heard - 1) }));
          setCaption(null);
          setSpeaking(null);
          break;
        }
        case "write": case "sketch": case "draw": case "rub": case "mark":
          carry(step, 0);
          break;
        case "widget": {
          const it = item(step);
          setArriving((a) => a.filter((id) => id !== step.id));
          setThings((ts) => ts.some((t) => t.id === step.id)
            // It already has its place, from its card: it keeps it.
            ? ts.map((t) => (t.id === step.id ? { ...t, item: it } : t))
            : [...ts, { id: step.id, item: it, rect: null, status: "building", error: null, turn: index + 1 }]);
          setTimeout(() => {
            if (gone() || thingsNow.current.find((t) => t.id === step.id)?.status !== "building") return;
            note("page", `${step.id}: the stub frame says ${step.fail ? "failed" : "ready"} (the real frame will)`);
            update(step.id, (t) => ({ ...t, status: step.fail ? "failed" : "ready", error: step.fail ?? null }));
          }, STUB_READY_MS / live.current.pace);
          break;
        }
        case "move":
          update(step.id, (t) => ({ ...t, item: { ...t.item, place: place(step.place) }, rect: null }));
          break;
        case "size":
          update(step.id, (t) => ({ ...t, item: { ...t.item, size: step.size } }));
          break;
        case "remove":
          setThings((ts) => ts.filter((t) => t.id !== step.id));
          break;
        case "layout":
          setLayout(step.layout);
          note("page", `he switched to ${step.layout}`);
          break;
        case "return":
          setOpen(false);
          break;
      }
    }
    if (gone()) return;
    setPlaying(false);
    setPlayed((p) => Math.max(p, index + 1));
    if (window.__board) window.__board.turnDone = index + 1;
    note("page", `turn ${index + 1} done`);
  }, [note, update, TURNS]);

  // A tap on the board or a board button stops his voice at once, as in play mode.
  const stopVoice = useCallback((why: string) => {
    if (!playingRef.current || cut.current === run.current) return;
    cut.current = run.current;
    setCaption(null);
    setSpeaking(null);
    // What he is still writing or drawing is there at once.
    setThings((ts) => (ts.some((t) => t.pace) ? ts.map((t) => (t.pace ? { ...t, pace: 0 } : t)) : ts));
    note("voice", `stopped: ${why}`);
  }, [note]);

  const reset = () => {
    run.current++;
    setThings([]); setArriving([]); setCaption(null); setSpeaking(null); setPlayed(0); setPlaying(false); setLayout("full"); setOpen(true);
    setLog([]); setFocus(null); setTold(null);
    setDrawing(null);
    if (window.__board) Object.assign(window.__board, { events: [], log: [], things: [], turnDone: 0, saved: [] });
  };

  /** A quiz and cards in boxes of the sizes the checks use. */
  const fit = useCallback(() => {
    run.current++;
    setThings(FITS.map(({ id, widget, col, row, w, h }) => ({
      id, item: { type: "widget", id, widget, place: { where: "cell", of: null, col, row, w, h } }, rect: null, status: "building", error: null, turn: 1,
    })));
  }, []);
  const kinds = useCallback(() => {
    run.current++;
    setThings(KINDS.map((item) => ({ id: item.id, item, rect: null, status: item.type === "widget" ? "building" : "ready", error: null, turn: 1 })));
  }, []);
  useEffect(() => {
    if (scene === "turns" || scene === "heart" || scene === "draw") return;
    const t = setTimeout(scene === "fit" ? fit : kinds, 300);
    return () => clearTimeout(t);
  }, [scene, fit, kinds]);

  useEffect(() => {
    if (!autoplay) return;
    const t = setTimeout(() => { void play(0); }, 300);
    return () => clearTimeout(t);
  }, [autoplay, play]);

  const boardData: Board = { id: "demo", sessionId: "demo", nodeId: "n-demo", title: scene === "heart" ? HEART_TITLE : scene === "draw" ? DRAW_TITLE : BOARD_TITLE, layout, turns: played, createdAt: 0, updatedAt: 0 };
  const spoken = caption ? wordsOf(caption.text) : [];

  return (
    <div className="fixed inset-0 flex bg-ground text-ink">
      <main className="relative min-w-0 flex-1">
        {open ? (
          <BoardView ref={board} board={boardData} things={things} layout={layout} slide={<StandInSlide />} speaking={speaking} pointing={speaking}
            tokens={DEFAULT_TOKENS} arriving={arriving} focus={focus} onEvent={onEvent} onRects={onRects} onPen={setDrawing}
            onReturn={() => { note("page", "onReturn"); setOpen(false); stopVoice("return"); }}
            onLayout={(l) => { note("page", `onLayout(${l})`); setLayout(l); stopVoice("layout"); }}
            onTouch={(id) => { note("page", `onTouch(${id ?? "board"})`); stopVoice("touch"); }} />
        ) : (
          <div className="grid h-full place-items-center p-10">
            <div className="w-full max-w-4xl"><div className="aspect-video overflow-hidden rounded-[10px] bg-card shadow-[var(--shadow-card)]"><StandInSlide /></div>
              <button type="button" onClick={() => setOpen(true)} className="mt-5 h-10 cursor-pointer rounded-lg bg-card px-4 text-sm font-semibold shadow-[0_0_0_1px_var(--color-line)]">Open the board again</button>
            </div>
          </div>
        )}
        {told && (
          <p role="status" data-board-note className="absolute bottom-7 left-7 z-20 rounded-xl bg-card px-4 py-3 text-sm shadow-[var(--shadow-card)]">
            {told.text}{told.href && <> <a href={told.href} target="_blank" rel="noreferrer" className="underline underline-offset-2">{words.openSaved}</a></>}
          </p>
        )}
        {caption && (
          <p data-caption className="pointer-events-none absolute bottom-7 left-1/2 z-20 w-[min(720px,80%)] -translate-x-1/2 rounded-xl bg-card px-5 py-3.5 text-center text-[17px] leading-snug shadow-[var(--shadow-card)]">
            {spoken.map((w, i) => <span key={i} className={i < caption.spoken ? "text-ink" : "text-ink/35"}>{w} </span>)}
          </p>
        )}
        {(drawing ?? cursor) && open && (
          <svg aria-hidden viewBox="0 0 20 20" width="26" height="26" className={`pointer-events-none fixed z-30 ${drawing ? "transition-[left,top] duration-75 ease-linear" : "transition-[left,top] duration-500 ease-out"}`}
            style={drawing ? { left: drawing.x - 4, top: drawing.y - 3 } : { left: cursor!.x - 22, top: cursor!.y - 4 }}>
            <path d="M4 3l4.6 13 2-5.4L16 8.6z" fill="var(--color-companion)" stroke="var(--color-ink)" strokeWidth="1.4" strokeLinejoin="round" />
          </svg>
        )}
      </main>
      <aside className="flex w-[360px] shrink-0 flex-col border-l border-line bg-card text-[13px]">
        <div className="space-y-3 border-b border-line p-4">
          <p className="font-semibold">Board, scripted (no model)</p>
          <div className="flex flex-wrap gap-2">
            {TURNS.map((t, i) => (
              <button key={i} type="button" disabled={playing || i !== played} onClick={() => void play(i)}
                className="h-8 cursor-pointer rounded-md bg-companion/20 px-3 font-medium hover:bg-companion/40 disabled:cursor-default disabled:opacity-40">
                Turn {i + 1}: {t.source === "open" ? "open the board" : "a question"}
              </button>
            ))}
            <button type="button" onClick={reset} className="h-8 cursor-pointer rounded-md bg-soft px-3 hover:bg-line">Reset</button>
            <button type="button" onClick={() => { reset(); fit(); }} className="h-8 cursor-pointer rounded-md bg-soft px-3 hover:bg-line">Widgets in small boxes</button>
          </div>
          <div className="flex items-center gap-2 text-ink-dim">
            Pace
            {[1, 2, 4].map((p) => (
              <button key={p} type="button" aria-pressed={pace === p} onClick={() => setPace(p)}
                className="h-7 cursor-pointer rounded-md px-2.5 text-ink aria-pressed:bg-ink aria-pressed:text-card">{p}×</button>
            ))}
          </div>
        </div>
        <ol data-log className="min-h-0 flex-1 space-y-1 overflow-y-auto p-4 font-mono text-[11.5px] leading-snug">
          {log.map((l, i) => (
            <li key={i} className="flex gap-2">
              <span className="w-10 shrink-0 text-right tabular-nums text-ink-dim">{l.at.toFixed(1)}</span>
              <span className={l.source === "board" ? "text-ink" : l.source === "voice" ? "text-companion" : "text-ink-dim"}>
                {l.source !== "board" && `${l.source} · `}{l.text}
              </span>
            </li>
          ))}
        </ol>
      </aside>
    </div>
  );
}

/** A slide like the deck's, to stand in for the one the board was opened from. */
function StandInSlide() {
  return (
    <div className="flex h-full w-full flex-col bg-card p-[6%] text-ink" style={{ containerType: "size" }}>
      <p className="text-[4.2cqw] font-semibold leading-tight">Gradient descent</p>
      <div className="mt-[4%] grid flex-1 grid-cols-2 gap-[5%]">
        <ul className="list-disc space-y-[3%] pl-[6%] text-[2.3cqw] leading-snug">
          <li>Start somewhere on the loss curve.</li>
          <li>Find the slope where you are.</li>
          <li>Step downhill, against the slope.</li>
          <li>Repeat until the steps are tiny.</li>
        </ul>
        <svg viewBox="0 0 200 140" className="h-full w-full" aria-hidden>
          <path d="M10 15 Q100 250 190 15" fill="none" stroke="var(--color-ink)" strokeWidth="2.5" />
          {[[30, 52], [52, 82], [72, 101], [90, 109]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="4.5" fill="var(--color-answer)" stroke="var(--color-ink)" strokeWidth="1.5" />)}
        </svg>
      </div>
    </div>
  );
}
