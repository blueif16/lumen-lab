"use client";
// The tour's lesson inside the front page's box (components/front/LessonBox.tsx). Start was pressed before the lesson was made, so
// he starts by himself once the slide is there, and the box is told that there's something to show.
import { useEffect, useRef, useSyncExternalStore } from "react";
import { useStore, type SessionStore } from "@/lib/client/session-store";
import { TOUR_BOX, TOUR_READY } from "@/lib/tour/box";

/** A slide that never says it's there: he starts all the same. */
const LONGEST_WAIT_MS = 6000;
const never = () => () => {};
const isInBox = () => !!window.frameElement?.hasAttribute(TOUR_BOX);
/** A link in the box leads out of it: the page it goes to needs the whole window. */
const outward = (e: MouseEvent) => { if (e.target instanceof Element) e.target.closest("a[href]:not([target])")?.setAttribute("target", "_top"); };

export function InBox({ store }: { store: SessionStore }) {
  // Only once React has the page, so it never differs from what was served.
  const inBox = useSyncExternalStore(never, isInBox, () => false);
  const drawn = useStore(store, (s) => !!s.currentId && !!s.loop.targets[s.currentId]);
  useEffect(() => {
    if (!inBox) return;
    document.documentElement.setAttribute("data-embed", ""); // ./tour.css
    document.addEventListener("click", outward, true);
    return () => document.removeEventListener("click", outward, true);
  }, [inBox]);
  const begun = useRef(false);
  useEffect(() => {
    if (!inBox || begun.current) return;
    const timer = setTimeout(() => {
      begun.current = true;
      window.frameElement?.dispatchEvent(new CustomEvent(TOUR_READY, { bubbles: true }));
      store.teach({ type: "hold", on: false });
    }, drawn ? 0 : LONGEST_WAIT_MS);
    return () => clearTimeout(timer);
  }, [inBox, drawn, store]);
  return null;
}
