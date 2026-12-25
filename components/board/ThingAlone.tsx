"use client";
// One thing on its own, filling its parent: what he wrote or drew, on a sheet of the board's, or a widget, playable. The board opens a
// thing alone with it (Focused), and so does the library (app/library/[id]).
import { WidgetFrame } from "@/components/widget/WidgetFrame";
import { TYPE_SCALE } from "@/lib/board/sizes";
import type { Try } from "@/lib/board/types";
import type { StyleTokens } from "@/lib/types";
import { sketchOf, type SavedThing } from "@/lib/widgets/saved";
import "./board.css";
import { Drawing } from "./Drawing";
import { Written } from "./Written";

interface Props {
  thing: SavedThing;
  id: string;
  tokens: StyleTokens;
  /** They answered a question of the widget's: it counts here as on the board. */
  onTry: (answer: Try) => void;
}

export function ThingAlone({ thing, id, tokens, onTry }: Props) {
  const size = thing.size ?? "m";
  if (thing.type === "widget") {
    return <WidgetFrame spec={thing.widget} id={id} tokens={tokens} size={size} interactive onEvent={(e) => { if (e.type === "answer") onTry(e.answer); }} />;
  }
  return (
    <div className="bd-alone" data-alone={id}>
      <div className={`bd-alone-sheet bd-${thing.type === "sketch" ? "sketch" : thing.kind}`} style={{ ["--ts" as string]: TYPE_SCALE[size] }}>
        <div className="bd-content">
          {thing.type === "sketch"
            ? <Drawing sketch={sketchOf(thing)} />
            : <Written item={{ type: "write", id, kind: thing.kind, text: thing.text, place: { where: "next", of: null, col: null, row: null, w: 12, h: null } }} />}
        </div>
      </div>
    </div>
  );
}
