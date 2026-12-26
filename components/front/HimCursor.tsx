"use client";
// On the front page he is the visitor's cursor (docs/design/front.md, "He is the cursor"). He sits in the logo, with a
// tiny note that they can take him along, until they click him; then he flies to the mouse and takes its place: the computer's own arrow is hidden, and his tip is exactly where it
// pointed. He says what a thing does when they point at it, and when they don't know where to go he shows the way: a line of
// dots from his tip to the next thing worth trying. He is the only cursor on the page: where a section needs one, as on the
// slide in "He teaches right on your slide" (Teach.tsx), he does it himself. In the demo there's a him already, so when the mouse goes in, he goes in,
// and only that one shows. A click on his place in the logo gives them their own arrow back. On a touch screen he stays home.
//
// The page answers too: a soft light follows him over the empty paper, the loose shapes step aside, a click on an empty spot
// bursts into small shapes, and the pile rolls away from him (pile.ts).
//
// He's drawn frame by frame from refs, not from React state, so he's never behind the mouse.
import { useEffect, useRef, useState } from "react";
import { Mascot, tipOf } from "@/components/guide/Mascot";
import { copy } from "@/lib/copy";
import { TOUR_READY } from "@/lib/tour/box";
import type { Face } from "@/lib/types";
import { isEmptySpace, TOUCHED } from "./pile";
import "./front.css";

const w = copy.front.him;
type Help = keyof typeof w.help;
type Hint = keyof typeof w.hints;

const SIZE = 58;
const TIP = tipOf("right").x * SIZE;
const FLY = 520;
/** With nothing said and nothing pointed at for this long, he shows the way. */
const LOST = 2600;
const COLOURS = ["var(--color-you)", "var(--color-companion)", "var(--color-answer)", "var(--color-slide)"];

const ease = (t: number) => 1 - (1 - t) ** 3;
const limit = (x: number, most: number) => Math.max(-most, Math.min(most, x));
const within = (r: DOMRect) => r.bottom > 60 && r.top < innerHeight - 60;

/** The next things worth trying, in order: when each makes sense, and where its dots lead. */
const HINTS: { id: Hint; at: () => DOMRect | null }[] = [
  { id: "demo", at: () => visible('[data-help="demo"]') },
  { id: "tutorial", at: () => visible('[data-help="tutorial"]') },
  { id: "more", at: () => (scrollY < 200 && document.documentElement.scrollHeight > innerHeight * 1.5 ? new DOMRect(innerWidth / 2 - 14, innerHeight - 46, 28, 28) : null) },
  { id: "lines", at: () => visible('[data-hints="lines"] button[aria-pressed="false"]') },
  { id: "keys", at: () => visible('[data-hints="keys"] [data-help]') },
  { id: "know", at: () => visible('[data-hints="know"] [data-help]') },
  { id: "tabs", at: () => visible('[role="tab"][aria-selected="false"]') },
  { id: "end", at: () => visible('[data-help="email"]') },
];
function visible(selector: string) {
  for (const el of document.querySelectorAll(selector)) { const r = el.getBoundingClientRect(); if (r.width && within(r)) return r; }
  return null;
}

export function HimCursor({ video }: { video: boolean }) {
  const layer = useRef<HTMLDivElement>(null);
  const him = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const light = useRef<HTMLDivElement>(null);
  const dots = useRef<SVGPathElement>(null);
  const goal = useRef<SVGCircleElement>(null);
  const [line, setLine] = useState<{ n: number; text: string } | null>(null);
  const [face, setFace] = useState<Face>("attentive");
  const [speaking, setSpeaking] = useState(false);
  /** Counts what he says, in his bubble or on the slide: he talks again at each. */
  const [said, setSaid] = useState(0);

  useEffect(() => {
    const root = layer.current?.closest<HTMLElement>(".front"), me = him.current, words = bubble.current, glow = light.current, path = dots.current, ring = goal.current;
    const logo = root?.querySelector<HTMLElement>('[data-front="logo"]');
    if (!root || !logo || !me || !words || !glow || !path || !ring) return;
    const demo = () => root.querySelector<HTMLIFrameElement>('[data-help="demo"] iframe');

    // home: in the logo. out: he's the cursor, or flying to it. in: in the demo. away: over the video, which has its own arrow.
    // parked: he stays there while the mouse moves, as he does until they first take him along.
    let phase: "home" | "out" | "in" | "away" = "home", parked = true, met = false, typing = false;
    const mouse = { x: 0, y: 0 }, at = { x: 0, y: 0 }, lag = { x: 0, y: 0 }, soft = { x: 0, y: 0 };
    let fly: { x: number; y: number; scale: number; from: number; home: boolean } | null = null;
    let frame = 0, lean = 0, scale = 1, press = false, hot = false, side = 1, quietSince = 0, saying = false;
    let help: string | null = null, hint: (typeof HINTS)[number] | null = null;
    const shown = new Set<Hint>();
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const later = (ms: number, f: () => void) => { const t = setTimeout(() => { timers.delete(t); f(); }, ms); timers.add(t); return t; };
    let hush: ReturnType<typeof setTimeout> | undefined, mute: ReturnType<typeof setTimeout> | undefined, back: ReturnType<typeof setTimeout> | undefined;
    let n = 0;

    /** The dots belong to the words that go with them: other words, or none, take them away. */
    const lead = (to: typeof hint) => { hint = to; layer.current?.toggleAttribute("data-hint", !!to); };
    const say = (text: string, stay = 4600, to: typeof hint = null) => {
      clearTimeout(hush);
      lead(to);
      setLine({ n: ++n, text }); saying = true; talk(1500);
      hush = later(stay, quiet);
      run();
    };
    const talk = (ms: number) => { clearTimeout(mute); setSaid((x) => x + 1); setSpeaking(true); mute = later(ms, () => setSpeaking(false)); };
    const quiet = () => { clearTimeout(hush); setLine(null); saying = false; quietSince = performance.now(); lead(null); };
    const mark = (to: typeof phase) => {
      phase = to;
      root.dataset.him = to;
      demo()?.contentDocument?.documentElement.toggleAttribute("data-him-in", to === "in");
    };
    /** The computer's own arrow: hidden only while he is exactly on it. */
    const own = (on: boolean) => root.toggleAttribute("data-cursor", !on);

    /** While they type he and his words are out of the way, as a computer's own arrow is, until the mouse moves again. */
    const aside = (on: boolean) => { if (typing === on) return; typing = on; root.toggleAttribute("data-typing", on); quiet(); };

    /** The logo's tip and size on the screen, where he leaves from and goes back to. */
    const place = () => { const r = logo.getBoundingClientRect(); return { x: r.left + r.width / 16, y: r.top + r.height / 16, scale: r.width / SIZE }; };
    const leave = () => {
      const p = place();
      Object.assign(at, p); lag.x = p.x; lag.y = p.y; soft.x = mouse.x; soft.y = mouse.y;
      fly = { ...p, from: performance.now(), home: false };
      mark("out"); setFace("pleased");
      if (!met) { met = true; later(FLY - 150, () => say(w.hello, 5200)); }
      quietSince = performance.now(); run();
    };
    const goHome = () => {
      if (phase === "home" || fly?.home) return;
      own(true); quiet(); mark("out");
      fly = { ...at, scale, from: performance.now(), home: true };
      run();
    };

    const draw = (now: number) => {
      frame = 0;
      const old = at.x;
      if (fly) {
        const k = ease(Math.min(1, (now - fly.from) / FLY)), to = fly.home ? place() : { ...mouse, scale: 1 };
        at.x = fly.x + (to.x - fly.x) * k; at.y = fly.y + (to.y - fly.y) * k; scale = fly.scale + (to.scale - fly.scale) * k;
        if (k === 1) { if (fly.home) { fly = null; mark("home"); setFace("attentive"); } else { fly = null; own(false); } }
      } else if (phase === "out") {
        at.x = mouse.x; at.y = mouse.y;
        scale += ((press ? 0.8 : hot ? 1.16 : 1) - scale) * 0.3;
      }
      // He leans into the way he's going. Everything turns around his tip, so the tip stays on the spot.
      lean += (limit((at.x - old) * 0.55, 18) - lean) * 0.2;
      me.style.transform = `translate3d(${at.x - TIP}px, ${at.y - TIP}px, 0) rotate(${lean.toFixed(2)}deg) scale(${scale.toFixed(3)})`;

      // His words keep beside him, on the side with room.
      const from = phase === "home" ? place() : { ...at, scale }, body = SIZE * from.scale;
      const bw = words.offsetWidth, bh = words.offsetHeight;
      if (from.x + body + bw + 24 > innerWidth) side = -1; else if (from.x + body + bw + 80 < innerWidth) side = 1;
      const bx = phase === "home" ? from.x : side > 0 ? from.x + body + 6 : from.x - bw - 14, by = phase === "home" ? from.y + body + 6 : from.y + body * 0.22;
      const tx = Math.max(12, Math.min(innerWidth - bw - 12, bx)), ty = Math.max(12, Math.min(innerHeight - bh - 12, by));
      const near = saying && Math.hypot(tx - lag.x, ty - lag.y) < 900 ? 0.22 : 1;
      lag.x += (tx - lag.x) * near; lag.y += (ty - lag.y) * near;
      words.style.transform = `translate3d(${lag.x}px, ${lag.y}px, 0)`;
      soft.x += (at.x - soft.x) * 0.1; soft.y += (at.y - soft.y) * 0.1;
      glow.style.transform = `translate3d(${soft.x}px, ${soft.y}px, 0)`;

      if (phase === "out" && !fly) {
        if (!saying && !help && !typing && now - quietSince > LOST) {
          const next = HINTS.find((h) => !shown.has(h.id) && h.at());
          if (next) { shown.add(next.id); setFace("curious"); say(w.hints[next.id], 6500, next); }
          else quietSince = now;
        }
        const r = hint?.at();
        // They scrolled on: where he was leading is out of sight.
        if (hint && !r) quiet();
        if (r) {
          // The dots go from his tip to the nearest point a little inside the thing, in a slight bow.
          const x = Math.max(r.left + Math.min(24, r.width / 2), Math.min(r.right - Math.min(24, r.width / 2), at.x)), y = Math.max(r.top + Math.min(24, r.height / 2), Math.min(r.bottom - Math.min(24, r.height / 2), at.y));
          const dx = x - at.x, dy = y - at.y;
          path.setAttribute("d", `M${at.x} ${at.y}Q${at.x + dx / 2 - dy * 0.16} ${at.y + dy / 2 + dx * 0.16} ${x} ${y}`);
          ring.setAttribute("cx", String(x)); ring.setAttribute("cy", String(y));
        }
      }
      if (phase !== "home" || saying) run();
    };
    const run = () => { if (!frame) frame = requestAnimationFrame(draw); };

    const shy = [...root.querySelectorAll<HTMLElement>("[data-shy]")];
    const stepAside = () => {
      for (const el of shy) {
        // Measured on its parent, which the scroll moves: the shape's own step doesn't count.
        const r = el.parentElement!.getBoundingClientRect();
        if (r.bottom < -80 || r.top > innerHeight + 80) continue;
        const dx = r.left + r.width / 2 - mouse.x, dy = r.top + r.height / 2 - mouse.y, d = Math.hypot(dx, dy) || 1, reach = Math.max(r.width, r.height) / 2 + 110;
        const by = d < reach ? ((reach - d) / reach) * 90 : 0;
        el.style.translate = by ? `${(dx / d) * by}px ${(dy / d) * by}px` : "";
        el.style.rotate = by ? `${limit(dx / 4, 24)}deg` : "";
      }
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      mouse.x = e.clientX; mouse.y = e.clientY;
      aside(false);
      clearTimeout(back);
      stepAside();
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest("dialog")) { if (phase === "out") { own(true); quiet(); mark("away"); } return; }
      if (phase === "home" && !parked) leave();
      // They went through the lesson without ever taking him: he goes back to wait in the logo.
      else if (phase === "in" && parked) { Object.assign(at, mouse); goHome(); }
      else if (phase === "in" || phase === "away") { mark("out"); own(false); setFace("attentive"); quietSince = performance.now(); }
      else if (fly?.home && !parked) fly = { ...at, scale, from: performance.now(), home: false };
      if (phase !== "out") return;
      look(target);
      run();
    };
    /** What he's on: he says what it does, or, on the slide, talks about the line, whose words are in the slide's own caption. */
    const look = (target: Element | null, moved = false) => {
      // He grows over a thing to press; not over a line on the slide, where he'd cover the next one.
      hot = !!target?.closest("a, button:not(.r-line), [data-press]");
      const el = target?.closest<HTMLElement>("[data-help]"), over = el?.dataset.help ?? null;
      // Not while he's still flying to the mouse: he says it when he's there.
      if (over === help || fly) return;
      // What he said was about the thing he has now left. They get a moment to finish reading, unless the page took it away.
      if (help && saying) { if (moved) quiet(); else { clearTimeout(hush); hush = later(1400, quiet); } }
      help = over;
      if (!el || !over || over === "demo") { setFace("attentive"); quietSince = performance.now(); return; }
      shown.add((el.closest<HTMLElement>("[data-hints]")?.dataset.hints ?? over) as Hint);
      setFace("pleased");
      // On the email box he keeps quiet: its title says it all, and his words would lie over its button.
      if (over === "email") quiet();
      else if (over in w.help) say(over === "video" && !video ? w.help.videoSoon : w.help[over as Help]);
      else { quiet(); talk(2400); }
    };
    // The page can move under a still mouse, by scrolling or when a folder comes to the front: once it's still, he looks again.
    let still: ReturnType<typeof setTimeout> | undefined;
    const lookAgain = (ms: number) => { clearTimeout(still); still = later(ms, () => { if (phase === "out") look(document.elementFromPoint(mouse.x, mouse.y), true); }); };
    // The page hears nothing from inside the demo's frame, only that the mouse went onto it.
    const onOver = (e: PointerEvent) => { if (e.pointerType === "mouse" && e.target === demo() && phase === "out" && !fly?.home) goIn(); };
    // The keys the lesson names are the lesson's, so it has the keyboard while he's in it, unless they were in the middle of something here.
    const goIn = () => {
      fly = null; help = "demo"; shown.add("demo"); quiet(); own(true); mark("in");
      if (document.activeElement === document.body) demo()?.focus({ preventScroll: true });
    };
    const onDown = (e: PointerEvent) => {
      press = true;
      if (!isEmptySpace(e.target) || e.button !== 0) return;
      burst(layer.current!, e.clientX, e.clientY);
    };
    const onUp = () => { press = false; lookAgain(750); };
    const onScroll = () => { if (phase !== "home") { stepAside(); run(); lookAgain(160); } if (scrollY > 200) shown.add("more"); };
    /** The mouse left the window: after a moment he goes back to his place. */
    const onOut = () => { if (phase === "out") back = later(700, goHome); };
    const onLogo = () => {
      root.removeAttribute("data-take");
      if (!matchMedia("(pointer: fine)").matches) { say(w.touch, 6000); return; }
      parked = !parked;
      if (parked) goHome(); else leave();
    };
    // Not over his other words: the next push of a shape asks again.
    let toldSpace = false;
    const onTouched = () => { if (phase === "out" && !fly && !saying && !help && met && !toldSpace) { toldSpace = true; say(w.space, 5200); } };
    const onType = () => aside(true);
    const onLoad = () => mark(phase);

    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerover", onOver, { passive: true });
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener(TOUCHED, onTouched);
    root.addEventListener("input", onType);
    document.documentElement.addEventListener("mouseleave", onOut);
    logo.addEventListener("click", onLogo);
    // The note beside the logo, from when a click on him works until the first one.
    root.setAttribute("data-take", "");
    // The lesson's page loads after this: it's told again then where he is. Once it's drawn he's in it, teaching, also for
    // somebody with a finger or only the keyboard.
    root.addEventListener("load", onLoad, true);
    root.addEventListener(TOUR_READY, goIn);
    return () => {
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerover", onOver);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener(TOUCHED, onTouched);
      root.removeEventListener("input", onType);
      document.documentElement.removeEventListener("mouseleave", onOut);
      logo.removeEventListener("click", onLogo);
      root.removeEventListener("load", onLoad, true);
      root.removeEventListener(TOUR_READY, goIn);
      demo()?.contentDocument?.documentElement.removeAttribute("data-him-in");
      cancelAnimationFrame(frame);
      for (const t of timers) clearTimeout(t);
      own(true); delete root.dataset.him; root.removeAttribute("data-typing"); root.removeAttribute("data-take");
    };
  }, [video]);

  return (
    <div ref={layer} className="f-layer" data-front="him">
      <div ref={light} aria-hidden className="f-light" />
      <svg aria-hidden className="f-way"><path ref={dots} /><circle ref={goal} r="13" /></svg>
      <div ref={him} aria-hidden className="f-him" style={{ width: SIZE, height: SIZE, transformOrigin: `${TIP}px ${TIP}px` }}>
        <Mascot face={face} side="right" size={SIZE} speaking={speaking} sentence={said} />
      </div>
      <div ref={bubble} role="status" aria-live="polite" className="f-bubble" data-hidden={!line || undefined}>
        {line && <p key={line.n}>{line.text.split(/(\s+)/).map((word, i) => <span key={i} className="f-word" style={{ animationDelay: `${i * 22}ms` }}>{word}</span>)}</p>}
      </div>
    </div>
  );
}

/** Small shapes that fly out of a click on empty paper and fade. */
function burst(layer: HTMLElement, x: number, y: number) {
  for (let i = 0; i < 7; i++) {
    const bit = document.createElement("span"), a = (i / 7) * Math.PI * 2 + Math.random() * 0.6, far = 46 + Math.random() * 44, size = 9 + Math.random() * 13;
    bit.className = "f-bit";
    Object.assign(bit.style, { left: `${x - size / 2}px`, top: `${y - size / 2}px`, width: `${size * (i % 3 ? 1 : 1.9)}px`, height: `${size}px`, background: COLOURS[i % 4], borderRadius: i % 3 === 1 ? "28%" : "99px" });
    layer.append(bit);
    bit.animate([
      { transform: "scale(0.3)", opacity: 1 },
      { transform: `translate(${Math.cos(a) * far}px, ${Math.sin(a) * far}px) rotate(${limit(far * 3, 200)}deg)`, opacity: 1, offset: 0.6 },
      { transform: `translate(${Math.cos(a) * far * 1.1}px, ${Math.sin(a) * far * 1.1 + 46}px) rotate(240deg) scale(0.6)`, opacity: 0 },
    ], { duration: 750, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)" }).finished.then(() => bit.remove(), () => bit.remove());
  }
}
