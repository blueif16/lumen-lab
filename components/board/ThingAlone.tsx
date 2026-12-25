"use client";
// One thing on its own, filling its parent: what he wrote or drew, on a sheet of the board's, or a widget, playable. The board opens a
// thing alone with it (Focused), and so does the library (app/library/[id]).
import { WidgetFrame } from "@/components/widget/WidgetFrame";
import { TYPE_SCALE } from "@/lib/board/sizes";
import { layoutSketch } from "@/lib/board/sketch";
import type { Try } from "@/lib/board/types";
import { sketchOf, type SavedThing } from "@/lib/widgets/saved";
import "./board.css";
import { Drawing } from "./Drawing";
import { fits } from "./fits";
import { Written } from "./Written";

interface Props {
  thing: SavedThing;
  id: string;
  /** They answered a question of the widget's: it counts here as on the board. */
  onTry: (answer: Try) => void;
}

export function ThingAlone({ thing, id, onTry }: Props) {
  const size = thing.size ?? "m";
  if (thing.type === "widget") {
    return <WidgetFrame spec={thing.widget} id={id} size={size} interactive onEvent={(e) => { if (e.type === "answer") onTry(e.answer); }} />;
  }
  const sketch = thing.type === "sketch" ? sketchOf(thing) : null, drawn = sketch && layoutSketch(sketch);
  return (
    <div className="bd-alone" data-alone={id}>
      <div className={`bd-alone-sheet bd-${thing.type === "sketch" ? "sketch" : thing.kind}`} style={{ ["--ts" as string]: TYPE_SCALE[size], ...(drawn && { ["--wide" as string]: drawn.fit / drawn.box.h }) }}>
        <div ref={thing.type === "write" ? fits : undefined} className="bd-content">
          {thing.type === "sketch"
            ? <Drawing sketch={sketch!} />
            : <Written item={{ type: "write", id, kind: thing.kind, text: thing.text, place: { where: "next", of: null, col: null, row: null, w: 12, h: null } }} />}
        </div>
      </div>
    </div>
  );
}
