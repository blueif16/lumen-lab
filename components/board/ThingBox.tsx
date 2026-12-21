"use client";
// One thing on the board, at its rect: what he wrote or a widget, the marks for who is on it, and its outside, the same for
// every kind (docs/design/widgets.md, "Decided"): the handle to move it by, the corner to resize it by, and a few quiet tools
// for its type size, saving it to the library and opening it alone. They show while it is pointed at, selected or focused.
import { memo, useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { placeWidth, rectPx } from "@/lib/board/place";
import { stepSize, TYPE_SCALE } from "@/lib/board/sizes";
import { COLUMN_PX } from "@/lib/board/types";
import type { BoardThing, Rect, TextSize, Thing, WidgetEvent } from "@/lib/board/types";
import type { StyleTokens } from "@/lib/types";
import { Grip, ToolIcon } from "./icons";
import { WidgetSlot, type WidgetState } from "./WidgetSlot";
import { words } from "./words";
import { writeIn } from "./writeIn";
import { Written } from "./Written";

/** What the board does for its things. One object for all of them, made once. */
export interface ThingHandlers {
  box: (id: string, el: HTMLElement | null) => void;
  content: (id: string, el: HTMLElement | null) => void;
  gripDown: (id: string, e: PointerEvent<HTMLElement>) => void;
  /** The corner, pressed: resizing in whole columns and rows. */
  cornerDown: (id: string, e: PointerEvent<HTMLElement>) => void;
  keyDown: (id: string, e: KeyboardEvent<HTMLElement>) => void;
  blur: (id: string) => void;
  widget: (id: string, e: WidgetEvent) => void;
  /** The student made its type bigger or smaller. */
  sized: (id: string, size: TextSize) => void;
  save: (id: string) => void;
  focus: (id: string) => void;
}

interface Props {
  thing: BoardThing;
  /** null while it is measured, before it has a place. While it is resized: the size it is being given. */
  rect: Rect | null;
  /** While it is dragged: where it is drawn, in board pixels. */
  at: { x: number; y: number } | null;
  /** The size of its type now: the student's choice until the page has it, else his. */
  size: TextSize;
  /** How much the board is scaled on the screen. */
  scale: number;
  widgetState: WidgetState;
  arriving: boolean;
  selected: boolean;
  speaking: boolean;
  pointing: boolean;
  dragging: boolean;
  resizing: boolean;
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

/** How long text takes to grow or shrink to a new size. */
const GROW_MS = 320;

export const ThingBox = memo(function ThingBox(props: Props) {
  const { thing, rect, at, size, scale, widgetState, arriving, selected, speaking, pointing, dragging, resizing, leaving, tokens, on } = props;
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

  // Its type made bigger or smaller, by him or the student: the words are laid out at the new size at once (so the board
  // measures them right away) and drawn growing or shrinking to it from the old one.
  const lastSize = useRef(size);
  useLayoutEffect(() => {
    const from = lastSize.current;
    lastSize.current = size;
    const el = content.current;
    if (from === size || !el || measuring) return;
    el.animate([{ transform: `scale(${TYPE_SCALE[from] / TYPE_SCALE[size]})` }, { transform: "none" }], { duration: GROW_MS, easing: "cubic-bezier(0.25, 0.8, 0.25, 1)" });
  }, [size, measuring]);

  const x = at?.x ?? px?.left ?? shown?.left ?? 0;
  const y = at?.y ?? px?.top ?? shown?.top ?? 0;
  const height = px?.height ?? (moving ? shown?.height : undefined);
  const width = (rect?.w ?? placeWidth(item.place)) * COLUMN_PX;
  const kind = item.type === "write" ? item.kind : "widget";
  const flag = (b: boolean) => (b ? "" : undefined);
  // A widget that isn't working yet has nothing to save or open.
  const keepable = item.type === "write" || widgetState === "ready";
  const smaller = stepSize(size, -1), bigger = stepSize(size, 1);

  return (
    <div ref={boxRef} data-thing={id} className={`bd-thing bd-${kind}`}
      data-measuring={flag(measuring)} data-selected={flag(selected)} data-speaking={flag(speaking)} data-pointing={flag(pointing)}
      data-dragging={flag(dragging)} data-resizing={flag(resizing)} data-leaving={flag(leaving)} data-size={size}
      data-top={flag(rect?.row === 1)}
      style={{ transform: `translate(${x}px, ${y}px)`, width, height, ["--ts" as string]: TYPE_SCALE[size] }}
      tabIndex={placed && !leaving ? 0 : -1} role="group" aria-roledescription={words.item} aria-label={label(thing)}
      onKeyDown={(e) => on.keyDown(id, e)} onBlur={() => on.blur(id)}>
      {item.type === "write" ? (
        <div ref={contentRef} data-id={id} className="bd-content">
          <Written item={item} />
        </div>
      ) : (
        <WidgetSlot id={id} item={item} size={size} scale={scale} state={widgetState} arriving={arriving} tokens={tokens} onWidget={on.widget} />
      )}
      {placed && !leaving && (
        <>
          <button type="button" className="bd-grip" aria-label={words.grip} title={words.grip} tabIndex={-1}
            onPointerDown={(e) => on.gripDown(id, e)}>
            <Grip />
          </button>
          <div className="bd-tools" role="toolbar" aria-label={words.tools}>
            <span className="bd-tools-bar">
              <button type="button" aria-label={words.smaller} title={words.smaller} disabled={!smaller}
                onClick={() => { if (smaller) on.sized(id, smaller); }}>
                <ToolIcon name="smaller" />
              </button>
              <button type="button" aria-label={words.bigger} title={words.bigger} disabled={!bigger}
                onClick={() => { if (bigger) on.sized(id, bigger); }}>
                <ToolIcon name="bigger" />
              </button>
              {keepable && (
                <>
                  <span className="bd-tools-gap" aria-hidden />
                  <button type="button" aria-label={words.save} title={words.save} onClick={() => on.save(id)}>
                    <ToolIcon name="save" />
                  </button>
                  <button type="button" aria-label={words.alone} title={words.alone} onClick={() => on.focus(id)}>
                    <ToolIcon name="alone" />
                  </button>
                </>
              )}
            </span>
          </div>
          <button type="button" className="bd-corner" aria-label={words.corner} title={words.corner} tabIndex={-1}
            onPointerDown={(e) => on.cornerDown(id, e)}>
            <ToolIcon name="corner" />
          </button>
        </>
      )}
    </div>
  );
});
