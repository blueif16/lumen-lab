"use client";
// The ways of working with him, as folder tabs stacked in layers (docs/design/front.md, "The tabs"). Each folder is a band of
// one meaning colour across the page, with its tab sticking up at its top left, a little further right than the one behind it.
// The folder in front shows its recording from the real app (public/front/clips/, made by tools/front-clips/). A click pulls
// that folder out to the front, and the others move back one place. Until they pick one, each clip hands on to the next when
// it ends. The clips play muted while the stack is in view; a click on one stops it and starts it again. The keys further up
// the page lead here too (showMove). GSAP slides the bands in, one after another, as the stack arrives.
import { useEffect, useRef, useState, type CSSProperties } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { useTouch } from "@/lib/client/touch";
import { copy } from "@/lib/copy";

gsap.registerPlugin(useGSAP, ScrollTrigger);

const m = copy.front.rest.moves;
type Id = (typeof m.tabs)[number]["id"];
export type MoveId = Id;

const SHOW = "lumen:show-move";
/** Goes to the folder tabs and brings this one to the front. */
export const showMove = (id: Id) => window.dispatchEvent(new CustomEvent<Id>(SHOW, { detail: id }));

/** Each folder's colour, by what the interaction is about (docs/UI.md): him, the student asking or pointing, an answer, a new slide. */
const FILL: Record<Id, string> = {
  teach: "var(--color-companion)", ask: "var(--color-you)", point: "var(--color-answer)",
  draw: "var(--color-you)", game: "var(--color-slide)", board: "var(--color-answer)",
};

/** From back to front: the first tab starts in front, and the rest follow it from the top, so clicking the top one goes through them in order. */
const START: Id[] = [...m.tabs.slice(1).map((t) => t.id), m.tabs[0].id];

export function Moves() {
  const scope = useRef<HTMLDivElement>(null);
  const [order, setOrder] = useState<Id[]>(START);
  const [picked, setPicked] = useState(false);
  const [inView, setInView] = useState(false);
  const [paused, setPaused] = useState(false);
  const touch = useTouch();
  const videos = useRef(new Map<Id, HTMLVideoElement>());
  const front = order[order.length - 1];
  const n = order.length;

  const bring = (id: Id) => setOrder((o) => [...o.filter((x) => x !== id), id]);

  // A folder that comes to the front starts its clip from the beginning.
  useEffect(() => {
    const v = videos.current.get(front);
    if (v) v.currentTime = 0;
  }, [front]);
  // Only the folder in front plays, while the stack is in view and they haven't paused it.
  useEffect(() => {
    for (const [id, v] of videos.current) {
      if (id === front && inView && !paused) void v.play().catch(() => {});
      else v.pause();
    }
  }, [front, inView, paused]);

  useEffect(() => {
    const el = scope.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    let go: gsap.core.Tween | undefined;
    const stop = () => go?.kill();
    const onShow = (e: Event) => {
      const el = scope.current;
      if (!el) return;
      setPicked(true); setPaused(false);
      // The stack in the middle of the window, or its top at the top when it's taller. GSAP scrolls, so it moves for everyone
      // (docs/UI.md); their own wheel takes over.
      const box = el.getBoundingClientRect(), at = { y: window.scrollY }, y = at.y + box.top - Math.max(24, (window.innerHeight - box.height) / 2);
      stop();
      go = gsap.to(at, { y, duration: 1, ease: "power2.inOut", onUpdate: () => window.scrollTo(0, at.y), onComplete: () => bring((e as CustomEvent<Id>).detail) });
    };
    window.addEventListener(SHOW, onShow);
    window.addEventListener("wheel", stop, { passive: true });
    return () => { stop(); window.removeEventListener(SHOW, onShow); window.removeEventListener("wheel", stop); };
  }, []);

  useGSAP(() => {
    const mm = gsap.matchMedia();
    mm.add("all", () => { // for everyone, whatever the computer's own setting for movement (docs/UI.md)
      // The bands come up one after another, the back one first, as the stack scrolls in.
      const bands = gsap.utils.toArray<HTMLElement>(".m-folder").sort((a, b) => Number(a.dataset.slot) - Number(b.dataset.slot))
        .map((f) => f.querySelector(".m-band"));
      gsap.from(bands, { y: (k) => 160 + k * 40, ease: "power2.out", stagger: 0.12,
        scrollTrigger: { trigger: scope.current, start: "top 95%", end: "top 35%", scrub: 0.8 } });
    });
    return () => mm.revert();
  }, { scope });

  return (
    <div ref={scope} className="m-stack" data-hints="tabs" role="tablist" aria-label={m.title} style={{ "--n": n } as CSSProperties}>
      {m.tabs.map((t) => {
        const slot = order.indexOf(t.id), on = t.id === front;
        return (
          <div key={t.id} className="m-folder" data-slot={slot} data-on={on || undefined}
            style={{ "--slot": slot, "--fill": FILL[t.id], zIndex: slot + 1 } as CSSProperties}>
            {/* GSAP moves the band, never the folder: the folder's place in the stack is its CSS translate. */}
            <div className="m-band">
            <div className="m-inner">
              <button type="button" role="tab" id={`m-tab-${t.id}`} aria-selected={on} aria-controls={`m-panel-${t.id}`} className="m-tab" data-help={on ? undefined : `tab-${t.id}`}
                onClick={() => { setPicked(true); setPaused(false); bring(t.id); }}>
                <svg aria-hidden viewBox="0 0 240 48" preserveAspectRatio="none" className="m-tab-shape">
                  <path d="M0 48V16Q0 0 16 0H176Q186 0 192 8L222 42Q227 48 240 48Z" />
                </svg>
                <span className="m-label">{t.label}</span>
              </button>
              <div role="tabpanel" id={`m-panel-${t.id}`} aria-labelledby={`m-tab-${t.id}`} inert={!on} className="m-panel">
                <div className="m-words">
                  <p className="m-name">{t.label}</p>
                  <p className="m-how">{touch && "touch" in t ? t.touch : t.how}</p>
                  {on && (
                    <button type="button" className="m-pause" onClick={() => setPaused((p) => !p)}>
                      <svg aria-hidden viewBox="0 0 16 16" width="14" height="14">
                        {paused ? <path d="M4 2.5v11l9-5.5z" fill="currentColor" /> : <path d="M4 2.5h3v11H4zM9 2.5h3v11H9z" fill="currentColor" />}
                      </svg>
                      {paused ? m.play : m.pause}
                    </button>
                  )}
                </div>
                {/* The Pause button beside it does the same from the keyboard. */}
                <div className="m-screen" data-press data-help="clip" onClick={() => setPaused((p) => !p)}>
                  <video ref={(v) => { if (v) videos.current.set(t.id, v); else videos.current.delete(t.id); }}
                    src={`/front/clips/${t.id}.mp4`} poster={`/front/clips/${t.id}.jpg`} muted playsInline preload={on ? "auto" : "none"}
                    onEnded={(e) => {
                      // Until they pick one, the next folder comes to the front; after that, the one they picked plays again.
                      if (!picked) bring(order[0]);
                      else void e.currentTarget.play().catch(() => {});
                    }} />
                </div>
              </div>
            </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
