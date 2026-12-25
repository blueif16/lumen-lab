import { useSyncExternalStore } from "react";

const WIDE = "(min-width: 768px)";
const watch = (on: () => void) => { const m = matchMedia(WIDE); m.addEventListener("change", on); return () => m.removeEventListener("change", on); };
/** Room for the app itself in a box on the page. On a phone it would be too small to use there. */
export const useWide = () => useSyncExternalStore(watch, () => matchMedia(WIDE).matches, () => true);
