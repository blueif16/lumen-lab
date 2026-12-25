"use client";
// Ctrl+Z, or Cmd+Z on a Mac, while somebody has the pen in their hand: it takes back their last line, on a slide and on a board.
import { useEffect, useEffectEvent } from "react";
import { isTyping } from "./keys";

type Pressed = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;
/**
 * Whether these keys mean "take the last line back". `typed`: what is in the box they type in, if they are in one. It has an
 * undo of its own, and as long as nothing is in it they can only mean the line.
 */
export const isUndo = ({ key, code, ctrlKey, metaKey, shiftKey, altKey }: Pressed, typed = "") =>
  // On a keyboard with other letters the key is still where it is on a Latin one.
  (/^[a-z]$/i.test(key) ? key.toLowerCase() === "z" : code === "KeyZ") && (ctrlKey || metaKey) && !shiftKey && !altKey && !typed;

export function useUndoKey(isDrawing: boolean, undo: () => void) {
  const press = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || !isUndo(e, isTyping(e.target) ? (e.target as HTMLTextAreaElement).value ?? "" : "")) return;
    e.preventDefault();
    undo();
  });
  useEffect(() => {
    if (!isDrawing) return;
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [isDrawing]);
}
