"use client";
// Simple shapes in the empty sides of the first screen (docs/design/front.md): circles, pills, a half circle, a rounded
// square, a ring and a clover, flat or with a gradient from one meaning colour into the next (docs/UI.md). They're there to
// make the page a little more fun, never to carry content, and they stay in the margins, so the name, the demo and the
// buttons are never covered.
//
// GSAP moves them, each on its own layer so no two animations fight over one transform:
// - the outer element ([data-shape]) drifts up at its own speed as the page scrolls (ScrollTrigger, scrubbed);
// - the middle one (.f-pop) pops in once when the page opens;
// - the inner one (.f-prim) floats a little, back and forth.
// With reduced motion they simply stand still.
import { useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(useGSAP, ScrollTrigger);

type Kind = "circle" | "pill" | "half" | "square" | "ring" | "clover";
interface Prim {
  kind: Kind;
  /** Width and height in px at full size. */
  w: number;
  h: number;
  /** A flat colour, or a gradient from one colour into another. */
  fill: string;
  /** Where it sits, as CSS for the outer element. */
  at: { left?: string; right?: string; top: string };
  turn?: number;
  /** Shown on narrower screens too. */
  narrow?: boolean;
}

const you = "var(--color-you)", him = "var(--color-companion)", answer = "var(--color-answer)", slide = "var(--color-slide)";
const grad = (a: string, b: string) => `linear-gradient(90deg in oklab, ${a}, ${b})`;

const PRIMS: Prim[] = [
  { kind: "pill", w: 280, h: 100, fill: grad(you, him), at: { left: "-40px", top: "6%" }, turn: -8, narrow: true },
  { kind: "circle", w: 90, h: 90, fill: him, at: { left: "8%", top: "27%" } },
  { kind: "half", w: 220, h: 110, fill: answer, at: { left: "-30px", top: "44%" } },
  { kind: "square", w: 140, h: 140, fill: slide, at: { left: "6%", top: "62%" }, turn: 14 },
  { kind: "ring", w: 110, h: 110, fill: you, at: { left: "1%", top: "84%" } },
  { kind: "circle", w: 120, h: 120, fill: you, at: { right: "6%", top: "3%" }, narrow: true },
  { kind: "pill", w: 300, h: 104, fill: grad(answer, slide), at: { right: "-50px", top: "22%" }, turn: 10, narrow: true },
  { kind: "clover", w: 130, h: 130, fill: him, at: { right: "7%", top: "46%" } },
  { kind: "pill", w: 180, h: 64, fill: grad(him, answer), at: { right: "1%", top: "69%" }, turn: -14 },
  { kind: "half", w: 190, h: 95, fill: slide, at: { right: "8%", top: "86%" }, turn: 180 },
];

function Body({ p }: { p: Prim }) {
  if (p.kind === "clover") {
    return (
      <svg viewBox="0 0 100 100" width="100%" height="100%" aria-hidden style={{ color: p.fill }}>
        <g fill="currentColor"><circle cx="28" cy="28" r="28" /><circle cx="72" cy="28" r="28" /><circle cx="28" cy="72" r="28" /><circle cx="72" cy="72" r="28" /><rect x="22" y="22" width="56" height="56" /></g>
      </svg>
    );
  }
  return <span className="f-prim-body" data-kind={p.kind} style={{ background: p.kind === "ring" ? undefined : p.fill, borderColor: p.kind === "ring" ? p.fill : undefined, borderWidth: p.kind === "ring" ? Math.round(p.w * 0.19) : undefined }} />;
}

export function Shapes() {
  const scope = useRef<HTMLDivElement>(null);
  useGSAP(() => {
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      const outer = gsap.utils.toArray<HTMLElement>("[data-shape]");
      gsap.from(".f-pop", { scale: 0, opacity: 0, rotation: (i: number) => (i % 2 ? -50 : 50), duration: 0.9, ease: "back.out(1.6)", stagger: 0.06, delay: 0.15 });
      outer.forEach((el, i) => {
        gsap.to(el.querySelector(".f-prim"), { y: gsap.utils.random(-12, 12), rotation: gsap.utils.random(-10, 10), duration: gsap.utils.random(2.6, 4.4), ease: "sine.inOut", yoyo: true, repeat: -1 });
        gsap.to(el, {
          y: -(60 + (i % 4) * 45), rotation: (i % 2 ? -1 : 1) * (12 + (i % 3) * 10), ease: "none",
          scrollTrigger: { trigger: scope.current, start: "top top", end: "bottom top", scrub: 0.6 },
        });
      });
    });
    return () => mm.revert();
  }, { scope });

  return (
    <div ref={scope} className="f-prims" aria-hidden data-front="shapes">
      {PRIMS.map((p, i) => (
        <div key={i} data-shape={p.kind} data-narrow={p.narrow || undefined} className="f-prim-at"
          style={{ ...p.at, width: p.w, height: p.h }}>
          <div className="f-pop">
            <div className="f-prim" style={{ rotate: p.turn ? `${p.turn}deg` : undefined }}><Body p={p} /></div>
          </div>
        </div>
      ))}
    </div>
  );
}
