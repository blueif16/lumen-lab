"use client";
// Where the keyboard is while a panel of the lesson is open. Without it, somebody who opens one by key would have to go through
// everything that lies under it first.
import { useLayoutEffect, type RefObject } from "react";
import { isTyping } from "./keys";

/**
 * The keyboard goes into a panel as it opens, so the next Tab is its first button. When the panel closes with the keyboard in it,
 * that goes back to the button that opened it, or to the slide when there was none. Whoever is typing somewhere stays there. The
 * panel needs tabIndex={-1}.
 */
export function usePanelFocus(panel: RefObject<HTMLElement | null>, { into, home }: { /** The box to type in, when that's what it's for. */ into?: RefObject<HTMLElement | null>; home?: RefObject<HTMLElement | null> } = {}) {
  useLayoutEffect(() => {
    const box = panel.current!, opener = document.activeElement;
    const slide = home?.current ?? box.closest<HTMLElement>("main > .quiet-focus");
    if (isTyping(opener)) return;
    (into?.current ?? box).focus({ preventScroll: true });
    return () => {
      // Whoever has gone on to something else in the meantime stays there.
      if (!box.contains(document.activeElement)) return;
      const back = opener instanceof HTMLElement && opener.isConnected && opener.matches("button") && !box.contains(opener) ? opener : slide;
      back?.focus({ preventScroll: true });
    };
  }, [panel, into, home]);
}
