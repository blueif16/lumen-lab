"use client";
// One thing on the board, at its rect: what he wrote or a widget, the marks for who is on it, and the handle to drag it by.
import { memo, useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { placeWidth, rectPx } from "@/lib/board/place";
import { COLUMN_PX } from "@/lib/board/types";
import type { BoardThing, Rect, Thing, WidgetEvent } from "@/lib/board/types";
import type { StyleTokens } from "@/lib/types";
import { Grip } from "./icons";
import { WidgetSlot, type WidgetState } from "./WidgetSlot";
import { words } from "./words";
import { writeIn } from "./writeIn";
import { Written } from "./Written";

/** What the board does for its things. One object for all of them, made once. */
export interface ThingHandlers {
  box: (id: string, el: HTMLElement | null) => void;
  content: (id: string, el: HTMLElement | null) => void;
  gripDown: (id: string, e: PointerEvent<HTMLElement>) => void;
  keyDown: (id: string, e: KeyboardEvent<HTMLElement>) => void;
  blur: (id: string) => void;
  widget: (id: string, e: WidgetEvent) => void;
  save: (id: string) => void;
  focus: (id: string) => void;
}

interface Props {
  thing: BoardThing;
  /** null while it is measured, before it has a place. */
  rect: Rect | null;
  /** While it is dragged: where it is drawn, in board pixels. */
  at: { x: number; y: number } | null;
  widgetState: WidgetState;
  arriving: boolean;
  selected: boolean;
  speaking: boolean;
  pointing: boolean;
  dragging: boolean;
  leaving: boolean;
  tokens: StyleTokens;
  on: ThingHandlers;
}

const label = (t: BoardThing) => {
  const { item } = t;
  return item.type === "widget" ? `${words.kind[item.widget.kind]}: ${item.widget.title}` : item.text.slice(0, 80);
};

/** The same thing in another place: what's written (or the widget) didn't change. */
const sameContent = (a: Thing, b: Thing) =>
  a.type === "write" ? b.type === "write" && a.kind === b.kind && a.text === b.text : b.type === "widget" && a.widget === b.widget;

export const ThingBox = memo(function ThingBox({ thing, rect, at, widgetState, arriving, selected, speaking, pointing, dragging, leaving, tokens, on }: Props) {
  const { id, item } = thing;
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const wasMeasured = useRef(false);
  const boxRef = useCallback((el: HTMLDivElement | null) => { box.current = el; on.box(id, el); }, [on, id]);
  const contentRef = useCallback((el: HTMLDivElement | null) => { content.current = el; on.content(id, el); }, [on, id]);

  // Where it was last drawn. A thing that loses its place only to get a new one (a move) stays there until it has it, and
  // then glides over; anything new is measured unseen first.
  const px = rect ? rectPx(rect) : null;
  const [shown, setShown] = useState<{ item: Thing; left: number; top: number; height: number } | null>(null);
  if (px && (shown?.item !== item || shown.left !== px.left || shown.top !== px.top || shown.height !== px.height)) {
    setShown({ item, left: px.left, top: px.top, height: px.height });
  }
  const moving = !px && !!shown && sameContent(shown.item, item);
  const measuring = !px && !moving;
  const placed = !measuring;

  // Text that has just been given its place is written in. Things that came with a place (a board opened again) just show.
  useLayoutEffect(() => {
    if (measuring) { wasMeasured.current = true; return; }
    if (!wasMeasured.current || !rect) return;
    wasMeasured.current = false;
    // It was drawn unseen to be measured: it appears in its place, without sliding there. The style is worked out once with
    // no transition, and the transition comes back a frame later.
    const el = box.current;
    if (el) {
      el.style.transition = "none";
      void el.offsetWidth;
      requestAnimationFrame(() => el.style.removeProperty("transition"));
    }
    if (item.type !== "write" || !content.current) return;
    return writeIn(content.current);
  }, [measuring, rect, item]);

  const x = at?.x ?? px?.left ?? shown?.left ?? 0;
  const y = at?.y ?? px?.top ?? shown?.top ?? 0;
  const height = px?.height ?? (moving ? shown?.height : undefined);
  const width = (rect?.w ?? placeWidth(item.place)) * COLUMN_PX;
  const kind = item.type === "write" ? item.kind : "widget";
  const flag = (b: boolean) => (b ? "" : undefined);

  return (
    <div ref={boxRef} data-thing={id} className={`bd-thing bd-${kind}`}
      data-measuring={flag(measuring)} data-selected={flag(selected)} data-speaking={flag(speaking)} data-pointing={flag(pointing)}
      data-dragging={flag(dragging)} data-leaving={flag(leaving)}
      style={{ transform: `translate(${x}px, ${y}px)`, width, height }}
      tabIndex={placed && !leaving ? 0 : -1} role="group" aria-roledescription={words.item} aria-label={label(thing)}
      onKeyDown={(e) => on.keyDown(id, e)} onBlur={() => on.blur(id)}>
      {item.type === "write" ? (
        <div ref={contentRef} data-id={id} className="bd-content">
          <Written item={item} />
        </div>
      ) : (
        <WidgetSlot id={id} item={item} state={widgetState} arriving={arriving} tokens={tokens}
          onWidget={on.widget} onSave={on.save} onFocus={on.focus} />
      )}
      {placed && !leaving && (
        <button type="button" className="bd-grip" aria-label={words.grip} title={words.grip} tabIndex={-1}
          onPointerDown={(e) => on.gripDown(id, e)}>
          <Grip />
        </button>
      )}
    </div>
  );
});
