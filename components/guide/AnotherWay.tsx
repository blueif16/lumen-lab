"use client";
// A button that turns into the formats the same question could have had instead.
import { useState } from "react";
import { OutputIcon } from "@/components/deck/OutputIcon";
import { Button, cx } from "@/components/deck/ui";
import { FORMAT_NAMES } from "@/lib/interactions";
import { kindOf, useStore, type Exchange, type SessionStore } from "@/lib/client/session-store";
import type { Format } from "@/lib/types";
import { otherWays, type Result } from "./ways";
import { textButton, words } from "./words";

export function FormatButton({ format, label, onClick }: { format: Format; label: string; onClick: () => void }) {
  const kind = kindOf(format);
  return <Button look={kind} onClick={onClick} className="min-h-9 h-auto! py-1.5 text-left leading-tight" icon={<OutputIcon kind={kind} className="ml-1.5" />}>{label}</Button>;
}

export function AnotherWay({ store, x, result, className }: { store: SessionStore; x: Exchange; result: Result; className?: string }) {
  const [open, setOpen] = useState(false);
  const off = useStore(store, (s) => s.prefs.off);
  // Steps on the slide are only worth something where the companion can show them.
  const canShow = useStore(store, (s) => s.loop.teaching && s.currentId === x.nodeId);
  const ways = otherWays(result.format, off, canShow);
  if (!ways.length) return null;
  if (!open) return <button type="button" onClick={() => setOpen(true)} className={cx(textButton, "font-medium", className)}>{words.anotherWay}</button>;

  const pick = (format: Format) => {
    setOpen(false);
    store.ask({ ...x.ask, format, insteadOf: result.id ?? undefined });
  };
  return (
    <div role="group" aria-label={words.whichWay} className="w-full">
      <p className="pb-2 text-sm text-ink-dim">{words.whichWay}</p>
      <div className="flex flex-wrap gap-1.5">
        {ways.map((f) => <FormatButton key={f} format={f} label={FORMAT_NAMES[f]} onClick={() => pick(f)} />)}
      </div>
    </div>
  );
}
