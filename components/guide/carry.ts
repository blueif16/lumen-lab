"use client";
// Dragging the companion onto something. A press that moves lifts it, and from then on its tip is where the pointer is.
import { useEffect, useEffectEvent, useRef, useState, type PointerEvent, type RefObject } from "react";
import type { Point } from "./place";

/** A hand isn't still while it clicks. */
const SLACK = 6;

interface Input {
  /** The stage, which all places are measured from. */
  stage: RefObject<HTMLElement | null>;
  /** Where in its own box the tip is, from 0 to 1. null: it isn't there yet. */
  tip: Point | null;
  disabled: boolean;
  onLift: () => void;
  onMove: (tip: Point) => void;
  /** null: it was let go without being put anywhere. */
  onDrop: (tip: Point | null) => void;
}

export function useCarry({ stage, tip, disabled, onLift, onMove, onDrop }: Input) {
  const [carried, setCarried] = useState<Point | null>(null);
  const press = useRef<{ x: number; y: number; /** From the pointer to the tip. */ off: Point; lifted: boolean } | null>(null);
  /** The click that ends a drag isn't one. */
  const wasCarried = useRef(false);

  const end = (at: Point | null) => {
    const { lifted } = press.current ?? {};
    press.current = null;
    if (!lifted) return;
    setCarried(null);
    onDrop(at);
  };
  const at = (e: PointerEvent): Point => {
    const box = stage.current!.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const where = (e: PointerEvent): Point => {
    const { x, y } = at(e);
    return { x: x + press.current!.off.x, y: y + press.current!.off.y };
  };

  const cancel = useEffectEvent(() => end(null));
  const isCarried = carried !== null;
  useEffect(() => {
    if (!isCarried) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault(); // the deck's own Escape would also close something
      cancel();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [isCarried]);

  const handlers = {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      wasCarried.current = false;
      if (disabled || !tip || e.button !== 0 || !e.isPrimary) return;
      // The slide is a document of its own. Without this the pointer would be lost as soon as it's over it.
      e.currentTarget.setPointerCapture(e.pointerId);
      // A finger hides what's under it, so it goes on holding the body, and the tip stays in view beside it. Measured from where
      // it is at this moment: still on its way, or beside the slide.
      const own = e.currentTarget.getBoundingClientRect();
      const off = e.pointerType === "mouse" ? { x: 0, y: 0 } : { x: own.left + tip.x * own.width - e.clientX, y: own.top + tip.y * own.height - e.clientY };
      press.current = { x: e.clientX, y: e.clientY, off, lifted: false };
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const now = press.current;
      if (!now) return;
      if (!now.lifted) {
        if (Math.hypot(e.clientX - now.x, e.clientY - now.y) < SLACK) return;
        now.lifted = wasCarried.current = true;
        onLift();
      }
      const next = where(e);
      setCarried(next);
      onMove(next);
    },
    onPointerUp(e: PointerEvent<HTMLElement>) { if (press.current) end(where(e)); },
    onPointerCancel: () => end(null),
  };
  return { carried, handlers, isClick: () => !wasCarried.current };
}
