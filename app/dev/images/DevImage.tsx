"use client";
// One picture in ImageWidget, in a box the size of its place on the board, with what it told the page.
import { useState } from "react";
import { ImageWidget } from "@/components/widget/ImageWidget";
import type { WidgetEvent, WidgetSpec } from "@/lib/board/types";
import { DEFAULT_TOKENS } from "@/lib/types";

export function DevImage({ spec, place, note, failed }: { spec: WidgetSpec; place: { w: number; h: number }; note: string; failed?: boolean }) {
  const [events, setEvents] = useState<string[]>([]);
  const log = (e: WidgetEvent | string) => setEvents((l) => [...l, typeof e === "string" ? e : e.type === "failed" ? `failed: ${e.error}` : e.type]);
  return (
    <div data-dev-image={spec.title} style={{ width: place.w * 100 }}>
      <div style={{ width: place.w * 100, height: place.h * 40 }}>
        {failed
          ? <div className="flex h-full items-center justify-center rounded-xl border border-[#dcdccf] bg-white p-4 text-sm">{spec.title}</div>
          : <ImageWidget spec={spec} id={spec.title} tokens={DEFAULT_TOKENS} interactive chrome onEvent={log} onSave={() => log("save")} onFocus={() => log("open alone")} />}
      </div>
      <p className="mt-1 text-xs text-[#5c6b63]">
        w {place.w} × h {place.h} · {note}
        {events.length > 0 && <> · events: <span data-events>{events.join(", ")}</span></>}
      </p>
    </div>
  );
}
