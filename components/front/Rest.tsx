"use client";
// The front page under its first view (docs/design/front.md, Dec 20): the three things the page sells, each with pieces in
// the first view's family (flat shapes and pills in the meaning colours, docs/UI.md), then an email for the day it's out, over a
// pile on the page's floor. Shapes run down the whole page, and everything moves with the scroll (GSAP ScrollTrigger, scrubbed): shapes
// drift and turn, the sections and their pieces slide in, he goes from line to line, and the last pile falls into place.
// The visitor's cursor is him (HimCursor.tsx), so no section draws one of its own; what he says about a piece is its data-help.
// It moves for everyone (docs/UI.md).
import { useRef, type CSSProperties, type ReactNode } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { useTouch } from "@/lib/client/touch";
import { copy } from "@/lib/copy";
import { MailingList } from "./MailingList";
import { Moves, showMove, type MoveId } from "./Moves";
import { SlideIcon } from "./SlideIcon";
import { Teach } from "./Teach";
import { grad, Look, type Kind } from "./Look";

gsap.registerPlugin(useGSAP, ScrollTrigger);

const r = copy.front.rest;
const you = "var(--color-you)", him = "var(--color-companion)", answer = "var(--color-answer)", slide = "var(--color-slide)";

/** A loose shape at the edge of a section: where it sits (in % of the section), its size in px, how far it turns, how fast it drifts. */
interface Drift { kind: Kind; fill: string; x: number; y: number; w: number; h?: number; turn: number; speed: number }

// Neighbours never repeat a kind or a colour.
const DRIFT: Drift[][] = [
  [
    { kind: "pill", fill: grad(you, him), x: -4, y: 6, w: 220, h: 88, turn: 18, speed: 1.2 },
    { kind: "ring", fill: answer, x: 91, y: 10, w: 116, turn: 40, speed: 0.8 },
    { kind: "dome", fill: slide, x: 3, y: 80, w: 160, h: 80, turn: -14, speed: 1 },
    { kind: "clover", fill: him, x: 92, y: 76, w: 100, turn: 60, speed: 1.4 },
  ],
  [
    { kind: "circle", fill: slide, x: 92, y: 4, w: 124, turn: 0, speed: 1.1 },
    { kind: "stand", fill: grad(answer, slide), x: 2, y: 16, w: 72, h: 176, turn: 24, speed: 0.9 },
    { kind: "square", fill: you, x: 89, y: 72, w: 104, turn: -30, speed: 1.3 },
    { kind: "ring", fill: him, x: 5, y: 80, w: 92, turn: 50, speed: 1 },
  ],
  [
    { kind: "clover", fill: answer, x: -2, y: 8, w: 112, turn: -50, speed: 1 },
    { kind: "pill", fill: grad(slide, you), x: 86, y: 14, w: 200, h: 80, turn: -16, speed: 1.3 },
    { kind: "circle", fill: him, x: 5, y: 78, w: 88, turn: 0, speed: 0.8 },
    { kind: "dome", fill: you, x: 89, y: 82, w: 150, h: 75, turn: 18, speed: 1.1 },
  ],
  // Around the title of the folder tabs, above the bands.
  [
    { kind: "ring", fill: slide, x: 84, y: 2, w: 112, turn: 40, speed: 0.9 },
    { kind: "pill", fill: grad(him, answer), x: 64, y: 9, w: 190, h: 76, turn: -14, speed: 1.2 },
    { kind: "clover", fill: you, x: 93, y: 13, w: 96, turn: 50, speed: 1 },
  ],
];

/** The pile at the end of the page, lying on its floor, left to right. */
const END: { kind: Kind; fill: string; w: number; h?: number }[] = [
  { kind: "dome", fill: answer, w: 190, h: 95 }, { kind: "circle", fill: you, w: 120 }, { kind: "pill", fill: grad(him, answer), w: 230, h: 92 },
  { kind: "square", fill: slide, w: 110 }, { kind: "stand", fill: grad(you, him), w: 70, h: 170 }, { kind: "ring", fill: answer, w: 120 },
  { kind: "dome", fill: him, w: 210, h: 105 }, { kind: "clover", fill: slide, w: 110 }, { kind: "pill", fill: grad(answer, slide), w: 200, h: 80 },
  { kind: "circle", fill: him, w: 90 }, { kind: "square", fill: you, w: 130 }, { kind: "dome", fill: slide, w: 170, h: 85 },
];

/** The keys' colours, by what each one starts (docs/UI.md): going on, asking, a new slide, talking to him, the board, his widgets. */
const KEY_FILLS = [slide, you, grad(answer, slide), grad(you, him), answer, him];
/** What he says about each key, and the folder tab with a recording of it, if there is one: a click goes there. */
const KEYS: { help: string; tab?: MoveId }[] = [{ help: "next", tab: "teach" }, { help: "ask", tab: "ask" }, { help: "slide" }, { help: "talk" }, { help: "board", tab: "board" }, { help: "game", tab: "game" }];
const STEP_FILLS = [answer, slide, you];

function Shape({ kind, fill, w, h, className, style }: { kind: Kind; fill: string; w: number; h?: number; className?: string; style?: CSSProperties }) {
  return (
    <div aria-hidden className={className} style={{ width: w, height: h ?? w, ...style }}>
      <span data-shy className="r-shy"><Look p={{ kind, fill }} /></span>
    </div>
  );
}

/** The scroll moves each shape; inside that it also steps aside from the pointer (HimCursor.tsx, data-shy). */
function Drifts({ set }: { set: Drift[] }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 hidden md:block">
      {set.map((d, i) => (
        <Shape key={i} kind={d.kind} fill={d.fill} w={d.w} h={d.h} className="r-drift absolute"
          style={{ left: `${d.x}%`, top: `${d.y}%`, ["--turn" as string]: d.turn, ["--speed" as string]: d.speed }} />
      ))}
    </div>
  );
}

/** One of the three things: the words on one side, its pieces on the other. */
function Part({ i, title, body, children }: { i: number; title: ReactNode; body: string; children: ReactNode }) {
  return (
    <section className="r-part relative overflow-hidden px-5 py-28 sm:px-10 sm:py-36">
      <Drifts set={DRIFT[i]} />
      <div className="relative mx-auto grid max-w-[72rem] items-center gap-12 lg:grid-cols-2 lg:gap-20">
        <div className={`r-words max-w-xl ${i % 2 ? "lg:order-2" : ""}`}>
          <h2 className="r-title">{title}</h2>
          <p className="r-body">{body}</p>
        </div>
        <div className="r-widget">{children}</div>
      </div>
    </section>
  );
}

export function Rest() {
  const scope = useRef<HTMLDivElement>(null);
  /** For a finger, the lines without keys. */
  const lead = useTouch() ? r.lead.touch : r.lead;

  useGSAP(() => {
    const mm = gsap.matchMedia();
    mm.add("all", () => { // for everyone, whatever the computer's own setting for movement (docs/UI.md)
      const on = (trigger: Element, start: string, end: string) => ({ trigger, start, end, scrub: 0.8 });
      // The first view's pile sinks a little as the page leaves it, so the top slides into what follows.
      const pile = document.querySelector('[data-front="shapes"]'), stage = document.querySelector(".f-stage");
      if (pile && stage) gsap.to(pile, { y: 140, ease: "none", scrollTrigger: on(stage, "bottom bottom", "bottom top") });

      for (const part of gsap.utils.toArray<HTMLElement>(".r-part")) {
        // The shapes at its edges drift against the scroll and turn while the section passes.
        for (const d of part.querySelectorAll<HTMLElement>(".r-drift")) {
          const turn = Number(d.style.getPropertyValue("--turn")), speed = Number(d.style.getPropertyValue("--speed"));
          gsap.fromTo(d, { y: 170 * speed, rotation: -turn }, { y: -170 * speed, rotation: turn, ease: "none", scrollTrigger: on(part, "top bottom", "bottom top") });
        }
        // The words slide up, and the pieces slide in from the side, as the section arrives.
        const words = part.querySelector(".r-words"), widget = part.querySelector(".r-widget");
        if (words) gsap.from(words, { y: 90, autoAlpha: 0, ease: "power2.out", scrollTrigger: on(part, "top 85%", "top 40%") });
        if (widget) gsap.from(widget, { x: 140, autoAlpha: 0, rotation: 2, ease: "power2.out", scrollTrigger: on(part, "top 80%", "top 30%") });
        // Its own pieces come in one after another.
        const bits = part.querySelectorAll(".r-bit");
        if (bits.length) gsap.from(bits, { y: 80, rotation: (k) => (k % 2 ? 10 : -10), autoAlpha: 0, stagger: 0.12, ease: "back.out(1.6)", scrollTrigger: on(part, "top 70%", "center 50%") });
      }
      // The pile at the end falls into place as the end arrives.
      const end = document.querySelector(".r-end");
      if (end) gsap.from(end.querySelectorAll(".r-fall"), { y: (k) => -460 - (k % 4) * 90, rotation: (k) => (k % 2 ? 40 : -40), ease: "bounce.out", stagger: 0.05, scrollTrigger: on(end, "top 85%", "bottom bottom") });
    });
    return () => mm.revert();
  }, { scope });

  return (
    <div ref={scope} className="r-rest">
      {/* 1. He teaches with his cursor and his voice. */}
      <Part i={0} title={<>{r.teach.title} <span className="whitespace-nowrap"><SlideIcon />{r.teach.titleEnd}</span></>} body={r.teach.body}>
        <Teach />
      </Part>

      {/* 2. The student starts things. */}
      <Part i={1} title={r.lead.title} body={lead.body}>
        {/* GSAP moves the list's items, so what answers the pointer is inside them. */}
        <ul className="flex flex-wrap items-end justify-center gap-3 sm:gap-4" data-hints="keys">
          {lead.keys.map(([key, what], k) => {
            const { help, tab } = KEYS[k], look = { className: "r-key r-hop", "data-help": help, style: { background: KEY_FILLS[k] } };
            const inside = <>{key && <kbd className="r-cap">{key}</kbd>}{what}</>;
            return <li key={k} className="r-bit">{tab ? <button type="button" onClick={() => showMove(tab)} {...look}>{inside}</button> : <span {...look}>{inside}</span>}</li>;
          })}
        </ul>
      </Part>

      {/* 3. He gets to know them, and plans from how they learn. */}
      <Part i={2} title={r.know.title} body={r.know.body}>
        <div className="grid gap-4" data-hints="know">
          <div className="r-bit justify-self-end"><p className="r-say r-say-you r-hop" data-help="wish">{r.know.wish}</p></div>
          <div className="r-bit justify-self-start"><p className="r-say r-say-him r-hop" data-help="reply">{r.know.reply}</p></div>
          <div className="r-bit justify-self-start"><p className="r-note r-hop" data-help="kept">{r.know.remembered}</p></div>
          <ol className="mt-2 flex flex-wrap gap-3" data-help="plan">
            {r.know.plan.map((step, k) => (
              <li key={step} className="r-bit"><span className="r-step r-hop" style={{ background: STEP_FILLS[k % STEP_FILLS.length] }}><b>{k + 1}</b>{step}</span></li>
            ))}
          </ol>
        </div>
      </Part>

      {/* 4. The ways of working with him, as folder tabs, each with a recording from the real app. */}
      <section className="r-part r-moves relative overflow-hidden pt-28 sm:pt-36">
        <Drifts set={DRIFT[3]} />
        <div className="r-words relative mx-auto max-w-[72rem] px-5 sm:px-10">
          <h2 className="r-title">{r.moves.title}</h2>
          <p className="r-body">{r.moves.body}</p>
        </div>
        <Moves />
      </section>

      {/* An email for the day it's out, over a pile that lies on the page's floor from one edge of the window to the other. */}
      <section className="r-end relative overflow-hidden pt-28">
        <div className="relative z-10 mx-auto flex max-w-3xl flex-col items-center px-5 text-center">
          <h2 className="r-title">{copy.front.mail.title}</h2>
          <p className="r-body">{copy.front.mail.body}</p>
          <MailingList />
        </div>
        <div aria-hidden className="mt-16 flex items-end justify-center gap-2 sm:gap-3">
          {END.map((p, k) => <Shape key={k} kind={p.kind} fill={p.fill} w={p.w} h={p.h} className="r-fall shrink-0" />)}
        </div>
      </section>
    </div>
  );
}
