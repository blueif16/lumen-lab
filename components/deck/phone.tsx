"use client";
// The lesson on a phone. deck.css lays it out: the slide across the top (or on the left, when the phone lies on its side), his
// words under or beside it, one row of tools. Here is what CSS can't do: bringing close what he points at, one tap back to the
// whole slide, and keeping the box they type in above the on-screen keyboard.
// It lives in the toolbar and reads the page, the same page the student sees: his marks, where his tip is, and what the slide
// says is on it. The slide is made larger and scrolled, not transformed, so his marks and he himself stay as sharp and as big
// as they are, everything on it can still be tapped, and a finger moves it around.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { parseFrameMessage } from "@/lib/slide-kit/messages";
import type { FrameTarget } from "@/lib/types";
import { around, BY_HAND, closeness, himAt, keyboardHeight, pointedAt, windowOn, type Point } from "./near";
import type { Rect } from "./place";

/** The same two as in deck.css: upright, and on its side. Never a computer: its pointer isn't a finger. */
export const PHONE = "(pointer: coarse) and (max-width: 599px) and (orientation: portrait), (pointer: coarse) and (max-height: 499px) and (orientation: landscape)";

// COPY:
const words = { closer: "Closer", whole: "Whole slide" };

/** A new slide is shown whole first, so they know where they are. */
const WHOLE_FIRST_MS = 1200;
/** Between two of his sentences there may be nothing marked for a moment. That isn't a reason to go back. */
const LET_GO_MS = 600;
const MOVE_MS = 280;
/** He may find a better place once the slide is close, and then the window goes with him. Not for ever. */
const MOST_MOVES = 4;

/** What he points at and has marked, in fractions of the slide, and he himself: his box, with the button beside him, and his tip in pixels of the slide as it is now. */
interface Pointed { part: Rect; on: FrameTarget | null; him: { body: Rect; tip: Point } | null }

const watchPhone = (tell: () => void) => { const q = matchMedia(PHONE); q.addEventListener("change", tell); return () => q.removeEventListener("change", tell); };
export const usePhone = () => useSyncExternalStore(watchPhone, () => matchMedia(PHONE).matches, () => false);

interface Follow { toggle: () => void; stop: () => void }

/** Follows what he points at in this lesson. `tell` hears whether the slide is close. */
function follow(lesson: HTMLElement, tell: (close: boolean) => void): Follow | null {
  const view = lesson.querySelector<HTMLElement>("main"), stage = view?.querySelector<HTMLElement>(":scope > .quiet-focus");
  if (!view || !stage) return null;
  const listed = new WeakMap<object, FrameTarget[]>();
  /** What is shown now: how close, and from where on the slide. */
  let now = { close: 1, at: { x: 0, y: 0 } as Point };
  let sentence: Element | null = null, words: Element | null = null, slide: Window | null = null, wholeUntil = 0, moves = 0;
  /** What they asked for themselves. It holds until he says the next thing. */
  let asked: "close" | "whole" | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const show = (close: number, at: Point = { x: 0, y: 0 }, glides = true) => {
    clearTimeout(timer);
    // As it's drawn at this moment, also on its way from one place to the next.
    const was = (stage.querySelector(":scope > div:not([inert]) iframe") ?? stage).getBoundingClientRect();
    const isSame = Math.abs(close - now.close) < 0.02;
    if (isSame && close === 1 && now.close === 1) return;
    now = { close, at };
    tell(close > 1);
    const to = { left: at.x * close * view.clientWidth, top: close === 1 ? 0 : stage.offsetTop + at.y * close * (view.clientHeight - stage.offsetTop) };
    if (isSame) return view.scrollTo({ ...to, behavior: glides ? "smooth" : "instant" });
    lesson.style.setProperty("--close", String(close));
    view.scrollTo({ ...to, behavior: "instant" });
    // It is already where it goes. What they see gets there from where it was.
    glide(glides ? was : stage.getBoundingClientRect());
  };

  let stopGliding = () => {};
  /**
   * Takes the slide and what he has drawn on it from `was` to where the stage is now. The stage has its new size at once, but
   * what is in it is drawn again a frame or two later, on a slow phone more. So it's worked out from the size each thing really
   * has, and again as soon as that changes: otherwise the slide jumps to a third of its size for a moment.
   */
  const glide = (was: DOMRect) => {
    stopGliding();
    const began = performance.now(), to = stage.getBoundingClientRect();
    const things = [...stage.querySelectorAll<HTMLElement>(":scope > div:not([inert]):has(iframe), :scope > .guide > svg, :scope > .guide > [data-trail]")]
      .map((el) => ({ el, drawn: el.querySelector("iframe") ?? el, run: null as Animation | null, size: 0 }));
    const move = () => {
      for (const x of things) {
        const size = x.drawn.offsetWidth ? parseFloat(getComputedStyle(x.drawn.parentElement!).width) : x.el.clientWidth;
        if (x.run && size === x.size) continue;
        x.run?.cancel();
        const from = x.el.getBoundingClientRect(), is = x.drawn.getBoundingClientRect();
        if (!is.width) continue;
        const onto = (r: DOMRect) => { const by = r.width / is.width; return `translate(${r.x - from.x - by * (is.x - from.x)}px, ${r.y - from.y - by * (is.y - from.y)}px) scale(${by})`; };
        x.size = size;
        x.run = x.el.animate([{ transform: onto(was), transformOrigin: "0 0" }, { transform: onto(to), transformOrigin: "0 0" }], { duration: MOVE_MS, easing: "cubic-bezier(0.3, 0, 0.2, 1)" });
        x.run.currentTime = performance.now() - began;
      }
    };
    move();
    const drawnAgain = new MutationObserver(move);
    drawnAgain.observe(stage, { subtree: true, attributes: true, attributeFilter: ["style", "width"] });
    const over = setTimeout(() => stopGliding(), MOVE_MS);
    stopGliding = () => { clearTimeout(over); drawnAgain.disconnect(); for (const x of things) x.run?.cancel(); stopGliding = () => {}; };
  };

  const pointed = (guide: Element, marks: SVGSVGElement): Pointed | null => {
    const size = { w: stage.clientWidth, h: stage.clientHeight };
    const parts: Rect[] = [];
    for (const g of marks.querySelectorAll<SVGGElement>(":scope > g")) {
      const b = g.getBBox();
      // Everything else made darker: that is drawn over the whole slide.
      if ((b.width || b.height) && b.width < size.w * 0.95) parts.push({ x: b.x / size.w, y: b.y / size.h, w: b.width / size.w, h: b.height / size.h });
    }
    const he = guide.querySelector<HTMLElement>("[data-guide]"), at = he?.parentElement?.style.transform.match(/translate\((-?[\d.]+)px, (-?[\d.]+)px\)/);
    const several = parts.length > 1;
    let on: FrameTarget | null = null, him: Pointed["him"] = null;
    if (he && at) {
      const [x, y, w] = [Number(at[1]), Number(at[2]), he.offsetWidth];
      const tips = [1 / 16, 15 / 16].map((side) => ({ x: x + w * side, y: y + w / 16 }));
      const far = (tip: Point) => Math.min(...parts.map((r) => Math.hypot(Math.max(0, r.x * size.w - tip.x, tip.x - (r.x + r.w) * size.w), Math.max(0, r.y * size.h - tip.y, tip.y - (r.y + r.h) * size.h))));
      on = pointedAt(tips, (slide && listed.get(slide)) ?? [], size);
      if (on) parts.push({ x: on.bbox[0], y: on.bbox[1], w: on.bbox[2] - on.bbox[0], h: on.bbox[3] - on.bbox[1] });
      else if (!parts.length) parts.push({ x: x / size.w, y: y / size.h, w: w / size.w, h: w / size.h });
      const back = guide.querySelector<HTMLElement>("[data-resume]");
      const body = around([{ x, y, w, h: w }, ...(back ? [{ x: x + back.offsetLeft, y: y + back.offsetTop, w: back.offsetWidth, h: back.offsetHeight }] : [])])!;
      him = guide.matches("[data-under]") ? null : { body, tip: far(tips[0]) <= far(tips[1]) ? tips[0] : tips[1] };
    }
    const part = around(parts);
    return part && { part, on: several ? null : on, him };
  };

  /** The window on the slide with all of that in it. */
  const placeOf = ({ part, him }: Pointed, close: number): Point =>
    windowOn(part, close, him && himAt(him.body, him.tip, { w: stage.clientWidth, h: stage.clientHeight }, close, { w: view.clientWidth, h: view.clientWidth * 9 / 16 }));

  const look = () => {
    // His next words are read from where they begin, also when the last ones were longer than the screen and had been scrolled.
    const says = stage.querySelector("[data-bubble] [data-say]");
    if (says && says !== words) says.closest("[data-bubble]")!.scrollTop = 0;
    words = says;
    const frame = stage.querySelector<HTMLIFrameElement>(":scope > div:not([inert]) iframe")?.contentWindow ?? null;
    if (frame !== slide) {
      slide = frame;
      asked = null;
      wholeUntil = performance.now() + WHOLE_FIRST_MS;
      show(1, undefined, false);
    }
    const guide = stage.querySelector(":scope > .guide"), marks = guide?.querySelector<SVGSVGElement>(":scope > svg[data-move]") ?? null;
    // They're drawing, asking about something or carrying him: the slide stays under their finger as it is.
    if (!guide || (!marks && guide.querySelector("textarea, .cursor-grabbing"))) return clearTimeout(timer);
    if (marks !== sentence) {
      sentence = marks;
      if (marks) [asked, moves] = [null, 0];
    }
    if (asked) return;
    clearTimeout(timer);
    if (!marks) return void (now.close > 1 && (timer = setTimeout(() => show(1), LET_GO_MS)));
    const early = wholeUntil - performance.now();
    if (early > 0) return void (timer = setTimeout(look, early));
    const he = pointed(guide, marks);
    if (!he) return;
    const close = closeness(he.part, he.on, { w: view.clientWidth, h: view.clientWidth * 9 / 16 });
    const at = close === 1 ? { x: 0, y: 0 } : placeOf(he, close);
    // The same window again, a hair off because the slide has another size now.
    if (Math.abs(close - now.close) < 0.05 && Math.abs(at.x - now.at.x) + Math.abs(at.y - now.at.y) < 0.02) return;
    if (moves++ < MOST_MOVES) show(close, at);
  };

  let waiting = 0;
  const soon = () => { waiting ||= requestAnimationFrame(() => { waiting = 0; look(); }); };
  // He moves by his own style, his marks come and go as elements, and another slide shows by who isn't inert.
  const moved = new MutationObserver(soon);
  const watch = () => {
    moved.disconnect();
    const he = stage.querySelector(":scope > .guide [data-guide]")?.parentElement;
    if (he) moved.observe(he, { attributes: true, attributeFilter: ["style"] });
    for (const layer of stage.children) if (layer.querySelector("iframe")) moved.observe(layer, { attributes: true, attributeFilter: ["inert"] });
  };
  const came = new MutationObserver(() => { watch(); soon(); });
  came.observe(stage, { childList: true, subtree: true });
  const hear = (e: MessageEvent) => {
    const token = (e.data as { token?: unknown } | null)?.token;
    const said = e.source && typeof token === "string" ? parseFrameMessage(e.data, token) : null;
    if (said?.type !== "targets") return;
    listed.set(e.source!, said.targets);
    if (e.source === slide) soon();
  };
  window.addEventListener("message", hear);
  // Turned on its side, or the browser's bars came or went.
  let width = view.clientWidth;
  const turned = new ResizeObserver(() => {
    if (view.clientWidth === width) return;
    width = view.clientWidth;
    now = { close: 1, at: { x: 0, y: 0 } };
    lesson.style.removeProperty("--close");
    view.scrollTo(0, 0);
    tell(false);
    soon();
  });
  turned.observe(view);
  watch();
  soon();

  return {
    toggle() {
      if (now.close > 1) { asked = "whole"; return show(1); }
      asked = "close";
      const guide = stage.querySelector(":scope > .guide"), marks = guide?.querySelector<SVGSVGElement>(":scope > svg[data-move]");
      const he = guide && marks && pointed(guide, marks);
      show(BY_HAND, he ? placeOf(he, BY_HAND) : windowOn({ x: 0.5, y: 0.5, w: 0, h: 0 }, BY_HAND));
    },
    stop() {
      clearTimeout(timer);
      stopGliding();
      cancelAnimationFrame(waiting);
      moved.disconnect();
      came.disconnect();
      turned.disconnect();
      window.removeEventListener("message", hear);
      lesson.style.removeProperty("--close");
    },
  };
}

/** On a phone only, in the toolbar, whose parent is the lesson. */
export function OnPhone() {
  const own = useRef<HTMLButtonElement>(null);
  const [close, setClose] = useState(false);
  const following = useRef<Follow | null>(null);

  useEffect(() => {
    const lesson = own.current!.closest("footer")!.parentElement!;
    following.current = follow(lesson, setClose);
    return () => { following.current?.stop(); following.current = null; };
  }, []);

  // The words end where the toolbar begins, and it is higher at the end of a branch, where it also has the ways out.
  useLayoutEffect(() => {
    const el = own.current!.closest("footer")!, lesson = el.parentElement!;
    const observer = new ResizeObserver(() => lesson.style.setProperty("--foot", `${el.offsetHeight}px`));
    observer.observe(el);
    return () => { observer.disconnect(); lesson.style.removeProperty("--foot"); };
  }, []);

  // The keyboard lies over the page and moves nothing in it. The browser only says how much of the page can still be seen.
  useEffect(() => {
    const lesson = own.current!.closest("footer")!.parentElement!, seen = window.visualViewport;
    if (!seen) return;
    let was = 0;
    const measure = () => {
      const keys = keyboardHeight(document.documentElement.clientHeight, seen);
      if (keys === was) return;
      // On the whole page: what stands beside the lesson has a box to type in as well.
      document.documentElement.style.setProperty("--keys", `${keys}px`);
      lesson.toggleAttribute("data-keys", keys > 0);
      if (keys && !was) requestAnimationFrame(() => document.activeElement?.scrollIntoView({ block: "nearest" }));
      was = keys;
    };
    measure();
    seen.addEventListener("resize", measure);
    seen.addEventListener("scroll", measure);
    return () => {
      seen.removeEventListener("resize", measure);
      seen.removeEventListener("scroll", measure);
      document.documentElement.style.removeProperty("--keys");
      lesson.removeAttribute("data-keys");
    };
  }, []);

  const label = close ? words.whole : words.closer;
  return (
    <button ref={own} type="button" data-close={close} onClick={() => following.current?.toggle()} aria-label={label}
      className="phone-closer fixed z-[25] grid size-11 cursor-pointer place-items-center text-ink">
      <span className="grid size-8 place-items-center rounded-full border-[1.5px] border-ink bg-card/90">
        <svg aria-hidden viewBox="0 0 20 20" width={17} height={17} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round">
          <path d={`M13 13l4 4M8.5 14a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11zM6 8.5h5${close ? "" : "M8.5 6v5"}`} />
        </svg>
      </span>
    </button>
  );
}
