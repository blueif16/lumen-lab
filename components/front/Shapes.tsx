"use client";
// Two small compositions of simple shapes, one on each side of the demo (docs/design/front.md). Each is a tight grid of
// two columns on one unit, so the shapes touch at an even gap and read as designed, never scattered: pills that span both
// columns, circles, a rounded square, a dome, a ring and a clover, flat or with a gradient from one meaning colour into the
// next (docs/UI.md). They make the page a little more fun and carry no content.
//
// GSAP: the shapes pop in once, one after another; as the page scrolls, each side drifts up at its own speed and the
// clovers and squares turn a little (ScrollTrigger, scrubbed). With reduced motion they stand still.
import { useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(useGSAP, ScrollTrigger);

type Kind = "circle" | "pill" | "dome" | "square" | "ring" | "clover";
interface Cell { kind: Kind; fill: string; wide?: boolean }

const you = "var(--color-you)", him = "var(--color-companion)", answer = "var(--color-answer)", slide = "var(--color-slide)";
const grad = (a: string, b: string) => `linear-gradient(90deg in oklab, ${a}, ${b})`;

const SIDES: Record<"left" | "right", Cell[]> = {
  left: [
    { kind: "pill", fill: grad(you, him), wide: true },
    { kind: "circle", fill: him },
    { kind: "square", fill: slide },
    { kind: "dome", fill: answer, wide: true },
    { kind: "ring", fill: you },
    { kind: "clover", fill: him },
  ],
  right: [
    { kind: "square", fill: answer },
    { kind: "circle", fill: you },
    { kind: "pill", fill: grad(answer, slide), wide: true },
    { kind: "clover", fill: slide },
    { kind: "ring", fill: him },
    { kind: "pill", fill: grad(him, you), wide: true },
  ],
};

function Body({ c }: { c: Cell }) {
  if (c.kind === "clover") {
    return (
      <svg viewBox="0 0 100 100" width="100%" height="100%" aria-hidden style={{ color: c.fill, display: "block" }}>
        <g fill="currentColor"><circle cx="28" cy="28" r="28" /><circle cx="72" cy="28" r="28" /><circle cx="28" cy="72" r="28" /><circle cx="72" cy="72" r="28" /><rect x="22" y="22" width="56" height="56" /></g>
      </svg>
    );
  }
  return <span className="f-prim-body" data-kind={c.kind} style={c.kind === "ring" ? { borderColor: c.fill } : { background: c.fill }} />;
}

export function Shapes({ side }: { side: "left" | "right" }) {
  const scope = useRef<HTMLDivElement>(null);
  useGSAP(() => {
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.from(".f-pop", { scale: 0, opacity: 0, duration: 0.8, ease: "back.out(1.6)", stagger: 0.07, delay: side === "left" ? 0.2 : 0.35 });
      const scroll = { trigger: scope.current, start: "center center", end: "bottom top", scrub: 0.6 };
      gsap.to(scope.current, { y: side === "left" ? -140 : -70, ease: "none", scrollTrigger: scroll });
      gsap.to(".f-turns", { rotation: side === "left" ? 90 : -90, ease: "none", scrollTrigger: scroll });
    });
    return () => mm.revert();
  }, { scope });

  return (
    <div ref={scope} className="f-cluster" data-side={side} aria-hidden data-front={`shapes-${side}`}>
      {SIDES[side].map((c, i) => (
        <div key={i} className="f-cell" data-wide={c.wide || undefined}>
          <div className={c.kind === "clover" || c.kind === "square" ? "f-pop f-turns" : "f-pop"}><Body c={c} /></div>
        </div>
      ))}
    </div>
  );
}
