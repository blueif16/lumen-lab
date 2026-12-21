"use client";
// The front page's first screen (docs/design/front.md): flat shapes and gradient pills in the app's colours, with round
// pictures in them, the name as large as the page allows, and him. He's the real companion (<Mascot>), so he's the same
// character the visitor meets in the lesson. He turns to the visitor's pointer, says who he is, and can be picked up and
// dropped on any shape, which he then explains: each colour means one thing (docs/UI.md), so the shapes say something.
//
// Ready for the GSAP step: every shape, picture and him is its own element with data-front="<name>", placed by layout; the
// outer elements carry no transform of ours (front.css).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Mascot, tipOf } from "@/components/guide/Mascot";
import { useCarry } from "@/components/guide/carry";
import type { Point } from "@/components/guide/place";
import { Star } from "@/components/site/Marks";
import { copy } from "@/lib/copy";
import type { Face } from "@/lib/types";
import "./front.css";

const w = copy.front;
type Says = keyof typeof w.him.says;
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/** One shape: how wide it is in units, what fills it, what's in it, and what he says when he's dropped on it. */
interface Shape {
  id: Says;
  kind: "circle" | "pill" | "grad" | "slide" | "clover" | "rounded";
  w: number;
  fill?: string;
  from?: string;
  to?: string;
  photo?: { src: string; at: "start" | "end" | "fill" };
  lines?: boolean;
  /** How far the pointer moves it. */
  depth: number;
  /** Shown on a phone too. */
  phone?: boolean;
}

const C = { you: "var(--color-you)", him: "var(--color-companion)", answer: "var(--color-answer)", slide: "var(--color-slide)", failed: "var(--color-failed)" };

/** Two rows standing on the line above the name. The colours follow docs/UI.md: yellow is the student, purple him, blue a
 *  written answer, green a new slide and going on, coral something that didn't work. */
const ROWS: Shape[][] = [
  [
    { id: "girl", kind: "circle", w: 1, fill: C.you, photo: { src: "/front/student-girl.webp", at: "fill" }, depth: 1.4, phone: true },
    { id: "ask", kind: "grad", w: 3.4, from: C.you, to: C.him, photo: { src: "/front/student-man.webp", at: "start" }, depth: 0.8, phone: true },
    { id: "him", kind: "circle", w: 1, fill: C.him, depth: 1.6 },
    { id: "answer", kind: "grad", w: 2.8, from: C.him, to: C.answer, lines: true, depth: 1.1, phone: true },
    { id: "failed", kind: "clover", w: 1, fill: C.failed, depth: 1.8, phone: true },
  ],
  [
    { id: "boy", kind: "grad", w: 2.4, from: C.you, to: "color-mix(in oklab, var(--color-you), white 55%)", photo: { src: "/front/student-boy.webp", at: "end" }, depth: 0.7, phone: true },
    { id: "heart", kind: "slide", w: 1.6, fill: C.slide, photo: { src: "/front/heart.webp", at: "fill" }, depth: 1.2, phone: true },
    { id: "slides", kind: "grad", w: 3.0, from: C.answer, to: C.slide, photo: { src: "/front/slides.webp", at: "end" }, depth: 0.9 },
    { id: "lab", kind: "slide", w: 1.6, fill: C.slide, photo: { src: "/front/lab.webp", at: "fill" }, depth: 1.5 },
    { id: "him", kind: "rounded", w: 1, fill: C.him, depth: 1.3 },
  ],
];

function Clover() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden>
      <circle cx="28" cy="28" r="28" /><circle cx="72" cy="28" r="28" /><circle cx="28" cy="72" r="28" /><circle cx="72" cy="72" r="28" />
      <rect x="22" y="22" width="56" height="56" />
    </svg>
  );
}

function ShapeView({ s, name, hot, picked, fixed }: { s: Shape; name: string; hot: boolean; picked: number; fixed: boolean }) {
  const style = { "--w": s.w, "--depth": s.depth, "--fill": s.fill, "--from": s.from, "--to": s.to } as CSSProperties;
  const kind = { circle: "", pill: "", grad: "f-grad", slide: "f-slide", clover: "f-clover", rounded: "f-rounded" }[s.kind];
  return (
    <div data-front={`shape-${name}`} data-drop={s.id} data-hot={hot || undefined} data-fixed={(s.kind === "clover" && fixed) || undefined}
      className={cx("f-shape", kind, !s.phone && "max-sm:hidden")} style={style}>
      {/* A new key each time it's dropped on, so it hops again. */}
      <div className="f-body" key={picked} data-picked={picked > 0 || undefined}>
        {s.kind === "clover" && <Clover />}
        {s.photo && (
          <span className="f-photo" data-at={s.photo.at} data-front={`photo-${s.id}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- small fixed pictures, already sized for this place */}
            <img src={s.photo.src} alt="" width={180} height={180} decoding="async" draggable={false} />
          </span>
        )}
        {s.lines && <span className="f-lines" aria-hidden><span style={{ width: "92%" }} /><span style={{ width: "74%" }} /><span style={{ width: "52%" }} /></span>}
      </div>
    </div>
  );
}

/** His size, by the width of the screen. */
const sizeFor = (width: number) => (width < 640 ? 58 : width < 1600 ? 84 : 100);
const NEAR = 280;

interface Line { key: string; text: string; at?: number }

export function FrontTop() {
  const stage = useRef<HTMLDivElement>(null);
  const home = useRef<HTMLSpanElement>(null);
  const turn = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(84);
  const [stageW, setStageW] = useState(1200);
  const [stageH, setStageH] = useState(800);
  // Where his tip is, measured from the top left of the first screen. He arrives from the top right, then rests on his place.
  const [tip, setTip] = useState<Point | null>(null);
  const [moved, setMoved] = useState(false);
  const [arrived, setArrived] = useState(false);
  const [side, setSide] = useState<"right" | "left">("right");
  const [near, setNear] = useState(false);
  const [over, setOver] = useState(false);
  const [line, setLine] = useState<Line | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [hot, setHot] = useState<Says | null>(null);
  const [picked, setPicked] = useState<Partial<Record<Says, number>>>({});
  const [fixed, setFixed] = useState(false);

  const say = useCallback((next: Line) => {
    setLine(next);
    setSpeaking(true);
  }, []);
  useEffect(() => {
    if (!speaking) return;
    const t = setTimeout(() => setSpeaking(false), 1700);
    return () => clearTimeout(t);
  }, [speaking, line]);

  /** His place in the layout: the empty slot under the name. */
  const measure = useCallback(() => {
    const st = stage.current, h = home.current;
    if (!st || !h) return null;
    const a = st.getBoundingClientRect(), b = h.getBoundingClientRect();
    setStageW(a.width);
    setStageH(a.height);
    setSize(sizeFor(a.width));
    return { x: b.left - a.left + 4, y: b.top - a.top + 4 };
  }, []);

  // He flies in from the top right, then settles on his place and says hello.
  useLayoutEffect(() => {
    const st = stage.current;
    if (!st) return;
    setTip({ x: st.getBoundingClientRect().width + 120, y: -140 });
    const go = setTimeout(() => { const at = measure(); if (at) setTip(at); }, 450);
    const hello = setTimeout(() => { setArrived(true); say({ key: "intro", text: w.him.intro[0], at: 0 }); }, 1500);
    return () => { clearTimeout(go); clearTimeout(hello); };
  }, [measure, say]);

  // A new width moves his place, unless the visitor has put him somewhere.
  useEffect(() => {
    const st = stage.current;
    if (!st) return;
    const ro = new ResizeObserver(() => {
      const at = measure();
      if (at && arrived && !moved) setTip(at);
    });
    ro.observe(st);
    return () => ro.disconnect();
  }, [measure, arrived, moved]);

  // He notices the pointer: he turns his tip towards it, changes side when it crosses him, and looks curious when it's
  // close. The same move slides the colours in the shapes (--mx, --my in front.css).
  const tipRef = useRef(tip);
  const sideRef = useRef(side);
  useEffect(() => { tipRef.current = tip; sideRef.current = side; });
  useEffect(() => {
    let frame = 0, last: PointerEvent | null = null;
    const run = () => {
      frame = 0;
      const e = last, st = stage.current, at = tipRef.current;
      if (!e || !st) return;
      const box = st.getBoundingClientRect();
      const mx = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
      const my = Math.min(1, Math.max(0, (e.clientY - box.top) / Math.max(1, Math.min(box.height, innerHeight))));
      st.style.setProperty("--mx", mx.toFixed(3));
      st.style.setProperty("--my", my.toFixed(3));
      if (!at || e.pointerType !== "mouse") return;
      const dx = e.clientX - (box.left + at.x), dy = e.clientY - (box.top + at.y);
      const dist = Math.hypot(dx, dy);
      // Which side his body is on: the tip points up and away from the body, so it faces the pointer from the other side.
      let s = sideRef.current;
      if (dx < -40) s = "right";
      else if (dx > 40) s = "left";
      if (s !== sideRef.current) setSide(s);
      setNear(dist < NEAR);
      // His tip naturally points up-left (right side) or up-right (left side). Turn towards the pointer, but only a little,
      // so his face stays upright.
      const rest = s === "right" ? -135 : -45;
      let deg = (Math.atan2(dy, dx) * 180) / Math.PI - rest;
      deg = ((deg + 540) % 360) - 180;
      const lean = dist < 30 ? 0 : Math.max(-28, Math.min(28, deg * 0.45));
      turn.current?.style.setProperty("transform", `rotate(${lean.toFixed(1)}deg)`);
    };
    const onMove = (e: PointerEvent) => { last = e; if (!frame) frame = requestAnimationFrame(run); };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => { window.removeEventListener("pointermove", onMove); cancelAnimationFrame(frame); };
  }, []);

  /** The shape under a point of the first screen. */
  const shapeAt = (p: Point): Says | null => {
    const box = stage.current?.getBoundingClientRect();
    if (!box) return null;
    for (const el of document.elementsFromPoint(box.left + p.x, box.top + p.y)) {
      const id = (el as HTMLElement).closest?.("[data-drop]")?.getAttribute("data-drop");
      if (id) return id as Says;
    }
    return null;
  };

  const carry = useCarry({
    stage,
    tip,
    disabled: !arrived,
    onLift: () => { setLine(null); setNear(false); turn.current?.style.setProperty("transform", "rotate(0deg)"); },
    onMove: (p) => setHot(shapeAt(p)),
    onDrop: (p) => {
      setHot(null);
      if (!p) { if (line === null) say({ key: "intro", text: w.him.intro[0], at: 0 }); return; }
      const at = { x: Math.min(stageW - 12, Math.max(12, p.x)), y: Math.min(stageH - 12, Math.max(12, p.y)) };
      setTip(at);
      setMoved(true);
      const id = shapeAt(at);
      if (!id) { say({ key: "nothing", text: w.him.nothing }); return; }
      setPicked((was) => ({ ...was, [id]: (was[id] ?? 0) + 1 }));
      if (id === "failed") {
        if (fixed) { say({ key: "fixed", text: w.him.says.fixed }); return; }
        say({ key: "failed", text: w.him.says.failed });
        setTimeout(() => { setFixed(true); setPicked((was) => ({ ...was, failed: (was.failed ?? 0) + 1 })); }, 1400);
        setTimeout(() => say({ key: "fixed", text: w.him.says.fixed }), 2600);
        return;
      }
      say({ key: id, text: w.him.says[id] });
    },
  });

  /** A click on him or on his words: the next thing he has to say. */
  const next = () => {
    const i = line?.at === undefined ? 0 : (line.at + 1) % w.him.intro.length;
    say({ key: `intro-${i}`, text: w.him.intro[i], at: i });
  };

  const shown = carry.carried ?? tip;
  const face: Face = carry.carried ? "pleased" : over ? "pleased" : near ? "curious" : "attentive";
  const t = tipOf(side);
  const phone = stageW < 640;
  // His words: beside him where there's room, under him on a phone.
  let bubble: Point | null = null;
  if (shown) {
    const bw = Math.min(352, stageW - 40);
    const bodyLeft = shown.x - t.x * size, bodyRight = bodyLeft + size;
    if (phone) bubble = { x: Math.min(stageW - bw - 12, Math.max(12, shown.x - 24)), y: shown.y + size * 0.95 };
    else {
      const right = bodyRight + 14 + bw < stageW - 16;
      bubble = { x: right ? bodyRight + 14 : bodyLeft - 14 - bw, y: Math.min(stageH - 120, Math.max(8, shown.y + size * 0.12)) };
    }
  }

  return (
    <div ref={stage} className="f-stage">
      <div className="f-top mx-auto max-w-[100rem] px-5 pt-8 sm:px-10 sm:pt-10 lg:px-14">
        <div className="f-shapes" role="img" aria-label={w.shapes} data-front="shapes">
          {ROWS.map((row, i) => (
            <div key={i} className="f-row" data-front={`row-${i + 1}`}>
              {row.map((s, j) => <ShapeView key={`${s.id}-${j}`} name={i === 1 && s.id === "him" ? "him-2" : s.id} s={s} hot={hot === s.id} picked={picked[s.id] ?? 0} fixed={fixed} />)}
            </div>
          ))}
        </div>
        <hr className="f-rule mt-[calc(var(--u)*0.22)]" />
        <h1 className="f-name" data-front="name" data-drop="name">
          <span className="f-star" data-front="star"><Star size={100} /></span>
          <span data-front="wordmark">LearnEase</span>
        </h1>
        <hr className="f-rule" />
        {/* His place. He's drawn in the layer above, so he can be carried anywhere on the first screen. */}
        <div className="relative min-h-[14rem] sm:min-h-[11rem]">
          <span ref={home} aria-hidden className="absolute top-6 left-1 block size-1 sm:top-7" data-front="him-home" />
        </div>
      </div>

      <div className="f-layer" data-front="him">
        {shown && (
          <button type="button" aria-label={w.him.label} {...carry.handlers}
            onClick={() => { if (carry.isClick()) next(); }}
            onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)}
            data-carried={carry.carried ? "" : undefined}
            className="f-him"
            style={{ transform: `translate3d(${shown.x - t.x * size}px, ${shown.y - t.y * size}px, 0)` }}>
            <div ref={turn} className="f-turn" style={{ transformOrigin: `${t.x * 100}% ${t.y * 100}%` }}>
              <Mascot face={face} side={side} size={size} speaking={speaking} sentence={line?.key} />
            </div>
          </button>
        )}
        {bubble && (
          <div role="status" aria-live="polite" onClick={next} data-hidden={!line || carry.carried ? "" : undefined} data-quick={moved || undefined}
            className="f-bubble" style={{ transform: `translate3d(${bubble.x}px, ${bubble.y}px, 0)` }}>
            {line && (
              <p key={`${line.key}-${line.text}`}>
                {line.text.split(/(\s+)/).map((word, i) => <span key={i} className="f-word" style={{ animationDelay: `${i * 22}ms` }}>{word}</span>)}
              </p>
            )}
            {line?.at !== undefined && (
              <div className="f-dots" aria-hidden>
                {w.him.intro.map((_, i) => <i key={i} data-on={i === line.at || undefined} />)}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
