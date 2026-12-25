"use client";
// Each picture in a box of the chosen size, with his hands beside it: what he can set and call, through the board's own hub, and
// what the picture tells him.
import { useState } from "react";
import { WidgetChannel } from "@/components/widget/channel";
import { WidgetFrame } from "@/components/widget/WidgetFrame";
import type { StateValue, WidgetEvent, WidgetSpec } from "@/lib/board/types";
import { checkImageData, pictureOffers } from "@/lib/images/schema";
import { DEFAULT_TOKENS } from "@/lib/types";
import { createWidgetHub } from "@/lib/widgets/live";

export function Pictures({ pictures, box }: { pictures: { name: string; spec: WidgetSpec }[]; box: { w: number; h: number; scale: number } }) {
  const [hub] = useState(() => createWidgetHub());
  return (
    <WidgetChannel value={hub}>
      <div className="flex flex-wrap items-start gap-8">{pictures.map((p) => <One key={p.name} {...p} box={box} set={(values) => hub.command({ type: "set", id: p.name, values })} call={(action) => hub.command({ type: "call", id: p.name, action })} />)}</div>
    </WidgetChannel>
  );
}

function One({ name, spec, box, set, call }: {
  name: string; spec: WidgetSpec; box: { w: number; h: number; scale: number }; set: (v: Record<string, StateValue>) => void; call: (a: string) => void;
}) {
  const [state, setState] = useState<Record<string, StateValue>>({});
  const [log, setLog] = useState<string[]>([]);
  const onEvent = (e: WidgetEvent) => {
    if (e.type === "state") setState(e.values);
    else if (e.type !== "parts" && e.type !== "touch") setLog((l) => [...l, e.type === "mark" ? `${e.mark}: ${e.note}` : e.type === "failed" ? `failed: ${e.error}` : e.type]);
  };
  const check = checkImageData(spec.data);
  const offers = check.ok ? pictureOffers(check.data) : null;
  const button = "rounded border border-line bg-card px-2 py-0.5 hover:border-ink";
  return (
    <section data-picture={name} style={{ width: box.w * box.scale }}>
      <h2 className="mb-1 font-mono text-xs font-semibold">{name}</h2>
      <div style={{ width: box.w * box.scale, height: box.h * box.scale }}>
        <div data-box style={{ width: box.w, height: box.h, transform: box.scale === 1 ? undefined : `scale(${box.scale})`, transformOrigin: "0 0" }}>
          <WidgetFrame spec={spec} id={name} tokens={DEFAULT_TOKENS} interactive scale={box.scale} onEvent={onEvent} />
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-ink-dim">Him:</span>
        {offers?.settable.spot && Array.from({ length: offers.settable.spot.max + 1 }, (_, i) => <button key={i} type="button" className={button} onClick={() => set({ spot: i })}>spot {i}</button>)}
        {offers?.settable.divider && [0, 25, 50, 100].map((v) => <button key={v} type="button" className={button} onClick={() => set({ divider: v })}>divider {v}</button>)}
        {offers?.actions.map((a) => <button key={a} type="button" className={button} onClick={() => call(a)}>{a}</button>)}
      </div>
      <p className="mt-1 text-xs text-ink-dim" data-state>{Object.entries(state).map(([k, v]) => `${k} = ${v}`).join(", ")}</p>
      <ol className="text-xs text-ink-dim" data-log>{log.map((l, i) => <li key={i}>{l}</li>)}</ol>
    </section>
  );
}
