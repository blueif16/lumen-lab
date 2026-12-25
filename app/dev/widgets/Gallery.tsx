"use client";
// The widget gallery: each widget in a box about the size it would get on a board, with what its frame said. Each starts when it
// comes into view: sixty at once keep a browser busy for so long that good ones are late.
import { useState } from "react";
import { WidgetFrame } from "@/components/widget/WidgetFrame";
import type { WidgetEvent, WidgetSpec } from "@/lib/board/types";
import type { WidgetCheck } from "@/lib/widgets";
import { useNear } from "../near";

export interface Shown { name: string; topic?: string; check: WidgetCheck }

export function Gallery({ fixtures, written }: { fixtures: Shown[]; written: Shown[] }) {
  const [interactive, setInteractive] = useState(true);
  const wave = fixtures.find((f) => f.name === "lab-wave");
  return (
    <main className="mx-auto max-w-[1600px] px-6 py-8 text-ink">
      <header className="mb-6 flex flex-wrap items-baseline gap-x-6 gap-y-2">
        <h1 className="text-xl font-semibold">Widgets</h1>
        <p className="text-sm text-ink-dim">Every fixture in tests/widgets/fixtures, live, and what the model wrote in the last run of tests/widgets/try-model.ts.</p>
        <label className="ml-auto flex items-center gap-2 text-sm">
          <input type="checkbox" checked={interactive} onChange={(e) => setInteractive(e.target.checked)} /> Playable
        </label>
      </header>
      <Section title="Fixtures" items={fixtures} interactive={interactive} />
      {written.length > 0 && <Section title="Written by the model" items={written} interactive={interactive} />}
      {wave?.check.ok && (
        <section className="mt-10">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-dim">Drawn at half size, as on a board that is scaled down</h2>
          <div className="h-[260px] w-[480px]" data-fixture="scaled">
            <div className="h-[520px] w-[960px] origin-top-left scale-50">
              <Item item={{ ...wave, name: "scaled" }} interactive={interactive} bare />
            </div>
          </div>
        </section>
      )}
    </main>
  );
}

function Section({ title, items, interactive }: { title: string; items: Shown[]; interactive: boolean }) {
  return (
    <section className="mt-8">
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-dim">{title}</h2>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(640px,1fr))] gap-6">
        {items.map((item) => <Item key={item.name} item={item} interactive={interactive} />)}
      </div>
    </section>
  );
}

/** Saves it through the real route, as the board will; the saved one opens at /library/<id>. */
async function saveToLibrary(widget: WidgetSpec): Promise<string> {
  const res = await fetch("/api/library", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ widget }) });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? res.statusText);
  return body.id;
}

function Item({ item, interactive, bare }: { item: Shown; interactive: boolean; bare?: boolean }) {
  const [box, near] = useNear(true);
  const [said, setSaid] = useState<string[]>([]);
  const [touches, setTouches] = useState(0);
  const onEvent = (e: WidgetEvent) => {
    if (e.type === "touch") setTouches((n) => n + 1);
    else setSaid((s) => [...s, e.type === "failed" ? `failed: ${e.error}` : e.type]);
  };
  const { check } = item;
  return (
    <div ref={box} className={bare ? "h-full w-full" : "flex flex-col gap-2"} data-fixture={bare ? undefined : item.name}>
      {!bare && (
        <div className="flex items-baseline gap-3 text-xs">
          <span className="font-mono font-semibold">{item.name}</span>
          {item.topic && <span className="text-ink-dim">{item.topic}</span>}
          <span className="ml-auto text-ink-dim" data-said>{said.join(" · ") || "…"}{touches ? ` · ${touches} touch` : ""}</span>
        </div>
      )}
      {check.ok ? (
        <div className={bare ? "h-full w-full" : "h-[440px]"}>
          {near && <WidgetFrame
            spec={check.spec}
            id={item.name}
            interactive={interactive}
            onEvent={onEvent}
            onSave={() => saveToLibrary(check.spec).then((id) => setSaid((s) => [...s, `saved as ${id}`]), (e: Error) => setSaid((s) => [...s, `not saved: ${e.message}`]))}
            onFocus={() => setSaid((s) => [...s, "open alone pressed"])}
          />}
        </div>
      ) : (
        <ul className="rounded-card bg-card p-4 font-mono text-xs text-failed-ink shadow-[0_0_0_1px_var(--color-line)]" data-widget-status="rejected">
          {check.issues.map((issue) => <li key={issue}>{issue}</li>)}
        </ul>
      )}
    </div>
  );
}
