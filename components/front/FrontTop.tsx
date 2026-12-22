"use client";
// The front page's first screen: the name, with him as the logo beside it, over the demo and the two ways in. When the mouse
// moves he leaves the logo and becomes the visitor's cursor (HimCursor.tsx); a dotted outline of his own shape keeps his place.
//
// The references give the style only: the warm ground, soft gradients in our meaning colours (docs/UI.md), rounded pills.
// Every element keeps data-front="<name>" for the GSAP step.
import type { ReactNode } from "react";
import { BODIES } from "@/components/guide/alive";
import { Mascot } from "@/components/guide/Mascot";
import { copy } from "@/lib/copy";
import "./front.css";

const { d, shift } = BODIES.drop;

export function FrontTop({ children }: { children: ReactNode }) {
  return (
    <div className="f-stage">
      <header className="f-hero" data-front="hero">
        <h1 className="f-name" data-front="name">
          <button type="button" aria-label={copy.front.him.label} className="f-logo" data-front="logo" data-help="logo">
            <svg aria-hidden viewBox="0 0 64 64" className="f-place"><path d={d} transform={`translate(${shift[0]} ${shift[1]})`} /></svg>
            <Mascot face="attentive" side="right" size={96} />
          </button>
          <span data-front="wordmark">{copy.front.title}</span>
        </h1>
      </header>
      {children}
    </div>
  );
}
