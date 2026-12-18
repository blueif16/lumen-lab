// Small drawn things of the outside pages. The star is Giotto's: eight points, gold, as on the ceiling in Padua.

/** An eight-pointed star. `fill` defaults to the current colour. */
export function Star({ size = 18, className, title }: { size?: number; className?: string; title?: string }) {
  const p: string[] = [];
  for (let i = 0; i < 16; i++) {
    const r = i % 2 ? 0.42 : 1;
    const a = (i * Math.PI) / 8 - Math.PI / 2;
    p.push(`${(Math.cos(a) * r * 10).toFixed(2)} ${(Math.sin(a) * r * 10).toFixed(2)}`);
  }
  return (
    <svg viewBox="-10 -10 20 20" width={size} height={size} className={className} role={title ? "img" : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <path d={`M${p.join(" L")} Z`} fill="currentColor" />
    </svg>
  );
}

/** The wordmark: the star, then the name in Garamond. */
export function Wordmark({ size = 26 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2.5 font-display leading-none tracking-[0.01em]" style={{ fontSize: size }}>
      <Star size={size * 0.62} className="text-gold" />
      <span className="font-medium">LearnEase</span>
    </span>
  );
}
