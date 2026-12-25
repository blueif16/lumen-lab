"use client";
// A widget on the board: its frame, and our calm card in front of it while it is being built, or when it didn't work. Saving
// it and opening it alone are on its outside (ThingBox), as for every thing, so its frame shows only its title.
import { memo, useState } from "react";
import { WidgetFrame } from "@/components/widget/WidgetFrame";
import type { TextSize, Thing, WidgetEvent } from "@/lib/board/types";
import { words } from "./words";

type WidgetItem = Extract<Thing, { type: "widget" }>;
export type WidgetState = "building" | "ready" | "failed";

interface Props {
  id: string;
  item: WidgetItem;
  /** The size of the type inside it. */
  size: TextSize;
  /** How much the board is scaled on the screen: its frame fits its type to that. */
  scale: number;
  state: WidgetState;
  /** Its turn has come but the item is still being written: only the card, and no frame yet. */
  arriving: boolean;
  onWidget: (id: string, e: WidgetEvent) => void;
}

export const WidgetSlot = memo(function WidgetSlot({ id, item, size, scale, state, arriving, onWidget }: Props) {
  const { widget } = item;
  // Which widget is taking longer than usual: it says so, and still comes up.
  const [late, setLate] = useState<unknown>(null);
  // The frame loads behind the card, so it is there the moment it says ready. A failed one is taken away.
  const frame = !arriving && state !== "failed";
  return (
    <div className="bd-slot">
      {frame && (
        <div className="bd-frame" data-hidden={state === "ready" ? undefined : ""}>
          <WidgetFrame spec={widget} id={id} size={size} scale={scale} interactive chrome onEvent={(e) => { if (e.type === "late") setLate(widget); onWidget(id, e); }} />
        </div>
      )}
      <div className="bd-wait" data-gone={state === "ready" ? "" : undefined} data-failed={state === "failed" ? "" : undefined}
        aria-hidden={state === "ready"} role="status">
        <span className="bd-wait-kind">{words.kind[widget.kind]}</span>
        {widget.title && <span className="bd-wait-title">{widget.title}</span>}
        <span className="bd-wait-status">{state === "failed" ? words.failed : late === widget ? words.late : words.building[widget.kind]}</span>
        {state === "building" && <span className="bd-wait-line" aria-hidden />}
      </div>
    </div>
  );
});
