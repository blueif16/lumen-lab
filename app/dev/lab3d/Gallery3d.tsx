"use client";
// The 3D labs, each in a box about the size it would get on a board, with what its frame said and when.
import { useEffect, useRef, useState } from "react";
import { WidgetFrame } from "@/components/widget/WidgetFrame";
import type { WidgetEvent } from "@/lib/board/types";
import { DEFAULT_TOKENS } from "@/lib/types";
import type { WidgetCheck } from "@/lib/widgets";

export interface Shown3d { name: string; topic?: string; check: WidgetCheck }

interface Box { width?: number; height?: number }

interface Lists { fixtures: Shown3d[]; written: Shown3d[]; plain: Shown3d[]; models: { name: string; title: string }[] }

export function Gallery3d({ fixtures, written, plain, models, ...box }: Lists & Box) {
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
      <nav className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <span className="text-ink-dim">Our models, with nothing added:</span>
        {models.map((m) => <a key={m.name} href={`/dev/lab3d?model=${m.name}`} title={m.title} className="underline underline-offset-2">{m.name}</a>)}
        <a href="/dev/lab3d" className="ml-auto underline underline-offset-2">All labs</a>
      </nav>
      {plain.length > 0 && <Section title="Our models" items={plain} interactive={interactive} {...box} />}
      {fixtures.length > 0 && <Section title="Fixtures" items={fixtures} interactive={interactive} {...box} />}
      {written.length > 0 && <Section title="Written by the model" items={written} interactive={interactive} {...box} />}
    </main>
  );
}

function Section({ title, items, interactive, ...box }: { title: string; items: Shown3d[]; interactive: boolean } & Box) {
  return (
    <section className="mt-8">
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-dim">{title}</h2>
      <div className={box.width ? "flex flex-wrap gap-6" : "grid grid-cols-[repeat(auto-fill,minmax(640px,1fr))] gap-6"}>
        {items.map((item) => <Item key={item.name} item={item} interactive={interactive} {...box} />)}
      </div>
    </section>
  );
}

/**
 * Whether the box is near the screen. A browser keeps about 16 WebGL pictures at a time and drops the oldest, so a page with
 * more labs than that holds only the ones you can see.
 */
function useNear() {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!box.current) return;
    const watch = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: "400px" });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  return [box, near] as const;
}

function Item({ item, interactive, width, height = 480 }: { item: Shown3d; interactive: boolean } & Box) {
  const [box, near] = useNear();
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
    <div ref={box} className="flex flex-col gap-2" data-fixture={item.name} style={{ width }}>
      <div className="flex items-baseline gap-3 text-xs">
        <span className="shrink-0 font-mono font-semibold">{item.name}</span>
        {item.topic && <span className="truncate text-ink-dim">{item.topic}</span>}
        {/* On one line, however much a lab says: a line more would push the lab away from under the pointer. */}
        <span className="ml-auto min-w-0 flex-1 truncate text-right text-ink-dim" title={said.slice(-12).join(" · ")} data-said>{said.join(" · ") || "…"}{touches ? ` · ${touches} touch` : ""}</span>
      </div>
      {check.ok ? (
        <div style={{ height }}>
          {near && <WidgetFrame spec={check.spec} id={item.name} tokens={DEFAULT_TOKENS} interactive={interactive} onEvent={onEvent} />}
        </div>
      ) : (
        <ul className="rounded-card bg-card p-4 font-mono text-xs text-failed-ink shadow-[0_0_0_1px_var(--color-line)]" data-widget-status="rejected">
          {check.issues.map((issue) => <li key={issue}>{issue}</li>)}
        </ul>
      )}
    </div>
  );
}
