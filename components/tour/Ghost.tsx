"use client";
// For "drop me": a dotted arc from him into the slide, and a faint copy of him that travels it three times, so the drag is
// shown once before they try it.
import { createPortal } from "react-dom";
import { Mascot } from "@/components/guide/Mascot";
import { useTracked, type Rect } from "./Ring";
import "./tour.css";

export function Ghost({ to }: { to: Rect | null }) {
  const him = useTracked("[data-guide]");
  if (!him || !to || typeof document === "undefined") return null;
  // From his tip to the middle of the thing, curving up and over.
  const a = { x: him.x + 4, y: him.y + 4 };
  const b = { x: to.x + to.w / 2, y: to.y + to.h / 2 };
  if (Math.hypot(b.x - a.x, b.y - a.y) < 60) return null;
  const lift = Math.min(160, Math.hypot(b.x - a.x, b.y - a.y) * 0.35);
  const c = { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - lift };
  const path = `M${a.x} ${a.y} Q${c.x} ${c.y} ${b.x} ${b.y}`;
  return createPortal(
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[65]">
      <svg className="absolute inset-0 h-full w-full overflow-visible">
        <path d={path} fill="none" stroke="var(--color-ink)" strokeWidth={5} strokeLinecap="round" strokeDasharray="0.1 10" opacity={0.35} />
        <path className="tour-arc" d={path} fill="none" stroke="var(--color-you)" strokeWidth={3} strokeLinecap="round" strokeDasharray="0.1 10" />
        <circle cx={b.x} cy={b.y} r={9} fill="none" stroke="var(--color-you)" strokeWidth={3} />
      </svg>
      <div className="tour-ghost absolute left-0 top-0" style={{ offsetPath: `path("${path}")` }}>
        <Mascot face="curious" size={40} />
      </div>
    </div>,
    document.body,
  );
}
