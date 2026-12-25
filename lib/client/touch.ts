// Whether somebody has keys to press, in one place. A finger is what they point with on a phone or a tablet, and there a line
// that names a key names something they don't have: it speaks of taps, of Talk and of dragging him with a finger instead.
// Who has both, on a tablet with a keyboard, reads the lines about taps, which work there too; the other way round a line would be
// of no use. It's the pointer deck.css and components/deck/phone.tsx go by, without their sizes: a tablet has no keys either.
import { useSyncExternalStore } from "react";

export const TOUCH = "(pointer: coarse)";
const watch = (tell: () => void) => { const q = matchMedia(TOUCH); q.addEventListener("change", tell); return () => q.removeEventListener("change", tell); };

/** Read once, outside a component. */
export const isTouch = () => typeof matchMedia === "function" && matchMedia(TOUCH).matches;
/** In a component. The server doesn't know, so what it sends is for keys. */
export const useTouch = () => useSyncExternalStore(watch, isTouch, () => false);
