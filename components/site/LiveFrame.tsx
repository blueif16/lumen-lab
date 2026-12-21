"use client";
// The top of the landing page: LearnEase itself in a frame, with sample answers in place of the model (/showcase). On a
// phone the deck would be too small to use there, so the phone gets the scene of him teaching and a way to open the sample.
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { copy } from "@/lib/copy";
import { Keycap } from "./Decor";
import { TeachScene } from "./Scenes";

const WIDE = "(min-width: 768px)";
const watch = (on: () => void) => { const m = matchMedia(WIDE); m.addEventListener("change", on); return () => m.removeEventListener("change", on); };
const useWide = () => useSyncExternalStore(watch, () => matchMedia(WIDE).matches, () => true);

/** Starts the sample once the frame is close to the screen, so the page's own pictures come first. */
function useNear() {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  return [ref, near] as const;
}

/**
 * Once a lesson's slide has been shown in this tab, the page carries a policy that no frame may load by address
 * (forbidFrameNavigation in components/frame/SlideFrame.tsx), and it can't be lifted. Arriving here from a lesson without a
 * reload, the sample can't load in its frame, so the scene and the button to open it take its place, as on a phone.
 */
const framesForbidden = () => typeof document !== "undefined" && !!document.head.querySelector("meta[data-slide-frame]");

/** `bare`: only the frame, for a page that puts its own words and buttons under it (the front page). */
/** How wide the app inside the front page's demo thinks the screen is. */
const ZOOM = 1180;

export function LiveFrame({ bare = false }: { bare?: boolean } = {}) {
  const [forbidden] = useState(framesForbidden);
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.6);
  useEffect(() => {
    const el = box.current;
    if (!el || !bare) return;
    const ro = new ResizeObserver(([e]) => setScale(e.contentRect.width / ZOOM));
    ro.observe(el);
    return () => ro.disconnect();
  }, [bare]);
  const wide = useWide() && !forbidden;
  const [ref, near] = useNear();
  const l = copy.landing;
  const keys: ReactNode = (
    <ul className="flex flex-wrap items-center gap-x-5 gap-y-3 text-[15px] text-ink-dim">
      {l.keys.map(([key, what]) => <li key={key} className="flex items-center gap-2"><Keycap>{key}</Keycap>{what}</li>)}
      <li>{l.drag}</li>
    </ul>
  );
  const frame = (
      <div ref={ref} className="deck-stack mr-[18px] mb-[18px]">
        {wide
          ? (
            <div ref={box} className="relative aspect-[16/9.6] overflow-hidden rounded-[14px] border-[3px] border-ink bg-ground">
              {near && (bare
                // The real tutorial (/tour: the heart lesson with him, step by step), laid out as on a desktop screen (ZOOM
                // wide) and scaled down to the box, so the app inside looks as it does full size and nothing in it is cut off.
                // data-embed tells the app it sits in the front page's box (components/tour/tour.css).
                ? <iframe src="/tour" title={l.sampleTitle} className="absolute top-0 left-0 origin-top-left"
                    onLoad={(e) => e.currentTarget.contentDocument?.documentElement.setAttribute("data-embed", "")}
                    style={{ width: ZOOM, height: (ZOOM * 9.6) / 16, transform: `scale(${scale})` }} />
                : <iframe src="/showcase" title={l.sampleTitle} className="absolute inset-0 h-full w-full" />)}
            </div>
          )
          : <TeachScene className="max-w-none! rounded-[14px] border-[3px]" />}
      </div>
  );
  if (bare) return frame;
  return (
    <div>
      {frame}
      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
        <div className="grid gap-3">
          <p className="max-w-2xl text-[16px] leading-relaxed">{wide ? l.frame : l.framePhone}</p>
          {wide && keys}
        </div>
        <Link href="/showcase" target={wide ? "_blank" : undefined}
          className="inline-flex h-11 items-center justify-self-start rounded-md border-2 border-ink bg-card px-4 text-[15px] font-semibold hover:bg-ink hover:text-card">
          {l.openSample}
        </Link>
      </div>
    </div>
  );
}
