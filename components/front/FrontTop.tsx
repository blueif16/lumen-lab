"use client";
// The front page's first screen: the name, with him as the logo beside it, over the demo and the two ways in. When they
// click him, as a tiny note beside him says, he leaves the logo and becomes the visitor's cursor (HimCursor.tsx); a dotted outline of his own shape keeps his place.
//
// The references give the style only: the warm ground, soft gradients in our meaning colours (docs/UI.md), rounded pills.
// Every element keeps data-front="<name>" for the GSAP step.
import Link from "next/link";
import type { ReactNode } from "react";
import { BODIES } from "@/components/guide/alive";
import { Mascot } from "@/components/guide/Mascot";
import { FORWARD } from "@/components/site/PageSlide";
import { copy } from "@/lib/copy";
import { Arrow } from "./Arrow";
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
            {/* In the button, so a click on the words takes him too. */}
            <span aria-hidden className="f-take">
              <span className="f-take-mouse">{copy.front.him.take}</span><span className="f-take-touch">{copy.front.him.tap}</span>
              <svg viewBox="0 0 34 22"><path d="M2 15C10 21 21 18 30 8M21.500 8.500L30.500 7.500L30.500 16.500" /></svg>
            </span>
          </button>
          <span data-front="wordmark">{copy.front.title}</span>
        </h1>
        {/* The courses are the page to the right of this one, and this is the way there. */}
        <Link href="/courses" transitionTypes={FORWARD} className="f-courses r-hop" data-front="courses" data-help="courses">
          {copy.front.courses}<span className="f-courses-go"><Arrow size={24} /></span>
        </Link>
      </header>
      {children}
    </div>
  );
}
