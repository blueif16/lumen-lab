// A sheet that isn't there yet: a slide's outline, hatched, with its crop marks. It holds whatever is said about it.
import type { CSSProperties, ReactNode } from "react";
import { CropMarks } from "./CropMarks";
import "./decor.css";

interface Props {
  /** Classes for an edge drawn over it when it says something, like a coral border for a slide that didn't work. */
  edge?: string;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

/** Its parent or `style` sets the place and size. */
export function PendingSheet({ edge, className, style, children }: Props) {
  return (
    <div className={`relative ${className ?? ""}`} style={style}>
      <CropMarks targets />
      <div className="decor-hatch sheet absolute inset-0 rounded-[3px] bg-card" />
      {/* Its own layer: the sheet's hairline would win over an outline on the sheet itself. */}
      {edge && <div aria-hidden className={`pointer-events-none absolute inset-0 rounded-[3px] ${edge}`} />}
      <div className="relative size-full">{children}</div>
    </div>
  );
}
