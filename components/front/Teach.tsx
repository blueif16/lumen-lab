"use client";
// The slide in "He teaches right on your slide" (docs/design/front.md). One line at a time is underlined, and his words about it
// are in the caption. The scroll takes it from line to line until the visitor points at a line; then he, their cursor
// (HimCursor.tsx), explains the one he's on. On a touch screen a tap does it. There's no second him on the slide.
import { useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { copy } from "@/lib/copy";

gsap.registerPlugin(useGSAP, ScrollTrigger);

const t = copy.front.rest.teach;

export function Teach() {
  const scope = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(0);
  const theirs = useRef(false);
  const point = (k: number) => { theirs.current = true; setOn(k); };

  useGSAP(() => {
    ScrollTrigger.create({
      trigger: scope.current, start: "top 60%", end: "bottom 35%",
      onUpdate: ({ progress }) => { if (!theirs.current) setOn(Math.min(t.lines.length - 1, Math.floor(progress * t.lines.length))); },
    });
  }, { scope });

  return (
    <div ref={scope} className="r-teach r-sheet">
      <p className="r-slide-title">{t.slide}</p>
      <ul className="mt-5 grid gap-1.5" data-hints="lines">
        {t.lines.map((line, k) => (
          <li key={line}>
            <button type="button" aria-pressed={k === on} data-help={`line-${k}`} className="r-line"
              onPointerEnter={() => point(k)} onFocus={() => point(k)} onClick={() => point(k)}>
              {line}
              <span aria-hidden className="r-mark" />
            </button>
          </li>
        ))}
      </ul>
      <p className="r-voice">
        <span aria-hidden className="r-wave"><i /><i /><i /><i /><i /></span>
        <span className="r-said">{t.voices.map((v, k) => <span key={v} data-on={k === on || undefined} aria-hidden={k !== on}>{v}</span>)}</span>
      </p>
    </div>
  );
}
