"use client";
// The 3D labs, each in a box about the size it would get on a board, with what its frame said and when.
import { useState } from "react";
import { WidgetFrame } from "@/components/widget/WidgetFrame";
import type { WidgetEvent } from "@/lib/board/types";
import { DEFAULT_TOKENS } from "@/lib/types";
import type { WidgetCheck } from "@/lib/widgets";

export interface Shown3d { name: string; topic?: string; check: WidgetCheck }

export function Gallery3d({ fixtures, written }: { fixtures: Shown3d[]; written: Shown3d[] }) {
  const [interactive, setInteractive] = useState(true);
  return (
    <main className="mx-auto max-w-[1600px] px-6 py-8 text-ink">
      <header className="mb-6 flex flex-wrap items-baseline gap-x-6 gap-y-2">
        <h1 className="text-xl font-semibold">3D labs</h1>
        <p className="text-sm text-ink-dim">The fixtures in tests/lab3d/fixtures, live, and what the model wrote in the last run of tests/lab3d/try-model.ts.</p>
        <label className="ml-auto flex items-center gap-2 text-sm">
          <input type="checkbox" checked={interactive} onChange={(e) => setInteractive(e.target.checked)} /> Playable
        </label>
      </header>
      {fixtures.length > 0 && <Section title="Fixtures" items={fixtures} interactive={interactive} />}
      {written.length > 0 && <Section title="Written by the model" items={written} interactive={interactive} />}
    </main>
  );
}

function Section({ title, items, interactive }: { title: string; items: Shown3d[]; interactive: boolean }) {
  return (
    <section className="mt-8">
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-dim">{title}</h2>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(640px,1fr))] gap-6">
        {items.map((item) => <Item key={item.name} item={item} interactive={interactive} />)}
      </div>
    </section>
  );
}

function Item({ item, interactive }: { item: Shown3d; interactive: boolean }) {
  const [said, setSaid] = useState<string[]>([]);
  const [touches, setTouches] = useState(0);
  const [start] = useState(() => (typeof performance === "undefined" ? 0 : performance.now()));
  const onEvent = (e: WidgetEvent) => {
    if (e.type === "touch") return setTouches((n) => n + 1);
    const at = Math.round(performance.now() - start);
    setSaid((s) => [...s, e.type === "failed" ? `failed: ${e.error}` : `${e.type} ${at} ms`]);
  };
  const { check } = item;
  return (
    <div className="flex flex-col gap-2" data-fixture={item.name}>
      <div className="flex items-baseline gap-3 text-xs">
        <span className="font-mono font-semibold">{item.name}</span>
        {item.topic && <span className="truncate text-ink-dim">{item.topic}</span>}
        <span className="ml-auto text-ink-dim" data-said>{said.join(" · ") || "…"}{touches ? ` · ${touches} touch` : ""}</span>
      </div>
      {check.ok ? (
        <div className="h-[480px]">
          <WidgetFrame spec={check.spec} id={item.name} tokens={DEFAULT_TOKENS} interactive={interactive} onEvent={onEvent} />
        </div>
      ) : (
        <ul className="rounded-card bg-card p-4 font-mono text-xs text-failed-ink shadow-[0_0_0_1px_var(--color-line)]" data-widget-status="rejected">
          {check.issues.map((issue) => <li key={issue}>{issue}</li>)}
        </ul>
      )}
    </div>
  );
}
