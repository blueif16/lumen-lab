// The mark of the outside pages that have the corners and a footer (Shell.tsx).
import { front } from "@/components/front/font";
import { Mascot } from "@/components/guide/Mascot";
import { copy } from "@/lib/copy";

/** The name with him beside it, in the letters of the front page's logo (components/front/Name.tsx). `size`: the letters', in px. */
export function Wordmark({ size = 30 }: { size?: number }) {
  return (
    <span className={`${front.className} inline-flex items-center gap-[0.2em] leading-none font-medium tracking-[-0.035em] whitespace-nowrap`} style={{ fontSize: size, fontVariationSettings: '"ROND" 40, "opsz" 144' }}>
      <Mascot face="pleased" side="right" size={Math.round(size * 1.15)} />
      {copy.app.name}
    </span>
  );
}
