"use client";
// The front page's first screen (docs/design/front.md, Dec 20, second redo). There's only one of him outside the demo: he's
// the logo, beside the name. Moving the mouse onto him (or a tap) starts him. He says hello in his bubble, as in the app,
// leaves the logo (a dotted outline keeps his place) and shows the visitor round: the demo, the tutorial (which opens it full
// screen) and the video, one at a time. Then he's their cursor: he follows the pointer from just behind it, so his tip points at what they
// point at, and says what a button does when the pointer arrives on it. He never takes a click. In the demo there's a him
// already, so when the pointer goes in, he goes in too and only that one shows.
//
// The references give the style only: the warm ground, soft gradients in our meaning colours (docs/UI.md), rounded pills.
// Every element keeps data-front="<name>" for the GSAP step.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Mascot, tipOf } from "@/components/guide/Mascot";
import { Shapes } from "./Shapes";
import { copy } from "@/lib/copy";
import type { Face } from "@/lib/types";
import "./front.css";

const w = copy.front;
type Help = keyof typeof w.him.help;

interface Spot { x: number; y: number; size: number }
type Phase = "home" | "hello" | "guide" | "cursor";

const SIZE = 64;
const TIP = tipOf("right");
/** Where he sits from the pointer: just below and to the right, so his tip (top left) points at it. */
const BEHIND = { x: 10, y: 12 };
/** The guide's stops, in order: what he points at, and how long he stays. */
const STOPS: { help: Help; ms: number }[] = [
  { help: "demo", ms: 3600 },
  { help: "tutorial", ms: 3400 },
  { help: "video", ms: 2600 },
];

export function FrontTop({ children, video }: { children: ReactNode; video: boolean }) {
  const stage = useRef<HTMLDivElement>(null);
  const logo = useRef<HTMLSpanElement>(null);
  const [phase, setPhase] = useState<Phase>("home");
  const [spot, setSpot] = useState<Spot | null>(null);
  const [inside, setInside] = useState(false);
  const [line, setLine] = useState<{ key: string; text: string } | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [face, setFace] = useState<Face>("attentive");
  const [stageW, setStageW] = useState(1200);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const hush = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastHelp = useRef<string | null>(null);

  const say = useCallback((key: string, text: string, stay = 5000) => {
    setLine({ key, text });
    setSpeaking(true);
    setTimeout(() => setSpeaking(false), 1500);
    if (hush.current) clearTimeout(hush.current);
    hush.current = setTimeout(() => setLine(null), stay);
  }, []);
  const lineFor = useCallback((help: Help) => (help === "video" && !video ? w.him.help.videoSoon : w.him.help[help]), [video]);

  /** A box on the page, in the stage's coordinates. */
  const box = useCallback((el: Element | null) => {
    const st = stage.current;
    if (!st || !el) return null;
    const a = st.getBoundingClientRect(), b = el.getBoundingClientRect();
    setStageW(a.width);
    return { x: b.left - a.left, y: b.top - a.top, w: b.width, h: b.height };
  }, []);
  const home = useCallback((): Spot | null => {
    const b = box(logo.current);
    return b && { x: b.x, y: b.y, size: b.h };
  }, [box]);
  /** Pointing at a thing: his tip just inside its right part, his body below and to the right of it. */
  const at = useCallback((help: Help): Spot | null => {
    const b = box(stage.current?.querySelector(`[data-help="${help}"]`) ?? null);
    if (!b) return null;
    const tip = help === "demo" ? { x: b.x + b.w * 0.42, y: b.y + b.h * 0.22 } : { x: b.x + b.w - 18, y: b.y + b.h * 0.62 };
    return { x: tip.x - TIP.x * SIZE, y: tip.y - TIP.y * SIZE, size: SIZE };
  }, [box]);

  // He starts in the logo, and keeps to it when the page changes width.
  useEffect(() => {
    if (phase !== "home") return;
    const place = () => setSpot(home());
    place();
    const ro = new ResizeObserver(place);
    if (stage.current) ro.observe(stage.current);
    return () => ro.disconnect();
  }, [phase, home]);

  const clear = () => { timers.current.forEach(clearTimeout); timers.current = []; };
  const later = (ms: number, f: () => void) => { timers.current.push(setTimeout(f, ms)); };
  /** After the stops he follows the pointer. On a touch screen there's none to follow, so he goes back to the logo. */
  const toCursor = () => {
    if (matchMedia("(pointer: fine)").matches) { setPhase("cursor"); return true; }
    setPhase("home");
    setLine(null);
    return false;
  };

  /** The visitor started him: hello at the logo, then the stops, then he's their cursor. */
  const start = () => {
    if (phase !== "home") return;
    setPhase("hello");
    setFace("pleased");
    say("hello", w.him.hello, 2200);
    let t = 1700;
    STOPS.forEach(({ help, ms }) => {
      later(t, () => {
        setPhase("guide"); setFace("attentive"); setInside(false);
        const s = at(help); if (s) setSpot(s);
        // At the demo he goes in: there he's the him inside it, and this one isn't shown.
        later(650, () => (help === "demo" ? setInside(true) : say(`stop-${help}`, lineFor(help), ms)));
      });
      t += ms + 650;
    });
    later(t, () => { setFace("pleased"); if (!toCursor()) return; say("cursor", w.him.cursor, 4200); });
  };
  useEffect(() => () => clear(), []);

  // One of him per screen: the demo's own him shows only while this one is inside it.
  useEffect(() => {
    const frame = stage.current?.querySelector<HTMLIFrameElement>('[data-help="demo"] iframe');
    if (!frame) return;
    const tell = () => frame.contentDocument?.documentElement.toggleAttribute("data-him-in", inside);
    tell();
    frame.addEventListener("load", tell);
    return () => frame.removeEventListener("load", tell);
  }, [inside]);

  // Any click while he's showing them round: he stops and becomes their cursor at once.
  useEffect(() => {
    if (phase !== "guide" && phase !== "hello") return;
    const skip = () => { clear(); toCursor(); };
    window.addEventListener("pointerdown", skip, { once: true });
    return () => window.removeEventListener("pointerdown", skip);
  }, [phase]);

  // Their cursor: he follows a mouse pointer and says what the thing under it does, once each time it arrives there.
  useEffect(() => {
    if (phase !== "cursor") return;
    let frame = 0, last: PointerEvent | null = null;
    const run = () => {
      frame = 0;
      const e = last, st = stage.current;
      if (!e || !st) return;
      const a = st.getBoundingClientRect();
      const x = e.clientX - a.left, y = e.clientY - a.top;
      const under = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>("[data-help]");
      const help = (under?.dataset.help as Help | undefined) ?? null;
      setSpot({ x: x + BEHIND.x, y: y + BEHIND.y, size: SIZE });
      // In the demo there's a him already, so this one goes in with the pointer.
      setInside(help === "demo");
      if (help && help !== "demo" && help !== lastHelp.current) { say(`help-${help}`, lineFor(help), 3800); setFace("pleased"); }
      else if (!help && lastHelp.current) setFace("attentive");
      lastHelp.current = help;
    };
    const onMove = (e: PointerEvent) => { if (e.pointerType !== "mouse") return; last = e; if (!frame) frame = requestAnimationFrame(run); };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => { window.removeEventListener("pointermove", onMove); cancelAnimationFrame(frame); };
  }, [phase, lineFor, say]);


  let bubble: { x: number; y: number } | null = null;
  if (spot && (phase === "home" || phase === "hello")) {
    // At the logo his words go under him, so they never cover the name.
    const bw = Math.min(320, stageW - 32);
    bubble = { x: Math.min(stageW - bw - 12, Math.max(12, spot.x)), y: spot.y + spot.size + 10 };
  } else if (spot) {
    const bw = Math.min(320, stageW - 32);
    const right = spot.x + spot.size + 12 + bw < stageW - 12;
    bubble = { x: right ? spot.x + spot.size + 10 : Math.max(12, spot.x - 10 - bw), y: spot.y + spot.size * 0.12 };
  }
  const away = phase !== "home";

  return (
    <div ref={stage} className="f-stage" data-phase={phase} data-inside={inside || undefined}>
      <Shapes />
      <header className="f-hero" data-front="hero">
        <h1 className="f-name" data-front="name">
          {/* His place as the logo. When he's out, a dotted outline keeps it. */}
          <span ref={logo} className="f-logo" data-front="logo" data-away={away || undefined} aria-hidden />
          <span data-front="wordmark">LearnEase</span>
        </h1>
      </header>

      {children}

      <div className="f-layer" data-front="him">
        {spot && (
          <button type="button" aria-label={w.him.label} className="f-him"
            onPointerEnter={start} onClick={start} onFocus={start}
            style={{ transform: `translate3d(${spot.x}px, ${spot.y}px, 0)` }}>
            <Mascot face={face} side="right" size={spot.size} speaking={speaking} sentence={line?.key} />
          </button>
        )}
        {bubble && (
          <div role="status" aria-live="polite" className="f-bubble" data-hidden={!line || inside || undefined}
            style={{ transform: `translate3d(${bubble.x}px, ${bubble.y}px, 0)` }}>
            {line && (
              <p key={`${line.key}-${line.text}`}>
                {line.text.split(/(\s+)/).map((word, i) => <span key={i} className="f-word" style={{ animationDelay: `${i * 22}ms` }}>{word}</span>)}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
