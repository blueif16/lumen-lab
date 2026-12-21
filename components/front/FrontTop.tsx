"use client";
// The front page's first screen (docs/design/front.md, Dec 20 redo): his face is the logo, beside the name. When the page
// opens a living him floats out of the logo (the logo stays), goes down to the live demo and says what it is. After that he's the visitor's helper:
// he follows the pointer, a little behind and below it, so his tip points at whatever they point at, and tells them what the
// thing under it does. He never takes a click: the page under him works as if he weren't there. Inside the demo there's a
// "him" already, so while the pointer is in it he waits at its corner.
//
// The references (Google Labs, the gradient pills) give the style only: the warm ground, soft gradients in our meaning
// colours (docs/UI.md), rounded pills. Every element keeps data-front="<name>" for the GSAP step.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Mascot } from "@/components/guide/Mascot";
import { copy } from "@/lib/copy";
import type { Face } from "@/lib/types";
import "./front.css";

const w = copy.front;
type Help = keyof typeof w.him.help;

interface Spot { x: number; y: number; size: number }
type Phase = "logo" | "out" | "helper";

const HELPER = 72;
/** Where he sits from the pointer: below and to the right, so his tip (top left) points at it. */
const BEHIND = { x: 14, y: 16 };

export function FrontTop({ children, video }: { children: ReactNode; video: boolean }) {
  const stage = useRef<HTMLDivElement>(null);
  const logo = useRef<HTMLSpanElement>(null);
  const [phase, setPhase] = useState<Phase>("logo");
  const [spot, setSpot] = useState<Spot | null>(null);
  const [line, setLine] = useState<{ key: string; text: string; at?: number } | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [face, setFace] = useState<Face>("attentive");
  const [following, setFollowing] = useState(false);
  const [stageW, setStageW] = useState(1200);
  const lastHelp = useRef<string | null>(null);
  const hush = useRef<ReturnType<typeof setTimeout> | null>(null);

  const say = useCallback((key: string, text: string, at?: number, stay = 5200) => {
    setLine({ key, text, at });
    setSpeaking(true);
    setTimeout(() => setSpeaking(false), 1600);
    if (hush.current) clearTimeout(hush.current);
    hush.current = setTimeout(() => setLine(null), stay);
  }, []);

  /** The logo's place, in the stage's coordinates. */
  const logoSpot = useCallback((): Spot | null => {
    const st = stage.current, l = logo.current;
    if (!st || !l) return null;
    const a = st.getBoundingClientRect(), b = l.getBoundingClientRect();
    setStageW(a.width);
    return { x: b.left - a.left, y: b.top - a.top, size: b.height };
  }, []);

  /** His waiting place: standing on the top edge of the demo, near its left corner. */
  const demoSpot = useCallback((): Spot | null => {
    const st = stage.current, d = st?.querySelector<HTMLElement>('[data-help="demo"]');
    if (!st || !d) return null;
    const a = st.getBoundingClientRect(), b = d.getBoundingClientRect();
    setStageW(a.width);
    return { x: b.left - a.left + 18, y: b.top - a.top - HELPER - 6, size: HELPER };
  }, []);

  // The page opens with him as the logo. Then he floats out, down to the demo, and introduces it.
  useLayoutEffect(() => {
    // His place as the logo is measured from the page before its first paint, which is what a layout effect is for.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSpot(logoSpot());
    const out = setTimeout(() => { setPhase("out"); const d = demoSpot(); if (d) setSpot(d); setFace("pleased"); }, 1300);
    const hello = setTimeout(() => { setFace("attentive"); say("intro-0", w.him.intro[0], 0, 6000); }, 2500);
    const two = setTimeout(() => say("intro-1", w.him.intro[1], 1, 6000), 7000);
    const free = setTimeout(() => { setPhase("helper"); say("intro-2", w.him.intro[2], 2, 5500); }, 11500);
    return () => [out, hello, two, free].forEach(clearTimeout);
  }, [logoSpot, demoSpot, say]);

  // A new width moves the logo and the demo, so his place moves with them.
  useEffect(() => {
    const st = stage.current;
    if (!st) return;
    const ro = new ResizeObserver(() => {
      if (phase === "logo") setSpot(logoSpot());
      else if (!following) { const d = demoSpot(); if (d) setSpot(d); }
    });
    ro.observe(st);
    return () => ro.disconnect();
  }, [phase, following, logoSpot, demoSpot]);

  // The helper: he follows a mouse pointer, and says what the thing under it does, once each time it arrives there.
  useEffect(() => {
    if (phase !== "helper") return;
    let frame = 0, last: PointerEvent | null = null;
    const park = () => { setFollowing(false); const d = demoSpot(); if (d) setSpot(d); };
    const run = () => {
      frame = 0;
      const e = last, st = stage.current;
      if (!e || !st) return;
      const a = st.getBoundingClientRect();
      const x = e.clientX - a.left, y = e.clientY - a.top;
      const inStage = x >= 0 && y >= 0 && x <= a.width && y <= a.height;
      const under = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>("[data-help]");
      const help = (under?.dataset.help as Help | undefined) ?? null;
      if (!inStage || help === "demo") park();
      else { setFollowing(true); setSpot({ x: x + BEHIND.x, y: y + BEHIND.y, size: HELPER }); }
      if (help && help !== lastHelp.current) {
        say(`help-${help}`, help === "video" && !video ? w.him.help.videoSoon : w.him.help[help]);
        setFace("pleased");
      } else if (!help && lastHelp.current) setFace("attentive");
      lastHelp.current = help;
    };
    const onMove = (e: PointerEvent) => { if (e.pointerType !== "mouse") return; last = e; if (!frame) frame = requestAnimationFrame(run); };
    const onLeave = () => { lastHelp.current = null; park(); };
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => { window.removeEventListener("pointermove", onMove); document.documentElement.removeEventListener("pointerleave", onLeave); cancelAnimationFrame(frame); };
  }, [phase, video, demoSpot, say]);

  let bubble: { x: number; y: number } | null = null;
  if (spot && phase !== "logo") {
    const bw = Math.min(340, stageW - 32);
    const right = spot.x + spot.size + 12 + bw < stageW - 12;
    bubble = { x: right ? spot.x + spot.size + 12 : Math.max(12, spot.x - 12 - bw), y: spot.y + spot.size * 0.15 };
  }

  return (
    <div ref={stage} className="f-stage" data-phase={phase} data-following={following || undefined}>
      <header className="f-hero" data-front="hero">
        <h1 className="f-name" data-front="name">
          {/* He is the logo. The living one floats out of it, and the logo stays. */}
          <span ref={logo} className="f-logo" data-front="logo" aria-hidden>
            <span className="f-logo-mark"><Mascot face="attentive" side="right" size={256} /></span>
          </span>
          <span data-front="wordmark">LearnEase</span>
        </h1>
      </header>

      {children}

      <div className="f-layer" data-front="him">
        {spot && (
          <button type="button" aria-label={w.him.label} className="f-him"
            onClick={() => { const i = line?.at === undefined ? 0 : (line.at + 1) % w.him.intro.length; say(`intro-${i}`, w.him.intro[i], i, 6000); }}
            style={{ transform: `translate3d(${spot.x}px, ${spot.y}px, 0)` }}>
            <Mascot face={face} side="right" size={spot.size} speaking={speaking} sentence={line?.key} />
          </button>
        )}
        {bubble && (
          <div role="status" aria-live="polite" className="f-bubble" data-hidden={!line || undefined}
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
