// Under a 3D lab: who made the models, pictures and sounds in it, with their source and licence (lib/assets/credit.ts). Small,
// and never smaller than one can read when the board is drawn smaller than its own size (`--s`, as in WidgetHeader).
import type { CreditLine } from "@/lib/assets/credit";

// COPY: what each is, and that it isn't exactly as its maker left it.
const WORDS = { model: "Model", texture: "Picture", sound: "Sound", changed: "changed by us" };
const LINK = "underline decoration-ink-dim/40 underline-offset-2 hover:text-ink";

export function Credits({ lines }: { lines: CreditLine[] }) {
  return (
    <ul data-credits className="flex shrink-0 flex-wrap gap-x-4 border-t border-line bg-card px-3 py-[0.35em] text-[length:max(0.75rem,calc(11px/var(--s,1)))] leading-snug text-ink-dim">
      {lines.map((l) => (
        <li key={l.text} className="min-w-0 [overflow-wrap:anywhere]">
          {WORDS[l.kind]}: <a href={l.url} target="_blank" rel="noreferrer" className={LINK}>{l.text}</a>
          {l.licence && <>, {l.licenceUrl ? <a href={l.licenceUrl} target="_blank" rel="noreferrer" className={LINK}>{l.licence}</a> : l.licence}</>}
          {l.changed && `, ${WORDS.changed}`}
        </li>
      ))}
    </ul>
  );
}
