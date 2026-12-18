// The ticks a printer puts outside a sheet's corners, in line with its edges: the sheet was laid here, as it is.
// Put it inside a box that has the sheet's size and position. It draws outside that box.
import type { CSSProperties } from "react";
import "./decor.css";

/**
 * gap: how far the ticks stay from the sheet. length: how long each one is. targets: also the printer's registration targets,
 * a ring with a cross, halfway down each side, where there's room in the canvas's margin.
 */
export function CropMarks({ gap = 4, length = 10, targets = false, className }: { gap?: number; length?: number; targets?: boolean; className?: string }) {
  const out = -(gap + length);
  const arms: CSSProperties[] = [];
  for (const [h, v] of [["left", "top"], ["right", "top"], ["left", "bottom"], ["right", "bottom"]] as const) {
    // One in line with the top or bottom edge, one in line with the side.
    arms.push({ [h]: out, [v]: -0.75, width: length, height: 1.5 });
    arms.push({ [h]: -0.75, [v]: out, width: 1.5, height: length });
  }
  return (
    <span aria-hidden className={`pointer-events-none absolute inset-0 ${className ?? "text-ink/45"}`}>
      {arms.map((style, i) => <span key={i} className="absolute bg-current" style={style} />)}
      {targets && (["left", "right"] as const).map((side) => (
        <svg key={side} viewBox="0 0 16 16" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={1.25}
          className="absolute top-1/2 -translate-y-1/2" style={{ [side]: -(gap + length + 6) }}>
          <circle cx="8" cy="8" r="4.25" />
          <path d="M8 0v16M0 8h16" />
        </svg>
      ))}
    </span>
  );
}
