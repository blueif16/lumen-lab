/**
 * For a button that goes away as it's pressed: the second half of a double click on it isn't meant for what comes to light
 * there. Over the lesson's rail that would be another slide.
 */
export function onlyOnce(page: EventTarget = window) {
  const over = new AbortController();
  const eat = (e: Event) => {
    if ((e as MouseEvent).detail > 1) {
      e.preventDefault(); // it doesn't take the keyboard there either
      e.stopPropagation();
    }
    if (e.type === "click") over.abort();
  };
  for (const type of ["mousedown", "click"]) page.addEventListener(type, eat, { capture: true, signal: over.signal });
}
