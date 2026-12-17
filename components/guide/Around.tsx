"use client";
// The small buttons around the companion. What they are is in around.ts.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FocusEvent, type PointerEvent, type ReactNode } from "react";
import type { Size } from "@/components/deck/place";
import { cx, Icon } from "@/components/deck/ui";
import { AROUND, type AroundContext } from "./around";
import { useTalk } from "./Listening";
import { placeAround, type GuidePlace, type Point } from "./place";
import { words } from "./words";

const small = "h-8 shrink-0 cursor-pointer whitespace-nowrap rounded-md px-2.5 text-sm font-medium";

export function AroundButtons({ context }: { context: AroundContext }) {
  const listening = useTalk(context.voice, (s) => s.on);
  return AROUND.map((b) => {
    const on = !!b.isTalk && listening;
    return (
      <button key={b.label} type="button" onClick={() => b.run(context)} aria-keyshortcuts={b.shortcut} aria-pressed={b.isTalk && on}
        title={on ? words.stopTalking : b.shortcut && `${b.label} (${b.shortcut})`}
        className={cx(small, "flex items-center gap-1.5", on ? "bg-you" : "hover:bg-soft")}>
        {b.isTalk && <Icon name="mic" size={15} />}{b.label}
      </button>
    );
  });
}

interface ArrowsProps { canBack: boolean; onBack: () => void; /** Missing: there's nothing to go on to. */ onNext?: () => void; children?: ReactNode }
/** Back is always there. It only does nothing on the very first step. */
export function Arrows({ canBack, onBack, onNext, children }: ArrowsProps) {
  const arrow = "grid size-8 shrink-0 cursor-pointer place-items-center rounded-md hover:bg-soft disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent";
  return (
    <>
      <button type="button" onClick={onBack} disabled={!canBack} aria-label={words.back} title={words.back} aria-keyshortcuts="ArrowLeft" className={arrow}><Icon name="previous" /></button>
      {children}
      {onNext && <button type="button" onClick={onNext} aria-label={words.next} title={words.next} aria-keyshortcuts="ArrowRight" className={arrow}><Icon name="next" /></button>}
      {!onNext && children && <span className="size-8 shrink-0" />}
    </>
  );
}

/** Comes up beside it. It measures itself first, so that it fits on the stage whatever is on the list. */
export function AroundStrip({ place, stage, origin, children }: { place: GuidePlace; stage: Size; /** What it's placed in. */ origin: Point; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<Point | null>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    setAt(placeAround({ w: el.offsetWidth, h: el.offsetHeight }, place, stage));
  }, [place, stage]);
  return (
    <div ref={ref} role="group" aria-label={words.around} data-around style={{ left: (at?.x ?? 0) - origin.x, top: (at?.y ?? 0) - origin.y, opacity: at ? undefined : 0 }}
      className="pointer-events-auto absolute z-10 flex w-max items-center gap-0.5 rounded-card bg-card p-1 text-ink shadow-card">
      {children}
    </div>
  );
}

/** Time to get from the companion to the buttons. */
const LEAVE_MS = 350;

/**
 * Is the pointer or the keyboard on it? A pointer that rests where he walks to doesn't mean him, so it has to move. off: not
 * now, and afterwards it has to move again.
 */
export function useNear(off: boolean) {
  const [pointed, setPointed] = useState(false);
  const [focused, setFocused] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (off && pointed) setPointed(false);
  return {
    near: !off && (pointed || focused),
    handlers: {
      onPointerMove(e: PointerEvent) { if (e.pointerType !== "touch" && !off) { clearTimeout(timer.current); setPointed(true); } },
      onPointerLeave() { clearTimeout(timer.current); timer.current = setTimeout(() => setPointed(false), LEAVE_MS); },
      // A click puts the keyboard there too, but then it's the pointer that counts.
      onFocus(e: FocusEvent) { if (e.target.matches(":focus-visible")) setFocused(true); },
      onBlur(e: FocusEvent) { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false); },
    },
  };
}

const NO_HOVER = "(hover: none)";
const watch = (f: () => void) => {
  const query = matchMedia(NO_HOVER);
  query.addEventListener("change", f);
  return () => query.removeEventListener("change", f);
};
/** A finger can't hover, so there the buttons are always in the bubble. */
export const useNoHover = () => useSyncExternalStore(watch, () => matchMedia(NO_HOVER).matches, () => false);
