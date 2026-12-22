// The front pages' shapes as they're drawn: flat, or a gradient from one meaning colour into the next (docs/UI.md). Apart from
// Shapes.tsx, so a page can show a few of them without the physics. Their corners are in front.css.
export type Kind = "circle" | "pill" | "stand" | "square" | "ring" | "dome" | "clover";

export const grad = (a: string, b: string) => `linear-gradient(90deg in oklab, ${a}, ${b})`;

const flat = (fill: string) => fill.match(/var\(--[a-z-]+\)/)?.[0] ?? fill;

export function Look({ p }: { p: { kind: Kind; fill: string } }) {
  if (p.kind === "clover") {
    return (
      // An SVG fill takes one colour, so a clover given a gradient takes its first colour.
      <svg viewBox="0 0 100 100" width="100%" height="100%" aria-hidden style={{ color: flat(p.fill), display: "block" }}>
        <g fill="currentColor"><circle cx="28" cy="28" r="28" /><circle cx="72" cy="28" r="28" /><circle cx="28" cy="72" r="28" /><circle cx="72" cy="72" r="28" /><rect x="22" y="22" width="56" height="56" /></g>
      </svg>
    );
  }
  // A ring is a disc with its middle cut out, so its thickness follows its size.
  return <span className="f-prim-body" data-kind={p.kind} style={{ background: p.kind === "ring" ? `radial-gradient(closest-side, transparent 60%, ${flat(p.fill)} 61%)` : p.fill }} />;
}
