// The line over every widget: its title, and what can be done with it. On a board that is drawn smaller than its own size (a
// phone, or beside the slide) it keeps a size one can read on the screen: `--s` is how much the board is scaled (BoardView).
import type { ReactNode } from "react";

export function WidgetHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="@container flex h-[max(2.25rem,calc(26px/var(--s,1)))] shrink-0 items-center gap-2 border-b border-line bg-card pl-3 pr-1.5">
      <h3 className="min-w-0 flex-1 truncate text-[length:max(0.875rem,calc(13px/var(--s,1)))] leading-normal font-semibold text-ink">{title}</h3>
      {children}
    </header>
  );
}
