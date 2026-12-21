"use client";
// One thing on its own, filling its parent: what he wrote, on a sheet of the board's, or a widget, playable. The board opens a
// thing alone with it (Focused), and so does the library (app/library/[id]).
import { WidgetFrame } from "@/components/widget/WidgetFrame";
import { TYPE_SCALE } from "@/lib/board/sizes";
import type { WidgetEvent } from "@/lib/board/types";
import type { StyleTokens } from "@/lib/types";
import type { SavedThing } from "@/lib/widgets/saved";
import "./board.css";
import { Written } from "./Written";

const ignore = (e: WidgetEvent) => void e;

export function ThingAlone({ thing, id, tokens }: { thing: SavedThing; id: string; tokens: StyleTokens }) {
  const size = thing.size ?? "m";
  if (thing.type === "widget") {
    return <WidgetFrame spec={thing.widget} id={id} tokens={tokens} size={size} interactive onEvent={ignore} />;
  }
  return (
    <div className="bd-alone" data-alone={id}>
      <div className={`bd-alone-sheet bd-${thing.kind}`} style={{ ["--ts" as string]: TYPE_SCALE[size] }}>
        <div className="bd-content">
          <Written item={{ type: "write", id, kind: thing.kind, text: thing.text, place: { where: "next", of: null, col: null, row: null, w: 12, h: null } }} />
        </div>
      </div>
    </div>
  );
}
