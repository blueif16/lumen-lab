"use client";
// Whether a box on a dev page is near the screen: its galleries hold many widgets, and only those you can see have to run.
import { useEffect, useRef, useState } from "react";

/** `keep`: once it has come near it stays, and keeps what was done in it. Otherwise it goes when it is out of view again. */
export function useNear(keep: boolean) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!box.current) return;
    const watch = new IntersectionObserver(([e]) => {
      setNear(e.isIntersecting);
      if (keep && e.isIntersecting) watch.disconnect();
    }, { rootMargin: "400px" });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, [keep]);
  return [box, near] as const;
}
