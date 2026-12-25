// Small drawn things of the outside pages. The star is Giotto's: eight points, as on the ceiling in Padua.
import { front } from "@/components/front/font";
import { Mascot } from "@/components/guide/Mascot";
import { copy } from "@/lib/copy";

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

/** The name with him beside it, in the letters of the front page's logo (components/front/Name.tsx). `size`: the letters', in px. */
export function Wordmark({ size = 30 }: { size?: number }) {
  return (
    <span className={`${front.className} inline-flex items-center gap-[0.2em] leading-none font-medium tracking-[-0.035em] whitespace-nowrap`} style={{ fontSize: size, fontVariationSettings: '"ROND" 40, "opsz" 144' }}>
      <Mascot face="pleased" side="right" size={Math.round(size * 1.15)} />
      {copy.app.name}
    </span>
  );
}
