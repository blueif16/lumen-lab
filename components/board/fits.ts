// What can't go on to a next line, a formula or the longest word of a heading, gets smaller until it fits the width of its place.
// For a thing on its own, in a window or in the library's list: on a board the student gives it the width.

/** Type smaller than this, in px, can't be read any more: a word is divided then, and a formula goes on to the side. */
export const SMALLEST = 12;
/** Letters don't get narrower quite as evenly as they get smaller. */
const AIR = 0.97;

/** How much smaller `el` has to be, a block as wide as its place whose words may be divided (overflow-wrap: break-word). */
export function fit(el: HTMLElement) {
  el.style.zoom = "";
  el.style.width = "min-content";
  const widest = el.offsetWidth;
  el.style.width = "";
  const least = SMALLEST / parseFloat(getComputedStyle(el).fontSize);
  const by = Math.floor((el.offsetWidth / widest) * AIR * 100) / 100;
  // Smaller wouldn't be enough, and its words fit as they are, divided.
  if (widest <= el.offsetWidth || (by < least && el.scrollWidth <= el.clientWidth)) return;
  el.style.zoom = String(Math.max(by, least));
}

/** The ref for it. */
export function fits(el: HTMLElement | null) {
  if (!el) return;
  const again = () => fit(el);
  again();
  // The letters of a formula come after the page, and have another width than those that stand in for them.
  void document.fonts.ready.then(again);
  addEventListener("resize", again);
  return () => removeEventListener("resize", again);
}
